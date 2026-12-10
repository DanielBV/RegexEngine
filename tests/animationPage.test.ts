/** @jest-environment jsdom */
import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import AnimationPage from "../src/page/AnimationPage";
import { downloadDiagramPng } from "../src/page/visualization/downloadDiagram";

jest.mock("react-monaco-editor", () => ({
    __esModule: true,
    default: (props: any) => require("react").createElement("textarea", {
        "data-testid": "editor",
        value: props.value,
        onChange: (e: any) => props.onChange(e.target.value),
    }),
}));
jest.mock("../src/page/visualization/vizwrapper", () => ({
    VizWrapper: (props: any) => require("react").createElement("div", { "data-testid": "viz", "data-dot": props.dot }),
}));
jest.mock("../src/page/visualization/downloadDiagram", () => ({ downloadDiagramPng: jest.fn(() => Promise.resolve()) }));

let container: HTMLDivElement;

beforeEach(() => {
    jest.useFakeTimers();
    window.history.replaceState(null, "", "#");
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => { ReactDOM.render(React.createElement(AnimationPage), container); });
});

afterEach(() => {
    act(() => { ReactDOM.unmountComponentAtNode(container); });
    container.remove();
    jest.useRealTimers();
    (downloadDiagramPng as jest.Mock).mockClear();
});

const q = (selector: string) => container.querySelector(selector) as HTMLElement;
const byLabel = (label: string) => container.querySelector('[aria-label="' + label + '"]') as HTMLElement;
const settle = () => act(() => { jest.advanceTimersByTime(300); });
const type = (el: HTMLElement, value: string) => { act(() => { Simulate.change(el, { target: { value } } as any); }); settle(); };
const click = (el: HTMLElement) => act(() => { Simulate.click(el); });
const text = () => container.textContent || "";
const counter = () => (q(".counter").textContent || "").trim();
const dot = () => q('[data-testid="viz"]').getAttribute("data-dot") || "";

describe("AnimationPage", () => {
    it("starts on the first step of the default example", () => {
        expect(q('nav a[aria-current="page"]').textContent).toBe("Animation");
        expect(counter()).toMatch(/^1 \/ \d+$/);
        expect(text()).toContain("Advancing");
        expect(dot()).toContain("digraph nfa");
    });

    it("steps forward and back with the buttons", () => {
        click(byLabel("Next step"));
        expect(counter()).toMatch(/^2 \//);
        click(byLabel("Previous step"));
        expect(counter()).toMatch(/^1 \//);
    });

    it("ends on a match for matching text and on a failure otherwise", () => {
        click(q(".timeline input[type=range]") as HTMLElement);
        act(() => { Simulate.change(q(".timeline input[type=range]"), { target: { value: String(1e6) } } as any); });
        expect(text()).toContain("Match found");
        type(q('textarea.input'), "zzz");
        click(byLabel("Next step"));
        act(() => { Simulate.change(q(".timeline input[type=range]"), { target: { value: String(1e6) } } as any); });
        expect(text()).toContain("No match");
    });

    it("plays automatically and stops at the last step", () => {
        click(byLabel("Play"));
        act(() => { jest.advanceTimersByTime(700 * 100); });
        const [now, total] = counter().split(" / ").map(Number);
        expect(now).toBe(total);
        expect(byLabel("Play")).not.toBeNull();
    });

    it("reports an invalid regex", () => {
        type(byLabel("Regular expression"), "(a");
        expect(text()).toContain("invalid");
        expect(q('[data-testid="viz"]')).toBeNull();
    });

    it("steps with the keyboard when focus is not in an input", () => {
        act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })); });
        expect(counter()).toMatch(/^2 \//);
    });
});
