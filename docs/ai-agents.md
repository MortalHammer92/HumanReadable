# Using HumanReadable with AI coding agents

AI agents write code fast; HumanReadable makes sure a person can still read it. The agent writes,
HumanReadable finds what is hard to read and fixes what is safe to fix, the agent rewrites the rest.

## 0. The short way: the Connect button

In VS Code, open the HumanReadable panel, *Project* tab, and click **Connect**. Agents then find the diagnosis of the
project by themselves, and check each change they make. What it adds, all removed by **Disconnect**:

| Where | What for |
|---|---|
| `.claude/rules/humanreadable.md`, `.github/instructions/humanreadable.instructions.md` | A short note for Claude Code and Copilot, saying where the diagnosis is |
| `.humanreadable/` (hidden from git) | The diagnosis, and the program that checks a change |
| `.claude/settings.local.json`, `.codex/hooks.json`, `.github/copilot/settings.local.json`, `.gemini/settings.json` | Hooks that run this program, only for the agents found on the computer. Codex and Gemini also learn about the diagnosis this way, at the start of each session |

Your own instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) are never changed, and the files created are hidden from git.
Codex asks you to approve the hooks of a project once: until then, tell it to read `.humanreadable/diagnosis.md`.

Files listed in `"protected"` (`.humanreadable.json`) are off limits: the diagnosis says so, no fix changes them, and an agent that
changes one is asked to undo it. `node .humanreadable/run.cjs guide` tells an agent how to read an unknown project,
and `node .humanreadable/run.cjs review` what its last changes may have broken.

The check runs on the changed file only, with Node.js, and stays silent when the change added no issue.

The rest of this page is for other editors, continuous integration, or finer control.

## 1. Connect the MCP server

`humanreadable mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server. It gives
the agent tools such as `humanreadable_scan` (issues with an instruction for each), `humanreadable_fix`
(safe automatic fixes) and `humanreadable_report` (score out of 100). For a large project,
`humanreadable_next` gives a small batch of corrections, and `humanreadable_review` compares the code before and after.

**Claude Code**

```bash
claude mcp add humanreadable -- npx --yes humanreadable mcp
```

**Codex** — in `~/.codex/config.toml`:

```toml
[mcp_servers.humanreadable]
command = "npx"
args = ["--yes", "humanreadable", "mcp"]
```

**Gemini CLI** — in `~/.gemini/settings.json`:

```json
{ "mcpServers": { "humanreadable": { "command": "npx", "args": ["--yes", "humanreadable", "mcp"] } } }
```

**GitHub Copilot in VS Code** — in `.vscode/mcp.json`:

```json
{ "servers": { "humanreadable": { "type": "stdio", "command": "npx", "args": ["--yes", "humanreadable", "mcp"] } } }
```

Until the package is published on npm, replace `npx --yes humanreadable` with
`node /path/to/HumanReadable/packages/cli/dist/index.js`.

## 2. Tell the agent when to use it

Copy this into the `AGENTS.md` (Codex, Copilot), `CLAUDE.md` (Claude Code) or `GEMINI.md` file of
your project:

```markdown
## Readability

After writing or changing code:
1. Run the `humanreadable_fix` tool (or `npx humanreadable fix .`) to apply the safe fixes.
2. Run `humanreadable_scan` (or `npx humanreadable scan . --format agent`) and handle every task it
   returns, following its `instruction`. Never change what the program does.
3. Scan again until no task is left, or explain why a remaining issue should stay.
```

## 3. Without MCP

Every agent that can run commands can use the command line directly:

```bash
npx humanreadable fix .                    # safe fixes
npx humanreadable scan . --format agent    # one task per issue, as JSON
```
