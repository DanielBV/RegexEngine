import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MonacoEditor from "react-monaco-editor";
import "./app.css";
import { compileGrammar, GrammarError, GrammarRule } from "../lexer/grammar";
import { traceTokenize, TraceTokenizeResult, TokenizeTraceFrame } from "../lexer/trace";
import { LexerRuleError } from "../lexer/lexerNfa";
import { lexerNfaToDot } from "./visualization/lexerToDot";
import { AppBar } from "./shell/AppBar";
import { DiagramPane } from "./shell/DiagramPane";
import { Timeline, usePlayer } from "./shell/Timeline";
import { useDebounced } from "./shell/hooks";

// Lexer animation: rules are written in a small ANTLR4-like grammar (see src/lexer/grammar.ts) and the page
// shows, step by step, how the combined NFA tokenizes the input.

interface Example { name: string; grammar: string; text: string }

const EXAMPLES: Example[] = [
    {
        name: "Small language",
        grammar: String.raw`// Rule order is priority. The longest match wins; ties go to the earliest rule.
fragment DIGIT : [0-9] ;

CONST  : 'const' ;
NUMBER : DIGIT+ ('.' DIGIT+)? ;
IDENT  : [a-zA-Z_] [a-zA-Z_0-9]* ;
STRING : '"' [a-z ]* '"' ;
OP     : '+' | '-' | '*' ;
EQ     : '=' ;
WS     : [ \t\r\n]+ -> skip ;`,
        text: 'const price = 3.50 * qty + "hi there"',
    },
    {
        name: "Keyword vs identifier",
        grammar: String.raw`CONST : 'const' ;
LET   : 'let' ;
IDENT : [a-z]+ ;
WS    : ' '+ -> skip ;`,
        text: "const constant let letter",
    },
    {
        name: "Maximal munch",
        grammar: String.raw`SHL : '<<' ;
LE  : '<=' ;
LT  : '<' ;
EQ  : '=' ;
ID  : [a-z]+ ;
WS  : ' '+ -> skip ;`,
        text: "a<<=b <= c < d",
    },
    {
        name: "Stuck input",
        grammar: String.raw`NUMBER : [0-9]+ ;
PLUS   : '+' ;
WS     : ' '+ -> skip ;`,
        text: "12 + 7 * 3",
    },
];

const COLOR_COUNT = 8;

interface Problem { line: number; column: number; length: number; message: string }
interface Analysis { rules: GrammarRule[]; trace: TraceTokenizeResult | null; problem: Problem | null }

function analyze(grammar: string, text: string): Analysis {
    let rules: GrammarRule[];
    try {
        rules = compileGrammar(grammar);
    } catch (e) {
        if (e instanceof GrammarError) return { rules: [], trace: null, problem: { line: e.line, column: e.column, length: e.length, message: e.message } };
        throw e;
    }
    if (rules.length === 0) return { rules, trace: null, problem: null };
    try {
        return { rules, trace: traceTokenize(rules, text), problem: null };
    } catch (e) {
        if (e instanceof LexerRuleError) {
            const rule = rules[e.index];
            return { rules, trace: null, problem: { line: rule ? rule.line : 1, column: 1, length: 1, message: e.message } };
        }
        throw e;
    }
}

function colorIndexes(rules: GrammarRule[]): Array<number | null> {
    let n = 0;
    return rules.map((r) => (r.skip ? null : n++ % COLOR_COUNT));
}

function readHash(): { grammar: string; text: string } | null {
    try {
        if (!window.location.hash) return null;
        const parsed = JSON.parse(decodeURIComponent(window.location.hash.substring(1)));
        return typeof parsed.g === "string" && typeof parsed.t === "string" ? { grammar: parsed.g, text: parsed.t } : null;
    } catch (e) {
        return null;
    }
}

