// Proof that a fix keeps the program the same. A fix that cannot be proven safe is not offered.
import { withSyntaxTree } from "../parser";
import { walk } from "../syntax";
import { analyzableSource } from "../template";
import type { CodeNode, LanguageSpec } from "../types";

const TEXT_TYPE = /string|template|heredoc|text_block|nowdoc|raw_text|char_literal/;
// Jumps that a nesting fix may add.
const JUMP_TYPE = /^(continue|next)(_statement|_expression)?$/;

/** True for literals that hold text, whatever the language calls them. */
export function isTextLiteral(node: CodeNode): boolean {
  return TEXT_TYPE.test(node.type) && !node.type.endsWith("_type");
}

/** Text written over several lines contains its own indentation: moving it would change its content. */
export function holdsMultilineText(node: CodeNode): boolean {
  for (const inside of walk(node)) {
    if (isTextLiteral(inside) && inside.startPosition.row !== inside.endPosition.row) {
      return true;
    }
  }
  return false;
}

/** Everything a program says, without its layout and comments: names, numbers and texts, in order. */
function contentOf(root: CodeNode, language: LanguageSpec, withTexts: boolean): string[] {
  const content: string[] = [];
  for (const node of walk(root)) {
    if (language.commentTypes.includes(node.type) || JUMP_TYPE.test(node.type)) {
      continue;
    }
    if (node.namedChildren.length === 0 || (withTexts && isTextLiteral(node))) {
      content.push(node.text);
    }
  }
  return content;
}

// Ruby and PHP write signs in front of some names.
const VARIABLE_NAME = /^[$@]*[\p{L}_][\p{L}\p{N}_$]*$/u;

/** True when the only difference is that some names, at most `renameCount`, each became one new name. */
function onlyRenames(before: readonly string[], after: readonly string[], renameCount: number): boolean {
  const changed = before.flatMap((word, position) => (word === after[position] ? [] : [[word, after[position] ?? ""]]));
  const pairs = new Set(changed.map((words) => words.join(" ")));
  return before.length === after.length && pairs.size <= renameCount && changed.flat().every((word) => VARIABLE_NAME.test(word));
}

/**
 * Compares a file before and after some fixes of one rule, with the promise of that rule: removing
 * comments changes nothing else, renaming replaces names one for one, flattening moves code
 * without losing or altering any of it.
 */
export async function keepsProgram(ruleId: string, before: string, after: string, language: LanguageSpec, fixCount: number): Promise<boolean> {
  const isRenaming = ruleId === "HR101";
  const read = (source: string): Promise<string[]> =>
    withSyntaxTree(analyzableSource(source, language), language, (root) => contentOf(root, language, !isRenaming));
  const [original, changed] = [await read(before), await read(after)];
  if (isRenaming) {
    return onlyRenames(original, changed, fixCount);
  }
  // Flattening may write the words in another order; removing a comment may not.
  const compared = (words: string[]): string => (ruleId === "HR002" ? [...words].sort() : words).join("\n");
  return compared(original) === compared(changed);
}
