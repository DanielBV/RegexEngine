import type { TokenRule } from "./lexerNfa";

/**
 * A small ANTLR4-like language for lexer rules, compiled to the regex strings
 * the engine already understands (see TokenRule). Nothing in the engine or the
 * AST changes: this is a source-to-source translation.
 *
 *   // comment, and slash-star block comments
 *   fragment DIGIT : [0-9] ;
 *   NUMBER : DIGIT+ ('.' DIGIT+)? ;
 *   STRING : '"' ~["\n]* '"' ;
 *   WS     : [ \t\r\n]+ -> skip ;
 *
 * Supported: 'literals', [sets] with ranges and \d \w \s, ~negation of a set or
 * single character, ., (groups), |, * + ? and their lazy forms, fragments
 * (inlined) and the `-> skip` command. Rule order is priority, exactly like
 * ANTLR: the longest match wins, the earliest rule breaks ties.
 *
 * Nothing new is implemented in the engine, only translated into what it
 * already does. The one place where the engine differs from ANTLR is line
 * breaks: its `.` and `[^...]` never match \n or \r, while ANTLR's `.` and `~`
 * do. The translation adds the missing line breaks explicitly (unless a
 * negated set excludes them on purpose). The engine cannot match a literal
 * "|" at all (it has no escape for it and doesn't allow it inside a set), so
 * a grammar containing one is rejected with an error.
 */

export interface GrammarRule extends TokenRule {
    skip: boolean;
    // Position of the rule name in the grammar text (0-based offset and 1-based line), to map errors back to the source.
    offset: number;
    line: number;
}

export class GrammarError extends Error {
    line: number;
    column: number;
    length: number;

    constructor(src: string, index: number, length: number, message: string) {
        const before = src.substring(0, index);
        const line = before.split("\n").length;
        const column = index - (before.lastIndexOf("\n") + 1) + 1;
        super(`Line ${line}, column ${column}: ${message}`);
        this.line = line;
        this.column = column;
        this.length = Math.max(1, length);
    }
}

const RESERVED = "\\()*+.[]><:^$";
const SET_ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", f: "\f" };
const LITERAL_ESCAPES: Record<string, string> = { ...SET_ESCAPES, "\\": "\\", "'": "'" };

type SetItem = { from: string; to: string };

const LINE_BREAKS = ["\n", "\r"];

function covers(items: SetItem[], c: string): boolean {
    return items.some(({ from, to }) => from <= c && c <= to);
}

// The engine's negated sets and "." never match line breaks, ANTLR's do. Add the ones the set doesn't exclude.
function withLineBreaks(regex: string, excluded: SetItem[]): string {
    const missing = LINE_BREAKS.filter((c) => !covers(excluded, c));
    return missing.length === 0 ? regex : "(?:" + regex + "|" + missing.join("|") + ")";
}

function literalChar(c: string): string {
    if (RESERVED.includes(c)) return "\\" + c;
    // "?" is only expressible inside a class (there is no \? escape).
    if (c === "?") return "[?]";
    return c;
}

function setChar(c: string): string {
    return c === "]" || c === "\\" ? "\\" + c : c;
}

function emitSet(src: string, at: number, items: SetItem[], negated: boolean): string {
    const parts: string[] = [];
    let dash = false;
    for (const { from, to } of items) {
        if (from === to) {
            if (from === "-") dash = true;
            else parts.push(setChar(from));
        } else {
            parts.push(setChar(from) + "-" + setChar(to));
        }
    }
    if (!negated && parts[0] === "^") {
        // "[^" would read as a negation, so move a literal ^ out of the first position.
        const other = parts.findIndex((p) => p !== "^");
        if (other < 0 && !dash) throw new GrammarError(src, at, 1, "a set with only '^' can't be expressed, use '^' as a literal instead");
        if (other >= 0) [parts[0], parts[other]] = [parts[other], parts[0]];
        else { parts.length = 0; dash = true; parts.push("^"); }
    }
    return "[" + (negated ? "^" : "") + (dash ? "-" : "") + parts.join("") + "]";
}

