# Working on HumanReadable

Instructions for AI coding agents (Codex, Claude Code, Gemini, Copilot) and people working on this repository.

- **Layout:** `packages/core` is the rule engine (no VS Code dependency), `packages/cli` the command line
  and the LSP/MCP servers, `packages/vscode` the extension. `examples/` holds files with known issues.
- **Code style:** everything in English (names, comments, file names). Comments explain why, not what.
- **Before committing:** `npm run build`, `npm test`, then `node packages/cli/dist/index.js scan packages`
  must report 0 issues: HumanReadable is checked with its own rules.
- **Adding a rule:** one file in `packages/core/src/rules/`, registered in `analyze.ts`, exported in
  `index.ts`, with tests in `packages/core/test/` for every supported language, and a line in the README.
- **Adding a language:** one entry in `packages/core/src/languages.ts` (node types for each rule) and tests.
- **Commits:** no attribution lines (no Co-Authored-By, no "Generated with").
