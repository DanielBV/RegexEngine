import { compileGrammar, GrammarError } from "../src/lexer/grammar";
import { LexerError } from "../src/lexer/lexer";
import { Lexer } from "../src/lexer/lexer";

const lex = (grammar: string, input: string) =>
    Lexer.fromGrammar(grammar).tokenize(input).map((t) => `${t.type}:${t.text}`);

const JS_LIKE = `
// a small language
fragment DIGIT : [0-9] ;
CONST  : 'const' ;
NUMBER : DIGIT+ ('.' DIGIT+)? ;
IDENT  : [a-zA-Z_] [a-zA-Z_0-9]* ;
STRING : '"' ~["\\n]* '"' ;
OP     : '+' | '-' | '*' | '?' ;
EQ     : '=' ;
WS     : [ \\t\\r\\n]+ -> skip ;
`;

describe("compileGrammar", () => {
    it("tokenizes a JS-like language, skipping whitespace", () => {
        expect(lex(JS_LIKE, 'const x = 3.14 + y?z "hi there"\nconst')).toEqual([
            "CONST:const", "IDENT:x", "EQ:=", "NUMBER:3.14", "OP:+", "IDENT:y", "OP:?", "IDENT:z", 'STRING:"hi there"', "CONST:const",
        ]);
    });

    it("keeps ANTLR priority: longest match, then earliest rule", () => {
        const g = "CONST : 'const' ; IDENT : [a-z]+ ;";
        expect(lex(g + " WS : ' ' -> skip ;", "const constant")).toEqual(["CONST:const", "IDENT:constant"]);
        expect(lex(g, "constant")).toEqual(["IDENT:constant"]);
        expect(lex("IDENT : [a-z]+ ; CONST : 'const' ;", "const")).toEqual(["IDENT:const"]);
    });

    it("escapes regex metacharacters in literals", () => {
        expect(lex("PLUS : '+' ; DOT : '.' ; STAR : '*' ; LP : '(' ;", "+.*(")).toEqual(["PLUS:+", "DOT:.", "STAR:*", "LP:("]);
        expect(lex("Q : '?' ; D : '$' ; C : '^' ;", "?$^")).toEqual(["Q:?", "D:$", "C:^"]);
    });

    it("applies quantifiers to a whole multi-character literal", () => {
        expect(lex("AB : 'ab'+ ;", "ababab")).toEqual(["AB:ababab"]);
    });

    it("supports set escapes, ranges, shorthand classes and a literal dash", () => {
        expect(lex("W : [\\w]+ ; WS : [\\s]+ -> skip ;", "ab_1 cd")).toEqual(["W:ab_1", "W:cd"]);
        expect(lex("N : [-0-9]+ ;", "-12")).toEqual(["N:-12"]);
        expect(lex("S : [\\]\\-a]+ ;", "]-a")).toEqual(["S:]-a"]);
        expect(lex("C : [^a] ;", "^")).toEqual(["C:^"]);
    });

    it("supports negation of sets and single characters", () => {
        expect(lex("X : ~[a]+ ;", "bcd")).toEqual(["X:bcd"]);
        expect(lex("X : ~'a'+ ;", "bcd")).toEqual(["X:bcd"]);
    });

    it("supports groups, alternation and lazy quantifiers", () => {
        expect(lex("A : ('a' | 'b')+ ;", "abba")).toEqual(["A:abba"]);
        expect(lex("A : 'a'+? ;", "aaa")).toEqual(["A:aaa"]);
    });

    it("inlines fragments, including inside quantifiers", () => {
        expect(lex("fragment D : [0-9] ; fragment H : D | [a-f] ; HEX : '0x' H+ ;", "0xff09")).toEqual(["HEX:0xff09"]);
    });

    it("exposes skip and the line of each rule", () => {
        const rules = compileGrammar("A : 'a' ;\n\nWS : ' ' -> skip ;");
        expect(rules.map((r) => [r.name, r.skip, r.line])).toEqual([["A", false, 1], ["WS", true, 3]]);
    });

    const ERRORS: Array<[string, string, number, number]> = [
        ["A 'a' ;", "expected ':'", 1, 3],
        ["A : 'a'", "expected ';'", 1, 8],
        ["A : 'a ;", "unterminated string", 1, 5],
        ["A : [a ;", "unterminated set", 1, 5],
        ["A : DIGIT ;", "unknown fragment 'DIGIT'", 1, 5],
        ["A : 'a' ;\nB : A ;", "token rule", 2, 5],
        ["A : 'a' ;\nA : 'b' ;", "already defined", 2, 1],
        ["A : 'a' -> push ;", "only '-> skip'", 1, 9],
        ["A : 'a' | 'b|' ;", "literal '|'", 1, 11],
        ["A : ('a' ;", "unclosed '('", 1, 5],
        ["A : [] ;", "empty set", 1, 5],
        ["A : [z-a] ;", "invalid range", 1, 6],
        ["A : ~ ;", "'~' must be followed", 1, 5],
        ["A : ; ", "is empty", 1, 4],
    ];
    for (const [grammar, message, line, column] of ERRORS) {
        it(`reports ${JSON.stringify(grammar)} at ${line}:${column}`, () => {
            try {
                compileGrammar(grammar);
                fail("expected a GrammarError");
            } catch (e) {
                expect(e).toBeInstanceOf(GrammarError);
                expect((e as GrammarError).message).toContain(message);
                expect([(e as GrammarError).line, (e as GrammarError).column]).toEqual([line, column]);
            }
        });
    }

    describe("line breaks", () => {
        // The engine's "." and [^...] never match \n or \r; the translation adds them to match ANTLR.
        it("lets . match line breaks, like ANTLR", () => {
            expect(lex("ANY : .+ ;", "a\r\nb")).toEqual(["ANY:a\r\nb"]);
        });
        it("lets negated sets and characters match line breaks, like ANTLR", () => {
            expect(lex("COMMENT : '#' ~[x]* ;", "#ab\ncd")).toEqual(["COMMENT:#ab\ncd"]);
            expect(lex("S : '\"' ~'\"'* '\"' ;", '"a\nb"')).toEqual(['S:"a\nb"']);
        });
        it("keeps a line break out when the negated set excludes it", () => {
            expect(lex("LINE : ~[\\n]+ ; NL : '\\n' ;", "ab\ncd")).toEqual(["LINE:ab", "NL:\n", "LINE:cd"]);
            expect(lex("LINE : ~[\\r\\n]+ ; NL : [\\r\\n]+ ;", "ab\r\ncd")).toEqual(["LINE:ab", "NL:\r\n", "LINE:cd"]);
            expect(lex("LINE : ~[\\s]+ ; WS : [\\s]+ ;", "ab \n cd")).toEqual(["LINE:ab", "WS: \n ", "LINE:cd"]);
        });
    });
});

