import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { AnalyzeOptions } from "./analyze";
import { DEFAULT_ALLOWED_NUMBERS } from "./rules/magicNumber";
import type { LanguageId } from "./types";

export const CONFIG_FILE_NAME = ".humanreadable.json";

/** The habits of a project, written by `humanreadable init` and used by the consistency rules. */
export interface StyleProfile {
  /** Naming style used for functions and variables, per language: some JavaScript projects use snake_case. */
  naming?: Partial<Record<LanguageId, "snake_case" | "camelCase">>;
  /** Language the names are written in. Mixing languages in one project makes names harder to guess. */
  naturalLanguage?: "english" | "french";
}

/** Content of a `.humanreadable.json` file. Every field is optional. */
export interface ProjectConfig {
  /** Turns rules off, by id or by name: `{ "HR004": "off", "vague-name": "off" }`. */
  rules?: Record<string, "on" | "off">;
  maxFunctionLines?: number;
  maxFileLines?: number;
  maxParameters?: number;
  maxNestingDepth?: number;
  allowedNames?: string[];
  allowedNumbers?: number[];
  /** Files and folders to skip, written like .gitignore lines: `legacy/`, `*.min.js`, `scripts/**`. */
  ignore?: string[];
  /** Files and folders that are checked but that nothing may change, written like `ignore`: vendored code, audited files… */
  protected?: string[];
  /** Command that runs the tests of the project, before and after "Fix the project" and the cleanup: `npm test`. */
  testCommand?: string;
  style?: StyleProfile;
}

export interface LoadedConfig {
  /** Folder that holds the config file: `ignore` patterns are relative to it. */
  directory: string;
  filePath: string;
  config: ProjectConfig;
}

/** A config file that cannot be read: the message says which file and what is wrong. */
export class ConfigError extends Error {}

const KNOWN_KEYS = new Set([
  "rules",
  "maxFunctionLines",
  "maxFileLines",
  "maxParameters",
  "maxNestingDepth",
  "allowedNames",
  "allowedNumbers",
  "ignore",
  "protected",
  "testCommand",
  "style",
  "$schema",
]);

/** Checks the shape of a parsed config, so that a typo gives a clear message instead of being ignored. */
export function validateConfig(parsed: unknown, filePath: string): ProjectConfig {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ConfigError(`${filePath} must contain a JSON object, like { "maxFunctionLines": 50 }.`);
  }
  const unknownKey = Object.keys(parsed).find((key) => !KNOWN_KEYS.has(key));
  if (unknownKey) {
    throw new ConfigError(`${filePath}: unknown setting "${unknownKey}". Known settings: ${[...KNOWN_KEYS].join(", ")}.`);
  }
  const config = parsed as ProjectConfig;
  for (const key of ["maxFunctionLines", "maxFileLines", "maxParameters", "maxNestingDepth"] as const) {
    const limit = config[key];
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      throw new ConfigError(`${filePath}: "${key}" must be a whole number greater than 0.`);
    }
  }
  if (config.testCommand !== undefined && (typeof config.testCommand !== "string" || config.testCommand.trim() === "")) {
    throw new ConfigError(`${filePath}: "testCommand" must be a command, like "npm test".`);
  }
  return config;
}

/** Reads and checks one config file. */
export async function readConfig(filePath: string): Promise<ProjectConfig> {
  const text = await fs.readFile(filePath, "utf8");
  try {
    return validateConfig(JSON.parse(text), filePath);
  } catch (error) {
    if (error instanceof ConfigError) {
      throw error;
    }
    throw new ConfigError(`${filePath} is not valid JSON: ${(error as Error).message}`);
  }
}

/** Looks for `.humanreadable.json` in the folder of `startPath`, then in each parent folder. */
export async function findConfig(startPath: string): Promise<LoadedConfig | undefined> {
  const start = path.resolve(startPath);
  const stats = await fs.stat(start).catch(() => undefined);
  let directory = stats?.isDirectory() ? start : path.dirname(start);
  for (;;) {
    const filePath = path.join(directory, CONFIG_FILE_NAME);
    const exists = await fs.stat(filePath).then((found) => found.isFile()).catch(() => false);
    if (exists) {
      return { directory, filePath, config: await readConfig(filePath) };
    }
    const parent = path.dirname(directory);
    if (parent === directory) {
      return undefined;
    }
    directory = parent;
  }
}

/** Puts the settings back. Gives false, and changes nothing, when the file was changed since. */
export type UndoSetting = () => Promise<boolean>;