export function compileGrammar(src: string): GrammarRule[] {
    let i = 0;
    const fragments = new Map<string, string>();
    const names = new Set<string>();
    const rules: GrammarRule[] = [];

    const fail = (at: number, length: number, message: string): never => {
        throw new GrammarError(src, at, length, message);
    };

    const skipTrivia = () => {
        for (;;) {
            while (i < src.length && /\s/.test(src[i])) i++;
            if (src.startsWith("//", i)) {
                while (i < src.length && src[i] !== "\n") i++;
            } else if (src.startsWith("/*", i)) {
                const end = src.indexOf("*/", i + 2);
                if (end < 0) fail(i, 2, "unterminated comment");
                i = end + 2;
            } else return;
        }
    };

    const readName = (): string | null => {
        const m = /[A-Za-z_][A-Za-z0-9_]*/y;
        m.lastIndex = i;
        const r = m.exec(src);
        if (!r) return null;
        i += r[0].length;
        return r[0];
    };

    const readEscaped = (table: Record<string, string>): string => {
        // src[i] is the backslash
        const e = src[i + 1];
        if (e === undefined) return fail(i, 1, "unfinished escape sequence");
        const v = table[e];
        if (v === undefined) return fail(i, 2, `unknown escape '\\${e}'`);
        i += 2;
        return v;
    };

    const readLiteral = (): string => {
        const start = i;
        i++; // opening quote
        let value = "";
        while (src[i] !== "'") {
            if (i >= src.length || src[i] === "\n") return fail(start, 1, "unterminated string literal");
            if (src[i] === "\\") value += readEscaped(LITERAL_ESCAPES);
            else value += src[i++];
        }
        i++;
        if (value === "") return fail(start, 2, "empty string literal");
        return value;
    };

    const readSet = (): SetItem[] => {
        const start = i;
        i++; // [
        const items: SetItem[] = [];
        const readChar = (): string => {
            if (i >= src.length) return fail(start, 1, "unterminated set, expected ']'");
            if (src[i] === "\\") {
                const e = src[i + 1];
                if (e === "-" || e === "]" || e === "[" || e === "^") { i += 2; return e; }
                return readEscaped(SET_ESCAPES);
            }
            return src[i++];
        };
        while (src[i] !== "]") {
            if (i >= src.length) return fail(start, 1, "unterminated set, expected ']'");
            if (src[i] === "\\" && "dws".includes(src[i + 1] ?? "~")) {
                const k = src[i + 1];
                i += 2;
                if (k === "d") items.push({ from: "0", to: "9" });
                else if (k === "w") items.push({ from: "a", to: "z" }, { from: "A", to: "Z" }, { from: "0", to: "9" }, { from: "_", to: "_" });
                else for (const c of " \t\r\n\f") items.push({ from: c, to: c });
                continue;
            }
            const from = readChar();
            if (src[i] === "-" && src[i + 1] !== "]" && i + 1 < src.length) {
                const rangeAt = i;
                i++;
                const to = readChar();
                if (to < from) fail(rangeAt - 1, 3, `invalid range '${from}-${to}'`);
                items.push({ from, to });
            } else items.push({ from, to: from });
        }
        i++;
        if (items.length === 0) fail(start, 2, "empty set");
        return items;
    };

    // Returns [regex, isSingleUnit]. A multi-character literal needs wrapping before a quantifier.
    const readAtom = (): [string, boolean] => {
        const c = src[i];
        const at = i;
        if (c === "'") {
            const value = readLiteral();
            if (value.includes("|")) fail(at, value.length + 2, "the engine can't match a literal '|' (known limitation)");
            return [[...value].map(literalChar).join(""), [...value].length === 1];
        }
        if (c === "[") return [emitSet(src, at, readSet(), false), true];
        if (c === "~") {
            i++;
            if (src[i] === "[") {
                const items = readSet();
                return [withLineBreaks(emitSet(src, at, items, true), items), true];
            }
            if (src[i] === "'") {
                const value = readLiteral();
                if ([...value].length !== 1) fail(at, value.length + 3, "'~' needs a set or a single character");
                const items = [{ from: value, to: value }];
                return [withLineBreaks(emitSet(src, at, items, true), items), true];
            }
            return fail(at, 1, "'~' must be followed by a set or a single character");
        }
        if (c === ".") { i++; return [withLineBreaks(".", []), true]; }
        if (c === "(") {
            i++;
            const inner = readAlternatives(true);
            if (src[i] !== ")") fail(at, 1, "unclosed '('");
            i++;
            if (inner === "") fail(at, 2, "empty group");
            return ["(?:" + inner + ")", true];
        }
        const name = readName();
        if (name) {
            const frag = fragments.get(name);
            if (frag === undefined) {
                fail(at, name.length, names.has(name) ? `'${name}' is a token rule. Only fragments can be used inside other rules` : `unknown fragment '${name}' (declare it above, before it is used)`);
            }
            return ["(?:" + frag + ")", true];
        }
        return fail(at, 1, `unexpected '${c}'`);
    };

    const readSequence = (): string => {
        let out = "";
        for (;;) {
            skipTrivia();
            const c = src[i];
            if (c === undefined || c === "|" || c === ")" || c === ";" || src.startsWith("->", i)) return out;
            let [atom, single] = readAtom();
            skipTrivia();
            if (src[i] === "*" || src[i] === "+" || src[i] === "?") {
                if (!single) atom = "(?:" + atom + ")";
                atom += src[i++];
                if (src[i] === "?") atom += src[i++]; // lazy form
            }
            out += atom;
        }
    };

    function readAlternatives(inGroup: boolean): string {
        const alts: string[] = [readSequence()];
        while (src[i] === "|") {
            i++;
            alts.push(readSequence());
        }
        if (!inGroup && src[i] === ")") fail(i, 1, "unmatched ')'");
        return alts.join("|");
    }

    for (;;) {
        skipTrivia();
        if (i >= src.length) break;
        let isFragment = false;
        const start = i;
        let name = readName();
        if (name === "fragment") {
            skipTrivia();
            isFragment = true;
            const nameAt = i;
            name = readName();
            if (!name) fail(nameAt, 1, "expected a fragment name after 'fragment'");
        }
        if (!name) { fail(start, 1, `expected a rule name, found '${src[start]}'`); }
        const ruleName = name as string;
        const nameAt = src.lastIndexOf(ruleName, i);
        if (names.has(ruleName)) fail(nameAt, ruleName.length, `'${ruleName}' is already defined`);
        skipTrivia();
        if (src[i] !== ":") fail(i, 1, `expected ':' after '${ruleName}'`);
        i++;
        const bodyAt = i;
        const pattern = readAlternatives(false);
        if (pattern === "") fail(bodyAt, 1, `rule '${ruleName}' is empty`);
        let skip = false;
        skipTrivia();
        if (src.startsWith("->", i)) {
            const cmdAt = i;
            i += 2;
            skipTrivia();
            const cmd = readName();
            if (cmd !== "skip") fail(cmdAt, 2 + (cmd ? cmd.length : 0), "only '-> skip' is supported");
            if (isFragment) fail(cmdAt, 2, "a fragment can't have a command");
            skip = true;
            skipTrivia();
        }
        if (src[i] !== ";") fail(i, 1, `expected ';' at the end of '${ruleName}'`);
        i++;
        names.add(ruleName);
        if (isFragment) fragments.set(ruleName, pattern);
        else rules.push({ name: ruleName, pattern, skip, offset: nameAt, line: src.substring(0, nameAt).split("\n").length });
    }
    return rules;
}
