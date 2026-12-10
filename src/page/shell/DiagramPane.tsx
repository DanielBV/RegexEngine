import React, { useEffect, useState } from "react";
import { PanZoom } from "../PanZoom";
import { VizWrapper } from "../visualization/vizwrapper";
import { downloadDiagramPng } from "../visualization/downloadDiagram";

interface DiagramPaneProps {
    title: string;
    // Shown at the right of the title, e.g. "state 3 of 12".
    status?: string;
    // The graph to draw, or null when there is nothing to show yet.
    dot: string | null;
    // What the PNG contains. Usually the same graph without the current step highlighted.
    downloadDot: string | null;
    filename: string;
    // The view goes back to the fitted position when this changes.
    resetKey: unknown;
    emptyText: string;
    // Shown above the diagram in full screen, where the rest of the page is hidden.
    fullScreenNote?: React.ReactNode;
}

// The automaton pane: pan and zoom, PNG download, full screen, and Graphviz errors.
export function DiagramPane({ title, status, dot, downloadDot, filename, resetKey, emptyText, fullScreenNote }: DiagramPaneProps) {
    const [full, setFull] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => { if (dot === null) setError(null); }, [dot]);
    useEffect(() => {
        if (!full) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [full]);

    const download = () => {
        if (downloadDot) downloadDiagramPng(downloadDot, filename).catch((e) => console.error(e));
    };

    return <section className={"pane paneDiagram" + (full ? " isFull" : "")} aria-label={title}>
        <h2>{title}
            <span className="paneTools">
                <span className="status">{status || ""}</span>
                <button className="btn small" disabled={dot === null} onClick={download}>Download PNG</button>
                <button className="btn small" aria-pressed={full} onClick={() => setFull(!full)}>{full ? "Exit full screen" : "Full screen"}</button>
            </span>
        </h2>
        {full && fullScreenNote ? <p className="fullExplain" aria-live="polite">{fullScreenNote}</p> : null}
        {dot !== null
            ? <div className="diagram">
                <PanZoom resetKey={resetKey}><VizWrapper dot={dot} onError={setError} /></PanZoom>
                {error ? <div className="diagramError" role="alert">The diagram could not be drawn: {error}</div> : null}
            </div>
            : <div className="diagram"><div className="empty">{emptyText}</div></div>}
    </section>;
}
