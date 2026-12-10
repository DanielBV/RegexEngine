import React, { useEffect, useMemo, useState } from "react";
import "./app.css";
import { NFARegex } from "../engine/regex";
import { AnimationStep, generateAnimation } from "./loop";
import { animatedNFAToDot, nfaToDot } from "./visualization/nfaToDot";
import { AppBar } from "./shell/AppBar";
import { DiagramPane } from "./shell/DiagramPane";
import { Timeline, usePlayer } from "./shell/Timeline";
import { readRegexHash, useCopyLink, useDebounced, writeRegexHash } from "./shell/hooks";

// Animation: follows the engine step by step through the NFA for a single computation starting at position 0.

interface Example { name: string; regex: string; text: string }

const EXAMPLES: Example[] = [
    { name: "Alternation and groups", regex: "((a|b)+)c", text: "abac" },
    { name: "Backtracking", regex: "(a|ab)(c|bcd)", text: "abcd" },
    { name: "No match", regex: "a+b", text: "aaac" },
];

type StepType = AnimationStep["type"];

const STEP_LABEL: Record<StepType, string> = {
    advance: "Advancing",
    startBacktrack: "Dead end",
    backtrack: "Backtracking",
    totalFailure: "No match",
    finished: "Match found",
};

export interface Analysis {
    status: "empty" | "invalid" | "ok";
    message?: string;
    loop: AnimationStep[];
    regex: NFARegex | null;
}

export function analyze(regexSource: string, text: string): Analysis {
    if (regexSource === "") return { status: "empty", loop: [], regex: null };
    try {
        const regex = new NFARegex(regexSource);
        return { status: "ok", loop: generateAnimation(regex, text), regex };
    } catch (e) {
        return { status: "invalid", message: e instanceof Error && e.message ? e.message : "This is not a valid regex.", loop: [], regex: null };
    }
}

export default function AnimationPage() {
    const initial = useMemo(() => readRegexHash(), []);
    const [regex, setRegex] = useState(initial ? initial.regex : EXAMPLES[0].regex);
    const [text, setText] = useState(initial ? initial.text : EXAMPLES[0].text);
    const [copied, copyLink] = useCopyLink();

    const pending = useMemo(() => ({ regex, text }), [regex, text]);
    const committed = useDebounced(pending, 150);
    const analysis = useMemo(() => analyze(committed.regex, committed.text), [committed]);
    const { loop } = analysis;
    const shownText = committed.text;

    const player = usePlayer(loop.length);
    const { index, setI, setPlaying } = player;
    useEffect(() => { setI(0); setPlaying(false); }, [committed, setI, setPlaying]);
    useEffect(() => { writeRegexHash(regex, text); }, [regex, text]);

    const step: AnimationStep | undefined = loop[index];
    const nfa = analysis.regex ? analysis.regex.nfa : null;
    const dot = nfa && step ? animatedNFAToDot(nfa, step.state, step.type) : null;
    const plainDot = useMemo(() => (nfa ? nfaToDot(nfa) : null), [nfa]);

    const chars = Array.from(shownText);
    const pos = step ? step.pos : 0;
    const groupIds = step ? Object.keys(step.groups) : [];

    let explain: React.ReactNode = "Write a regex and some text to follow the engine.";
    if (analysis.status === "invalid") explain = <span className="err">Fix the regex to see the animation.</span>;
    else if (step) {
        const here = "state " + step.state + " at position " + pos;
        if (step.type === "advance") explain = <span>Moved to <b>{step.state}</b>. {pos < chars.length ? "Next character to read: '" + chars[pos] + "'." : "The whole text has been read."}</span>;
        else if (step.type === "startBacktrack") explain = <span>Dead end in <b>{here}</b>. The engine goes back to the last choice it can try differently.</span>;
        else if (step.type === "backtrack") explain = <span>Backtracking through <b>{step.state}</b>, undoing steps until another path is available.</span>;
        else if (step.type === "totalFailure") explain = <span className="err">Every path failed: the regex does not match at the start of this text.</span>;
        else explain = <span><b>Match found:</b> {JSON.stringify(shownText.substring(0, pos))}</span>;
    }

    const loadExample = (idx: number) => { setRegex(EXAMPLES[idx].regex); setText(EXAMPLES[idx].text); };

    return <div className="pg hasTimeline">
        <AppBar current="animation">
            <label>Example
                <select aria-label="Load an example" onChange={(e) => loadExample(parseInt(e.target.value, 10))} defaultValue="">
                    <option value="" disabled>Choose…</option>
                    {EXAMPLES.map((ex, idx) => <option key={ex.name} value={idx}>{ex.name}</option>)}
                </select>
            </label>
            <button className="btn" onClick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>
        </AppBar>
        <main className="pgGrid four">
            <section className="pane paneRegex" aria-label="Regex">
                <h2>Regex <span className={"status " + (analysis.status === "invalid" ? "bad" : "ok")}>{analysis.status === "invalid" ? "invalid" : analysis.status === "ok" ? "valid" : ""}</span></h2>
                <input className="line" aria-label="Regular expression" aria-invalid={analysis.status === "invalid"} spellCheck={false}
                    placeholder="((a|b)+)" value={regex} onChange={(e) => setRegex(e.target.value)} />
                <div className="problem" role="status">{analysis.status === "invalid" ? analysis.message : ""}</div>
                <p className="hint">One computation only: the regex behaves as if it began with ^. The main tool's searches run this computation from several starting positions.</p>
            </section>

            <section className="pane paneText" aria-label="Text">
                <h2>Text</h2>
                <textarea className="input" aria-label="Text to match" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
                <div className="strip" aria-label="Progress through the text">
                    {shownText === "" ? <span className="empty">Type something above.</span>
                        : chars.map((ch, idx) => {
                            const cls = idx < pos ? "ch tok c2" : "ch rest";
                            return <span key={idx} className={cls + (idx === pos ? " cursor" : "")}>{ch === "\n" ? <span className="nl">↵{"\n"}</span> : ch === "\t" ? "→" : ch}</span>;
                        })}
                </div>
            </section>

            <section className="pane paneState" aria-label="Step">
                <h2>Step {step ? <span className={"stepBadge step-" + step.type}>{STEP_LABEL[step.type]}</span> : null}</h2>
                <div className="whyBody">
                    <p className="explain" aria-live="polite">{explain}</p>
                    <div>
                        <p className="sub">Groups</p>
                        {groupIds.length === 0
                            ? <span className="empty" style={{ padding: 0 }}>{step ? "None captured yet." : "-"}</span>
                            : <table className="cands groups"><tbody>{groupIds.map((g) => <tr key={g}><td>{g}</td><td>{JSON.stringify(step!.groups[g])}</td></tr>)}</tbody></table>}
                    </div>
                </div>
            </section>

            <DiagramPane title="NFA" status={step ? "state " + step.state : ""} dot={dot} downloadDot={plainDot} filename="regex-nfa.png"
                resetKey={committed.regex} emptyText={analysis.status === "invalid" ? "Fix the regex to see its automaton." : "The automaton appears here once you type a regex."} fullScreenNote={explain} />

            <Timeline count={loop.length} index={index} playing={player.playing} speed={player.speed} onStep={player.step} onToggle={player.toggle}
                onSeek={(n) => { setI(n); setPlaying(false); }} onSpeed={player.setSpeed}
                ticks={loop.map((s, idx) => ({ s, idx })).filter(({ s }) => s.type !== "advance")
                    .map(({ s, idx }) => ({ index: idx, className: s.type === "finished" ? "c2" : "err" }))} />
        </main>
    </div>;
}
