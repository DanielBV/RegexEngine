import { AtomicPattern, CaretAnchor, CharacterClass, ComplexClass, DollarAnchor, DotPattern, Regex, RegexAlternative } from "../grammar/ast";
import { ASTERISK, LAZY_ASTERISK, OPTIONAL, PLUS, LAZY_PLUS, LAZY_OPTIONAL } from "../grammar/astBuilder";
import parseRegex from "../grammar/parser";
import { EngineNFA, EPSILON, GroupId } from "./nfa";
import {CharacterMatcher, DotMatcher, EndOfInputMatcher, NegatedMatcher, PositiveMatcher, StartOfInputMatcher} from './matchers';


/**
 * Generates the sequential state names a ConversionBuilder assigns while
 * compiling a regex (q0, q1, ...). Pluggable so multiple regexes can be
 * compiled through the same namer and come out with non-colliding names
 * from the start - e.g. buildLexerNFA shares one namer across every token
 * rule's ConversionBuilder call, so their NFAs never need renaming/cloning
 * before being merged into one combined NFA.
 */
export interface StateNamer {
    next(): string;
    back(): void;
}

export function createStateNamer(prefix: string = "q"): StateNamer {
    let i = 0;
    return {
        next: () => `${prefix}${i++}`,
        back: () => { i -= 1; },
    };
}

let g = 0;
function newGroup(): number {
    const c = g;
    g++;
    return c;
}

function resetGroupNumbers() {
    g = 0;
}

const EPSILON_MATCHER = new CharacterMatcher(EPSILON);

const wordLambda = (char: string) => (char >= "a" && char <= "z") || (char >= "A" && char <= "Z") ||  (char >= "0" && char <= "9") || char === "_";
const SINGLE_SPACE = [" ", "\f", "\n", "\r", "\t", "\v", "\u00a0", "\u1680", "\u2028","\u2029","\u202f", "\u205f", "\u3000", "\ufeff"];
const spaceLambda = (char: string) => SINGLE_SPACE.includes(char) || (char >= "\u2000" && char <= "\u200a");
const CLASS_CHARACTERS: Record<string, {lambda: (char: string) => boolean, positive: boolean}> = {
    "\\d": {lambda: (char) => char >= "0" && char <= "9", positive: true},
    "\\D": {positive: false, lambda: (char) =>  char < "0" || char > "9"},
    "\\w": {lambda: wordLambda , positive: true},
    "\\W": {lambda: (char) => !wordLambda(char) , positive: false},
    "\\s": {lambda: spaceLambda, positive: true},
    "\\S": {lambda: (char) => !spaceLambda(char), positive: false},
};
function getClassMatcher(clazz: string): PositiveMatcher | NegatedMatcher {
    const matcher = CLASS_CHARACTERS[clazz];
    //TODO this could be simplified just by making the negative match as literally the negation of the positive one. But I should be carefull with "weird"
    //cases like new line, epsilon, undefined, empty string, etc
    if (matcher.positive)
        return new PositiveMatcher(matcher.lambda, clazz);
    else
        return new NegatedMatcher(matcher.lambda, clazz);
}

export class ConversionBuilder {
    nfaFactory: () => EngineNFA;
    private sharedStateNamer?: StateNamer;
    private stateNamer: StateNamer;

    /**
     * @param stateNamer Optional shared namer. When provided, state names keep
     * incrementing across every regexToNFA() call made with this builder (and
     * never reset) - use this to compile several regexes into one shared
     * naming namespace, like buildLexerNFA does for its token rules. When
     * omitted (the regex engine's normal use), each regexToNFA() call gets
     * its own fresh namer starting back at q0.
     */
    constructor(nfaFactory: () => EngineNFA, stateNamer?: StateNamer) {
        this.nfaFactory = nfaFactory;
        this.sharedStateNamer = stateNamer;
        this.stateNamer = stateNamer ?? createStateNamer();
    }

