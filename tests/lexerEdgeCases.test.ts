import { Lexer, LexerError } from "../src/lexer/lexer";
import { LexerRuleError, escapeAnchors, TokenRule } from "../src/lexer/lexerNfa";
import { traceTokenize } from "../src/lexer/trace";
import { lexerNfaToDot } from "../src/page/visualization/lexerToDot";

const typesAndTexts = (rules: TokenRule[], input: string) =>
    new Lexer(rules).tokenize(input).map((t) => `${t.type}:${t.text}`);

describe("escapeAnchors", () => {
    const CASES: Array<[string, string]> = [
        ["^a", "\\^a"],
        ["a$", "a\\$"],
        ["^a$", "\\^a\\$"],
        ["\\^a", "\\^a"], // already escaped
        ["\\\\^", "\\\\\\^"], // escaped backslash followed by a bare ^
        ["[^a-z]", "[^a-z]"], // negation untouched
        ["[a^$]", "[a^$]"], // literals inside a class untouched
        ["[^a]^", "[^a]\\^"], // class closed, so the next ^ is escaped
        ["[\\]^]", "[\\]^]"], // escaped ] doesn't close the class
        ["(^a|b$)", "(\\^a|b\\$)"],
        ["abc", "abc"],
    ];
    for (const [input, expected] of CASES) {
        it(`${input} -> ${expected}`, () => expect(escapeAnchors(input)).toBe(expected));
    }
});

describe("Lexer - anchors are literal characters", () => {
    it("matches a literal $", () => {
        expect(typesAndTexts([{ name: "A", pattern: "a$" }], "a$a$")).toEqual(["A:a$", "A:a$"]);
    });
    it("matches a literal ^ at any position", () => {
        expect(typesAndTexts([{ name: "A", pattern: "^a" }], "^a^a")).toEqual(["A:^a", "A:^a"]);
    });
    it("does not match without the literal character", () => {
        expect(() => new Lexer([{ name: "A", pattern: "a$" }]).tokenize("a")).toThrow(LexerError);
    });
    it("keeps negated classes working", () => {
        expect(typesAndTexts([{ name: "A", pattern: "[^a]+" }], "bcd")).toEqual(["A:bcd"]);
    });
});

describe("Lexer.tokenize - edge cases", () => {
    it("returns no tokens for empty input", () => {
        expect(new Lexer([{ name: "A", pattern: "a" }]).tokenize("")).toEqual([]);
    });
    it("fails on any input when there are no rules", () => {
        expect(() => new Lexer([]).tokenize("a")).toThrow(LexerError);
    });
    it("supports capturing groups and lazy quantifiers inside rules (maximal munch still applies)", () => {
        expect(typesAndTexts([{ name: "A", pattern: "(a)+" }], "aaa")).toEqual(["A:aaa"]);
        expect(typesAndTexts([{ name: "A", pattern: "a+?" }], "aaa")).toEqual(["A:aaa"]);
    });
    it("lets a rule match empty text as long as some rule matches more at that position", () => {
        const rules = [{ name: "A", pattern: "a*" }, { name: "B", pattern: "b" }];
        expect(typesAndTexts(rules, "aabaa")).toEqual(["A:aa", "B:b", "A:aa"]);
    });
    it("fails where only an empty match is possible", () => {
        try {
            new Lexer([{ name: "A", pattern: "a*" }]).tokenize("aab");
            fail("expected a LexerError");
        } catch (e) {
            expect(e).toBeInstanceOf(LexerError);
            expect((e as LexerError).pos).toBe(2);
        }
    });
    it("does not let . cross a line break (a newline needs its own rule)", () => {
        // The engine has no \\n escape; a real newline character in the pattern is a plain literal.
        const rules = [{ name: "LINE", pattern: ".+" }, { name: "NL", pattern: "\n" }];
        expect(typesAndTexts(rules, "ab\ncd")).toEqual(["LINE:ab", "NL:\n", "LINE:cd"]);
        expect(() => new Lexer([{ name: "LINE", pattern: ".+" }]).tokenize("ab\ncd")).toThrow(LexerError);
    });
    it("allows several rules with the same name", () => {
        const rules = [{ name: "A", pattern: "a" }, { name: "A", pattern: "b" }];
        expect(typesAndTexts(rules, "ab")).toEqual(["A:a", "A:b"]);
    });
});

describe("LexerError position", () => {
    const lexer = new Lexer([{ name: "A", pattern: "a+" }, { name: "NL", pattern: "\n" }]);

    it("reports line and column (1-based) on the first line", () => {
        try {
            lexer.tokenize("aa@");
            fail("expected a LexerError");
        } catch (e) {
            expect(e).toBeInstanceOf(LexerError);
            expect((e as LexerError).pos).toBe(2);
            expect((e as LexerError).line).toBe(1);
            expect((e as LexerError).column).toBe(3);
        }
    });

    it("computes line and column after a line break", () => {
        try {
            lexer.tokenize("aa\naa@");
            fail("expected a LexerError");
        } catch (e) {
            expect((e as LexerError).pos).toBe(5);
            expect((e as LexerError).line).toBe(2);
            expect((e as LexerError).column).toBe(3);
        }
    });

    it("escapes line breaks in the message snippet", () => {
        try {
            lexer.tokenize("a@\nb");
            fail("expected a LexerError");
        } catch (e) {
            expect((e as LexerError).message).toContain("'@\\nb'");
            expect((e as LexerError).message).not.toContain("\n");
        }
    });
});

