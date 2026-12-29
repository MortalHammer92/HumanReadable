import { createHash } from "node:crypto";
import type { AnalyzeOptions } from "./analyze";
import { isProtected } from "./config";
import type { FunctionFingerprint } from "./duplicates";
import type { Issue } from "./types";

// Change this whenever a rule changes what it reports, so that old saved results are thrown away.
export const CACHE_FORMAT = "humanreadable-cache-7";

/** Everything the project analysis needs from one file. */
export interface FileAnalysis {
  issues: Issue[];
  fingerprints: FunctionFingerprint[];
  lineTotal: number;
}

interface CacheEntry {
  key: string;
  analysis: FileAnalysis;
}

/**
 * Remembers the analysis of each file, so that a project of thousands of files is analyzed once,
 * then only the files whose content or settings changed are analyzed again.
 */
export class AnalysisCache {
  private readonly analysesByFile = new Map<string, CacheEntry>();
  private modified = false;

  /** Identifies a file's content and the settings it was analyzed with. */
  static keyFor(fileName: string, source: string, options: AnalyzeOptions): string {
    const { fileName: _ignored, protectedFiles: _judged, ...settings } = options;
    const isLocked = isProtected(fileName, options);
    return createHash("sha1").update(CACHE_FORMAT).update(JSON.stringify({ ...settings, isLocked })).update(source).digest("hex");
  }

  /** A cache saved earlier with toJSON(); an unreadable or outdated save gives an empty cache. */
  static fromJSON(saved: unknown): AnalysisCache {
    const cache = new AnalysisCache();
    const content = saved as { format?: string; entries?: [string, CacheEntry][] } | null;
    if (content?.format === CACHE_FORMAT && Array.isArray(content.entries)) {
      for (const [fileName, savedAnalysis] of content.entries) {
        cache.analysesByFile.set(fileName, savedAnalysis);
      }
    }
    return cache;
  }

  get size(): number {
    return this.analysesByFile.size;
  }

  /** True when entries were added or removed since the last call to markSaved(). */
  get hasChanges(): boolean {
    return this.modified;
  }

  find(fileName: string, key: string): FileAnalysis | undefined {
    const saved = this.analysesByFile.get(fileName);
    return saved?.key === key ? saved.analysis : undefined;
  }

  store(fileName: string, key: string, analysis: FileAnalysis): void {
    this.analysesByFile.set(fileName, { key, analysis });
    this.modified = true;
  }

  /** Forgets the files that are no longer part of the project (deleted, renamed or ignored). */
  keepOnly(fileNames: Iterable<string>): void {
    const kept = new Set(fileNames);
    for (const fileName of [...this.analysesByFile.keys()]) {
      if (!kept.has(fileName)) {
        this.analysesByFile.delete(fileName);
        this.modified = true;
      }
    }
  }

  markSaved(): void {
    this.modified = false;
  }

  toJSON(): { format: string; entries: [string, CacheEntry][] } {
    return { format: CACHE_FORMAT, entries: [...this.analysesByFile] };
  }
}