    /**
     * Compiles an already-parsed AST into an NFA.
     */
    regexToNFA(regexAST: Regex | RegexAlternative): EngineNFA;
    /**
     * Parses `pattern` and compiles the result into an NFA - a shorthand for
     * regexToNFA(parseRegex(pattern)).
     */
    regexToNFA(pattern: string): EngineNFA;
    regexToNFA(input: string | Regex | RegexAlternative): EngineNFA {
        const regexAST = typeof input === "string" ? parseRegex(input) : input;
        this.stateNamer = this.sharedStateNamer ?? createStateNamer();
        resetGroupNumbers();
        return this._regexToNFA(regexAST);
    }

    private newState(): string {
        return this.stateNamer.next();
    }

    private stateBack() {
        this.stateNamer.back();
    }

    _regexToNFA(regexAST: Regex | RegexAlternative): EngineNFA {
        if (regexAST instanceof RegexAlternative)
            return this._alternativeToNFA(regexAST);
        else
            return this._singleRegexToNFA(regexAST);
    }

    _singleRegexToNFA(regexAST: Regex): EngineNFA {
        let nfa: EngineNFA | null = null;
        let isFirst = true;
        // You have to define a concrete group name before going to any subnode so that the order of the group numbers is ascending.
        const groupName: GroupId | null = regexAST.isCapturingGroup() ? (regexAST.groupName || newGroup()) : null;
        for (const c of regexAST.subpatterns) {
            let baseBuilder: () => EngineNFA;
            let base: EngineNFA;
            if (c.child instanceof AtomicPattern) {
                baseBuilder = () => this._atomicPatternNFA(c.child as AtomicPattern);
            } else if (c.child instanceof RegexAlternative || c.child instanceof Regex) {  // Groups
                baseBuilder = () => this._regexToNFA(c.child as Regex | RegexAlternative);
            } else if (c.child instanceof DotPattern) {
                baseBuilder = () => this._dotPatternNFA();
            } else if (c.child instanceof CharacterClass) {
                baseBuilder = () => this._characterClassNFA((c.child as CharacterClass).class);
            } else if (c.child instanceof ComplexClass) {
                baseBuilder = () => this._complexCharacterClassNFA(c.child as ComplexClass);
            } else if (c.child instanceof DollarAnchor)
                baseBuilder = () => this._oneStepNFA(new EndOfInputMatcher());
            else if (c.child instanceof CaretAnchor)
                baseBuilder = () => this._oneStepNFA(new StartOfInputMatcher());
            else
                throw new Error("Unknown pattern node");
            /* This is a minor detail to make sure the states name don't skip any name
                Doing it shouldn't have any effect on the final result, but it generates a prettier diagram.
                The basics of this is:
                - EngineNFA.thompsonAppend allows the unionState and the otherNFA.initialState to have the same
                    - Whether it has the same name or not, the state 'otherNFA.initialState' is deleted. The difference is that if
                    they have a differen't names there will be a gap in the names
                - But because the nfa pieces are build independently, the names will never coincide. To force it to coincide we can
                  just decrease the current state number. But this shouldn't be done for the first node (I don't want a q-1 state)
            */
            if (isFirst) isFirst = false;
            else this.stateBack();

            if (c.quantifier === ASTERISK || c.quantifier === LAZY_ASTERISK) {
                base = this._asterisk(() => baseBuilder(), c.quantifier === LAZY_ASTERISK);
            } else if (c.quantifier === PLUS || c.quantifier === LAZY_PLUS) {
                base = this._plus(() => baseBuilder(), c.quantifier === LAZY_PLUS);
            } else if (c.quantifier === OPTIONAL || c.quantifier === LAZY_OPTIONAL) {
                base = baseBuilder();
                if (c.quantifier === LAZY_OPTIONAL)
                    base.unshiftTransition(base.initialState as string, (base.endingStates as string[])[0], EPSILON_MATCHER);
                else
                    base.addTransition(base.initialState as string, (base.endingStates as string[])[0], EPSILON_MATCHER);
            } else {
                base = baseBuilder();
            }
            if (nfa === null)
                nfa = base
            else
                //TODO no tengo muy claro si esto es peligroso porque podría cargarse el primer group? O lo he teniddo en cuenta
                nfa.thompsonAppendNFA(base, (nfa.endingStates as string[])[0]);
        }
        if (groupName !== null) (nfa as EngineNFA).addGroup((nfa as EngineNFA).initialState as string, ((nfa as EngineNFA).endingStates as string[])[0], groupName);
        return nfa as EngineNFA;
    }