describe("LexerRuleError", () => {
    it("rejects an empty pattern naming the rule", () => {
        expect(() => new Lexer([{ name: "A", pattern: "a" }, { name: "EMPTY", pattern: "" }])).toThrow(LexerRuleError);
        try {
            new Lexer([{ name: "A", pattern: "a" }, { name: "EMPTY", pattern: "" }]);
        } catch (e) {
            expect((e as LexerRuleError).ruleName).toBe("EMPTY");
            expect((e as LexerRuleError).index).toBe(1);
            expect((e as LexerRuleError).message).toContain("EMPTY");
        }
    });
    it("rejects an empty name", () => {
        expect(() => new Lexer([{ name: "", pattern: "a" }])).toThrow(LexerRuleError);
    });
    it("wraps syntax errors from the pattern with the rule name", () => {
        jest.spyOn(console, "log").mockImplementation(() => undefined);
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        try {
            new Lexer([{ name: "BAD", pattern: "(a" }]);
            fail("expected a LexerRuleError");
        } catch (e) {
            expect(e).toBeInstanceOf(LexerRuleError);
            expect((e as LexerRuleError).message).toContain("BAD");
            expect((e as LexerRuleError).message).toContain("missing ')'");
        }
        jest.restoreAllMocks();
    });
});

describe("traceTokenize", () => {
    const RULES: TokenRule[] = [
        { name: "CONST", pattern: "const" },
        { name: "NUMBER", pattern: "\\d+" },
        { name: "IDENTIFIER", pattern: "[a-zA-Z]\\w*" },
        { name: "WS", pattern: " +" },
    ];
    const INPUTS = ["const x 42", "constant", "", "a1 b22  const", "42"];

    for (const input of INPUTS) {
        it(`produces the same tokens as Lexer.tokenize for '${input}'`, () => {
            const traced = traceTokenize(RULES, input);
            expect(traced.error).toBeNull();
            expect(traced.tokens).toEqual(new Lexer(RULES).tokenize(input));
        });
    }

    it("emits one frame per examined char and marks each token's last frame as accepted", () => {
        const { frames } = traceTokenize(RULES, "42 7");
        // token "42": start frame + 2 chars; WS: start + 1; "7": start + 1 (end of input)
        expect(frames.map((f) => f.type)).toEqual(["advance", "advance", "tokenAccepted", "advance", "tokenAccepted", "advance", "tokenAccepted"]);
        expect(frames.map((f) => f.tokenIndex)).toEqual([0, 0, 0, 1, 1, 2, 2]);
    });

    it("treats an empty match as an error frame instead of an accepted token", () => {
        const { tokens, frames, error } = traceTokenize([{ name: "A", pattern: "a*" }], "b");
        expect(tokens).toEqual([]);
        expect(frames[frames.length - 1].type).toBe("error");
        expect(error).toMatchObject({ pos: 0, line: 1, column: 1 });
    });

    it("reports the error position and an error frame for untokenizable input", () => {
        const { tokens, frames, error } = traceTokenize(RULES, "a @");
        expect(tokens.map((t) => t.type)).toEqual(["IDENTIFIER", "WS"]);
        expect(error).toMatchObject({ pos: 2, line: 1, column: 3 });
        expect(error!.message).toContain("line 1, column 3");
        expect(frames[frames.length - 1].type).toBe("error");
    });
});

describe("lexerNfaToDot", () => {
    const rules: TokenRule[] = [{ name: "A", pattern: "a+" }, { name: "B", pattern: "b" }];
    it("renders every state, token names and the trace highlighting", () => {
        const { lexerNfa, frames } = traceTokenize(rules, "aab");
        const plain = lexerNfaToDot(lexerNfa);
        expect(plain).toContain("digraph");
        for (const name of Object.keys(lexerNfa.states)) expect(plain).toContain(name);
        expect(plain).toContain("A");
        expect(plain).toContain("B");
        expect(() => lexerNfaToDot(lexerNfa, frames[1])).not.toThrow();
    });

    it("escapes double quotes and backslashes in transition labels", () => {
        const { lexerNfa } = traceTokenize([{ name: "Q", pattern: '"a\\\\' }], '"a\\');
        const dot = lexerNfaToDot(lexerNfa);
        expect(dot).toContain('label = "\\""');
        expect(dot).toContain('label = "\\\\"');
        // every label is a complete quoted string
        for (const line of dot.split("\n").filter((l) => l.includes("label = "))) {
            expect(line).toMatch(/label = "(?:[^"\\]|\\.)*"\]/);
        }
    });
});