describe("Lexer.fromGrammar", () => {
    it("builds a lexer that drops skipped rules but keeps positions", () => {
        const tokens = Lexer.fromGrammar("ID : [a-z]+ ; WS : ' '+ -> skip ;").tokenize("ab  cd");
        expect(tokens.map((t) => [t.type, t.text, t.start, t.end])).toEqual([["ID", "ab", 0, 2], ["ID", "cd", 4, 6]]);
    });

    it("lets a skipped rule take part in longest match and priority", () => {
        // "--" is longer than the MINUS rule, so it wins and is dropped.
        expect(lex("MINUS : '-' ; COMMENT : '--' ~[x]* -> skip ; NUM : [0-9]+ ;", "1-2--3")).toEqual(["NUM:1", "MINUS:-", "NUM:2"]);
    });

    it("still reports input that no rule matches as a LexerError", () => {
        expect(() => Lexer.fromGrammar("A : 'a' ;").tokenize("ab")).toThrow(LexerError);
    });

    it("reports grammar mistakes as GrammarError with a position", () => {
        expect(() => Lexer.fromGrammar("A 'a' ;")).toThrow(GrammarError);
    });

    it("works with the plain constructor too: skip is an optional flag on TokenRule", () => {
        const lexer = new Lexer([{ name: "A", pattern: "a" }, { name: "SP", pattern: " ", skip: true }]);
        expect(lexer.tokenize("a a").map((t) => t.text)).toEqual(["a", "a"]);
    });

    it("documents the pipe limitation: a literal | can't be matched by the engine", () => {
        expect(() => Lexer.fromGrammar("PIPE : '|' ;")).toThrow(/literal '\|'/);
    });
});
