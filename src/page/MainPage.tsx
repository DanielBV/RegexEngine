import React, { useEffect, useMemo, useRef, useState } from "react";
import MonacoEditor from "react-monaco-editor";
import "./app.css";
import { Match, NFARegex } from "../engine/regex";
import { nfaToDot } from "./visualization/nfaToDot";
import { AppBar } from "./shell/AppBar";
import { DiagramPane } from "./shell/DiagramPane";
import { PALETTE_SIZE, readRegexHash, useCopyLink, useDebounced, writeRegexHash } from "./shell/hooks";
import { defineTextTheme, TEXT_EDITOR_OPTIONS } from "./shell/monaco";

// Main tool: type a regex and some text, see every match highlighted and the NFA the regex compiles to.

interface Example { name: string; regex: string; text: string }

const EXAMPLES: Example[] = [
    { name: "Alternation and groups", regex: "((a|b)+)c", text: "abac bbc c aac" },
    { name: "Optional character", regex: "colou?r", text: "color colour colr" },
    { name: "Character class", regex: "[a-z]+[0-9]", text: "abc1 x9 hello world7" },
];

export interface Analysis {
    status: "empty" | "invalid" | "ok";
    message?: string;
    matches: Match[];
    dot: string | null;
}

export function analyze(regexSource: string, text: string): Analysis {
    if (regexSource === "") return { status: "empty", matches: [], dot: null };
    try {
        const regex = new NFARegex(regexSource, true);
        const dot = nfaToDot(regex.nfa);
        return { status: "ok", matches: text === "" ? [] : regex.findAllMatches(text), dot };
    } catch (e) {
        return { status: "invalid", message: e instanceof Error && e.message ? e.message : "This is not a valid regex.", matches: [], dot: null };
    }
}

const colorClass = (matchIndex: number) => "c" + (matchIndex % PALETTE_SIZE);

