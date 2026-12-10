import React, { useCallback, useEffect, useState } from "react";

// Playback state shared by the pages that step through a list of frames.
export function usePlayer(count: number) {
    const [i, setI] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState(1);
    const last = count - 1;
    const index = Math.min(i, Math.max(0, last));

    useEffect(() => {
        if (!playing) return;
        const id = setInterval(() => setI((prev) => Math.min(prev + 1, last)), 700 / speed);
        return () => clearInterval(id);
    }, [playing, speed, last]);
    useEffect(() => {
        if (playing && index >= last) setPlaying(false);
    }, [playing, index, last]);

    const step = useCallback((delta: number) => setI((prev) => Math.max(0, Math.min(prev + delta, last))), [last]);
    const toggle = () => { if (!playing && index >= last) setI(0); setPlaying(!playing); };
    const reset = () => { setI(0); setPlaying(false); };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            if (target && target.closest && target.closest(".monaco-editor, textarea, select, input, .panzoom")) return;
            if (e.key === "ArrowRight") { step(1); e.preventDefault(); }
            else if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); }
            else if (e.key === "Home") { setI(0); e.preventDefault(); }
            else if (e.key === "End") { setI(last); e.preventDefault(); }
            else if (e.key === " ") { setPlaying((p) => !p); e.preventDefault(); }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [step, last]);

    return { index, setI, playing, setPlaying, speed, setSpeed, step, toggle, reset };
}

export interface Tick { index: number; className: string }

interface TimelineProps {
    count: number;
    index: number;
    playing: boolean;
    speed: number;
    onStep: (delta: number) => void;
    onToggle: () => void;
    onSeek: (index: number) => void;
    onSpeed: (speed: number) => void;
    ticks?: Tick[];
}

export function Timeline({ count, index, playing, speed, onStep, onToggle, onSeek, onSpeed, ticks }: TimelineProps) {
    const none = count === 0;
    return <footer className="pgTimeline">
        <button className="btn" disabled={none} onClick={() => onStep(-1)} aria-label="Previous step">←</button>
        <button className="btn primary" disabled={none} onClick={onToggle} aria-label={playing ? "Pause" : "Play"}>{playing ? "Pause" : "Play"}</button>
        <button className="btn" disabled={none} onClick={() => onStep(1)} aria-label="Next step">→</button>
        <div className="timeline">
            <div className="ticks" aria-hidden="true">
                {count > 1 && (ticks || []).map((t) => <span key={t.index} className={"tick " + t.className} style={{ left: (t.index / (count - 1) * 100) + "%" }} />)}
            </div>
            <input type="range" min={0} max={Math.max(0, count - 1)} value={index} disabled={none} aria-label="Step" onChange={(e) => onSeek(parseInt(e.target.value, 10))} />
        </div>
        <span className="counter">{count > 0 ? (index + 1) + " / " + count : "-"}</span>
        <label className="kbd">Speed <select aria-label="Playback speed" value={speed} onChange={(e) => onSpeed(parseFloat(e.target.value))}>
            <option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option>
        </select></label>
        <span className="kbd">← → step · Space play · Home/End</span>
    </footer>;
}
