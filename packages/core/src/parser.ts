import * as path from "node:path";
import Parser from "web-tree-sitter";
import type { CodeNode, LanguageId, LanguageSpec } from "./types";

let initialization: Promise<void> | undefined;
const loadedLanguages = new Map<LanguageId, Promise<Parser.Language>>();
// Set by the packaged VS Code extension, which ships its own copy of the WebAssembly files.
let bundledWasmDirectory: string | undefined;

/**
 * Loads the Tree-sitter runtime and grammars from `directory` instead of node_modules: used by the
 * packaged extension, which ships `tree-sitter.wasm` and `grammars/*.wasm` next to its code.
 */
export function useBundledWasm(directory: string): void {
  bundledWasmDirectory = directory;
}

// The Tree-sitter runtime is a WebAssembly module: it must be loaded once before any parsing.
function initializeTreeSitter(): Promise<void> {
  const directory = bundledWasmDirectory;
  initialization ??= directory ? Parser.init({ locateFile: (file: string) => path.join(directory, file) }) : Parser.init();
  return initialization;
}

function loadLanguage(spec: LanguageSpec): Promise<Parser.Language> {
  let language = loadedLanguages.get(spec.id);
  if (!language) {
    const wasmPath = bundledWasmDirectory
      ? path.join(bundledWasmDirectory, "grammars", spec.wasmFile)
      : require.resolve(`tree-sitter-wasms/out/${spec.wasmFile}`);
    language = initializeTreeSitter().then(() => Parser.Language.load(wasmPath));
    loadedLanguages.set(spec.id, language);
  }
  return language;
}

/**
 * Parses source code and gives its syntax tree to `use`.
 * The tree lives in WebAssembly memory, so it is freed as soon as `use` returns.
 */
export async function withSyntaxTree<T>(
  source: string,
  spec: LanguageSpec,
  use: (root: CodeNode) => T,
): Promise<T> {
  const language = await loadLanguage(spec);
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse(source);
  try {
    // Tree-sitter nodes have the CodeNode shape; the cast only bridges the library's own type names.
    return use(tree.rootNode as unknown as CodeNode);
  } finally {
    tree.delete();
    parser.delete();
  }
}

/** True when the code cannot be parsed cleanly: used to make sure a fix never breaks a file. */
export async function hasSyntaxError(source: string, spec: LanguageSpec): Promise<boolean> {
  const language = await loadLanguage(spec);
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse(source);
  try {
    return tree.rootNode.hasError;
  } finally {
    tree.delete();
    parser.delete();
  }
}