let languageRegistered = false;
function setupMonaco(monaco: any) {
    if (languageRegistered) return;
    languageRegistered = true;
    monaco.languages.register({ id: "lexgrammar" });
    monaco.languages.setMonarchTokensProvider("lexgrammar", {
        tokenizer: {
            root: [
                [/\/\/.*$/, "comment"],
                [/\/\*/, "comment", "@comment"],
                [/\bfragment\b/, "keyword"],
                [/->\s*\w+/, "keyword"],
                [/[A-Za-z_][A-Za-z0-9_]*(?=\s*:)/, "type.identifier"],
                [/[A-Za-z_][A-Za-z0-9_]*/, "identifier"],
                [/'(?:[^'\\]|\\.)*'/, "string"],
                [/\[(?:[^\]\\]|\\.)*\]/, "regexp"],
                [/[~|*+?()]/, "operator"],
                [/[:;]/, "delimiter"],
            ],
            comment: [
                [/[^/*]+/, "comment"],
                [/\*\//, "comment", "@pop"],
                [/./, "comment"],
            ],
        },
    });
    monaco.editor.defineTheme("lexTheme", {
        base: "vs",
        inherit: true,
        rules: [
            { token: "keyword", foreground: "3B5BDB", fontStyle: "bold" },
            { token: "type.identifier", foreground: "1D1D1B", fontStyle: "bold" },
            { token: "string", foreground: "0B7A57" },
            { token: "regexp", foreground: "B45309" },
            { token: "comment", foreground: "8A877D", fontStyle: "italic" },
            { token: "operator", foreground: "6B6A62" },
        ],
        colors: {
            "editor.background": "#FFFFFF",
            "editorLineNumber.foreground": "#B5B2A8",
            "editor.lineHighlightBackground": "#00000000",
        },
    });
}

const EDITOR_OPTIONS: Record<string, any> = {
    glyphMargin: true,
    lineNumbers: "on",
    minimap: { enabled: false },
    fontSize: 13,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    scrollBeyondLastLine: false,
    renderLineHighlight: "none",
    folding: false,
    wordWrap: "on",
    overviewRulerLanes: 0,
    automaticLayout: true,
    padding: { top: 8, bottom: 8 },
    lineDecorationsWidth: 6,
};

function visible(ch: string): string {
    return ch === "\t" ? "→" : ch;
}

export default function LexerAnimationPage() {
    const initial = useMemo(() => readHash(), []);
    const [grammar, setGrammar] = useState(initial ? initial.grammar : EXAMPLES[0].grammar);
    const [text, setText] = useState(initial ? initial.text : EXAMPLES[0].text);
    const [copied, setCopied] = useState(false);
    const [editorReady, setEditorReady] = useState(false);
    const editorRef = useRef<any>(null);
    const monacoRef = useRef<any>(null);
    const decorationIds = useRef<string[]>([]);

    // The editors update immediately; the compile, trace and diagram follow once typing pauses.
    const pending = useMemo(() => ({ grammar, text }), [grammar, text]);
    const committed = useDebounced(pending, 150);
    const shownText = committed.text;
    const analysis = useMemo(() => analyze(committed.grammar, committed.text), [committed]);
    const { rules, trace, problem } = analysis;
    const colors = useMemo(() => colorIndexes(rules), [rules]);
    const frames: TokenizeTraceFrame[] = trace ? trace.frames : [];
    const lastFrame = frames.length - 1;
    const { index, setI, playing, setPlaying, speed, setSpeed, step, toggle } = usePlayer(frames.length);
    const frame: TokenizeTraceFrame | undefined = frames[index];

    const colorClass = (ruleIndex: number) => (colors[ruleIndex] === null || colors[ruleIndex] === undefined ? "skip" : "c" + colors[ruleIndex]);

    // Keep the link shareable: grammar and input live in the URL hash.
    useEffect(() => {
        window.history.replaceState(null, "", "#" + encodeURIComponent(JSON.stringify({ g: grammar, t: text })));
    }, [grammar, text]);

    // Derived view of the current token attempt.
    const view = useMemo(() => {
        if (!trace || !frame) return null;
        const { tokens, lexerNfa, error } = trace;
        const tokenIndex = frame.tokenIndex;
        const accepted = frame.type === "tokenAccepted";
        const doneCount = accepted ? tokenIndex + 1 : tokenIndex;
        const tokenStart = tokens[tokenIndex] ? tokens[tokenIndex].start : (error ? error.pos : shownText.length);
        const lastAccept: number[] = rules.map(() => -1);
        for (let k = 0; k <= index; k++) {
            const f = frames[k];
            if (f.tokenIndex !== tokenIndex) continue;
            for (const s of f.activeStates) {
                const tag = lexerNfa.tokenTypeByEndState[s];
                if (tag) lastAccept[tag.priority] = f.pos;
            }
        }
        const alive = new Set<number>();
        for (const s of frame.activeStates) {
            const r = lexerNfa.ruleByState[s];
            if (r !== undefined) alive.add(r);
        }
        const winner = accepted && frame.best ? frame.best.token.priority : null;
        const leader = frame.best ? frame.best.token.priority : null;
        return { tokens, lexerNfa, error, tokenIndex, accepted, doneCount, tokenStart, lastAccept, alive, winner, leader };
    }, [trace, frame, frames, index, rules, shownText.length]);

    // Editor markers and per-rule decorations (gutter dot in the rule's color, line tint for alive/winner rules).
    useEffect(() => {
        const editor = editorRef.current;
        const monaco = monacoRef.current;
        if (!editor || !monaco) return;
        const model = editor.getModel();
        if (!model) return;
        monaco.editor.setModelMarkers(model, "grammar", problem ? [{
            severity: 8,
            message: problem.message,
            startLineNumber: problem.line,
            startColumn: problem.column,
            endLineNumber: problem.line,
            endColumn: problem.column + problem.length,
        }] : []);
        const decorations = rules.map((r, idx) => {
            const cls = view && view.winner === idx ? "ruleLineWinner" : view && view.alive.has(idx) ? "ruleLineAlive" : "";
            const c = colors[idx];
            return {
                range: new monaco.Range(r.line, 1, r.line, 1),
                options: {
                    isWholeLine: true,
                    className: cls,
                    glyphMarginClassName: "ruleDot " + (c === null ? "ruleDot-skip" : "ruleDot-" + c),
                    glyphMarginHoverMessage: { value: r.name + (r.skip ? " (skipped)" : "") + " - compiled: " + r.pattern.replace(/\n/g, "\\n") },
                },
            };
        });
        decorationIds.current = editor.deltaDecorations(decorationIds.current, decorations);
    }, [problem, rules, colors, view, editorReady]);

    const loadExample = (idx: number) => {
        const ex = EXAMPLES[idx];
        setGrammar(ex.grammar);
        setText(ex.text);
        setI(0);
        setPlaying(false);
    };

    const copyLink = () => {
        const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(window.location.href).then(done, done);
        else done();
    };

    // ---- input strip ----
    const chars = Array.from(shownText);
    const charClasses: string[] = chars.map(() => "ch rest");
    if (view) {
        for (let t = 0; t < view.doneCount && t < view.tokens.length; t++) {
            const tok = view.tokens[t];
            const cls = "ch tok " + colorClass(rules.findIndex((r) => r.name === tok.type));
            for (let c = tok.start; c < tok.end; c++) charClasses[c] = cls;
        }
        if (!view.accepted) {
            for (let c = view.tokenStart; c < (frame as TokenizeTraceFrame).pos && c < chars.length; c++) charClasses[c] = "ch fly";
        }
        if (frame && frame.type === "error" && view.error && view.error.pos < chars.length) charClasses[view.error.pos] += " bad";
        if (frame && frame.pos < chars.length) charClasses[frame.pos] += " cursor";
    }

    // ---- explanation ----
    let explain: React.ReactNode = "Write a grammar and some input to see it tokenize.";
    if (problem) explain = <span className="err">Fix the grammar to see the trace.</span>;
    else if (rules.length === 0) explain = "Add a rule, for example NUMBER : [0-9]+ ;";
    else if (trace && shownText === "") explain = "Type some input to trace it.";
    else if (view && frame) {
        const names = (set: Iterable<number>) => Array.from(set).map((r) => rules[r].name).join(", ") || "none";
        if (frame.type === "error" && view.error) {
            explain = <span className="err">{view.error.message}</span>;
        } else if (frame.type === "tokenAccepted" && frame.best) {
            const win = frame.best.token.priority;
            const len = frame.best.endPos - view.tokenStart;
            const tied = rules.map((r, idx) => idx).filter((idx) => idx !== win && view.lastAccept[idx] === frame.best!.endPos);
            explain = <span><b>{rules[win].name}</b> wins with {len} character{len === 1 ? "" : "s"}{tied.length > 0 ? ", ahead of " + names(tied) + " which matched the same text (earlier rule wins)." : "."}{rules[win].skip ? " It is skipped, so no token is kept." : ""}</span>;
        } else {
            const read = frame.pos > view.tokenStart ? "Read '" + visible(chars[frame.pos - 1]) + "'. " : "Starting a new token. ";
            explain = <span>{read}Still alive: <b>{names(view.alive)}</b>.</span>;
        }
    }

    const tokenChips = view ? view.tokens.slice(0, view.doneCount) : [];
    const ticks = frames.map((f, idx) => ({ f, idx })).filter(({ f }) => f.type !== "advance");

    const lexerDot = trace ? lexerNfaToDot(trace.lexerNfa, frame) : null;
    const plainDot = useMemo(() => (trace ? lexerNfaToDot(trace.lexerNfa) : null), [trace]);

    return <div className="pg hasTimeline">
        <AppBar current="lexer">
            <label>Example
                <select aria-label="Load an example" onChange={(e) => loadExample(parseInt(e.target.value, 10))} defaultValue="">
                    <option value="" disabled>Choose…</option>
                    {EXAMPLES.map((ex, idx) => <option key={ex.name} value={idx}>{ex.name}</option>)}
                </select>
            </label>
            <button className="btn" onClick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>
        </AppBar>
        <main className="pgGrid">
            <section className="pane paneGrammar" aria-label="Grammar">
                <h2>Grammar <span className={"status " + (problem ? "bad" : "ok")}>{problem ? "1 problem" : rules.length + " rule" + (rules.length === 1 ? "" : "s")}</span></h2>
                <div className="editorBox" role="group" aria-label="Grammar editor. Press Control+M to toggle whether the Tab key moves focus out of the editor.">
                    <MonacoEditor
                        language="lexgrammar"
                        theme="lexTheme"
                        value={grammar}
                        options={EDITOR_OPTIONS}
                        editorWillMount={(monaco: any) => setupMonaco(monaco)}
                        editorDidMount={(editor: any, monaco: any) => { editorRef.current = editor; monacoRef.current = monaco; monaco.editor.setTheme("lexTheme"); setEditorReady(true); }}
                        onChange={(v: string) => { setGrammar(v); setI(0); setPlaying(false); }}
                    />
                </div>
                <div className="problem" role="status">{problem ? problem.message : ""}</div>
            </section>

            <DiagramPane title="Combined NFA" status={frame ? "state " + (index + 1) + " of " + frames.length : ""}
                dot={lexerDot} downloadDot={plainDot} filename="lexer-nfa.png" resetKey={committed.grammar}
                emptyText="The automaton appears here once the grammar compiles." fullScreenNote={explain} />

            <section className="pane paneInput" aria-label="Input">
                <h2>Input</h2>
                <textarea className="input" aria-label="Text to tokenize" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setI(0); setPlaying(false); }} />
                <div className="strip" aria-label="Tokenized input">
                    {shownText === "" ? <span className="empty">Type something above.</span>
                        : chars.map((ch, idx) => <span key={idx} className={charClasses[idx]}>{ch === "\n" ? <span className="nl">↵{"\n"}</span> : visible(ch)}</span>)}
                </div>
            </section>

            <section className="pane paneWhy" aria-label="Why this token">
                <h2>Why this token</h2>
                <div className="whyBody">
                    <p className="explain" aria-live="polite">{explain}</p>
                    <div>
                        <p className="sub">Rules at this position</p>
                        <table className="cands">
                            <thead><tr><th>Rule</th><th>Status</th></tr></thead>
                            <tbody>
                                {rules.map((r, idx) => {
                                    let status = "-";
                                    let cls = "";
                                    if (view) {
                                        const matched = view.lastAccept[idx] >= 0 ? view.lastAccept[idx] - view.tokenStart : -1;
                                        if (view.winner === idx) { status = "wins · " + matched + " chars"; cls = "winner"; }
                                        else if (view.alive.has(idx)) status = matched > 0 ? "alive · matched " + matched : "alive";
                                        else if (matched > 0) status = "matched " + matched + " · stopped";
                                        else { status = "ruled out"; cls = "dead"; }
                                    }
                                    return <tr key={idx} className={cls}><td><span className={"dot " + colorClass(idx)}></span>{r.name}{r.skip ? " (skip)" : ""}</td><td>{status}</td></tr>;
                                })}
                            </tbody>
                        </table>
                    </div>
                    <div>
                        <p className="sub">Tokens so far</p>
                        <div>
                            {tokenChips.length === 0 ? <span className="empty" style={{ padding: 0 }}>None yet.</span>
                                : tokenChips.map((t, idx) => {
                                    const ri = rules.findIndex((r) => r.name === t.type);
                                    return <span key={idx} className={"chip " + colorClass(ri)}>{t.type} {JSON.stringify(t.text)}</span>;
                                })}
                        </div>
                    </div>
                </div>
            </section>

            <Timeline count={frames.length} index={index} playing={playing} speed={speed} onStep={step} onToggle={toggle}
                onSeek={(n) => { setI(n); setPlaying(false); }} onSpeed={setSpeed}
                ticks={ticks.map(({ f, idx }) => {
                    const tokenRule = trace && f.type === "tokenAccepted" && f.best ? f.best.token.priority : -1;
                    return { index: idx, className: f.type === "error" ? "err" : tokenRule >= 0 ? colorClass(tokenRule) : "" };
                })} />
        </main>
    </div>;
}
