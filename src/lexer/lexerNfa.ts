import { ConversionBuilder, createStateNamer } from "../engine/conversions";
import { EngineNFA, EPSILON, NFA } from "../engine/nfa";
import { CharacterMatcher } from "../engine/matchers";

/**
 * Thrown when a token rule can't be compiled: empty name, empty pattern or a
 * pattern the regex parser rejects. Names the offending rule so the user
 * doesn't have to guess which of the patterns failed.
 */
export class LexerRuleError extends Error {
    ruleName: string;
    index: number;

    constructor(index: number, ruleName: string, reason: string) {
        super(`Invalid token rule #${index} '${ruleName}': ${reason}`);
        this.ruleName = ruleName;
        this.index = index;
    }
}

export interface TokenRule {
    name: string;
    pattern: string;
    // A skipped rule is matched like any other (it still takes part in longest match and priority) but produces no token.
    skip?: boolean;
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
    // Which rule (its priority index) each state belongs to. The shared start state has no entry.
    // Used by the animation to show which rules are still alive.
    ruleByState: Record<string, number>;

    constructor() {
        super();
        this.tokenTypeByEndState = {};
        this.ruleByState = {};
    }
}

/**
 * Anchors make no sense in a lexer: every token already starts exactly where
 * the previous one ended. So `^` and `$` in a token pattern are matched as
 * literal characters, by escaping them before the pattern reaches the regex
 * parser (this keeps the parser and the AST untouched).
 *
 * - Existing escape sequences (`\\^`, `\\\\`, ...) are copied as they are.
 * - Inside a character class nothing is escaped: `[^a-z]` keeps its negation
 *   and a `^` or `$` elsewhere in a class is already a literal.
 */
export function escapeAnchors(pattern: string): string {
    let out = "";
    let inClass = false;
    for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === "\\" && i + 1 < pattern.length) {
            out += c + pattern[++i];
        } else if (inClass) {
            if (c === "]") inClass = false;
            out += c;
        } else if (c === "[") {
            inClass = true;
            out += c;
        } else if (c === "^" || c === "$") {
            out += "\\" + c;
        } else {
            out += c;
        }
    }
    return out;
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
        if (!rule.name) throw new LexerRuleError(priority, rule.name, "the token name is empty");
        if (!rule.pattern) throw new LexerRuleError(priority, rule.name, "the pattern is empty");

        let ruleNfa: EngineNFA;
        try {
            ruleNfa = cb.regexToNFA(escapeAnchors(rule.pattern));
        } catch (e) {
            throw new LexerRuleError(priority, rule.name, e instanceof Error ? e.message : String(e));
        }

        for (const stateName in ruleNfa.states) {
            lexerNFA.states[stateName] = ruleNfa.states[stateName];
            lexerNFA.ruleByState[stateName] = priority;
        }
        lexerNFA.addTransition(start, ruleNfa.initialState as string, new CharacterMatcher(EPSILON));

        for (const endState of ruleNfa.endingStates as string[]) {
            lexerNFA.tokenTypeByEndState[endState] = { name: rule.name, priority };
        }
    });

    lexerNFA.setEndingStates(Object.keys(lexerNFA.tokenTypeByEndState));
    return lexerNFA;
}
