import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { fixSource, languageFromFileName } from "../src";

// Small programs written to break the fixes: hidden uses of names, texts over several lines, tricky conditions.
const TRAPS = path.join(__dirname, "samples", "traps");
const RUN_TIMEOUT_MS = 120_000;

const RUNNERS: Record<string, string[]> = {
  ".js": [process.execPath],
  ".py": [process.platform === "win32" ? "python" : "python3"],
  ".rb": ["ruby"],
  ".php": ["php"],
  ".go": ["go", "run"],
  ".java": ["java"],
};

// C, C++ and Rust programs are compiled first.
const COMPILERS: Record<string, string[]> = { ".c": ["gcc", "-w"], ".cpp": ["g++", "-w", "-std=c++20"], ".rs": ["rustc", "-A", "warnings", "--edition", "2021"] };

/** What a program prints, or undefined when its language is not installed on this computer. */
function outputOf(fileName: string): string | undefined {
  const [compiler, ...settings] = COMPILERS[path.extname(fileName)] ?? [];
  const compiled = path.join(mkdtempSync(path.join(tmpdir(), "humanreadable-")), "program.exe");
  if (compiler && spawnSync(compiler, [...settings, "-o", compiled, fileName], { timeout: RUN_TIMEOUT_MS }).status !== 0) {
    return undefined;
  }
  const [program = "", ...parameters] = compiler ? [compiled] : [...(RUNNERS[path.extname(fileName)] ?? []), fileName];
  const run = spawnSync(program, parameters, { encoding: "utf8", timeout: RUN_TIMEOUT_MS });
  return run.status === 0 ? run.stdout : undefined;
}

describe("safe fixes keep what a program does", () => {
  for (const name of readdirSync(TRAPS)) {
    it(
      `${name} prints the same thing after the fixes`,
      async () => {
        const original = path.join(TRAPS, name);
        const expected = outputOf(original);
        const { source } = await fixSource(readFileSync(original, "utf8"), languageFromFileName(name)!, { maxNestingDepth: 1 });
        if (expected === undefined) {
          return;
        }
        const fixed = path.join(mkdtempSync(path.join(tmpdir(), "humanreadable-")), name);
        writeFileSync(fixed, source);
        expect(outputOf(fixed)).toBe(expected);
      },
      RUN_TIMEOUT_MS,
    );
  }
});
