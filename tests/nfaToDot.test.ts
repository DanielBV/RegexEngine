import { nfaToDot } from "../src/page/visualization/nfaToDot";
import { ConversionBuilder } from "../src/engine/conversions";
import { EngineNFA } from "../src/engine/nfa";
import parseRegex from "../src/grammar/parser";

describe("nfaToDot", () => {
    it("escapes double quotes and backslashes in transition labels", () => {
        const dot = nfaToDot(new ConversionBuilder(() => new EngineNFA()).regexToNFA(parseRegex('"\\\\')));
        expect(dot).toContain('label = "\\""');
        expect(dot).toContain('label = "\\\\"');
        for (const line of dot.split("\n").filter((l) => l.includes("label = "))) {
            expect(line).toMatch(/label = "(?:[^"\\]|\\.)*"\]/);
        }
    });
});
