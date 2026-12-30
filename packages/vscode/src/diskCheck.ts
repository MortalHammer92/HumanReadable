// Looks at the files every few seconds. The events of the system are quicker, but they can be missing: on a Windows folder opened
// from WSL, on a network drive, or when Linux has no more room to watch files.
import { promises as fs } from "node:fs";

const MIN_PAUSE_MS = 2000;
// On a large project, looking at every file takes time: the computer must rest much longer than it works.
const REST_PER_WORK = 30;
// Reading the dates of thousands of files at once would keep the disk from doing anything else.
const FILES_AT_ONCE = 200;

/** The dates and sizes of the files, as one text: it changes when a file is changed, added or removed. */
export async function describeFiles(fileNames: readonly string[]): Promise<string> {
  const described: string[] = [];
  for (let start = 0; start < fileNames.length; start += FILES_AT_ONCE) {
    const group = fileNames.slice(start, start + FILES_AT_ONCE).map(async (fileName) => {
      const found = await fs.stat(fileName).catch(() => undefined);
      return `${fileName} ${found?.mtimeMs ?? "gone"} ${found?.size ?? 0}`;
    });
    described.push(...(await Promise.all(group)));
  }
  return described.join("\n");
}

export interface DiskCheckOptions {
  /** Every file whose change matters. */
  listFiles(): Promise<string[]>;
  /** Whether somebody looks at the results: otherwise nothing is read. */
  isNeeded(): boolean;
  onChange(): void;
}

export class DiskCheck {
  private known?: string;
  private timer?: ReturnType<typeof setTimeout>;
  private isStopped = false;

  constructor(private readonly options: DiskCheckOptions) {
    this.plan(MIN_PAUSE_MS);
  }

  /** Takes the files as they are now as the known ones. To be called just before they are read. */
  async remember(): Promise<void> {
    this.known = await describeFiles(await this.options.listFiles());
  }

  /** Compares the files with the known ones, once. */
  async look(): Promise<void> {
    const before = this.known;
    const current = await describeFiles(await this.options.listFiles());
    // The files may have been read again meanwhile: only what is newer than that reading counts.
    if (before === this.known && before !== undefined && current !== before) {
      this.known = current;
      this.options.onChange();
    }
  }

  private plan(pauseMs: number): void {
    this.timer = setTimeout(() => void this.check(), pauseMs);
  }

  private async check(): Promise<void> {
    const startedAt = Date.now();
    if (this.options.isNeeded()) {
      // A check that fails is not worth a message: the next one comes soon.
      await this.look().catch((error: unknown) => console.error("HumanReadable could not look at the files", error));
    }
    if (!this.isStopped) {
      this.plan(Math.max(MIN_PAUSE_MS, (Date.now() - startedAt) * REST_PER_WORK));
    }
  }

  dispose(): void {
    this.isStopped = true;
    clearTimeout(this.timer);
  }
}
