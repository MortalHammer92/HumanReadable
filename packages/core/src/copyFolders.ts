// Finds folders that only hold copies of the project (backups, archives, versions waiting to be installed).
import type { FunctionFingerprint } from "./duplicates";

export interface ComparedFile {
  /** Path from the root of the project, with "/" between folders. */
  relativePath: string;
  fingerprints: readonly FunctionFingerprint[];
}

export interface CopyFolder {
  folder: string;
  fileCount: number;
  /** Share of its files, out of 100, that also exist elsewhere in the project. */
  copiedPercent: number;
}

const MIN_FILES = 10;
const MIN_COPIED_SHARE = 0.6;
// A file is a copy when at least this share of its functions exists elsewhere.
const MIN_COPIED_FUNCTIONS = 0.5;
// A folder with many versions of the same code inside is an archive, whatever its name.
const MIN_INNER_COPIES = 0.3;
const PERCENT = 100;
// "archive", "backup", "old", "copie", "sauvegarde", "à supprimer"…
const COPY_NAME = /archiv|backup|back_up|\bbak\b|copie|copy|sauvegarde|supprim|to_delete|install|(^|[_-])(old|ancien|tmp|temp)([_-]|$)/i;

interface Folder {
  name: string;
  files: string[][];
  /** Share of its functions that exist several times inside the folder. */
  innerCopies: number;
}

function innerCopies(files: readonly string[][]): number {
  const prints = files.flat();
  return prints.length === 0 ? 0 : 1 - new Set(prints).size / prints.length;
}

/** The first folder of each path, with the fingerprints of its files. Files without functions prove nothing. */
function firstFolders(files: readonly ComparedFile[]): Folder[] {
  const byFolder = new Map<string, string[][]>();
  for (const { relativePath, fingerprints } of files) {
    const [first = "", ...rest] = relativePath.split("/");
    const name = rest.length > 0 ? first : "";
    const prints = byFolder.get(name) ?? [];
    byFolder.set(name, prints);
    if (fingerprints.length > 0) {
      prints.push(fingerprints.map(([print]) => print));
    }
  }
  return [...byFolder].map(([name, prints]) => ({ name, files: prints, innerCopies: innerCopies(prints) }));
}

function looksLikeArchive(folder: Folder): boolean {
  return COPY_NAME.test(folder.name) || folder.innerCopies >= MIN_INNER_COPIES;
}

/**
 * The folders to leave out: most of their code also exists in the rest of the project. Two folders
 * that copy each other are only told apart by their name or by the versions piled up inside one of them.
 */
export function findCopyFolders(files: readonly ComparedFile[]): CopyFolder[] {
  const folders = firstFolders(files);
  const suspects = folders
    .filter((folder) => folder.name !== "" && folder.files.length >= MIN_FILES && looksLikeArchive(folder))
    .sort((first, second) => second.innerCopies - first.innerCopies);
  const kept = new Set(folders);
  const found: CopyFolder[] = [];
  for (const suspect of suspects) {
    kept.delete(suspect);
    const elsewhere = new Set([...kept].flatMap((folder) => folder.files.flat()));
    const isCopy = (prints: string[]): boolean => prints.filter((print) => elsewhere.has(print)).length >= prints.length * MIN_COPIED_FUNCTIONS;
    const share = suspect.files.filter(isCopy).length / suspect.files.length;
    if (share >= MIN_COPIED_SHARE) {
      found.push({ folder: suspect.name, fileCount: suspect.files.length, copiedPercent: Math.round(share * PERCENT) });
    } else {
      kept.add(suspect);
    }
  }
  return found;
}
