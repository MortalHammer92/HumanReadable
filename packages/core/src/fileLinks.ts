// Which file of the project uses which: read from the import lines, for the guide of the project.
import * as path from "node:path";
import { addToList, type SourceFile } from "./duplicates";
import { readImports, resolveImports } from "./imports";
import type { LanguageId } from "./types";

const INCLUDE = /^\s*#\s*include\s+"([^"]+)"/gm;
const DOTTED_IMPORT = /^\s*import\s+(?:static\s+)?([\w.]+)/gm;
const PHP_USE = /^\s*use\s+([\w\\]+)/gm;

// Languages that name what they use by the end of its path: `import shop.orders.Cart` is …/shop/orders/Cart.java.
const NAMED_BY_PATH: Partial<Record<LanguageId, { pattern: RegExp; separator: string; extensions: string[] }>> = {
  java: { pattern: DOTTED_IMPORT, separator: ".", extensions: [".java", ".kt"] },
  kotlin: { pattern: DOTTED_IMPORT, separator: ".", extensions: [".kt", ".java"] },
  php: { pattern: PHP_USE, separator: "\\", extensions: [".php"] },
};
const WITH_INCLUDES = new Set<LanguageId>(["c", "cpp", "mql5"]);
const WITH_IMPORTS = new Set<LanguageId>(["python", "javascript", "typescript", "tsx", "ruby", "erb"]);

/** True when the links between the files of this language can be read. */
export function hasReadableLinks(language: LanguageId): boolean {
  return WITH_IMPORTS.has(language) || WITH_INCLUDES.has(language) || NAMED_BY_PATH[language] !== undefined;
}

function namesIn(pattern: RegExp, source: string): string[] {
  return [...source.matchAll(pattern)].map(([, name = ""]) => name);
}

/** What a file needs from the others, kept without its text: a project never has to fit in memory. */
export interface FileReferences {
  fileName: string;
  /** Finds the files once all of them are known. */
  resolve(project: LinkIndex): string[];
}

/** The files of the project, found by their whole path or by its end. */
export class LinkIndex {
  readonly fileNames: ReadonlySet<string>;
  private readonly byBaseName = new Map<string, string[]>();

  constructor(readonly root: string, fileNames: Iterable<string>) {
    this.fileNames = new Set(fileNames);
    this.fileNames.forEach((fileName) => addToList(this.byBaseName, path.basename(fileName), fileName));
  }

  /** The only file whose path ends this way, or undefined when there is none or several. */
  endingWith(name: string): string | undefined {
    const ending = path.sep + path.normalize(name);
    const matches = (this.byBaseName.get(path.basename(name)) ?? []).filter((fileName) => (path.sep + path.relative(this.root, fileName)).endsWith(ending));
    return matches.length === 1 ? matches[0] : undefined;
  }
}

/** Reads what a file uses. */
export function readReferences({ fileName, source, language }: SourceFile): FileReferences {
  if (WITH_IMPORTS.has(language.id)) {
    const imports = readImports(source, language);
    return { fileName, resolve: ({ root, fileNames }) => resolveImports(root, fileName, imports, language, fileNames) };
  }
  if (WITH_INCLUDES.has(language.id)) {
    const included = namesIn(INCLUDE, source);
    return {
      fileName,
      resolve: (project) => included.flatMap((name) => {
        const nearby = path.resolve(path.dirname(fileName), name);
        return project.fileNames.has(nearby) ? nearby : project.endingWith(name.replace(/^(\.\.?[\\/])+/, "")) ?? [];
      }),
    };
  }
  const named = NAMED_BY_PATH[language.id];
  const names = named ? namesIn(named.pattern, source).map((name) => name.split(named.separator).join("/")) : [];
  return {
    fileName,
    resolve: (project) => names.flatMap((name) => named?.extensions.map((extension) => project.endingWith(name + extension)).find((found) => found) ?? []),
  };
}

export interface FileLinks {
  /** Files of the project that this file uses. */
  uses: string[];
  /** Files of the project that use this file. */
  usedBy: string[];
}

export function linkFiles(root: string, references: readonly FileReferences[]): Map<string, FileLinks> {
  const project = new LinkIndex(root, references.map(({ fileName }) => fileName));
  const links = new Map(references.map(({ fileName }) => [fileName, { uses: [], usedBy: [] } as FileLinks]));
  for (const reference of references) {
    const used = new Set(reference.resolve(project));
    used.delete(reference.fileName);
    for (const fileName of used) {
      links.get(reference.fileName)?.uses.push(fileName);
      links.get(fileName)?.usedBy.push(reference.fileName);
    }
  }
  return links;
}