/** Changes the settings file of the project, creating it if needed. The settings not mentioned are kept. */
async function changeConfig(root: string, change: (config: ProjectConfig, directory: string) => ProjectConfig): Promise<UndoSetting> {
  const loaded = await findConfig(root);
  const directory = loaded?.directory ?? root;
  const config = { ...loaded?.config, ...change(loaded?.config ?? {}, directory) };
  const fileName = path.join(directory, CONFIG_FILE_NAME);
  const before = loaded ? await fs.readFile(fileName, "utf8") : undefined;
  const written = `${JSON.stringify(config, null, 2)}\n`;
  await fs.writeFile(fileName, written);
  return async () => {
    if ((await fs.readFile(fileName, "utf8").catch(() => undefined)) !== written) {
      return false;
    }
    await (before === undefined ? fs.unlink(fileName) : fs.writeFile(fileName, before));
    return true;
  };
}

/**
 * Adds a folder of the project to a list of its settings: `ignore` leaves it out of every analysis,
 * `protected` keeps checking it, but no fix changes it any more.
 */
export function addFolderTo(setting: "ignore" | "protected", root: string, folder: string): Promise<UndoSetting> {
  return changeConfig(root, (config, directory) => {
    const pattern = `${path.relative(directory, path.join(root, folder)).split(path.sep).join("/")}/`;
    return { [setting]: [...new Set([...(config[setting] ?? []), pattern])] };
  });
}

/** Accepts a name (HR003) or a number (HR004) everywhere in the project. */
export function acceptInProject(root: string, accepted: string | number): Promise<UndoSetting> {
  return changeConfig(root, (config) =>
    typeof accepted === "number"
      ? { allowedNumbers: [...new Set([...(config.allowedNumbers ?? DEFAULT_ALLOWED_NUMBERS), accepted])] }
      : { allowedNames: [...new Set([...(config.allowedNames ?? []), accepted])] },
  );
}

/** Turns a rule off for the whole project, e.g. HR102 when names in two languages are a choice. */
export function turnRuleOff(root: string, ruleId: string): Promise<UndoSetting> {
  return changeConfig(root, (config) => ({ rules: { ...config.rules, [ruleId]: "off" } }));
}

/** Turns a loaded config into analysis options. Fields left out keep the defaults. */
export function configToAnalyzeOptions({ config, directory }: Pick<LoadedConfig, "config" | "directory">): AnalyzeOptions {
  const disabledRules = Object.entries(config.rules ?? {})
    .filter(([, state]) => state === "off")
    .map(([rule]) => rule);
  return {
    maxFunctionLines: config.maxFunctionLines,
    maxFileLines: config.maxFileLines,
    maxParameters: config.maxParameters,
    maxNestingDepth: config.maxNestingDepth,
    allowedNames: config.allowedNames,
    allowedNumbers: config.allowedNumbers,
    disabledRules,
    style: config.style,
    ...(config.protected ? { protectedFiles: { directory, patterns: config.protected } } : {}),
  };
}

/** Combines option sets: later sets win, but only for the fields they actually set. */
export function mergeAnalyzeOptions(...optionSets: AnalyzeOptions[]): AnalyzeOptions {
  const merged: AnalyzeOptions = {};
  for (const options of optionSets) {
    for (const [key, setting] of Object.entries(options)) {
      if (setting !== undefined) {
        (merged as Record<string, unknown>)[key] = setting;
      }
    }
  }
  return merged;
}

/** Translates one .gitignore-like pattern into a regular expression on "/"-separated paths. */
function patternToRegExp(pattern: string): RegExp {
  let glob = pattern.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (glob.endsWith("/")) {
    glob += "**";
  }
  if (!glob.includes("/")) {
    // A bare name like `*.min.js` or `legacy` matches at any depth, as in .gitignore.
    glob = `**/${glob}`;
  }
  const source = glob
    .split(/(\*\*\/|\*\*|\*|\?)/)
    .map((part) => {
      switch (part) {
        case "**/":
          return "(?:.*/)?";
        case "**":
          return ".*";
        case "*":
          return "[^/]*";
        case "?":
          return "[^/]";
        default:
          return part.replace(/[.+^${}()|[\]\\]/g, "\\$&");
      }
    })
    .join("");
  return new RegExp(`^${source.replace(/^\//, "")}$`);
}

/** True when the file, or one of its folders, matches an `ignore` pattern of the config. */
export function isIgnored(filePath: string, configDirectory: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) {
    return false;
  }
  const relative = path.relative(configDirectory, path.resolve(filePath)).split(path.sep).join("/");
  if (relative.startsWith("..")) {
    return false;
  }
  const expressions = patterns.map(patternToRegExp);
  const parts = relative.split("/");
  // Check the file and each of its parent folders: `legacy` ignores everything inside legacy/.
  return parts.some((_, index) => {
    const candidate = parts.slice(0, index + 1).join("/");
    return expressions.some((expression) => expression.test(candidate));
  });
}

/** True when the project asks that nothing changes this file. */
export function isProtected(fileName: string | undefined, options: AnalyzeOptions): boolean {
  const { protectedFiles } = options;
  return fileName !== undefined && protectedFiles !== undefined && isIgnored(fileName, protectedFiles.directory, protectedFiles.patterns);
}
