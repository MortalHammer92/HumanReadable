import * as path from "node:path";
import type { LanguageSpec } from "./types";

// "function" is the name older JavaScript grammars use for function expressions;
// newer grammars call it "function_expression". Listing both keeps us compatible.
const JAVASCRIPT_FUNCTION_TYPES = [
  "function_declaration",
  "function",
  "function_expression",
  "generator_function_declaration",
  "generator_function",
  "arrow_function",
  "method_definition",
];

export const LANGUAGES: readonly LanguageSpec[] = [
  {
    id: "python",
    displayName: "Python",
    extensions: [".py"],
    wasmFile: "tree-sitter-python.wasm",
    functionTypes: ["function_definition"],
  },
  {
    id: "javascript",
    displayName: "JavaScript",
    extensions: [".js", ".mjs", ".cjs", ".jsx"],
    wasmFile: "tree-sitter-javascript.wasm",
    functionTypes: JAVASCRIPT_FUNCTION_TYPES,
  },
  {
    id: "typescript",
    displayName: "TypeScript",
    extensions: [".ts", ".mts", ".cts"],
    wasmFile: "tree-sitter-typescript.wasm",
    functionTypes: JAVASCRIPT_FUNCTION_TYPES,
  },
  {
    id: "tsx",
    displayName: "TypeScript (TSX)",
    extensions: [".tsx"],
    wasmFile: "tree-sitter-tsx.wasm",
    functionTypes: JAVASCRIPT_FUNCTION_TYPES,
  },
];

/** Finds the language of a file from its extension, or returns undefined if it is not supported. */
export function languageFromFileName(fileName: string): LanguageSpec | undefined {
  const extension = path.extname(fileName).toLowerCase();
  // Type declaration files (.d.ts) only describe types: there is nothing to read as logic.
  if (fileName.toLowerCase().endsWith(".d.ts")) {
    return undefined;
  }
  return LANGUAGES.find((language) => language.extensions.includes(extension));
}
