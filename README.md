<p align="center"><img src="assets/logo.png" alt="HumanReadable logo: a friendly face made of code" width="128"></p>

<h1 align="center">HumanReadable: the readability linter for AI-generated code</h1>

<p align="center"><strong>Find the AI-generated code that is hard to read, fix what is safe in one click, and let your AI agent correct the rest.</strong><br>
VS Code extension, command line and MCP server. Free, open source, offline.</p>

<p align="center">
<a href="https://github.com/MortalHammer92/HumanReadable/actions/workflows/tests.yml"><img src="https://github.com/MortalHammer92/HumanReadable/actions/workflows/tests.yml/badge.svg" alt="Tests on Windows, macOS and Linux"></a>
<img src="https://img.shields.io/badge/VS%20Code-1.106%2B-10192C" alt="VS Code 1.106 or later">
<img src="https://img.shields.io/badge/languages-14-5eebc1" alt="14 programming languages">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-ffc46b" alt="MIT license"></a>
</p>

<p align="center"><a href="#install">Install</a> · <a href="#use-it-with-claude-code-codex-copilot-and-gemini">Use it with your AI</a> · <a href="#what-it-checks">What it checks</a> · <a href="#faq">FAQ</a> · <a href="README.fr.md">Lire en français</a></p>

![HumanReadable in VS Code: a Python file written by an AI goes from 62 to 92 out of 100 in one click, then to 100 once the numbers have names. Then the guide of a project says where to start reading](https://raw.githubusercontent.com/MortalHammer92/HumanReadable/main/assets/demo.gif)

**HumanReadable** checks that code stays **readable and consistent for people**, especially code written by AI
assistants such as Claude Code, Codex, GitHub Copilot and Gemini. It gives each file a **readability score out of 100**,
explains every issue in plain words, and fixes the ones that can be fixed without changing what the program does.

## Why

AI assistants write code that works, quickly. They also leave functions of 200 lines, five levels of nested `if`,
variables called `data` or `result2`, numbers nobody explains, and the same helper written three times. Tests stay
green, and a few weeks later nobody dares to touch the file.

HumanReadable catches this **technical debt while it is fresh**, before the code review.

## Features

- **A readability score** for each file and for the whole project, with a map of where the problems are.
- **Safe automatic fixes.** The program is compared before and after each fix, and a fix that cannot be proven is refused.
- **A short goal, not a wall of warnings:** the 10 corrections that help readers most, and the names that come back everywhere, settled with one decision.
- **Judge only new code:** take a picture of an old project today, and only see what is added from then on.
- **A reading guide of the project:** where it starts, which files the rest relies on, and what each folder is for.
- **Your AI does the rest.** Claude Code, Codex, Copilot and Gemini read the diagnosis and check their own changes.
- **Small batches that keep working:** 10 corrections at a time, your tests before and after, then a comparison of the code that a person or a fresh AI can review.
- **Dead code cleanup** (Python, JavaScript, TypeScript): you check what to remove, and it goes in one git commit that you can revert.
- **In five languages:** English, French, Spanish, German and Italian. The panel, the warnings and the messages.
- **No AI inside the checks.** Simple rules, the same result every time, and your code stays on your computer.
- **Made for large projects:** the analysis runs in the background and only reads again the files that changed.

## Who is it for?

- **Developers who code with an AI** and want to understand, six months later, what it wrote.
- **Teams** that review pull requests full of generated code.
- **Beginners and "vibe coders"** who want to learn what makes code clear, with an explanation for each issue.

## Install

In VS Code, open the Extensions view (`Ctrl+Shift+X`), search for **HumanReadable** and click **Install**. Or from a terminal:

```bash
code --install-extension mortalHammer92.humanreadable-vscode
```

It is also on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mortalHammer92.humanreadable-vscode). HumanReadable needs VS Code 1.106 or later, and
[Node.js](https://nodejs.org) 20 or later on the computer for AI agents and the command line.

Then click the HumanReadable icon at the top right of the editor: the panel opens next to your AI agent.

## Use it with Claude Code, Codex, Copilot and Gemini

1. In the *Project* tab of the panel, click **Connect**. HumanReadable shows what it will add, and asks first.
2. Tell your AI: **"Look at what HumanReadable says and give me your diagnosis."**
3. It answers without changing any file: what matters, what to leave alone, and where to start.
4. **You choose.** It corrects, checks its work, and reports, a few files at a time.

Agents also check themselves: after each edit, they hear only about the issues *this edit added*, once. No nagging about
old code. Your own `AGENTS.md` and `CLAUDE.md` are never changed, and **Disconnect** removes everything. Details, MCP
server and manual setup: [HumanReadable for AI coding agents](docs/ai-agents.md).

## Correct a large project without breaking it

An old project can have thousands of issues. Do not fix them all: go batch by batch.

1. **Choose.** The *Project* tab, or `humanreadable next`, gives the 10 corrections that help the most, with instructions for a person or an AI.
2. **Correct.** By hand, or with your AI. The instructions ask it to run the tests before and after, and to undo a correction that breaks one.
3. **Review.** In **Changed files**, *Does it still do the same thing?* (or `humanreadable review`) compares the code before and after: the
   texts, numbers, calls and conditions that changed, the names that are gone but still used, and the files to read first. Give it to an AI that did
   not write the changes.
4. **Accept**, then take the next batch.

Tell HumanReadable how to run your tests, and it uses them too: with `"testCommand": "npm test"` in the settings, **Fix the project** and the
cleanup run them before and after, and put everything back if one breaks.

## What it checks

| Rule | What it flags |
|---|---|
| `HR001 long-function` | Functions with more than 40 lines of code (configurable; comments, blank lines and documentation do not count). `describe`/`it` test blocks are left alone |
| `HR002 deep-nesting` | Code nested more than 3 levels deep in a function (`if` in `for` in `if`…). `else if` chains do not count |
| `HR003 vague-name` | Names that say nothing: `data`, `result`, `tmp`, `result2`, `df`, `processData`. Well-known short names (`i`, `x`, `e`, `id`) are accepted |
| `HR004 magic-number` | Numbers written straight into the logic (`subtotal * 0.2`). Numbers named where they appear (`VAT_RATE = 0.2`), tables of values, bit masks and HTTP statuses are accepted |
| `HR005 redundant-comment` | Comments that only repeat the code (`# increment i`). Comments explaining *why* are kept |
| `HR006 unused-name` | Imports and local variables that nothing uses (Python, JavaScript, TypeScript, Java) |
| `HR007 long-file` | Files of more than 500 lines of code. Tests and tables of values are left alone |
| `HR008 complex-condition` | Conditions with more than 4 parts that mix "and" and "or", or more than 7 parts |
| `HR009 many-parameters` | Functions that need more than 6 values in the right order. Default values and named arguments do not count |
| `HR010 commented-code` | Three lines or more of code turned into comments |
| `HR011 silent-error` | Errors caught and ignored without a word: `catch {}`, `except Exception: pass`. A comment that says why is enough |
| `HR012 empty-test` | Tests that check nothing, or something that is always true |
| `HR013 history-comment` | Comments that tell the last change ("Changed from a list to a set") instead of explaining the code |
| `HR014 placeholder-code` | Code that stands in for the real one ("In a real application…", "Your logic here") |
| `HR101 naming-style` | A style the language or the project does not use (`userName` in Python, `get_userName`) |
| `HR102 mixed-language` | French names in English code or the other way round, and names mixing both (`get_prix`) |
| `HR103 duplicate-code` | Functions with the same code as another one of the project, under other names |
| `HR104 duplicate-markup` | HTML blocks repeated across ERB views, which a partial should hold once |

**Supported languages:** Python, JavaScript, TypeScript, Ruby (and ERB views), Java, C#, PHP, Go, C, C++, MQL5, Rust,
Kotlin and Swift.

| | Checks | Automatic fixes | Unused code |
|---|---|---|---|
| Python, JavaScript, TypeScript | all, HR006 included | comments, names, nesting | files and functions |
| Java | all, HR006 included | comments, names, nesting | listed, never "safe" |
| Ruby, C#, PHP, Go, C, C++, MQL5, Rust | all but HR006 | comments, names, nesting, where they can be proven | listed, never "safe" |
| Kotlin, Swift | all but HR006 | comments | listed, never "safe" |
| ERB views | the Ruby in them, and HR104 | none | |

## In VS Code

- Issues are underlined as you type, and the light bulb offers each fix.
- **File** tab: the score now and after the fixes, the code before and after, and **Undo**.
- **Project** tab: 10 corrections to start with, what comes back the most, the map of the folders and the curve of the score.
  **Changed files** shows what was just written, **New issues** what was added since the picture of the project.
- **Guide** tab: how to read the project, in which order, and what each folder is for.
- **Cleanup** tab: unused files and functions, from "safe to remove" to "to check". Nothing is checked at first: you choose what goes.
- **Let Claude fix** sends what rules cannot fix to Claude Code. **Copy for another AI** does it for the others.
- The language is chosen at the bottom of the panel, or with `humanreadable.language`. Your AIs and the command line keep working in English.
- `humanreadable.fixOnSave` applies the safe fixes each time you save (off by default).

## Command line and CI

The command-line tool is not on npm yet. Build it from the source:

```bash
git clone https://github.com/MortalHammer92/HumanReadable.git
cd HumanReadable
npm install
npm run build
node packages/cli/dist/index.js scan path/to/project
```

| Command | What it does |
|---|---|
| `scan` | Lists every issue, exit code 1 if there are any. `--format text`, `json`, `sarif` or `agent` |
| `fix` | Applies the safe fixes. `--dry-run --diff` shows them first |
| `report` | Score out of 100, the corrections to start with and what comes back the most |
| `guide` | How to read a project: entry points, central files, folders |
| `next` | The next batch of corrections, as instructions (`--count 5` for a smaller one) |
| `review` | What the last changes may have broken. `--tests` runs your tests too |
| `baseline` | Takes a picture of the project. Then `scan --new` only shows what was added since |
| `clean` | Finds unused code and data. `--apply` removes the safe part in one git commit |
| `init` | Learns the naming style and the language of the project |
| `lsp` | Language server for Neovim, Helix, Zed, Sublime Text and others |
| `mcp` | MCP server for Claude Code, Codex, Gemini CLI and Copilot |

`scan --since main` and `report --since main` only show what a branch adds: a short summary for each **pull request**. With
`--format sarif`, issues show up in **GitHub pull requests**: see the [ready-to-use workflow](docs/github-workflow.yml).

## Settings

A `.humanreadable.json` file at the root of the project is shared by the whole team, and VS Code completes it as you type:

```json
{
  "maxFunctionLines": 50,
  "maxFileLines": 600,
  "rules": { "HR004": "off" },
  "allowedNames": ["df"],
  "ignore": ["legacy/", "*.min.js"],
  "protected": ["vendor/", "audited.py"],
  "testCommand": "npm test",
  "style": { "naming": { "javascript": "camelCase" }, "naturalLanguage": "english" }
}
```

`ignore` leaves files out. `protected` files are still checked, but no fix ever changes them, and connected AI agents are told not
to touch them.

## FAQ

**My project already has thousands of issues. Where do I start?**
In the *Project* tab, choose **New issues** and take a picture of the project: only what is added from now on is shown. When you
have a moment, the 10 corrections of **All files** are the ones that help most.

**Does the review prove that nothing is broken?**
No. It shows where to look. In a trial on Python code, 108 small mistakes were added one at a time (a condition turned around, a number changed, a
call forgotten…) and each one was listed. It can still miss two lines that changed places, or two variables that were swapped. Your tests stay the best proof.

**How is it different from ESLint, Ruff, RuboCop or SonarQube?**
Those tools cover much more: bugs, security, the conventions of each language. HumanReadable asks one question, with the same
rules in 14 languages: can a person read this? It works well next to them.

**Does it detect whether code was written by an AI?**
No. It does not guess who wrote the code, and it is not a tool to hide it. It checks whether people can read it.

**Can a fix break my program?**
Automatic fixes only remove comments that repeat the code, rename local variables and flatten nested conditions. The
program is compared before and after, and when there is a doubt, nothing is changed. The fixes were tried on the standard
libraries of Python and Go, and on thousands of small random programs. C# fixes follow the same checks but have not been
run. Keep your tests: they are the best proof.

**Does my code leave my computer?**
Not with HumanReadable: it works offline and collects nothing. If you ask an AI agent to correct the code, that agent
works with its own service, as usual.

**Can I turn a rule off, or leave a folder out?**
Yes: `"rules": { "HR004": "off" }` and `"ignore": ["legacy/"]` in the settings, or **Leave this folder out** on the map.

## Development

```bash
npm install
npm test                                        # builds, then runs the tests
node packages/cli/dist/index.js scan packages   # HumanReadable checks its own code: 0 issues
```

Open the folder in VS Code and press **F5** to try the extension on the `examples` folder. `npm run package` builds the
`.vsix` file of the extension, in `packages/vscode`.

| Folder | What it holds |
|---|---|
| `packages/core` | The rule engine, built on [Tree-sitter](https://tree-sitter.github.io) |
| `packages/cli` | The command line, the language server and the MCP server |
| `packages/vscode` | The VS Code extension |

Ideas and bug reports are welcome in the [issues](https://github.com/MortalHammer92/HumanReadable/issues). A false alarm is a bug: please report it with the code
that caused it. To contribute, read [AGENTS.md](AGENTS.md). What changed in each version: [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
