# HumanReadable

> Checks that code — especially AI-generated code — stays readable and consistent for humans.

HumanReadable is a VS Code extension and a command-line tool. It uses simple, predictable
rules (no AI inside): every warning explains itself and gives the same result every time.

It is **not** a tool to hide that code was written by an AI. Its goal is code that a person
can read, understand and maintain.

**Status:** early development (v0.1).

## What it checks today

| Rule | What it flags |
|---|---|
| `HR001 long-function` | Functions longer than 40 lines (configurable) |

Languages: Python, JavaScript, TypeScript (Ruby, Java, C#, PHP and Go are planned).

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
with the `examples` folder, and long functions are underlined.

## License

MIT
