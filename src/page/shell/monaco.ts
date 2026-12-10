// Monaco setup shared by the pages whose editor holds plain text.
export const TEXT_EDITOR_OPTIONS: Record<string, any> = {
    lineNumbers: "on",
    glyphMargin: false,
    minimap: { enabled: false },
    fontSize: 13,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    scrollBeyondLastLine: false,
    renderLineHighlight: "none",
    folding: false,
    wordWrap: "on",
    renderWhitespace: "selection",
    overviewRulerLanes: 0,
    automaticLayout: true,
    padding: { top: 8, bottom: 8 },
    lineDecorationsWidth: 6,
};

export function defineTextTheme(monaco: any) {
    monaco.editor.defineTheme("textTheme", {
        base: "vs",
        inherit: true,
        rules: [],
        colors: {
            "editor.background": "#FFFFFF",
            "editorLineNumber.foreground": "#B5B2A8",
            "editor.lineHighlightBackground": "#00000000",
        },
    });
}
