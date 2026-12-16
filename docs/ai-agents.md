# Using HumanReadable with AI coding agents

AI agents write code fast; HumanReadable makes sure a person can still read it. The agent writes,
HumanReadable finds what is hard to read and fixes what is safe to fix, the agent rewrites the rest.

## 1. Connect the MCP server

`humanreadable mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server. It gives
the agent three tools: `humanreadable_scan` (issues with an instruction for each), `humanreadable_fix`
(safe automatic fixes) and `humanreadable_report` (score out of 100).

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
