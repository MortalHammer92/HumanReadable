<p align="center"><img src="assets/logo.png" alt="HumanReadable logo" width="128"></p>

# HumanReadable

> Checks that code — especially AI-generated code — stays readable and consistent for humans, and fixes what can be fixed safely.

[Français](README.fr.md)

![An AI-written file goes from 62 to 92 out of 100 in one click, then to 100 once the numbers have names](https://raw.githubusercontent.com/MortalHammer92/HumanReadable/main/assets/demo.gif)

HumanReadable is a VS Code extension, a command-line tool, a language server and an MCP server for AI
agents. Its rules are simple and predictable (no AI inside): every warning explains itself and gives the
same result every time. It is **not** a tool to hide that code was written by an AI: its goal is code a
person can read, understand and maintain.

**Languages:** Python, JavaScript, TypeScript, Ruby (and ERB views), Java, C#, PHP, Go, C, C++, MQL5, Rust, Kotlin, Swift.
Every check works in all of them. The automatic fixes vary by language: HumanReadable only offers the ones it can check.

## Your AIs keep the code clean by themselves

Click **Connect** in the *Project* tab, once. HumanReadable shows what it will add, then:

- **a simple message is enough:** "Look at what HumanReadable says and give me your diagnosis." The agent tells you what matters
  and what to leave alone, without changing anything. You choose; it corrects, checks and reports, a few files at a time;
- **they know where to look:** `.humanreadable/diagnosis.md` says which files, why and how to fix them. A short note in
  `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` points to it;
- **they check their own changes:** after each edit, Claude Code, Codex, Copilot and Gemini hear only about the issues
  *this edit added*, once. No nagging about old code. This needs Node.js.

Nothing of it goes into your commits except the note, and *Disconnect* removes everything. Codex asks you to approve
the check the first time (`/hooks`).

## Rules

| Rule | What it flags |
|---|---|
| `HR001 long-function` | Functions with more than 40 lines of code (configurable; comments, blank lines and documentation do not count). `describe`/`it` test blocks are left alone |
| `HR002 deep-nesting` | Code nested more than 3 levels deep in a function (`if` in `for` in `if`…). `else if` chains do not count |
| `HR003 vague-name` | Names that say nothing: `data`, `result`, `tmp`, `result2`, `df`, `processData`. Well-known short names (`i`, `x`, `e`, `id`) are accepted |
| `HR004 magic-number` | Numbers written straight into the logic (`subtotal * 0.2`). Numbers named where they appear (`VAT_RATE = 0.2`), tables of values, bit masks and HTTP statuses are accepted |
| `HR005 redundant-comment` | Comments that only repeat the code (`# increment i`). Comments explaining *why* are kept |
| `HR101 naming-style` | A style the language or the project does not use (`userName` in Python, `get_userName`) |
| `HR102 mixed-language` | French names in English code or the other way round, and names mixing both (`get_prix`) |
| `HR103 duplicate-code` | Functions with the same code as another one of the project, under other names |
| `HR104 duplicate-markup` | HTML blocks repeated across ERB views, which a partial should hold once |

## In VS Code

- Issues are underlined as you type; the status bar shows the score of the file out of 100.
- The light bulb offers each fix; **Fix All Safe Issues in File** applies them all; the setting
  `humanreadable.fixOnSave` applies them on every save.
- **Show Project Report**: score of the project and the files to look at first.
- **Clean Project**: unused files and functions, removed in one git commit after confirmation.
- Refactorings with preview: put a number in a named constant, extract repeated HTML into a partial,
  harmonize names.

### The panel

It opens on the right, next to your AI agent. Click the HumanReadable icon at the top right of the editor.

- **File**: the score of the open file and the score it gets after one click on **Fix**. Each issue shows the code
  before and after. **Undo** is one click away.
- **Let Claude fix**: what rules cannot fix (a good name, a function to split) goes straight to Claude Code, which
  starts working in a terminal. Without the `claude` command, the message is written in its chat panel and you press
  Enter. **Copy for another AI** gives the same instructions to paste in Codex, Gemini or Copilot.
- **Project**: a map of the folders, where size is the amount of code and red is hard to read, then the files to start
  with: hard to read, long and often changed. Folders of copies are found and left out in one click. Switch to
  **Changed files** to see and fix only what was just written.
- **Cleanup**: unused files and functions, from safe to remove to to check.

Large projects stay smooth: the project analysis runs in a background thread, keeps the results of every
file between sessions and only analyzes again the files that changed. Generated, minified and very large
files are left out.

## On the command line

```bash
humanreadable scan [path]            # every issue (exit code 1 if any) --format text|json|sarif|agent
humanreadable fix [path]             # safe fixes; --dry-run --diff to preview them
humanreadable report [path]          # score out of 100 and the files to look at first
humanreadable clean [path]           # unused code and data; --apply removes the safe part in one git commit
humanreadable init [path]            # learn the project's naming style and language into .humanreadable.json
humanreadable lsp                    # language server for Neovim, Helix, Zed, Sublime…
humanreadable mcp                    # MCP server for Claude Code, Codex, Gemini CLI, Copilot
```

### Safe fixes

Like RuboCop's `-a`, `fix` only applies changes that keep the program's behavior exactly, checks that
every file still parses afterwards, and never removes a comment: remove a comment that repeats the code
(HR005), rename a local variable to the expected style (HR101), flatten deep code by merging two nested
`if` or skipping early in a loop (HR002).

### Cleaning a project

`clean` sorts what the project no longer uses by how sure it is: **safe** (nothing imports the file, the
function's name appears nowhere else — removed by `--apply`), **probable** (its name appears in a setting,
or it is public — shown only), **check** (files a framework loads by convention, decorated functions,
copies, data files nothing mentions — data is never deleted). `--apply` refuses to start when the
repository has uncommitted changes, and records everything in one commit (`git revert` undoes it).

### With AI coding agents

The agent writes, HumanReadable finds what is hard to read and fixes what is safe, the agent rewrites the
rest and checks again. Setup for Claude Code, Codex, Gemini CLI and Copilot: [docs/ai-agents.md](docs/ai-agents.md).

### In GitHub pull requests

`scan --format sarif` is read by GitHub code scanning: issues show up on the changed lines of pull
requests. A ready-to-use workflow: [docs/github-workflow.yml](docs/github-workflow.yml).

## Project settings

A `.humanreadable.json` at the root of a project is shared by everyone (VS Code suggests the settings):

```json
{
  "maxFunctionLines": 50,
  "rules": { "HR004": "off" },
  "allowedNames": ["df"],
  "ignore": ["legacy/", "*.min.js"],
  "style": { "naming": { "javascript": "camelCase" }, "naturalLanguage": "english" }
}
```

Command-line options win over this file; this file wins over personal VS Code settings.

## Development

Requirements: Node.js 20 or newer.

```bash
npm install
npm run build
npm test
node packages/cli/dist/index.js scan packages   # HumanReadable checks its own code: 0 issues
npm run package                                 # builds the .vsix in packages/vscode
```

Open the folder in VS Code and press **F5** to try the extension on the `examples` folder.
`packages/core` is the rule engine (Tree-sitter, no VS Code dependency), `packages/cli` the command line
and the servers, `packages/vscode` the extension. See [AGENTS.md](AGENTS.md) to contribute.

## License

MIT
