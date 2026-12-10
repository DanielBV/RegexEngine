import React from "react";

export type PageId = "main" | "animation" | "lexer";

const PAGES: Array<{ id: PageId; label: string; href: string }> = [
    { id: "main", label: "Main tool", href: "./" },
    { id: "animation", label: "Animation", href: "./animation.html" },
    { id: "lexer", label: "Lexer", href: "./lexerAnimation.html" },
];

interface AppBarProps {
    current: PageId;
    // Page specific controls, shown on the right.
    children?: React.ReactNode;
}

// Top bar shared by every page: name and version, navigation, and the page's own tools.
export function AppBar({ current, children }: AppBarProps) {
    return <header className="pgBar">
        <div className="pgBrand"><strong>Regex Engine</strong><span className="pgVersion">{process.env.VERSION}</span></div>
        <nav aria-label="Pages">
            {PAGES.map((p) => <a key={p.id} href={p.href} aria-current={p.id === current ? "page" : undefined}>{p.label}</a>)}
            <a href="https://github.com/DanielBV/RegexEngine">GitHub</a>
        </nav>
        <div className="pgTools">{children}</div>
    </header>;
}
