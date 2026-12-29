import { isTestFile } from "./languages";
import { withSyntaxTree } from "./parser";
import { analyzableSource } from "./template";
import { createCommentedCodeRule } from "./rules/commentedCode";
import { createComplexConditionRule } from "./rules/complexCondition";
import { createDeepNestingRule, DEFAULT_MAX_NESTING_DEPTH } from "./rules/deepNesting";
import { createEmptyTestRule } from "./rules/emptyTest";
import { createHistoryCommentRule } from "./rules/historyComment";
import { createLongFileRule, DEFAULT_MAX_FILE_LINES } from "./rules/longFile";
import { createLongFunctionRule, DEFAULT_MAX_FUNCTION_LINES } from "./rules/longFunction";
import { createMagicNumberRule, DEFAULT_ALLOWED_NUMBERS } from "./rules/magicNumber";
import { createManyParametersRule, DEFAULT_MAX_PARAMETERS } from "./rules/manyParameters";
import { createMixedLanguageRule } from "./rules/mixedLanguage";
import { createNamingStyleRule } from "./rules/namingStyle";
import { createPlaceholderCodeRule } from "./rules/placeholderCode";
import { createRedundantCommentRule } from "./rules/redundantComment";
import { createSilentErrorRule } from "./rules/silentError";
import { createUnusedNameRule } from "./rules/unusedName";
import { createVagueNameRule } from "./rules/vagueName";
import { isProtected, type StyleProfile } from "./config";
import type { Issue, LanguageSpec, Rule } from "./types";

export interface AnalyzeOptions {
  /** Path of the analyzed file. Test files get gentler rules (see RuleContext.isTestFile). */
  fileName?: string;
  /** Maximum number of lines in a function before HR001 flags it. */
  maxFunctionLines?: number;
  /** Maximum number of lines of code in a file before HR007 flags it. */
  maxFileLines?: number;
  /** How many values a function can need in the right order before HR009 flags it. */
  maxParameters?: number;
  /** Maximum nesting depth inside a function before HR002 flags it. */
  maxNestingDepth?: number;
  /** Names that HR003 must accept in this project, e.g. ["df"] in a data-science project. */
  allowedNames?: string[];
  /** Numbers that HR004 accepts without a name. Defaults to -1, 0, 1, 2, 10 and 100. */
  allowedNumbers?: number[];
  /** Rules to skip, by id ("HR004") or by name ("magic-number"). */
  disabledRules?: string[];
  /** Files that are checked but never changed: their issues come without a fix. */
  protectedFiles?: { directory: string; patterns: string[] };
  /** The project's habits, used by the consistency rules. */
  style?: StyleProfile;
}

export function createRules(options: AnalyzeOptions = {}): Rule[] {
  const disabled = new Set(options.disabledRules ?? []);
  return createAllRules(options).filter((rule) => !disabled.has(rule.id) && !disabled.has(rule.name));
}

function createAllRules(options: AnalyzeOptions): Rule[] {
  return [
    createLongFunctionRule(options.maxFunctionLines ?? DEFAULT_MAX_FUNCTION_LINES),
    createDeepNestingRule(options.maxNestingDepth ?? DEFAULT_MAX_NESTING_DEPTH),
    createVagueNameRule(options.allowedNames ?? []),
    createMagicNumberRule(options.allowedNumbers ?? DEFAULT_ALLOWED_NUMBERS),
    createRedundantCommentRule(),
    createUnusedNameRule(),
    createLongFileRule(options.maxFileLines ?? DEFAULT_MAX_FILE_LINES),
    createComplexConditionRule(),
    createManyParametersRule(options.maxParameters ?? DEFAULT_MAX_PARAMETERS),
    createCommentedCodeRule(),
    createSilentErrorRule(),
    createEmptyTestRule(),
    createHistoryCommentRule(),
    createPlaceholderCodeRule(),
    createNamingStyleRule(options.style),
    createMixedLanguageRule(options.style),
  ];
}

function byPosition(first: Issue, second: Issue): number {
  return first.start.row - second.start.row || first.start.column - second.start.column;
}

/** Runs every rule on one file's source code and returns the issues in reading order. */
export async function analyzeSource(
  source: string,
  language: LanguageSpec,
  options: AnalyzeOptions = {},
): Promise<Issue[]> {
  const rules = createRules(options);
  const context = { language, isTestFile: options.fileName ? isTestFile(options.fileName) : false, fileName: options.fileName };
  const issues = await withSyntaxTree(analyzableSource(source, language), language, (root) =>
    rules.flatMap((rule) => rule.check(root, context)).sort(byPosition),
  );
  return isProtected(options.fileName, options) ? issues.map(({ fix: _notOffered, ...issue }) => issue) : issues;
}
