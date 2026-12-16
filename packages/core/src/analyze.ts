import { isTestFile } from "./languages";
import { withSyntaxTree } from "./parser";
import { analyzableSource } from "./template";
import { createDeepNestingRule, DEFAULT_MAX_NESTING_DEPTH } from "./rules/deepNesting";
import { createLongFunctionRule, DEFAULT_MAX_FUNCTION_LINES } from "./rules/longFunction";
import { createMagicNumberRule, DEFAULT_ALLOWED_NUMBERS } from "./rules/magicNumber";
import { createMixedLanguageRule } from "./rules/mixedLanguage";
import { createNamingStyleRule } from "./rules/namingStyle";
import { createRedundantCommentRule } from "./rules/redundantComment";
import { createVagueNameRule } from "./rules/vagueName";
import type { StyleProfile } from "./config";
import type { Issue, LanguageSpec, Rule } from "./types";

export interface AnalyzeOptions {
  /** Path of the analyzed file. Test files get gentler rules (see RuleContext.isTestFile). */
  fileName?: string;
  /** Maximum number of lines in a function before HR001 flags it. */
  maxFunctionLines?: number;
  /** Maximum nesting depth inside a function before HR002 flags it. */
  maxNestingDepth?: number;
  /** Names that HR003 must accept in this project, e.g. ["df"] in a data-science project. */
  allowedNames?: string[];
  /** Numbers that HR004 accepts without a name. Defaults to -1, 0, 1, 2, 10 and 100. */
  allowedNumbers?: number[];
  /** Rules to skip, by id ("HR004") or by name ("magic-number"). */
  disabledRules?: string[];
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
  const context = { language, isTestFile: options.fileName ? isTestFile(options.fileName) : false };
  return withSyntaxTree(analyzableSource(source, language), language, (root) =>
    rules.flatMap((rule) => rule.check(root, context)).sort(byPosition),
  );
}
