import type { EditorDidMount } from "react-monaco-editor";

export type Monaco = Parameters<EditorDidMount>[1];
export type Editor = Parameters<EditorDidMount>[0];
