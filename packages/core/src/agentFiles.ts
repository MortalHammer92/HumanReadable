// Tells AI agents where the diagnosis is, in the files that they read at the start of each session.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { BRIEF_FILE, DIAGNOSIS_FILE, DIAGNOSIS_FOLDER, ISSUE_LIST_FILE, type Diagnosis } from "./diagnosis";

/** AGENTS.md is read by Codex, Copilot and others; Claude Code and Gemini have their own file. */
export const AGENT_FILES = ["AGENTS.md", "CLAUDE.md", "GEMINI.md"];

const START = "<!-- humanreadable:start -->";
const END = "<!-- humanreadable:end -->";
const NOTE = `${START}
## Readability

\`${DIAGNOSIS_FOLDER}/${DIAGNOSIS_FILE}\` holds the current readability diagnosis of this project, kept up to date by HumanReadable: which
files are hard to read, why, and what to do. Read it before changing code. When the person mentions HumanReadable, it
also says how to proceed: give your diagnosis first, without changing any file, then make the corrections they choose. This folder is hidden from git, so searches may skip it:
open the file by its path. After changing a file, look for its path in
\`${DIAGNOSIS_FOLDER}/${ISSUE_LIST_FILE}\` a few seconds later: new lines about it are issues that the change added.
${END}`;

async function readOrEmpty(fileName: string): Promise<string> {
  return fs.readFile(fileName, "utf8").catch(() => "");
}

function withoutNote(text: string): string {
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start < 0 || end < start) {
    return text;
  }
  const rest = `${text.slice(0, start).trimEnd()}\n\n${text.slice(end + END.length).trimStart()}`.trim();
  return rest === "" ? "" : `${rest}\n`;
}

/** Adds the note to each agent file, creating the missing ones. What the files already say is kept. */
export async function connectAgents(root: string): Promise<void> {
  for (const name of AGENT_FILES) {
    const fileName = path.join(root, name);
    const text = withoutNote(await readOrEmpty(fileName));
    await fs.writeFile(fileName, text === "" ? `${NOTE}\n` : `${text.trimEnd()}\n\n${NOTE}\n`);
  }
}

/** Takes the note out again. A file that held nothing else is deleted. */
export async function disconnectAgents(root: string): Promise<void> {
  for (const name of AGENT_FILES) {
    const fileName = path.join(root, name);
    const text = await readOrEmpty(fileName);
    const rest = withoutNote(text);
    if (text !== "" && rest === "") {
      await fs.unlink(fileName);
    } else if (rest !== text) {
      await fs.writeFile(fileName, rest);
    }
  }
}

export async function areAgentsConnected(root: string): Promise<boolean> {
  const texts = await Promise.all(AGENT_FILES.map((name) => readOrEmpty(path.join(root, name))));
  return texts.some((text) => text.includes(START));
}

/** Writes through a temporary file, so that an agent never reads half a diagnosis. */
async function replaceFile(fileName: string, content: string): Promise<void> {
  await fs.writeFile(`${fileName}.new`, content);
  await fs.rename(`${fileName}.new`, fileName);
}

/** Saves the diagnosis in the project. Its folder hides itself from git: it changes too often to be committed. */
export async function saveDiagnosis(root: string, diagnosis: Diagnosis): Promise<void> {
  const folder = path.join(root, DIAGNOSIS_FOLDER);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, ".gitignore"), "*\n");
  await replaceFile(path.join(folder, ISSUE_LIST_FILE), diagnosis.issueList);
  await replaceFile(path.join(folder, DIAGNOSIS_FILE), diagnosis.summary);
  await replaceFile(path.join(folder, BRIEF_FILE), diagnosis.brief);
}
