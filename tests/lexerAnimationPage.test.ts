/** @jest-environment jsdom */
import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import LexerAnimationPage from "../src/page/LexerAnimationPage";
import { downloadDiagramPng } from "../src/page/visualization/downloadDiagram";

// Monaco and Graphviz can't run in jsdom: replace them with minimal stand-ins that expose what the page gives them.
jest.mock("react-monaco-editor", () => ({
    __esModule: true,
    default: (props: any) => require("react").createElement("textarea", {
        "data-testid": "grammar",
        value: props.value,
        onChange: (e: any) => props.onChange(e.target.value),
    }),
}));
jest.mock("../src/page/visualization/vizwrapper", () => ({
    VizWrapper: (props: any) => require("react").createElement("div", { "data-testid": "viz", "data-dot": props.dot },
        require("react").createElement("button", { "data-testid": "vizfail", onClick: () => props.onError("syntax error in line 70") })),
}));
jest.mock("../src/page/visualization/downloadDiagram", () => ({ downloadDiagramPng: jest.fn(() => Promise.resolve()) }));

let container: HTMLDivElement;

beforeEach(() => {
    jest.useFakeTimers();
    window.history.replaceState(null, "", "#");
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => { ReactDOM.render(React.createElement(LexerAnimationPage), container); });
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

describe("LexerAnimationPage", () => {
    it("shows the default grammar compiled, with its rules and the first step", () => {
        expect(text()).toContain("7 rules");
        expect(text()).toContain("WS (skip)");
        expect(counter()).toMatch(/^1 \/ \d+$/);
        expect(q('[data-testid="viz"]').getAttribute("data-dot")).toContain("digraph");
    });

    it("steps through the trace and explains each step", () => {
        click(byLabel("Next step"));
        expect(counter()).toMatch(/^2 \/ \d+$/);
        expect(text()).toContain("Read 'c'");
        click(byLabel("Previous step"));
        expect(counter()).toMatch(/^1 \/ \d+$/);
    });

    it("jumps with the slider and names the winning rule when a token is accepted", () => {
        // 'const' is 5 characters: the start frame plus 5 reads, so frame index 5 accepts the token
        const slider = byLabel("Step") as HTMLInputElement;
        act(() => { Simulate.change(slider, { target: { value: "5" } } as any); });
        expect(counter()).toMatch(/^6 \/ \d+$/);
        expect(text()).toContain("CONST");
        expect(text()).toContain("wins with 5 characters");
        expect(text()).toContain("ahead of IDENT");
    });

    it("reports a grammar mistake with its position and stops the trace", () => {
        type(byLabel("Grammar editor. Press Control+M to toggle whether the Tab key moves focus out of the editor.").querySelector("textarea") as HTMLElement, "A 'a' ;");
        expect(text()).toContain("1 problem");
        expect(text()).toContain("Line 1, column 3: expected ':'");
        expect(counter()).toBe("-");
        expect((byLabel("Next step") as HTMLButtonElement).disabled).toBe(true);
    });

    it("shows the error when no rule matches the input", () => {
        type(byLabel("Text to tokenize"), "12 @");
        const slider = byLabel("Step") as HTMLInputElement;
        act(() => { Simulate.change(slider, { target: { value: slider.max } } as any); });
        expect(text()).toContain("Unable to tokenize input at line 1, column 4");
    });

    it("loads an example", () => {
        act(() => { Simulate.change(byLabel("Load an example"), { target: { value: "1" } } as any); });
        settle();
        expect((q('[data-testid="grammar"]') as HTMLTextAreaElement).value).toContain("LET");
        expect((byLabel("Text to tokenize") as HTMLTextAreaElement).value).toBe("const constant let letter");
    });

    it("keeps the grammar and the input in the URL so the link can be shared", () => {
        type(byLabel("Text to tokenize"), "abc");
        const shared = JSON.parse(decodeURIComponent(window.location.hash.substring(1)));
        expect(shared.t).toBe("abc");
        expect(shared.g).toContain("CONST");
    });

    it("downloads the diagram as a PNG", () => {
        click(Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Download PNG") as HTMLElement);
        expect(downloadDiagramPng).toHaveBeenCalledTimes(1);
        expect((downloadDiagramPng as jest.Mock).mock.calls[0][0]).toContain("digraph");
        expect((downloadDiagramPng as jest.Mock).mock.calls[0][1]).toBe("lexer-nfa.png");
    });

    it("toggles full screen and leaves it with Escape", () => {
        const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Full screen") as HTMLElement;
        click(button);
        expect(q(".paneDiagram").className).toContain("isFull");
        expect(button.getAttribute("aria-pressed")).toBe("true");
        act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
        expect(q(".paneDiagram").className).not.toContain("isFull");
    });

    it("shows the Graphviz error instead of leaving the diagram blank", () => {
        click(q('[data-testid="vizfail"]'));
        expect(q('[role="alert"]').textContent).toContain("The diagram could not be drawn: syntax error in line 70");
    });

    it("steps with the keyboard when focus is not in an editor", () => {
        act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
        expect(counter()).toMatch(/^2 \/ \d+$/);
    });
});