export default function MainPage() {
    const initial = useMemo(() => readRegexHash(), []);
    const [regex, setRegex] = useState(initial ? initial.regex : EXAMPLES[0].regex);
    const [text, setText] = useState(initial ? initial.text : EXAMPLES[0].text);
    const [selected, setSelected] = useState<number | null>(null);
    const [copied, copyLink] = useCopyLink();
    const [editorReady, setEditorReady] = useState(false);
    const editorRef = useRef<any>(null);
    const monacoRef = useRef<any>(null);
    const decorationIds = useRef<string[]>([]);

    const pending = useMemo(() => ({ regex, text }), [regex, text]);
    const committed = useDebounced(pending, 150);
    const analysis = useMemo(() => analyze(committed.regex, committed.text), [committed]);
    const { matches } = analysis;

    useEffect(() => { writeRegexHash(regex, text); }, [regex, text]);
    useEffect(() => { setSelected(null); }, [committed.regex]);

    // The cursor listener is registered once, so it reads the current matches through a ref.
    const matchesRef = useRef<Match[]>(matches);
    matchesRef.current = matches;

    useEffect(() => {
        const editor = editorRef.current;
        const monaco = monacoRef.current;
        if (!editor || !monaco) return;
        const model = editor.getModel();
        if (!model) return;
        const decorations: any[] = [];
        matches.forEach((m, idx) => {
            const s = model.getPositionAt(m.start);
            const e = model.getPositionAt(m.end);
            const cls = "mt " + colorClass(idx) + (idx === selected ? " mtSel" : "");
            if (m.end === m.start) return;
            if (s.lineNumber === e.lineNumber) {
                decorations.push({ range: new monaco.Range(s.lineNumber, s.column, e.lineNumber, e.column), options: { className: cls } });
                return;
            }
            // Monaco does not extend an inline highlight over line breaks, so split it by line:
            // the first line runs to its end (mtEol), the middle lines are whole lines, the last one stops at the match end.
            decorations.push({ range: new monaco.Range(s.lineNumber, s.column, s.lineNumber, s.column + 1), options: { className: cls + " mtEol" } });
            for (let line = s.lineNumber + 1; line < e.lineNumber; line++) {
                decorations.push({ range: new monaco.Range(line, 0, line, 1), options: { isWholeLine: true, className: cls } });
            }
            decorations.push({ range: new monaco.Range(e.lineNumber, 0, e.lineNumber, e.column), options: { className: cls } });
        });
        decorationIds.current = editor.deltaDecorations(decorationIds.current, decorations);
    }, [matches, selected, editorReady]);

    const loadExample = (idx: number) => {
        setRegex(EXAMPLES[idx].regex);
        setText(EXAMPLES[idx].text);
    };

    const picked = selected !== null ? matches[selected] : undefined;
    const groups = picked ? picked.groups() : {};
    const groupIds = Object.keys(groups);
    const regexStatus = analysis.status === "invalid" ? "invalid" : analysis.status === "ok" ? "valid" : "";

    return <div className="pg">
        <AppBar current="main">
            <label>Example
                <select aria-label="Load an example" onChange={(e) => loadExample(parseInt(e.target.value, 10))} defaultValue="">
                    <option value="" disabled>Choose…</option>
                    {EXAMPLES.map((ex, idx) => <option key={ex.name} value={idx}>{ex.name}</option>)}
                </select>
            </label>
            <button className="btn" onClick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>
        </AppBar>
        <main className="pgGrid three">
            <section className="pane paneRegex" aria-label="Regex">
                <h2>Regex <span className={"status " + (analysis.status === "invalid" ? "bad" : "ok")}>{regexStatus}</span></h2>
                <input className="line" aria-label="Regular expression" aria-invalid={analysis.status === "invalid"} spellCheck={false}
                    placeholder="((a|b)+)" value={regex} onChange={(e) => setRegex(e.target.value)} />
                <div className="problem" role="status">{analysis.status === "invalid" ? analysis.message : ""}</div>
            </section>

            <section className="pane paneText" aria-label="Text">
                <h2>Text <span className="status">{matches.length + " match" + (matches.length === 1 ? "" : "es")}</span></h2>
                <div className="editorBox" role="group" aria-label="Text editor. Press Control+M to toggle whether the Tab key moves focus out of the editor.">
                    <MonacoEditor
                        language="plaintext"
                        theme="textTheme"
                        value={text}
                        options={TEXT_EDITOR_OPTIONS}
                        editorWillMount={(monaco: any) => defineTextTheme(monaco)}
                        editorDidMount={(editor: any, monaco: any) => {
                            editorRef.current = editor;
                            monacoRef.current = monaco;
                            editor.onDidChangeCursorPosition((ev: any) => {
                                const model = editor.getModel();
                                if (!model) return;
                                const offset = model.getOffsetAt(ev.position);
                                const hit = matchesRef.current.findIndex((m) => offset >= m.start && offset <= m.end && m.end > m.start);
                                setSelected(hit >= 0 ? hit : null);
                            });
                            setEditorReady(true);
                        }}
                        onChange={(v: string) => setText(v)}
                    />
                </div>
            </section>

            <section className="pane paneMatches" aria-label="Matches">
                <h2>Matches</h2>
                <div className="matchBody">
                    {matches.length === 0
                        ? <span className="empty" style={{ padding: 0 }}>{analysis.status === "ok" ? "No match in this text." : "Matches appear here."}</span>
                        : <div>{matches.map((m, idx) => <button key={idx} className={"chip chipButton " + colorClass(idx)} aria-pressed={idx === selected}
                            onClick={() => setSelected(idx === selected ? null : idx)}>{JSON.stringify(committed.text.substring(m.start, m.end))} <span className="range">{m.start}–{m.end}</span></button>)}</div>}
                    {picked
                        ? <table className="cands groups">
                            <thead><tr><th>Group</th><th>Text</th></tr></thead>
                            <tbody>{groupIds.length === 0
                                ? <tr><td colSpan={2}>This regex has no groups.</td></tr>
                                : groupIds.map((g) => <tr key={g}><td>{g}</td><td>{JSON.stringify(groups[g])}</td></tr>)}</tbody>
                        </table>
                        : matches.length > 0 ? <p className="hint">Select a match, here or in the text, to see its groups.</p> : null}
                </div>
            </section>

            <DiagramPane title="NFA" dot={analysis.dot} downloadDot={analysis.dot} filename="regex-nfa.png"
                resetKey={committed.regex} emptyText={analysis.status === "invalid" ? "Fix the regex to see its automaton." : "The automaton appears here once you type a regex."} />
        </main>
    </div>;
}
