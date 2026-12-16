<p align="center"><img src="assets/logo.png" alt="HumanReadable logo" width="128"></p>

# HumanReadable

> Checks that code — especially AI-generated code — stays readable and consistent for humans.

HumanReadable is a VS Code extension and a command-line tool. It uses simple, predictable
rules (no AI inside): every warning explains itself and gives the same result every time.

It is **not** a tool to hide that code was written by an AI. Its goal is code that a person
can read, understand and maintain.

**Status:** v0.1 — five readability rules for Python, JavaScript and TypeScript.

## What it checks today

| Rule | What it flags |
|---|---|
| `HR001 long-function` | Functions longer than 40 lines (configurable) |
| `HR002 deep-nesting` | Code nested more than 3 levels deep inside a function, e.g. an `if` in a `for` in an `if` in a `for` (configurable) |
| `HR003 vague-name` | Names that do not say what they hold or do: catch-all words (`data`, `result`, `tmp`), numbered names (`result2`), names of one or two letters (`df`), function names made only of generic words (`processData`). Well-known short names (`i`, `x`, `e`, `id`…) are accepted, and extra names can be allowed |
| `HR004 magic-number` | Numbers written straight into the logic (`subtotal * 0.2`, `if retries > 3`). Numbers named where they appear (`VAT_RATE = 0.2`, `{ timeout: 5000 }`, `round(x, digits=2)`) and everyday numbers (-1, 0, 1, 2, 10, 100) are accepted |
| `HR005 redundant-comment` | Comments that only repeat the code (`# increment i` above `i += 1`). Comments that explain why, doc comments, block comments and tool instructions (`# noqa`, `// eslint-disable`) are left alone |

Languages: Python, JavaScript, TypeScript, Ruby and ERB views (Java, C#, PHP and Go are planned).

## Project settings

Put a `.humanreadable.json` file at the root of a project to share settings with everyone working on it.
VS Code suggests the available settings while you type.

```json
{
  "maxFunctionLines": 50,
  "rules": { "HR004": "off" },
  "allowedNames": ["df"],
  "ignore": ["legacy/", "*.min.js"]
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
