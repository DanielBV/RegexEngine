export { Lexer, LexerError } from "./lexer";
export type { Token } from "./lexer";
export { buildLexerNFA, LexerRuleError, escapeAnchors } from "./lexerNfa";
export type { TokenRule } from "./lexerNfa";
export { nextToken } from "./simulate";
