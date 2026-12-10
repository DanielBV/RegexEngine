import { zoomAround, IDENTITY, MIN_ZOOM, MAX_ZOOM, View } from "../src/page/PanZoom";

// Where a point of the content (in content coordinates) ends up on screen.
const onScreen = (v: View, px: number, py: number) => ({ x: v.x + px * v.k, y: v.y + py * v.k });

describe("zoomAround", () => {
    it("keeps the point under the cursor fixed", () => {
        const start: View = { x: 30, y: -12, k: 1.5 };
        const cx = 200, cy = 120;
        // content point currently under the cursor
        const px = (cx - start.x) / start.k, py = (cy - start.y) / start.k;
        for (const factor of [1.25, 0.8, 3, 0.5]) {
            const next = zoomAround(start, cx, cy, factor);
            const at = onScreen(next, px, py);
            expect(at.x).toBeCloseTo(cx, 6);
            expect(at.y).toBeCloseTo(cy, 6);
        }
    });

    it("scales by the factor", () => {
        expect(zoomAround(IDENTITY, 0, 0, 2).k).toBe(2);
    });

    it("clamps the zoom level", () => {
        expect(zoomAround(IDENTITY, 0, 0, 1000).k).toBe(MAX_ZOOM);
        expect(zoomAround(IDENTITY, 0, 0, 0.0001).k).toBe(MIN_ZOOM);
    });

    it("does not drift when clamped", () => {
        const atMax: View = { x: 10, y: 10, k: MAX_ZOOM };
        expect(zoomAround(atMax, 50, 50, 2)).toEqual(atMax);
    });
});
