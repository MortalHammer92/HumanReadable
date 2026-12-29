import * as path from "node:path";
import { codeLineCount, walk } from "../syntax";
import type { Rule } from "../types";

export const LONG_FILE_RULE_ID = "HR007";
export const DEFAULT_MAX_FILE_LINES = 500;
// Below this, a long file is a table of values or a list of declarations: people search it, they do not read it.
const MIN_FUNCTIONS = 5;

/**
 * HR007 long-file: flags files that hold too much code to find one's way around. AI tools keep adding
 * to the file they are working on, where a person would open a new one. Test files are left alone.
 */
export function createLongFileRule(maxLines: number = DEFAULT_MAX_FILE_LINES): Rule {
  return {
    id: LONG_FILE_RULE_ID,
    name: "long-file",
    description: `Files should not be longer than ${maxLines} lines of code.`,
    check(root, { language, isTestFile, fileName }) {
      const total = root.endPosition.row + 1;
      if (isTestFile || total <= maxLines) {
        return [];
      }
      const functionTotal = [...walk(root)].filter((node) => language.functionTypes.includes(node.type)).length;
      const length = functionTotal < MIN_FUNCTIONS ? 0 : codeLineCount(root, language, true);
      if (length <= maxLines) {
        return [];
      }
      const firstLine = root.text.split("\n")[0] ?? "";
      return [{
        ruleId: LONG_FILE_RULE_ID,
        ruleName: "long-file",
        severity: "warning",
        message:
          `File "${path.basename(fileName ?? "this file")}" has ${length} lines of code (limit: ${maxLines}). ` +
          "Finding something in it takes time: move the functions that belong together into files of their own.",
        excess: length / maxLines,
        start: { row: 0, column: 0 },
        end: { row: 0, column: Math.max(firstLine.trimEnd().length, 1) },
      }];
    },
  };
}
