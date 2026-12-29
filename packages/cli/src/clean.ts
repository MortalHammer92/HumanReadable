import * as path from "node:path";
import { applySafeCleanup, isIgnored, isProtected, planCleanup, readOtherFiles, type CleanupItem, type Confidence } from "@humanreadable/core";
import { displayPath, plural } from "./commands";
import { testsOf } from "./review";
import { parseArguments } from "./options";
import { loadProject } from "./project";

const SECTION_TITLES: Record<Confidence, string> = {
  safe: "Safe to remove (removed by --apply)",
  probable: "Probably unused (check, then remove by hand)",
  check: "To check (HumanReadable cannot be sure)",
};

function printPlan(plan: readonly CleanupItem[]): void {
  for (const confidence of ["safe", "probable", "check"] as const) {
    const inSection = plan.filter((item) => item.confidence === confidence);
    if (inSection.length === 0) {
      continue;
    }
    console.log(`\n${SECTION_TITLES[confidence]}: ${inSection.length}`);
    for (const item of inSection) {
      const where = `${displayPath(item.fileName)}${item.line ? `:${item.line}` : ""}`;
      const what = item.name ? `${item.kind} "${item.name}"` : item.kind;
      console.log(`  ${where}  ${what}\n      ${item.reason}`);
    }
  }
  if (plan.length === 0) {
    console.log("Nothing to clean: every file and function is used.");
  }
}

/** Builds the cleanup plan of a folder: unused files and functions, copies, and data nothing mentions. */
export async function cleanupPlanFor(target: string): Promise<{ plan: CleanupItem[]; project: Awaited<ReturnType<typeof loadProject>> }> {
  const project = await loadProject(target, {});
  const config = project.config;
  const isSkipped = (fileName: string): boolean => Boolean(config && isIgnored(fileName, config.directory, config.config.ignore ?? []));
  const otherFiles = await readOtherFiles(target, isSkipped);
  return { plan: await planCleanup({ root: target, sourceFiles: project.files, otherFiles, isProtected: (fileName) => isProtected(fileName, project.options) }), project };
}

/** `clean`: shows what the project no longer uses; `--apply` removes the safe part in one commit. */
export async function runClean(args: string[]): Promise<number> {
  const { paths, format, switches } = parseArguments(args, ["--apply"]);
  const target = path.resolve(paths[0] ?? ".");
  const { plan, project } = await cleanupPlanFor(target);
  if (format === "json") {
    console.log(JSON.stringify(plan.map(({ removal: _removal, ...item }) => item), null, 2));
  } else {
    printPlan(plan);
  }
  if (!switches.has("--apply")) {
    return 0;
  }
  const applied = await applySafeCleanup(target, plan, project.files, testsOf(project));
  if (applied.refused) {
    console.error(`\nNothing was changed: ${applied.refused}.`);
    return 2;
  }
  const removed = `${plural(applied.deletedFiles.length, "file")} and unused functions in ${plural(applied.updatedFiles.length, "file")}`;
  console.log(`\nRemoved ${removed}, in commit ${applied.commit}. To undo it: git revert ${applied.commit}`);
  return 0;
}
