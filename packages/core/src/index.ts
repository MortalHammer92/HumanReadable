export { analyzeSource, createRules } from "./analyze";
export type { AnalyzeOptions } from "./analyze";
export {
  CONFIG_FILE_NAME,
  ConfigError,
  configToAnalyzeOptions,
  findConfig,
  acceptInProject,
  addFolderTo,
  isProtected,
  turnRuleOff,
  isIgnored,
  mergeAnalyzeOptions,
  readConfig,
  validateConfig,
} from "./config";
export type { UndoSetting } from "./config";
export type { LoadedConfig, ProjectConfig, StyleProfile } from "./config";
export { analyzableSource, erbToRuby } from "./template";
export { DEFAULT_MIN_DUPLICATE_LINES, DUPLICATE_CODE_RULE_ID, duplicateIssues, findDuplicateFunctions, functionFingerprints } from "./duplicates";
export type { FunctionCopy, FunctionFingerprint, SourceFile } from "./duplicates";
export { AnalysisCache, CACHE_FORMAT } from "./cache";
export type { FileAnalysis } from "./cache";
export { MAX_ANALYZED_CHARACTERS, skipReason } from "./handwritten";
export { analyzeProject } from "./project";
export type { FileReport, ProjectReport, SkippedFile } from "./project";
export { buildStyleProfile, countNameHabits, emptyHabits } from "./profile";
export type { NameHabits } from "./profile";
export { fileScore, PERFECT_SCORE, projectScore } from "./score";
export { applyEdits, compatibleFixes } from "./fixes/edits";
export { fixSource } from "./fixes/fixSource";
export { agentPrompt, agentReport, toAgentTasks } from "./agent";
export { canBeRemoved, chosenItems, cleanupChanges, cleanupKey, planCleanup } from "./cleanup";
export { applySafeCleanup, CLEANUP_COMMIT_MESSAGE, readOtherFiles } from "./cleanupApply";
export type { AppliedCleanup } from "./cleanupApply";
export { changedFiles, gitIgnoredFiles, gitNotReady } from "./git";
export { testRunner } from "./checkedChange";
export type { RunTests } from "./checkedChange";
export { applySafeFixesInCommit, FIX_COMMIT_MESSAGE } from "./projectFix";
export type { AppliedProjectFixes } from "./projectFix";
export { findAllFiles, IGNORED_DIRECTORIES } from "./files";
export type { CleanupInput, CleanupItem, CleanupResult, Confidence, OtherFile } from "./cleanup";
export { readImports, resolveImports } from "./imports";
export { hasSyntaxError, useBundledWasm } from "./parser";
export type { AgentTask } from "./agent";
export type { FixResult } from "./fixes/fixSource";
export { guardClauseInLoop, mergeNestedIf } from "./fixes/nesting";
export { CONSTANT_NAME, extractConstant } from "./fixes/constant";
export { unifiedDiff } from "./diff";
export { DUPLICATE_MARKUP_RULE_ID, duplicateMarkupIssues, extractPartial, findRepeatedMarkup, MIN_PARTIAL_LINES, PARTIAL_NAME } from "./partials";
export type { MarkupCopy, PartialExtraction } from "./partials";
export { isTestFile, LANGUAGES, languageFromFileName } from "./languages";
export { createDeepNestingRule, DEEP_NESTING_RULE_ID, DEFAULT_MAX_NESTING_DEPTH } from "./rules/deepNesting";
export {
  createLongFunctionRule,
  DEFAULT_MAX_FUNCTION_LINES,
  LONG_FUNCTION_RULE_ID,
} from "./rules/longFunction";
export { createLongFileRule, DEFAULT_MAX_FILE_LINES, LONG_FILE_RULE_ID } from "./rules/longFile";
export { COMMENTED_CODE_RULE_ID, createCommentedCodeRule } from "./rules/commentedCode";
export { COMPLEX_CONDITION_RULE_ID, createComplexConditionRule } from "./rules/complexCondition";
export { createEmptyTestRule, EMPTY_TEST_RULE_ID } from "./rules/emptyTest";
export { createHistoryCommentRule, HISTORY_COMMENT_RULE_ID } from "./rules/historyComment";
export { createPlaceholderCodeRule, PLACEHOLDER_CODE_RULE_ID } from "./rules/placeholderCode";
export { createManyParametersRule, DEFAULT_MAX_PARAMETERS, MANY_PARAMETERS_RULE_ID } from "./rules/manyParameters";
export { createSilentErrorRule, SILENT_ERROR_RULE_ID } from "./rules/silentError";
export { createUnusedNameRule, UNUSED_NAME_RULE_ID } from "./rules/unusedName";
export { createMagicNumberRule, DEFAULT_ALLOWED_NUMBERS, MAGIC_NUMBER_RULE_ID } from "./rules/magicNumber";
export { convertName, createNamingStyleRule, NAMING_STYLE_RULE_ID, nameStyle } from "./rules/namingStyle";
export { createMixedLanguageRule, MIXED_LANGUAGE_RULE_ID, nameLanguage } from "./rules/mixedLanguage";
export { createRedundantCommentRule, REDUNDANT_COMMENT_RULE_ID, repeatsCode } from "./rules/redundantComment";
export { collectDeclaredNames, createVagueNameRule, explainVagueName, splitWords, VAGUE_NAME_RULE_ID } from "./rules/vagueName";
export type {
  CodeNode,
  DeclarationSite,
  Fix,
  Issue,
  LanguageId,
  LanguageSpec,
  NameKind,
  NameStyle,
  Point,
  Rule,
  RuleContext,
  Severity,
  TextEdit,
} from "./types";
export { areAgentsConnected, connectAgents, disconnectAgents, noteFiles, saveDiagnosis } from "./agentFiles";
export { BRIEF_FILE, buildDiagnosis, DIAGNOSIS_FILE, DIAGNOSIS_FOLDER, firstStatement, ISSUE_LIST_FILE } from "./diagnosis";
export type { Diagnosis } from "./diagnosis";
export { isProvenFix } from "./fixes/fixSource";
export { addHooks, AGENT_NAMES, hookedAgents, hookFile, removeHooks, writeAgentPrograms } from "./agentHooks";
export type { AgentName } from "./agentHooks";
export { findCopyFolders } from "./copyFolders";
export type { CopyFolder } from "./copyFolders";
export { addedIssues } from "./addedIssues";
export { checkEdit, editedFiles } from "./editCheck";
export type { ToolReport } from "./editCheck";
export { recentChanges } from "./git";
export { acceptedFrom, commonCauses } from "./causes";
export type { Cause } from "./causes";
export { nextSteps } from "./nextSteps";
export type { NextStep } from "./nextSteps";
export { BASELINE_FILE, onlyNewIssues, readBaseline, saveBaseline } from "./baseline";
export type { Baseline } from "./baseline";
export { compareWithRevision } from "./since";
export type { RevisionComparison } from "./since";
export { reviewChanges, reviewMarkdown } from "./review";
export type { Review } from "./review";
export { buildGuide, guideMarkdown } from "./guide";
export type { GuideFile, GuideFolder, ProjectGuide, ReadingStep } from "./guide";
export { byPriority, filePriority, withChangeCounts } from "./priority";
export { pathKey } from "./files";
export { runAgentCommand } from "./agentCommands";
