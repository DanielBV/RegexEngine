import { useEffect, useState } from "react";

// The value follows `value` once it has stopped changing for `ms` milliseconds.
export function useDebounced<T>(value: T, ms: number): T {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const id = setTimeout(() => setDebounced(value), ms);
        return () => clearTimeout(id);
    }, [value, ms]);
    return debounced;
}

// Pages keep their inputs in the URL hash so a link reproduces what is on screen: {r: regex, t: text}.
export function readRegexHash(): { regex: string; text: string } | null {
    try {
        if (!window.location.hash) return null;
        const parsed = JSON.parse(decodeURIComponent(window.location.hash.substring(1)));
        return typeof parsed.r === "string" && typeof parsed.t === "string" ? { regex: parsed.r, text: parsed.t } : null;
    } catch (e) {
        return null;
    }
}

export function writeRegexHash(regex: string, text: string): void {
    window.history.replaceState(null, "", "#" + encodeURIComponent(JSON.stringify({ r: regex, t: text })));
}

export function useCopyLink(): [boolean, () => void] {
    const [copied, setCopied] = useState(false);
    const copy = () => {
        const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(window.location.href).then(done, done);
        else done();
    };
    return [copied, copy];
}

// Same palette as the lexer rules: eight colors that stay apart for the common kinds of color blindness.
export const PALETTE_SIZE = 8;
