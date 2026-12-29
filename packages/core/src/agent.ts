import type { Issue } from "./types";

// What an AI agent should do for each rule, written as an instruction it can follow directly.
const INSTRUCTIONS: Record<string, string> = {
  HR001: "Split this function into smaller functions with names that say what each part does. Keep the behavior identical.",
  HR002: "Reduce the nesting: return or continue early, merge conditions, or move the inner part into a well-named function.",
  HR003: "Rename this to a name that says what it holds or does, based on how it is used. Update every use of the name.",
  HR004: "Move this number into a constant with a name that says what it stands for, declared near the top of the file, and use the constant.",
  HR005: "Delete this comment, or replace it with the reason behind the code (why, not what).",
  HR006: "Remove this import or variable. If its value comes from a call that does something (saves, sends, starts…), keep the call without the variable.",
  HR007: "Move the functions that belong together into new files, named after their subject, and update the imports. Keep the behavior identical.",
  HR008: "Put the condition, or each of its groups, in a variable or a small function whose name says what is being checked. Keep the order: a later part may rely on an earlier one.",
  HR009: "Group the values that go together in an object, or give the usual ones a default. Update every call.",
  HR010: "Delete this commented-out code after checking that nothing says to keep it. Git still has it.",
  HR011: "Handle the error, or keep ignoring it and say in a comment why that is right. Do not guess the reason: ask when the code does not tell.",
  HR012: "Compare the result of this test with what is expected. If you do not know what is expected, ask: a guess would make the test lie.",
  HR013: "Rewrite this comment to explain the code as it is now, or delete it when the code is clear. Git keeps the history.",
  HR014: "Write the real code. If something is missing to do so, ask for it, and meanwhile make this place fail with a clear message instead of a fake result.",
  HR101: "Rename this to the style the message gives, and update every use of the name.",
  HR102: "Rename this so that every name in the file uses the same human language as the rest of the code.",
  HR103: "Keep a single version of this function in a shared place and call it from every place that had a copy.",
  HR104: "Move this repeated markup into a partial and render it from every place, passing the values it needs.",
};

/** What to do about the issues of a rule. */
export function instructionFor(ruleId: string): string {
  return INSTRUCTIONS[ruleId] ?? "Rewrite this part so that a person can read it easily.";
}

const GENERAL_INSTRUCTIONS =
  "Fix each issue below without changing what the program does. Apply the automatic fixes first " +
  "(`humanreadable fix`), then handle the rest by hand, then run `humanreadable scan` again to check.";

export interface AgentTask {
  file: string;
  line: number;
  column: number;
  rule: string;
  problem: string;
  instruction: string;
  /** Set when `humanreadable fix` can solve this issue on its own. */
  automaticFix?: string;
}

/** Turns issues into short, direct tasks for an AI coding agent. Lines and columns start at 1. */
export function toAgentTasks(file: string, issues: readonly Issue[]): AgentTask[] {
  return issues.map((issue) => ({
    file,
    line: issue.start.row + 1,
    column: issue.start.column + 1,
    rule: `${issue.ruleId} ${issue.ruleName}`,
    problem: issue.message,
    instruction: instructionFor(issue.ruleId),
    ...(issue.fix?.safety === "safe" ? { automaticFix: issue.fix.title } : {}),
  }));
}

/** The whole job for an agent: general instructions, then one task per issue. */
export function agentReport(tasksByFile: readonly AgentTask[]): { instructions: string; tasks: readonly AgentTask[] } {
  return { instructions: GENERAL_INSTRUCTIONS, tasks: tasksByFile };
}

// What is written around each task: "- Line 12345: … What to do: …", and the title of its file.
const TASK_WRAPPING_LENGTH = 50;
const PROMPT_INTRODUCTION =
  "Make this code easy to read for a person, without changing what it does. " +
  "Read each place first, then fix the issues below, and nothing else: a small batch is easy to check. When you are not " +
  "sure that a change keeps the behavior, leave the code as it is and say why.";

/** What makes a batch end with code that works: tests before and after, then another look at the changes. */
export function batchEnding(testCommand?: string): string {
  const tests = testCommand ? `\`${testCommand}\`` : "the tests of the project (if there are any)";
  return [
    "## How to work",
    `1. Run ${tests} before changing anything. If they already fail, stop and say so.`,
    "2. Make the corrections above, one at a time.",
    "3. Run the tests again. If one fails because of a correction, undo this correction instead of changing the test.",
    "4. Read your own changes with `git diff`: every text, number, call and comparison that changed must have a reason.",
    "5. Say what you corrected, what you left and why. Do not commit: the person reads the changes first.",
  ].join("\n");
}

function promptSection(file: string, tasks: readonly AgentTask[]): string {
  const lines = tasks.map((task) => `- Line ${task.line}: ${task.problem} What to do: ${task.instruction}`);
  return [`## ${file}`, ...lines].join("\n");
}

/**
 * The same tasks as plain text, ready for the chat of any AI coding agent. When the text would be
 * longer than `maxCharacters`, the last tasks are left out and the prompt says how many.
 */
export function agentPrompt(tasks: readonly AgentTask[], maxCharacters = Infinity, testCommand?: string): string {
  const ending = batchEnding(testCommand);
  let length = PROMPT_INTRODUCTION.length + ending.length;
  const kept = tasks.filter((task) => {
    length += task.file.length + task.problem.length + task.instruction.length + TASK_WRAPPING_LENGTH;
    return length <= maxCharacters;
  });
  const files = [...new Set(kept.map((task) => task.file))];
  const sections = files.map((file) => promptSection(file, kept.filter((task) => task.file === file)));
  const left = tasks.length - kept.length;
  return [PROMPT_INTRODUCTION, ...sections, ...(left > 0 ? [`${left} more issues are left for another time.`] : []), ending].join("\n\n");
}
