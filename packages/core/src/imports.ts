import * as path from "node:path";
import { addToList } from "./duplicates";
import type { LanguageSpec } from "./types";

/** What a file says about the other files it uses. */
export interface FileImports {
  /** Specifiers as written: `./cart`, `orders.shipping`, `../lib/tax`. */
  specifiers: string[];
  /** Python modules imported by name from a package: `from orders import shipping` → `orders.shipping`. */
  submodules: string[];
  /** True when the file loads code from a name computed at run time: such files can use anything. */
  dynamic: boolean;
}

const PYTHON_FROM = /^\s*from\s+(\.*[\w.]*)\s+import\s+\(?([^\n#)]+)/gm;
const PYTHON_IMPORT = /^\s*import\s+([\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+(?:\s+as\s+\w+)?)*)/gm;
const PYTHON_DYNAMIC = /\bimportlib\.import_module\(|\b__import__\(/;
const JAVASCRIPT_STATIC = /(?:\bimport|\bexport)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g;
const JAVASCRIPT_DYNAMIC = /\b(?:require|import)\(\s*[^'"\s)]/;
const RUBY_REQUIRE = /\brequire(_relative)?\s*\(?\s*['"]([^'"]+)['"]/g;

function matchesOf(pattern: RegExp, text: string): RegExpExecArray[] {
  return [...text.matchAll(new RegExp(pattern.source, pattern.flags))];
}

/** Reads the import lines of a file. Plain text matching is enough: import lines follow a strict shape. */
/** Removes `as alias` from each name of an import list: `a as b, c` → ["a", "c"]. */
function importedNames(importList: string): string[] {
  return importList.split(",").map((part) => part.trim().split(/\s+as\s+/)[0] ?? "");
}

function readPythonImports(source: string): FileImports {
  const specifiers: string[] = [];
  const submodules: string[] = [];
  for (const [, from = "", names = ""] of matchesOf(PYTHON_FROM, source)) {
    specifiers.push(from);
    // `from orders import shipping` may import the module orders.shipping, not just a name.
    const words = importedNames(names).filter((name) => /^\w+$/.test(name));
    submodules.push(...words.map((name) => (from.endsWith(".") ? `${from}${name}` : `${from}.${name}`)));
  }
  for (const [, modules = ""] of matchesOf(PYTHON_IMPORT, source)) {
    specifiers.push(...importedNames(modules));
  }
  return { specifiers, submodules, dynamic: PYTHON_DYNAMIC.test(source) };
}

export function readImports(source: string, language: LanguageSpec): FileImports {
  if (language.id === "python") {
    return readPythonImports(source);
  }
  if (language.id === "ruby" || language.id === "erb") {
    const specifiers = matchesOf(RUBY_REQUIRE, source).map(([, relative, target = ""]) => (relative ? `./${target}` : target));
    return { specifiers, submodules: [], dynamic: false };
  }
  const specifiers = matchesOf(JAVASCRIPT_STATIC, source).map(([, from, bare, call]) => from ?? bare ?? call ?? "");
  return { specifiers, submodules: [], dynamic: JAVASCRIPT_DYNAMIC.test(source) };
}

const JAVASCRIPT_EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];

/** The names under which other Python files can import this file: `src/orders/shipping.py` → `orders.shipping`, `src.orders.shipping`, `shipping`. */
function pythonModuleNames(relativePath: string): string[] {
  const withoutExtension = relativePath.replace(/\.py$/, "").replace(/\/__init__$/, "");
  const parts = withoutExtension.split("/");
  return parts.map((_, index) => parts.slice(index).join("."));
}

/** Absolute Python module name of a relative import (`.shipping` from `orders/cart.py` → `orders.shipping`). */
function absolutePythonModule(specifier: string, importerRelative: string): string {
  const dots = /^\.*/.exec(specifier)?.[0].length ?? 0;
  if (dots === 0) {
    return specifier;
  }
  const packageParts = importerRelative.split("/").slice(0, -1);
  const base = packageParts.slice(0, packageParts.length - (dots - 1));
  return [...base, specifier.slice(dots)].filter((part) => part !== "").join(".");
}

// One index per project: building it again for each importing file would take minutes on a large project.
const pythonIndexes = new WeakMap<ReadonlySet<string>, Map<string, string[]>>();

/** The Python files of the project by module name, e.g. "shop.cart" for shop/cart.py. */
function pythonModuleIndex(root: string, projectFiles: ReadonlySet<string>): Map<string, string[]> {
  let index = pythonIndexes.get(projectFiles);
  if (!index) {
    index = new Map();
    for (const file of [...projectFiles].filter((fileName) => fileName.endsWith(".py"))) {
      // When the folder is itself a package, its files import each other with its name: `from babel.core import …`.
      const fullName = [path.basename(root), ...path.relative(root, file).split(path.sep)].join("/");
      for (const name of pythonModuleNames(fullName)) {
        addToList(index, name, file);
      }
    }
    pythonIndexes.set(projectFiles, index);
  }
  return index;
}

/**
 * Finds which project files each import points to. Imports of installed packages (`react`,
 * `numpy`) point to no project file and are left out.
 */
export function resolveImports(
  root: string,
  importer: string,
  imports: FileImports,
  language: LanguageSpec,
  projectFiles: ReadonlySet<string>,
): string[] {
  const relativeImporter = path.relative(root, importer).split(path.sep).join("/");
  const found = new Set<string>();
  if (language.id === "python") {
    const wanted = new Set([...imports.specifiers, ...imports.submodules].map((specifier) => absolutePythonModule(specifier, relativeImporter)));
    const modules = pythonModuleIndex(root, projectFiles);
    wanted.forEach((name) => modules.get(name)?.forEach((file) => found.add(file)));
    return [...found];
  }
  const extensions = language.id === "ruby" || language.id === "erb" ? ["", ".rb"] : JAVASCRIPT_EXTENSIONS;
  for (const specifier of imports.specifiers) {
    const isRelative = specifier.startsWith(".");
    const bases = isRelative ? [path.resolve(path.dirname(importer), specifier)] : [path.join(root, specifier), path.join(root, "lib", specifier)];
    for (const base of bases) {
      // TypeScript files are imported under the name of the JavaScript file they become: `./cart.js` for cart.ts.
      const withoutExtension = base.replace(/\.[cm]?jsx?$/, "");
      const candidates = [base, ...(withoutExtension === base ? [] : [withoutExtension])].flatMap((name) => extensions.map((extension) => name + extension));
      const match = candidates.find((candidate) => projectFiles.has(candidate));
      if (match) {
        found.add(match);
      }
    }
  }
  return [...found];
}
