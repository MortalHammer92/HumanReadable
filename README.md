<p align="center"><img src="assets/logo.png" alt="HumanReadable logo" width="128"></p>

# HumanReadable

> Checks that code — especially AI-generated code — stays readable and consistent for humans.

HumanReadable is a VS Code extension and a command-line tool. It uses simple, predictable
rules (no AI inside): every warning explains itself and gives the same result every time.

It is **not** a tool to hide that code was written by an AI. Its goal is code that a person
can read, understand and maintain.

**Status:** v0.6 — readability and consistency rules, safe automatic fixes (also on save), structural refactorings with preview, project cleanup, language server and MCP server for AI agents, for Python, JavaScript, TypeScript and Ruby.

## What it checks today

| Rule | What it flags |
|---|---|
| `HR001 long-function` | Functions longer than 40 lines (configurable) |
| `HR002 deep-nesting` | Code nested more than 3 levels deep inside a function, e.g. an `if` in a `for` in an `if` in a `for` (configurable) |
| `HR003 vague-name` | Names that do not say what they hold or do: catch-all words (`data`, `result`, `tmp`), numbered names (`result2`), names of one or two letters (`df`), function names made only of generic words (`processData`). Well-known short names (`i`, `x`, `e`, `id`…) are accepted, and extra names can be allowed |
| `HR004 magic-number` | Numbers written straight into the logic (`subtotal * 0.2`, `if retries > 3`). Numbers named where they appear (`VAT_RATE = 0.2`, `{ timeout: 5000 }`, `round(x, digits=2)`) and everyday numbers (-1, 0, 1, 2, 10, 100) are accepted |
| `HR005 redundant-comment` | Comments that only repeat the code (`# increment i` above `i += 1`). Comments that explain why, doc comments, block comments and tool instructions (`# noqa`, `// eslint-disable`) are left alone |
| `HR101 naming-style` | Names written in a style the language or the project does not use (`userName` in Python, `get_userName`). Constants in UPPER_CASE, classes in PascalCase and React components are accepted |
| `HR102 mixed-language` | Names in French in code written in English, or the other way round, and names mixing both (`get_prix`) |
| `HR103 duplicate-code` | Functions that have the same code as another function of the project, where only names and values differ (copies made by renaming) |
| `HR104 duplicate-markup` | Blocks of four or more lines repeated across ERB views: a partial should hold them once |

Languages: Python, JavaScript, TypeScript, Ruby and ERB views (Java, C#, PHP and Go are planned).

## Commands

```bash
humanreadable scan [path]     # every issue, one per line (exit code 1 if there are any)
humanreadable report [path]   # readability score out of 100 and the files to look at first
humanreadable fix [path]      # apply every safe fix, then review with `git diff` (--dry-run to preview)
humanreadable init [path]     # learn the project's naming style and language into .humanreadable.json
```

### Safe fixes

Like RuboCop's `-a`, `fix` only applies changes that keep the program's behavior exactly, and checks
that every file still parses afterwards:

- remove a comment that repeats the code (HR005);
- rename a local variable to the expected style everywhere in its function (HR101);
- flatten deep code (HR002): merge two nested `if` with nothing between them
  (`if a:` + `if b:` → `if a and b:`), or skip early in a loop (`if not ready: continue`).

A fix that would remove a comment or change the meaning (an `if` with an `else`) is never applied.
In VS Code, the light bulb offers each fix, and **HumanReadable: Fix All Safe Issues in File** applies
them all. To fix on save, turn on the `humanreadable.fixOnSave` setting.

### Structural refactorings (with preview)

These changes need a name only a person can choose, so VS Code asks for it and shows every change in
its refactoring preview before applying anything:

- **Put a number in a named constant** (light bulb on an HR004 issue): declares `VAT_RATE = 0.2` after
  the imports and uses it everywhere the same number appears in the file.
- **Extract Repeated HTML into a Partial** (HR104): creates `_product_card.html.erb` and replaces every
  copy with `<%= render "products/product_card", product: product %>`, passing the local variables the
  block uses.
- **Harmonize Names in File** (HR101): renames every name written in the wrong style through the
  language's own rename support, so uses in other files follow.

Splitting a long function is left to people or AI agents (see below): HumanReadable points at it and
checks the result.

### Cleaning a whole project

`humanreadable clean` lists what the project no longer uses, each item marked with how sure it is:

- **safe** — a file no other file imports, or a function whose name appears nowhere else
  (removed by `clean --apply`);
- **probable** — unused as far as the code shows, but its name appears in a setting or a script, or it
  is public and may be called from outside (shown, never removed);
- **check** — files a framework may load by convention (Rails, scripts), functions registered by a
  decorator, copied code, and data files (CSV, JSON, Excel…) that no file mentions. Data is never deleted.

`clean --apply` removes the safe items in **one git commit** (undo with `git revert`), and refuses to
start when the repository has uncommitted changes or when a file would no longer parse.
In VS Code: **HumanReadable: Clean Project**.

### In other editors and in AI agents

- `humanreadable lsp` is a Language Server Protocol server: Neovim, Helix, Zed, Sublime Text… get the
  same underlines and fixes as VS Code.
- `humanreadable mcp` is an MCP server for Claude Code, Codex, Gemini CLI and Copilot: the agent checks
  and fixes its own code. Setup for each agent: [docs/ai-agents.md](docs/ai-agents.md).
- `humanreadable scan . --format agent` gives each issue as a task an agent can follow.
- In VS Code, the setting `humanreadable.fixOnSave` applies the safe fixes on every save.

### In GitHub pull requests

`humanreadable scan . --format sarif` writes a report that GitHub code scanning displays on the
changed lines of pull requests. A ready-to-use workflow is in [docs/github-workflow.yml](docs/github-workflow.yml).

Add `--format json` to get the results as JSON. In VS Code, the status bar shows the score of the
open file, and **HumanReadable: Show Project Report** opens the report of the whole workspace.

## Project settings

Put a `.humanreadable.json` file at the root of a project to share settings with everyone working on it.
VS Code suggests the available settings while you type.

```json
{
  "maxFunctionLines": 50,
  "rules": { "HR004": "off" },
  "allowedNames": ["df"],
  "ignore": ["legacy/", "*.min.js"],
  "style": { "naming": { "javascript": "camelCase" }, "naturalLanguage": "english" }
}
```

Options typed on the command line win over this file; this file wins over personal VS Code settings.

## Project layout

```
packages/
  core/     rule engine (Tree-sitter based, no VS Code dependency)
  cli/      command-line tool: humanreadable scan <path>
  vscode/   VS Code extension: underlines issues in the editor
examples/   sample files with known issues
```

## Development

Requirements: Node.js 20 or newer.

```bash
npm install
npm run build
npm test
npm run scan:examples
```

To try the extension, open this folder in VS Code and press **F5**: a new window opens
with the `examples` folder, and the issues are underlined.

## License

MIT
