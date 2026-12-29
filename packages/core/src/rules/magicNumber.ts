import { isInside, sameNode, walk } from "../syntax";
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
  return language.namedValueSites
    .filter((site) => site.nodeType === parent.type && (!site.isLabeled || parent.namedChildren.length > 1))
    .some((site) => site.field === undefined || sameNode(parent.childForFieldName(site.field), placed));
}

// Lists of values, whatever each language calls them.
const COLLECTION = /^(list|tuple|set|dictionary|array|array_expression|array_literal|hash|literal_value|initializer_list|array_initializer|initializer_expression|collection_literal|array_creation_expression)$/;
// What can stand between a number and its list: a pair, a sign, Go's or PHP's wrapping of each element.
const COLLECTION_PART = /^(pair|keyed_element|literal_element|array_element_initializer|unary_.*|unary|initializer_pair)$/;
const CALCULATION = /^(binary_operator|binary_expression|binary|conditional_expression|ternary_expression|conditional|parenthesized_expression|parenthesized_statements|unary_.*|unary|prefix_expression|.*(multiplicative|additive|infix)_expression)$/;
// The number is one of two values, or a limit, of something that has a name: `limit = is_admin ? 50 : 20`, `length = 6..128`.
const CHOICE = /^(conditional|conditional_expression|ternary_expression|range|range_expression)$/;
const DURATION_OR_SIZE = /^(second|minute|hour|day|week|month|year|kilobyte|megabyte|gigabyte)s?$/;
// `ENV.fetch("PORT", 3000)`, `os.getenv("PORT", 3000)`: the first argument names the second one.
const READS_SETTING = /(^|[.:>])(fetch|get|getenv|getOrDefault|get_or_default|dig|env)$/i;
const ARGUMENTS = /^(argument_list|arguments)$/;
const NAME_AS_TEXT = /^(string|string_literal|simple_symbol|interpreted_string_literal|encapsed_string)$/;
const IS_CIRCLE = /^(180|360)(\.0+)?$/;
const CONFIG_FOLDER = /(^|[\\/])config[\\/]/;
const CONSTANT_NAME = /^[A-Z][A-Z0-9_]+$/;
const CONSTANT_DECLARATION = /^const_(spec|item|element)$/;
const SHIFT = /^>>>?$|^<<$/;
const BIT_OPERATION = /^[&|^]$/;
const HEXADECIMAL = /^0x/i;
// Octal numbers are file permissions, almost always.
const OCTAL = /^0o?[0-7]{3,4}$/i;
const HTTP_STATUS = /^[1-5]\d\d$/;
const COMPARISON = /comparison_operator|^binary/;

/**
 * The numbers of the code, without the ones of tables: `[27, 91, 49]`, `{404: "Not found"}`. Naming each value
 * would hide the table. Going down from the table, instead of up from each number, keeps huge tables quick to read.
 */
function* numbersOutsideTables(node: CodeNode, language: LanguageSpec, isInTable = false): Generator<CodeNode> {
  if (language.numberTypes.includes(node.type)) {
    if (!isInTable) {
      yield node;
    }
    return;
  }
  const children = node.namedChildren;
  const holdsValues = COLLECTION.test(node.type) ? children.length > 1 : isInTable && COLLECTION_PART.test(node.type);
  for (const child of children) {
    yield* numbersOutsideTables(child, language, holdsValues);
  }
}

function holdsOnlyNumbers(node: CodeNode, language: LanguageSpec): boolean {
  return [...walk(node)].every((inside) => inside.namedChildren.length > 0 || language.numberTypes.includes(inside.type));
}

