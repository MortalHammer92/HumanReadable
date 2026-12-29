// Tells AI agents where the diagnosis is, in files of our own: the instructions that people write
// (AGENTS.md, CLAUDE.md, GEMINI.md) are theirs, and HumanReadable never adds anything to them.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { AgentName } from "./agentHooks";
import { BRIEF_FILE, DIAGNOSIS_FILE, DIAGNOSIS_FOLDER, ISSUE_LIST_FILE, type Diagnosis } from "./diagnosis";
import { removeOwnFile } from "./files";
import { setLocallyIgnored } from "./git";

const NOTE = `# HumanReadable

HumanReadable, a readability checker, keeps a diagnosis of this project in \`${DIAGNOSIS_FOLDER}/${DIAGNOSIS_FILE}\`: which files are
hard to read, why, and what to do. When the person mentions HumanReadable, read this file first: it says how to answer.
Give your diagnosis without changing any file, then make the corrections they choose. Otherwise this is only background
information. The folder is hidden from git, so searches may skip it: open the file by its path.
`;

/**
 * Where some agents look for more instructions, next to the ones of the person. Codex and Gemini have no
 * such place: they learn about the diagnosis at the start of each session (see agentHooks.ts).
 */
const NOTES: Partial<Record<AgentName, { file: string; text: string }>> = {
  claude: { file: ".claude/rules/humanreadable.md", text: NOTE },
  copilot: { file: ".github/instructions/humanreadable.instructions.md", text: `---\napplyTo: "**"\n---\n\n${NOTE}` },
};

export function noteFiles(agents: readonly AgentName[]): string[] {
  return agents.flatMap((agent) => NOTES[agent]?.file ?? []);
}

/** Its presence says that the agents of this project are connected. */
const CONNECTED_FILE = "connected";

async function exists(fileName: string): Promise<boolean> {
  return fs.stat(fileName).then(() => true, () => false);
}

/** Creates the folder of the diagnosis, which hides itself from git: it changes too often to be committed. */
async function createFolder(root: string): Promise<string> {
  const folder = path.join(root, DIAGNOSIS_FOLDER);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, ".gitignore"), "*\n");
  return folder;
}

/** Writes a note for the agents that have a place for it, hidden from git. No existing file is changed. */
export async function connectAgents(root: string, agents: readonly AgentName[]): Promise<void> {
  await fs.writeFile(path.join(await createFolder(root), CONNECTED_FILE), "");
  for (const agent of agents) {
    const note = NOTES[agent];
    if (note && !(await exists(path.join(root, note.file)))) {
      await fs.mkdir(path.dirname(path.join(root, note.file)), { recursive: true });
      await fs.writeFile(path.join(root, note.file), note.text);
      await setLocallyIgnored(root, note.file, true);
    }
  }
}

/** Takes out the notes and the diagnosis. */
export async function disconnectAgents(root: string): Promise<void> {
  await removeOldNotes(root);
  for (const note of Object.values(NOTES)) {
    if ((await fs.readFile(path.join(root, note.file), "utf8").catch(() => "")) === note.text) {
      await removeOwnFile(root, note.file);
      await setLocallyIgnored(root, note.file, false);
    }
  }
  // Everything in this folder was written by HumanReadable.
  await fs.rm(path.join(root, DIAGNOSIS_FOLDER), { recursive: true, force: true });
}

export async function areAgentsConnected(root: string): Promise<boolean> {
  return (await exists(path.join(root, DIAGNOSIS_FOLDER, CONNECTED_FILE))) || (await filesWithOldNote(root)).length > 0;
}

/** Writes through a temporary file, so that an agent never reads half a diagnosis. */
async function replaceFile(fileName: string, content: string): Promise<void> {
  await fs.writeFile(`${fileName}.new`, content);
  await fs.rename(`${fileName}.new`, fileName);
}

/** Saves the diagnosis in the project. */
export async function saveDiagnosis(root: string, diagnosis: Diagnosis): Promise<void> {
  const folder = await createFolder(root);
  await replaceFile(path.join(folder, ISSUE_LIST_FILE), diagnosis.issueList);
  await replaceFile(path.join(folder, DIAGNOSIS_FILE), diagnosis.summary);
  await replaceFile(path.join(folder, BRIEF_FILE), diagnosis.brief);
}

// Before version 1.1, the note was added at the end of these files. "Disconnect" still takes it out.
const OLD_FILES = ["AGENTS.md", "CLAUDE.md", "GEMINI.md"];
const OLD_START = "<!-- humanreadable:start -->";
const OLD_END = "<!-- humanreadable:end -->";

async function filesWithOldNote(root: string): Promise<{ fileName: string; text: string }[]> {
  const files = await Promise.all(OLD_FILES.map(async (name) => {
    const fileName = path.join(root, name);
    return { fileName, text: await fs.readFile(fileName, "utf8").catch(() => "") };
  }));
  return files.filter(({ text }) => text.includes(OLD_START) && text.indexOf(OLD_END) > text.indexOf(OLD_START));
}

/** The text as it was before the note, with its own line endings. */
function withoutOldNote(text: string): string {
  const before = text.slice(0, text.indexOf(OLD_START)).trimEnd();
  const after = text.slice(text.indexOf(OLD_END) + OLD_END.length).trimStart();
  const lineEnding = before.includes("\r\n") ? "\r\n" : "\n";
  if (after !== "") {
    return before === "" ? after : `${before}${lineEnding}${lineEnding}${after}`;
  }
  return before === "" ? "" : `${before}${lineEnding}`;
}

async function removeOldNotes(root: string): Promise<void> {
  for (const { fileName, text } of await filesWithOldNote(root)) {
    const rest = withoutOldNote(text);
    // A file that held nothing else was created for the note.
    await (rest === "" ? fs.unlink(fileName) : fs.writeFile(fileName, rest));
  }
}