    _asterisk(builder: () => EngineNFA, lazy: boolean): EngineNFA {
        return this._asteriskplus(builder, lazy, true);
    }

    _plus(builder: () => EngineNFA, lazy: boolean): EngineNFA {
        return this._asteriskplus(builder, lazy, false);
    }

    _asteriskplus(builder: () => EngineNFA, lazy: boolean, asterisk: boolean): EngineNFA {
        const newInit = this.newState();
        const base = builder();
        const newEnd = this.newState();
        base.addState(newInit); base.addState(newEnd);
        const initialState = base.initialState as string;
        const endingState = (base.endingStates as string[])[0];
        // The order is important to the NFA with capturing groups because when its executed it tests the transitions in order
        // Which means:
        // - If base.endingStates[0] -> base.initialState goes first, it's greedy
        // - If base.endingStates[0] -> newEnd goes first, it's non greedy
        if (lazy) {
            if (asterisk) base.addTransition(newInit, newEnd, EPSILON_MATCHER);
            base.addTransition(newInit, initialState, EPSILON_MATCHER);
            base.addTransition(endingState, newEnd, EPSILON_MATCHER);
            base.addTransition(endingState, initialState, EPSILON_MATCHER);
        } else {
            base.addTransition(newInit, initialState, EPSILON_MATCHER);
            base.addTransition(endingState, initialState, EPSILON_MATCHER);
            base.addTransition(endingState, newEnd, EPSILON_MATCHER);
            if (asterisk) base.addTransition(newInit, newEnd, EPSILON_MATCHER);
        }

        base.setInitialState(newInit);
        base.setEndingStates([newEnd]);
        return base;
    }

    _atomicPatternNFA(atomicPattern: AtomicPattern): EngineNFA {
        return this._oneStepNFA(new CharacterMatcher(atomicPattern.char));
    }

    _dotPatternNFA(): EngineNFA {
        return this._oneStepNFA(new DotMatcher());
    }

    _characterClassNFA(clazz: string): EngineNFA {
        return this._oneStepNFA(getClassMatcher(clazz));
    }

    _complexCharacterClassNFA(ccc: ComplexClass): EngineNFA {
        const matcherLambda = (char: string) => ccc.matches(char);
        if (ccc.negated)
            return this._oneStepNFA(new NegatedMatcher((char) => !matcherLambda(char), ccc.name));
        else
            return this._oneStepNFA(new PositiveMatcher(matcherLambda, ccc.name));
    }

    _oneStepNFA(matcher: CharacterMatcher | DotMatcher | EndOfInputMatcher | StartOfInputMatcher | NegatedMatcher | PositiveMatcher): EngineNFA {
        const nfa = this.nfaFactory();
        let a = this.newState();
        let b = this.newState();
        nfa.declareStates(a,b);
        nfa.setInitialState(a);
        nfa.setEndingStates([b]);

        nfa.addTransition(a,b, matcher);
        return nfa;
    }

    _alternativeToNFA(alternativeAst: RegexAlternative): EngineNFA {
         // You have to define a concrete group name before going to any subnode so that the order of the group numbers is ascending.
         const groupName: GroupId | null = alternativeAst.isCapturingGroup() ? (alternativeAst.groupName || newGroup()) : null;
        const nfa = this.nfaFactory();
        const start = this.newState();
        nfa.addState(start);
        nfa.setInitialState(start);
        const endingStates: string[] = [];
        for (let i = 0; i < alternativeAst.alternatives.length; i++) {
            const tmp = this._regexToNFA(alternativeAst.alternatives[i]);
            endingStates.push(...(tmp.endingStates as string[]));
            nfa.thompsonAppendNFA(tmp, start);
        }
        const end = this.newState();
        nfa.addState(end);
        endingStates.forEach(x => nfa.addTransition(x, end, EPSILON_MATCHER));
        nfa.setEndingStates([end]);
        if (groupName !== null) nfa.addGroup(start, end, groupName);
        return nfa;
    }
}
