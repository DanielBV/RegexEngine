import { ConversionBuilder, createStateNamer } from "../engine/conversions";
import { EngineNFA, EPSILON, NFA } from "../engine/nfa";
import { CharacterMatcher } from "../engine/matchers";

export interface TokenRule {
    name: string;
    pattern: string;
}

export interface TokenTag {
    name: string;
    // We need to keep track of the priority to resolve ambiguity when the same token parses matches two rules
    priority: number;
}

/**
 * The lexerNFA automaton backing a lexer: a plain NFA (no capturing groups,
 * no backtracking compute methods - those are EngineNFA-specific and
 * meaningless here) plus which token each accepting state belongs to.
 * Simulated by simulate.ts's subset-construction nextToken, not by any
 * EngineNFA method.
 */
export class LexerNFA extends NFA {
    tokenTypeByEndState: Record<string, TokenTag>;

    constructor() {
        super();
        this.tokenTypeByEndState = {};
    }
}

/**
 * Combines multiple token patterns into a single NFA, tagging each pattern's
 * accepting state with the token type it belongs to.
 *
 * Each pattern is compiled independently, but through one ConversionBuilder
 * sharing a single state namer ("s0", "s1", ...) across every rule - so
 * every rule's states are already unique by the time they come out, no
 * post-hoc renaming/cloning needed before folding them into the lexerNFA NFA.
 *
 * @param {Array<{name: string, pattern: string}>} tokenRules Ordered list of
 *  token definitions. Array order establishes priority (index 0 = highest),
 *  used by the simulation to break ties when multiple rules match the same
 *  (longest) length of input.
 */
export function buildLexerNFA(tokenRules: TokenRule[]): LexerNFA {
    const lexerNFA = new LexerNFA();
    const stateNamer = createStateNamer("q"); // "q" is the prefix. States will be q0, q1, q2...
    
    const start = stateNamer.next();
    lexerNFA.addState(start);
    lexerNFA.setInitialState(start);

    const cb = new ConversionBuilder(() => new EngineNFA(), stateNamer);

    tokenRules.forEach((rule, priority) => {
        const ruleNfa = cb.regexToNFA(rule.pattern);

        for (const stateName in ruleNfa.states) {
            lexerNFA.states[stateName] = ruleNfa.states[stateName];
        }
        lexerNFA.addTransition(start, ruleNfa.initialState as string, new CharacterMatcher(EPSILON));

        for (const endState of ruleNfa.endingStates as string[]) {
            lexerNFA.tokenTypeByEndState[endState] = { name: rule.name, priority };
        }
    });

    lexerNFA.setEndingStates(Object.keys(lexerNFA.tokenTypeByEndState));
    return lexerNFA;
}
