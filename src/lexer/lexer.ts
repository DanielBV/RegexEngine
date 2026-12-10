import { buildLexerNFA, LexerNFA, LexerRuleError, TokenRule } from "./lexerNfa";
import { nextToken } from "./simulate";
import { compileGrammar, GrammarError } from "./grammar";

export interface Token {
    type: string;
    text: string;
    start: number;
    end: number;
}

/**
 * Thrown when no token rule matches at some position of the input.
 * `pos` is the 0-based offset; `line` and `column` are 1-based.
 */
export class LexerError extends Error {
    pos: number;
    line: number;
    column: number;

    constructor(pos: number, text: string) {
        const before = text.substring(0, pos);
        const line = before.split("\n").length;
        const column = pos - (before.lastIndexOf("\n") + 1) + 1;
        const snippet = text.substring(pos, pos + 20).replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
        super(`Unable to tokenize input at line ${line}, column ${column} (position ${pos}): '${snippet}'`);
        this.pos = pos;
        this.line = line;
        this.column = column;
    }
}

/**
 * A tokenizer built from an ordered list of named token patterns. Patterns
 * are plain regex strings understood by this project's engine (src/grammar).
 *
 * Array order establishes priority: when multiple patterns can match the
 * same (longest) piece of text, the one declared earliest wins - e.g. list
 * keyword rules before an IDENTIFIER rule so `const` isn't tokenized as an
 * identifier.
 */
export class Lexer {
    tokenRules: TokenRule[];
    lexerNfa: LexerNFA;

    constructor(tokenRules: TokenRule[]) {
        this.tokenRules = tokenRules;
        this.lexerNfa = buildLexerNFA(tokenRules);
    }

    /**
     * Builds a lexer from rules written in a small ANTLR4-like language (see
     * grammar.ts). Both grammar mistakes and rules the engine rejects are
     * reported as a GrammarError that points at the line and column in the
     * grammar text.
     */
    static fromGrammar(grammar: string): Lexer {
        const rules = compileGrammar(grammar);
        try {
            return new Lexer(rules);
        } catch (e) {
            if (e instanceof LexerRuleError) {
                const rule = rules[e.index];
                throw new GrammarError(grammar, rule.offset, rule.name.length, e.message);
            }
            throw e;
        }
    }

    /**
     * @returns {Array<{type: string, text: string, start: number, end: number}>}
     */
    tokenize(text: string): Token[] {
        const tokens: Token[] = [];
        let pos = 0;
        while (pos < text.length) {
            const result = nextToken(this.lexerNfa, text, pos);
            // Guards against infinite loops. A regex like a* can generate an empty token, leading to an infinite loop.
            // Why an error and not just return? If pos < text.length then there is still text remaining, but if the longest token we can match is empty, 
            // then the remaining of the text is not tokenizable
            if (!result || result.endPos === pos) {
                throw new LexerError(pos, text);
            }
            if (!this.tokenRules[result.token.priority].skip) {
                tokens.push({
                    type: result.token.name,
                    text: text.substring(pos, result.endPos),
                    start: pos,
                    end: result.endPos,
                });
            }
            pos = result.endPos;
        }
        return tokens;
    }
}
