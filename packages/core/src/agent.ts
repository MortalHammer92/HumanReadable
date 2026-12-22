import type { Issue } from "./types";

// What an AI agent should do for each rule, written as an instruction it can follow directly.
const INSTRUCTIONS: Record<string, string> = {
  HR001: "Split this function into smaller functions with names that say what each part does. Keep the behavior identical.",
  HR002: "Reduce the nesting: return or continue early, merge conditions, or move the inner part into a well-named function.",
  HR003: "Rename this to a name that says what it holds or does, based on how it is used. Update every use of the name.",
  HR004: "Move this number into a constant with a name that says what it stands for, declared near the top of the file, and use the constant.",
  HR005: "Delete this comment, or replace it with the reason behind the code (why, not what).",
  HR101: "Rename this to the style the message gives, and update every use of the name.",
  HR102: "Rename this so that every name in the file uses the same human language as the rest of the code.",
  HR103: "Keep a single version of this function in a shared place and call it from every place that had a copy.",
  HR104: "Move this repeated markup into a partial and render it from every place, passing the values it needs.",
};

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
    instruction: INSTRUCTIONS[issue.ruleId] ?? "Rewrite this part so that a person can read it easily.",
    ...(issue.fix?.safety === "safe" ? { automaticFix: issue.fix.title } : {}),
  }));
}

/** The whole job for an agent: general instructions, then one task per issue. */
export function agentReport(tasksByFile: readonly AgentTask[]): { instructions: string; tasks: readonly AgentTask[] } {
  return { instructions: GENERAL_INSTRUCTIONS, tasks: tasksByFile };
}

const PROMPT_INTRODUCTION =
  "Make this code easy to read for a person, without changing what it does. " +
  "Read each place first, then fix the issues below. Run the project's tests at the end, if there are any.";

/** The same tasks as plain text, ready to paste in the chat of any AI coding agent. */
export function agentPrompt(tasks: readonly AgentTask[]): string {
  const files = [...new Set(tasks.map((task) => task.file))];
  const sections = files.map((file) => {
    const lines = tasks.filter((task) => task.file === file).map((task) => `- Line ${task.line}: ${task.problem} What to do: ${task.instruction}`);
    return [`## ${file}`, ...lines].join("\n");
  });
  return [PROMPT_INTRODUCTION, ...sections].join("\n\n");
}
