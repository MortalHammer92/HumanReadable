import { walk } from "../syntax";
import type { CodeNode, Fix, Issue, LanguageSpec, Rule } from "../types";

export const COMMENTED_CODE_RULE_ID = "HR010";
// A single line can be an example or a value to remember.
const MIN_LINES = 3;

// What a line of code looks like. Each one is rare in a sentence.
const CODE_LINES = [
  /[;{]$/,
  /^[})\]]+[;,)]*$/,
  /^(var |let |const |int |float |double |string |bool |auto )?[\w.$@[\]'"]+\s*[-+*/|&]?=\s*\S/,
  /^[\w.$@]+(\.\w+|::\w+)*\(.*\)[;,]?$/,
  /^(if|elif|for|while|with|def|class|try|except|switch|unless|else if)\b.*[:{]$/,
  /^(else|try|finally|do|begin|end):?$/,
  /^(return|import|from \S+ import|raise|throw|yield|await|del|puts|print)\b\s*[\w('"$@[{.*]*.*$/,
];
// Lines meant to be read: an example, the output of a program, a note for a tool.
const EXPLAINS = /^(>>>|\$ |\.\.\.|e\.g|example|usage|note|todo|fixme|see |https?:)|\b(the|is|are|this|that|when|because|should|must|will|we|you|le|la|les|est|une|pour|dans)\b/i;

// `indent = current indentation` explains a name.
const WORDS_AFTER_EQUALS = /=\s*[a-z]+( [a-z]+)+[.,]?$/i;

function isCodeLine(line: string): boolean {
  return CODE_LINES.some((pattern) => pattern.test(line)) && !EXPLAINS.test(line) && !WORDS_AFTER_EQUALS.test(line);
}

/** The comments that stand alone on lines that follow each other, as one block each. */
function commentBlocks(root: CodeNode, language: LanguageSpec, lines: readonly string[]): CodeNode[][] {
  const blocks: CodeNode[][] = [];
  for (const node of walk(root)) {
    const isAlone = (lines[node.startPosition.row] ?? "").trim().startsWith(language.lineCommentPrefix);
    if (!language.commentTypes.includes(node.type) || !isAlone || !node.text.startsWith(language.lineCommentPrefix)) {
      continue;
    }
    const current = blocks[blocks.length - 1];
    if (current && current[current.length - 1]?.startPosition.row === node.startPosition.row - 1) {
      current.push(node);
    } else {
      blocks.push([node]);
    }
  }
  return blocks;
}

/** Offered with a preview, never applied alone: only a person knows whether this code still matters. */
function removal(first: CodeNode, last: CodeNode): Fix {
  const edit = { start: { row: first.startPosition.row, column: 0 }, end: { row: last.startPosition.row + 1, column: 0 }, newText: "" };
  return { title: "Remove this code: git still has it", safety: "structural", edits: [edit] };
}

/**
 * HR010 commented-code: flags code that was turned into comments. Nobody knows whether it can be
 * deleted, it is not updated with the rest, and git already keeps every earlier version.
 */
export function createCommentedCodeRule(): Rule {
  return {
    id: COMMENTED_CODE_RULE_ID,
    name: "commented-code",
    description: "Code that is no longer used should be deleted, not commented out.",
    check(root, { language }) {
      const issues: Issue[] = [];
      const lines = root.text.split("\n");
      for (const block of commentBlocks(root, language, lines)) {
        const written = block.map((node) => node.text.replace(/^[/#]+!?/, "").trim()).filter((line) => line !== "");
        const [first, last] = [block[0], block[block.length - 1]];
        if (!first || !last || written.length < MIN_LINES || !written.every(isCodeLine)) {
          continue;
        }
        issues.push({
          ruleId: COMMENTED_CODE_RULE_ID,
          ruleName: "commented-code",
          severity: "info",
          message:
            `These ${written.length} lines are code turned into comments. A reader wonders whether they still matter: ` +
            "delete them, git keeps every earlier version.",
          start: first.startPosition,
          end: first.endPosition,
          fix: language.template ? undefined : removal(first, last),
        });
      }
      return issues;
    },
  };
}
