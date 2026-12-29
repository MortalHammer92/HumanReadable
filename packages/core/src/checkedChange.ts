// Changes several files at once, with the tests of the project as a safety net.
import { exec } from "node:child_process";
import { promises as fs } from "node:fs";

/** Runs the tests, and gives back what went wrong, or undefined when they pass. */
export type RunTests = () => Promise<string | undefined>;

const TEST_TIMEOUT_MS = 900_000;
const MAX_OUTPUT_BYTES = 50_000_000;
// The end of what the tests print says which one failed.
const SHOWN_OUTPUT_LINES = 12;

/** The tests of a project, from the command that its settings give. */
export function testRunner(root: string, command: string): RunTests {
  return () =>
    new Promise((resolve) => {
      exec(command, { cwd: root, timeout: TEST_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES }, (error, printed, errors) => {
        const lines = `${printed}\n${errors}`.split("\n").filter((line) => line.trim() !== "");
        resolve(error ? lines.slice(-SHOWN_OUTPUT_LINES).join("\n") || error.message : undefined);
      });
    });
}

export interface FileChanges {
  /** New content of each changed file. */
  contents: ReadonlyMap<string, string>;
  deleted: readonly string[];
}

async function putBack(originals: ReadonlyMap<string, Buffer>): Promise<void> {
  for (const [fileName, original] of originals) {
    await fs.writeFile(fileName, original);
  }
}

async function write({ contents, deleted }: FileChanges): Promise<void> {
  for (const [fileName, source] of contents) {
    await fs.writeFile(fileName, source, "utf8");
  }
  for (const fileName of deleted) {
    await fs.unlink(fileName);
  }
}

/**
 * Makes the changes. With tests, they run before and after: when they already fail, nothing is changed,
 * and when they fail because of the changes, every file is put back. Gives back the reason, or undefined when all went well.
 */
export async function applyChecked(changes: FileChanges, runTests?: RunTests): Promise<string | undefined> {
  const before = await runTests?.();
  if (before !== undefined) {
    return `the tests of the project already fail, so they could not tell whether the changes are right:\n${before}`;
  }
  const originals = new Map<string, Buffer>();
  for (const fileName of [...changes.contents.keys(), ...changes.deleted]) {
    originals.set(fileName, await fs.readFile(fileName));
  }
  try {
    await write(changes);
    const after = await runTests?.();
    if (after !== undefined) {
      await putBack(originals);
      return `the tests of the project fail with these changes, so everything was put back:\n${after}`;
    }
    return undefined;
  } catch (error) {
    await putBack(originals);
    throw error;
  }
}
