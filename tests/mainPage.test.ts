/** @jest-environment jsdom */
import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import MainPage from "../src/page/MainPage";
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
    act(() => { ReactDOM.render(React.createElement(MainPage), container); });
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

describe("MainPage", () => {
    it("shows the version slot, the navigation and the default example", () => {
        expect(q(".pgBrand").textContent).toContain("Regex Engine");
        expect(q('nav a[aria-current="page"]').textContent).toBe("Main tool");
        expect(text()).toContain("3 matches");
        expect(q('[data-testid="viz"]').getAttribute("data-dot")).toContain("digraph nfa");
    });

    it("lists the matches and shows the groups of the selected one", () => {
        const chips = container.querySelectorAll(".chipButton");
        expect(Array.from(chips).map((c) => c.textContent)).toEqual(['"abac" 0–4', '"bbc" 5–8', '"aac" 11–14']);
        click(chips[1] as HTMLElement);
        expect(text()).toContain('"bbc"');
        expect(container.querySelector("table.groups")!.textContent).toContain("Group");
    });

    it("reports an invalid regex without drawing a diagram", () => {
        type(byLabel("Regular expression"), "(a");
        expect(text()).toContain("invalid");
        expect(q('[data-testid="viz"]')).toBeNull();
    });

    it("recomputes the matches when the text changes", () => {
        type(q('[data-testid="editor"]'), "abc ab");
        expect(text()).toContain("1 match");
    });

    it("keeps the regex and the text in the URL", () => {
        type(byLabel("Regular expression"), "ab");
        expect(JSON.parse(decodeURIComponent(window.location.hash.substring(1)))).toEqual({ r: "ab", t: "abac bbc c aac" });
    });

    it("downloads the diagram", () => {
        click(Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Download PNG") as HTMLElement);
        expect(downloadDiagramPng).toHaveBeenCalledWith(expect.stringContaining("digraph nfa"), "regex-nfa.png");
    });
});
