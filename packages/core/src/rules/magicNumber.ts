import { sameNode, walk } from "../syntax";
import type { CodeNode, Issue, LanguageSpec, Rule } from "../types";

export const MAGIC_NUMBER_RULE_ID = "HR004";

/** Numbers that read the same to everyone: counting from zero or one, halves, doubles, percentages. */
export const DEFAULT_ALLOWED_NUMBERS: readonly number[] = [-1, 0, 1, 2, 10, 100];

/** Reads the value of a number literal, with its minus sign if it has one. */
function readSignedNumber(literal: CodeNode, outermost: CodeNode): number {
  const digits = literal.text.replace(/[_']/g, "").replace(/[iuf](8|16|32|64|128|size)$/, "");
  // Type suffixes such as 10L, 2.0f, 9.99m or 3n do not change the value (hex digits are kept).
  const plain = /^0x/i.test(digits) ? digits : digits.replace(/[lLjJnNfFdDmMuU]+$/, "");
  const magnitude = Number(plain);
  return outermost.text.trimStart().startsWith("-") ? -magnitude : magnitude;
}

/** Climbs from the number through minus signs and parentheses: `-(5)` is still the number 5's place. */
function outermostWrapper(literal: CodeNode, language: LanguageSpec): CodeNode {
  let current = literal;
  while (current.parent && language.numberWrapperTypes.includes(current.parent.type)) {
    current = current.parent;
  }
  return current;
}

/** The number with its minus sign and parentheses, but not the other numbers of a list like `return -1, 5`. */
function writtenNumber(literal: CodeNode, language: LanguageSpec): CodeNode {
  let current = literal;
  while (current.parent && language.numberWrapperTypes.includes(current.parent.type) && current.parent.namedChildren.length === 1) {
    current = current.parent;
  }
  return current;
}

/** True when the number is given a name right where it appears: `VAT_RATE = 0.2`, `round(x, digits=2)`. */
function isNamedOnTheSpot(placed: CodeNode, language: LanguageSpec): boolean {
  const parent = placed.parent;
  if (!parent) {
    return false;
  }
  return language.namedValueSites.some(
    (site) =>
      site.nodeType === parent.type &&
      (site.field === undefined || sameNode(parent.childForFieldName(site.field), placed)) &&
      (!site.isLabeled || parent.namedChildren.length > 1),
  );
}

/** True when the number is part of a type, not a value: `type Level = 1 | 2` in TypeScript. */
function isInTypeContext(node: CodeNode, language: LanguageSpec): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (language.typeContextTypes.includes(current.type)) {
      return true;
    }
  }
  return false;
}

/**
 * HR004 magic-number: flags numbers written straight into the logic, like `subtotal * 0.2` or
 * `if retries > 3`. A reader cannot tell what they stand for, and changing one means finding every
 * copy. Numbers that get a name where they appear (`VAT_RATE = 0.2`, `{ timeout: 5000 }`,
 * `round(x, digits=2)`) and everyday numbers like 0, 1 or 100 are accepted.
 */
export function createMagicNumberRule(allowedNumbers: readonly number[] = DEFAULT_ALLOWED_NUMBERS): Rule {
  const allowed = new Set(allowedNumbers);
  return {
    id: MAGIC_NUMBER_RULE_ID,
    name: "magic-number",
    description: "Numbers in the logic should have a name that says what they stand for.",
    check(root, { language, isTestFile }) {
      const issues: Issue[] = [];
      if (isTestFile) {
        // Numbers in tests are sample data: naming each of them would make tests harder to read.
        return issues;
      }
      for (const node of walk(root)) {
        if (!language.numberTypes.includes(node.type)) {
          continue;
        }
        const placed = outermostWrapper(node, language);
        const written = writtenNumber(node, language);
        const signedNumber = readSignedNumber(node, written);
        if (allowed.has(signedNumber) || isNamedOnTheSpot(placed, language) || isInTypeContext(node, language)) {
          continue;
        }
        const shown = written.text;
        issues.push({
          ruleId: MAGIC_NUMBER_RULE_ID,
          ruleName: "magic-number",
          severity: "info",
          message:
            `The number ${shown} has no name: a reader cannot tell what it stands for. ` +
            `Store it in a constant with a clear name (for example VAT_RATE = 0.2) and use the constant here.`,
          start: written.startPosition,
          end: written.endPosition,
        });
      }
      return issues;
    },
  };
}
