import React, { useCallback, useEffect, useRef, useState } from "react";

export interface View { x: number; y: number; k: number }
export const IDENTITY: View = { x: 0, y: 0, k: 1 };
export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 10;

/**
 * Zooms by `factor` keeping the point (cx, cy), in container coordinates,
 * fixed on screen. The content is drawn as translate(x, y) scale(k) with its
 * origin at the container's top-left corner.
 */
export function zoomAround(view: View, cx: number, cy: number, factor: number): View {
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * factor));
    const ratio = k / view.k;
    return { k, x: cx - (cx - view.x) * ratio, y: cy - (cy - view.y) * ratio };
}

interface PanZoomProps {
    children: React.ReactNode;
    // The view goes back to the fitted position whenever this value changes.
    resetKey?: unknown;
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Pan and zoom for any content: wheel zooms around the cursor, drag pans,
 * two fingers pinch, double click resets, and the buttons and the +, -, 0 and
 * arrow keys do the same from the keyboard. The content is laid out as usual (already fitted to
 * the container) and the transform is applied on top of that.
 */
export function PanZoom({ children, resetKey }: PanZoomProps) {
    const box = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<View>(IDENTITY);
    const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
    const [dragging, setDragging] = useState(false);
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const pinchDistance = useRef<number | null>(null);
    const viewRef = useRef(view);
    viewRef.current = view;

    useEffect(() => setView(IDENTITY), [resetKey]);

    const zoomCentered = useCallback((factor: number) => {
        const el = box.current;
        if (!el) return;
        setView((v) => zoomAround(v, el.clientWidth / 2, el.clientHeight / 2, factor));
    }, []);

    useEffect(() => {
        const el = box.current;
        if (!el) return;
        // Not a React onWheel: React attaches wheel listeners as passive, and we need preventDefault to stop the page scrolling.
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const rect = el.getBoundingClientRect();
            const unit = e.deltaMode === 1 ? 0.05 : 0.0015;
            setView((v) => zoomAround(v, e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * unit)));
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, []);

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if ((e.target as HTMLElement).closest(".pzControls") || (e.pointerType === "mouse" && e.button !== 0)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 1) {
            drag.current = { px: e.clientX, py: e.clientY, x: viewRef.current.x, y: viewRef.current.y };
            setDragging(true);
        } else if (pointers.current.size === 2) {
            const [a, b] = Array.from(pointers.current.values());
            drag.current = null;
            pinchDistance.current = distance(a, b);
        }
    };
    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2 && pinchDistance.current) {
            const [a, b] = Array.from(pointers.current.values());
            const now = distance(a, b);
            const rect = e.currentTarget.getBoundingClientRect();
            const factor = now / pinchDistance.current;
            pinchDistance.current = now;
            setView((v) => zoomAround(v, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, factor));
            return;
        }
        const d = drag.current;
        if (!d) return;
        setView((v) => ({ ...v, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
    };
    const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
        pointers.current.delete(e.pointerId);
        pinchDistance.current = null;
        const rest = Array.from(pointers.current.values());
        if (rest.length === 1) {
            // One finger is still down after a pinch: keep dragging from where the view is now.
            drag.current = { px: rest[0].x, py: rest[0].y, x: viewRef.current.x, y: viewRef.current.y };
        } else {
            drag.current = null;
            setDragging(false);
        }
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        const pan = (dx: number, dy: number) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        if (e.key === "+" || e.key === "=") zoomCentered(1.25);
        else if (e.key === "-") zoomCentered(1 / 1.25);
        else if (e.key === "0") setView(IDENTITY);
        else if (e.key === "ArrowLeft") pan(40, 0);
        else if (e.key === "ArrowRight") pan(-40, 0);
        else if (e.key === "ArrowUp") pan(0, 40);
        else if (e.key === "ArrowDown") pan(0, -40);
        else return;
        e.preventDefault();
    };

    const changed = view.k !== 1 || view.x !== 0 || view.y !== 0;

    return <div
        ref={box}
        className={"panzoom" + (dragging ? " dragging" : "")}
        tabIndex={0}
        role="group"
        aria-label="Diagram. Scroll to zoom, drag to pan, plus and minus keys zoom, arrow keys pan, 0 resets."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setView(IDENTITY)}
        onKeyDown={onKeyDown}
    >
        <div className="panzoomInner" style={{ transform: "translate(" + view.x + "px, " + view.y + "px) scale(" + view.k + ")" }}>
            {children}
        </div>
        <div className="pzControls">
            <button className="btn small" onClick={() => zoomCentered(1 / 1.25)} aria-label="Zoom out">−</button>
            <span className="pzLevel" aria-hidden="true">{Math.round(view.k * 100)}%</span>
            <button className="btn small" onClick={() => zoomCentered(1.25)} aria-label="Zoom in">+</button>
            <button className="btn small" disabled={!changed} onClick={() => setView(IDENTITY)} aria-label="Fit diagram to the pane">Fit</button>
        </div>
        <div className="pzHint" aria-hidden="true">Scroll to zoom · drag to pan · double-click to fit</div>
    </div>;
}
