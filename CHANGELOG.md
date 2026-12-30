# Changelog

## 1.3.1
- Five languages: English, French, Spanish, German and Italian, for the panel, the warnings, the messages, the commands and the settings. Follows
  VS Code, or the choice at the bottom of the panel (`humanreadable.language`). AI agents and the command line keep working in English.
- Correct a large project batch by batch: `next` gives the most useful corrections as instructions, `review` compares the code before and
  after (texts, numbers, calls and conditions that changed, names gone but still used) and says which files to read first. Also in the panel, for
  connected agents, and as MCP tools.
- `"testCommand"` in the settings: "Fix the project" and the cleanup run your tests before and after, and put everything back if one breaks.
  The command is shown before it runs.
- The cleanup is a checklist: nothing is checked at first, and what is "probably unused" can be chosen too.
- Leaving a folder out, protecting it or accepting a name can be undone right away.
- New rules: HR012 empty-test, HR013 history-comment, HR014 placeholder-code.
- The panel follows your changes: the project's score moves while you type, and after each change on the disk, each commit and each change of the
  settings. It also looks at the files every few seconds, for the places where the system does not report changes (WSL, network drives). The
  time of the last update and the version are shown.
- Reading Swift files no longer stops the program with Node 24 and 25.
- Fewer false alarms in Rails projects, found on a real one: views that only end with the same closing tags are not repeated HTML any more, and
  migrations, generated schemas and settings (`config.timeout_in = 30.minutes`, `ENV.fetch("PORT", 3000)`) are left alone.
- "Fix the project" and the cleanup only commit the files they changed.

## 1.2.0
- A short goal instead of thousands of issues: the 10 corrections that would help readers the most, in the panel, in `report`
  and for your AI ("Let Claude fix the first 10").
- What comes back the most: names and numbers repeated everywhere, accepted once for the whole project.
- "New issues": take a picture of the project (`.humanreadable-baseline.json`), then only see what was added since. On the command
  line: `baseline`, then `scan --new`.
- `scan --since main` and `report --since main`: what a branch or a pull request adds, with the score before and after.
- Guide tab and `guide` command: where to start reading a project, which files the rest relies on, what each folder is for.
- Protected files (`"protected"` in the settings): checked, never changed by a fix, a cleanup or a connected agent.
- New rules: HR008 complex-condition, HR009 many-parameters, HR010 commented-code, HR011 silent-error.
- The curve of the score, day after day, in the Project tab.
- Files that hold large tables of numbers are read up to 100 times faster.
- The cleanup plan no longer lists HumanReadable's own files, nor files that other code loads by their name.
- The map of the project opens on the first level that has several folders.
- TypeScript files imported as `./file.js`, and packages that import themselves by name, are no longer seen as unused.

## 1.1.0
- New rule HR006 unused-name: imports and local variables that nothing uses, in Python, JavaScript, TypeScript and Java.
  A mention in a comment, a text or a type counts as a use, and imports kept for other files are left alone.
- New rule HR007 long-file: files of more than 500 lines of code (`maxFileLines` changes the limit).
- A panel on the right side of the window (VS Code 1.106 or later), next to the AI agents: score before and after
  the fixes, code before and after for each issue, a map of the project by folder, and the cleanup plan.
- "Let Claude fix": the issues that rules cannot fix go to Claude Code, which starts on its own. The same
  instructions can be copied for any other agent.
- Fix the files changed since the last commit, left open for review, or the whole project in one git commit.
- Large projects: analysis in a worker thread, results cached between sessions, only changed files analyzed
  again; generated, minified and very large files are left out (also on the command line).
- Projects of thousands of files: files are read one at a time, messages name three copies at most, files left
  out by `.gitignore` are skipped, and the panel shows how far the first analysis is.
- Safe fixes are proven before they are applied: the program is compared word for word before and after, and a fix
  that cannot be proven is refused. Checked on the Python and Go standard libraries, and on programs written to break it.
- Your AIs read the diagnosis by themselves: after "Connect", `.humanreadable/diagnosis.md` says which files, why and how
  to fix them, always up to date. Your own AGENTS.md, CLAUDE.md and GEMINI.md are never changed.
- C, C++, MQL5, Rust, Kotlin and Swift. Nesting is fixed automatically in C, C++, MQL5 and Rust; in Kotlin and
  Swift only redundant comments are, until the other fixes can be tested there.
- The cleanup plan no longer calls a file "safe to remove" in languages whose files are used without being imported
  by name (Go, Java, C#, PHP, C…).
- Far fewer false alarms, found by reading what the rules said about the Python, Go and Ruby standard libraries, npm,
  ESLint and Puppeteer. Long functions count lines of code only; tables, calculations with a name, shifts, masks,
  permissions and HTTP statuses are not magic numbers; short names are fine in small functions and where the language
  has the custom (Go receivers); names imposed by a parent class or a visitor, and titles above a block, are left alone.
- "Look at what HumanReadable says and give me your diagnosis": this message is enough for any connected agent. It answers
  without changing any file, then makes the corrections you choose, with the automatic fixes and the checks at hand.
- Agents check their own changes: after each edit, Claude Code, Codex, Copilot and Gemini hear only about the issues
  that this edit added, once. "Connect" shows what it will add and asks first; "Disconnect" removes everything.
- What to do first: files are ordered by how hard, long and often changed they are. Folders that only hold copies
  (backups, archives) are found and can be left out in one click, and names in two languages accepted when it is a choice.
- A folder can be left out of the analysis from the map of the project.
- The cleanup plan reads the settings and data files one at a time, so large projects no longer run out of memory.
- HumanReadable icon at the top right of the editor: opens the panel.
- Ruby loops and blocks can be flattened with `next unless`, and PHP loops with `continue`.
- Fixes keep Windows line endings (CRLF). Every language is tested from detection to correction.

## 1.0.0
- Java, C#, PHP and Go join Python, JavaScript, TypeScript, Ruby and ERB.
- Automatic fixes keep the file's indentation (tabs or spaces) and write Go's own syntax.
- Ready to publish: bundled `.vsix` with only the grammars it needs, tests on Windows, macOS and Linux,
  release workflow for GitHub, the VS Code Marketplace, Open VSX and npm. README in English and French.

## 0.6.0
- Structural refactorings with a preview: put a number in a named constant, extract repeated ERB markup
  into a partial (passing its local variables), harmonize names through the language's rename support.
- HR104 duplicate-markup. `fix --diff` shows each change.

## 0.5.0
- `clean`: unused files and functions, copied code and unreferenced data files, sorted into safe,
  probable and check. `clean --apply` removes the safe part in one git commit.

## 0.4.0
- Fix on save in VS Code, a Language Server (`humanreadable lsp`) for other editors, an MCP server
  (`humanreadable mcp`) for AI coding agents, and `--format agent`.

## 0.3.0
- Safe automatic fixes: remove redundant comments, rename local variables to the expected style,
  flatten nested code (merge conditions, skip early in loops). Every fix is checked to keep the file
  parsing and never removes a comment. `fix` command, VS Code quick fixes, SARIF output for GitHub.

## 0.2.0
- Ruby and ERB views. Project settings in `.humanreadable.json`. Consistency rules HR101 (naming style),
  HR102 (French/English mix), HR103 (duplicate functions). Score out of 100, `report` and `init`
  commands, score in the status bar and a report panel in VS Code.

## 0.1.0
- Readability rules HR001 to HR005 for Python, JavaScript and TypeScript, in VS Code and on the
  command line.
