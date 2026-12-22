import * as path from "node:path";
import { withSyntaxTree } from "./parser";
import { functionHeaderRange, functionName, lineCount, walk } from "./syntax";
import { analyzableSource } from "./template";
import type { CodeNode, Issue, LanguageSpec } from "./types";

export const DUPLICATE_CODE_RULE_ID = "HR103";
export const DEFAULT_MIN_DUPLICATE_LINES = 6;

export interface SourceFile {
  fileName: string;
  source: string;
  language: LanguageSpec;
}

export interface FunctionCopy {
  fileName: string;
  name: string;
  range: Pick<Issue, "start" | "end">;
}

/**
 * The shape of a function's code with every name and value replaced by a placeholder: two
 * functions with the same fingerprint do the same thing and differ only by their names and values.
 */
function fingerprint(functionNode: CodeNode, language: LanguageSpec): string {
  const body = functionNode.childForFieldName("body") ?? functionNode;
  const tokens: string[] = [];
  for (const node of walk(body)) {
    if (language.commentTypes.includes(node.type)) {
      continue;
    }
    const operator = node.childForFieldName("operator");
    if (node.namedChildren.length > 0) {
      tokens.push(operator ? `${node.type}${operator.text}` : node.type);
    } else if (language.identifierTypes.includes(node.type)) {
      tokens.push("name");
    } else if (language.numberTypes.includes(node.type) || node.type.includes("string")) {
      tokens.push("value");
    } else {
      tokens.push(node.type);
    }
  }
  return `${language.id}|${tokens.join(" ")}`;
}

/** A function's fingerprint, and where the function is. */
export type FunctionFingerprint = [string, FunctionCopy];

/** Lists the functions of a file that are long enough to be worth comparing, with their fingerprint. */
export async function functionFingerprints(file: SourceFile, minLines: number = DEFAULT_MIN_DUPLICATE_LINES): Promise<FunctionFingerprint[]> {
  return withSyntaxTree(analyzableSource(file.source, file.language), file.language, (root) => {
    const found: FunctionFingerprint[] = [];
    for (const node of walk(root)) {
      if (file.language.functionTypes.includes(node.type) && lineCount(node) >= minLines) {
        const copy = { fileName: file.fileName, name: functionName(node), range: functionHeaderRange(node) };
        found.push([fingerprint(node, file.language), copy]);
      }
    }
    return found;
  });
}

function describeCopy(copy: FunctionCopy, fromFile: string): string {
  const where = copy.fileName === fromFile ? "in this file" : `in ${path.basename(copy.fileName)}`;
  return `"${copy.name}" ${where} (line ${copy.range.start.row + 1})`;
}

/**
 * HR103 duplicate-code: finds functions that have the same code as another function of the
 * project, where only the names and values differ. AI tools often rewrite a helper instead of
 * reusing it; every copy then has to be fixed separately. Returns the issues of each file.
 */
export async function findDuplicateFunctions(
  files: readonly SourceFile[],
  minLines: number = DEFAULT_MIN_DUPLICATE_LINES,
): Promise<Map<string, Issue[]>> {
  const fingerprintsByFile: FunctionFingerprint[][] = [];
  for (const file of files) {
    fingerprintsByFile.push(await functionFingerprints(file, minLines));
  }
  return duplicateIssues(fingerprintsByFile);
}

function duplicateIssue(copy: FunctionCopy, copies: readonly FunctionCopy[]): Issue {
  const others = copies.filter((other) => other !== copy).map((other) => describeCopy(other, copy.fileName));
  return {
    ruleId: DUPLICATE_CODE_RULE_ID,
    ruleName: "duplicate-code",
    severity: "warning",
    message:
      `"${copy.name}" has the same code as ${others.join(", ")}: only names and values differ. ` +
      "Keep one version and call it from every place, so a fix only has to be made once.",
    ...copy.range,
  };
}

/** HR103 from fingerprints computed earlier (and possibly cached): the issues of each file. */
export function duplicateIssues(fingerprintsByFile: readonly (readonly FunctionFingerprint[])[]): Map<string, Issue[]> {
  const copiesByFingerprint = new Map<string, FunctionCopy[]>();
  for (const [print, copy] of fingerprintsByFile.flat()) {
    copiesByFingerprint.set(print, [...(copiesByFingerprint.get(print) ?? []), copy]);
  }
  const issuesByFile = new Map<string, Issue[]>();
  for (const copies of copiesByFingerprint.values()) {
    if (copies.length < 2) {
      continue;
    }
    for (const copy of copies) {
      issuesByFile.set(copy.fileName, [...(issuesByFile.get(copy.fileName) ?? []), duplicateIssue(copy, copies)]);
    }
  }
  return issuesByFile;
}
