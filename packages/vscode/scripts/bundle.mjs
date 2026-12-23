// Builds the extension into three files (dist/extension.js, dist/projectWorker.js for the worker thread that
// analyzes whole projects, and dist/agentCheck.js that AI agents run after each change) and copies the WebAssembly files it needs
// into dist/wasm, so the .vsix works without node_modules. Run after `npm run build` at the root.
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const extensionFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wasmFolder = path.join(extensionFolder, "dist", "wasm");

await build({
  entryPoints: [path.join(extensionFolder, "src", "extension.ts"), path.join(extensionFolder, "src", "projectWorker.ts"), path.join(extensionFolder, "src", "agentCheck.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  external: ["vscode"],
  outdir: path.join(extensionFolder, "dist"),
  sourcemap: true,
  logLevel: "info",
});

mkdirSync(path.join(wasmFolder, "grammars"), { recursive: true });
copyFileSync(path.join(path.dirname(require.resolve("web-tree-sitter")), "tree-sitter.wasm"), path.join(wasmFolder, "tree-sitter.wasm"));
const { LANGUAGES } = require("@humanreadable/core");
for (const wasmFile of new Set(LANGUAGES.map((language) => language.wasmFile))) {
  copyFileSync(require.resolve(`tree-sitter-wasms/out/${wasmFile}`), path.join(wasmFolder, "grammars", wasmFile));
}
// The Marketplace page shows the extension folder's README, CHANGELOG and LICENSE: use the project's.
for (const document of ["README.md", "CHANGELOG.md", "LICENSE"]) {
  copyFileSync(path.join(extensionFolder, "..", "..", document), path.join(extensionFolder, document));
}
console.log(`Copied the runtime and ${new Set(LANGUAGES.map((language) => language.wasmFile)).size} grammars to dist/wasm.`);