/** True when the whole calculation gets a name: `DAY = 24 * 60 * 60`, `BUFFER = 1024 * 64 if IS_WINDOWS else 1024`. */
function isInNamedCalculation(node: CodeNode, language: LanguageSpec): boolean {
  let calculation = node;
  while (calculation.parent && CALCULATION.test(calculation.parent.type)) {
    calculation = calculation.parent;
  }
  const place = calculation.parent;
  if (!place || !isNamedOnTheSpot(calculation, language)) {
    return false;
  }
  const name = place.childForFieldName("left") ?? place.childForFieldName("name") ?? place.childForFieldName("declarator");
  return CONSTANT_DECLARATION.test(place.type) || CONSTANT_NAME.test(name?.text ?? "") || holdsOnlyNumbers(calculation, language);
}

/** True for numbers that speak for themselves next to their operator: shifts, bit masks, HTTP statuses, permissions. */
function isClearFromOperator(node: CodeNode): boolean {
  const parent = node.parent;
  const operator = parent?.childForFieldName("operator")?.text ?? "";
  const isMask = BIT_OPERATION.test(operator) && HEXADECIMAL.test(node.text);
  const isStatus = HTTP_STATUS.test(node.text) && COMPARISON.test(parent?.type ?? "") && /status|code/i.test(parent?.text ?? "");
  return SHIFT.test(operator) || isMask || isStatus || OCTAL.test(node.text);
}

/** `30.minutes` as a whole, or the number alone when no unit follows it. */
function withUnit(node: CodeNode): CodeNode {
  const { parent } = node;
  const isMeasured = parent?.type === "call" && sameNode(parent.childForFieldName("receiver"), node) && DURATION_OR_SIZE.test(parent.childForFieldName("method")?.text ?? "");
  return isMeasured ? parent : node;
}

/** True for one of the values that a setting or a variable can take, right where it gets its name. */
function isNamedChoice(node: CodeNode, language: LanguageSpec): boolean {
  const measured = withUnit(node);
  const { parent } = measured;
  const isChoice = parent !== null && CHOICE.test(parent.type) && !sameNode(parent.childForFieldName("condition"), measured);
  return isNamedOnTheSpot(isChoice ? parent : measured, language);
}

/** True when the call itself says what the number is: a default value read by name, or a line of a Ruby settings file, like `threads 3`. */
function isNamedByCall(node: CodeNode, language: LanguageSpec, fileName: string): boolean {
  const givenValues = node.parent;
  const call = givenValues?.parent;
  if (!givenValues || !call || !ARGUMENTS.test(givenValues.type)) {
    return false;
  }
  const callee = call.childForFieldName("function")?.text ?? call.childForFieldName("method")?.text ?? call.childForFieldName("name")?.text ?? "";
  const [first] = givenValues.namedChildren;
  const isDefault = READS_SETTING.test(callee) && first !== undefined && NAME_AS_TEXT.test(first.type) && sameNode(givenValues.namedChildren[1], node);
  const isSettingLine = language.id === "ruby" && CONFIG_FOLDER.test(fileName) && call.childForFieldName("receiver") === null;
  return isDefault || isSettingLine;
}

/** The version of a Rails migration (`Migration[8.1]`), or the half turn that converts degrees. */
function isConvention(node: CodeNode): boolean {
  let calculation = node;
  while (calculation.parent && CALCULATION.test(calculation.parent.type)) {
    calculation = calculation.parent;
  }
  return isInside(node, ["superclass"]) || (IS_CIRCLE.test(node.text) && /\bpi\b/i.test(calculation.text));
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
    check(root, { language, isTestFile, fileName = "" }) {
      const issues: Issue[] = [];
      if (isTestFile) {
        // Numbers in tests are sample data: naming each of them would make tests harder to read.
        return issues;
      }
      for (const node of numbersOutsideTables(root, language)) {
        const placed = outermostWrapper(node, language);
        const written = writtenNumber(node, language);
        const signedNumber = readSignedNumber(node, written);
        if (allowed.has(signedNumber) || isNamedOnTheSpot(placed, language) || isInside(node, language.typeContextTypes)) {
          continue;
        }
        if (isInNamedCalculation(node, language) || isClearFromOperator(node) || isNamedChoice(written, language) || isNamedByCall(written, language, fileName) || isConvention(node)) {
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
