import { buildLexerNFA, LexerNFA, TokenRule } from "./lexerNfa";
import { nextToken } from "./simulate";

export interface Token {
    type: string;
    text: string;
    start: number;
    end: number;
}

export class LexerError extends Error {
    pos: number;

    constructor(pos: number, text: string) {
        super(`Unable to tokenize input at position ${pos}: '${text.substring(pos, pos + 20)}'`);
        this.pos = pos;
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
            tokens.push({
                type: result.token.name,
                text: text.substring(pos, result.endPos),
                start: pos,
                end: result.endPos,
            });
            pos = result.endPos;
        }
        return tokens;
    }
}
