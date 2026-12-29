import * as path from "node:path";
import { buildGuide, guideMarkdown } from "@humanreadable/core";
import { parseArguments } from "./options";
import { loadProject } from "./project";

/** `guide`: where to start reading a project, what each folder is for, and which files the rest relies on. */
export async function runGuide(args: string[]): Promise<number> {
  const { paths, format } = parseArguments(args);
  const root = path.resolve(paths[0] ?? ".");
  const { files } = await loadProject(root, {});
  const guide = await buildGuide(root, files);
  console.log(format === "json" ? JSON.stringify(guide, null, 2) : guideMarkdown(guide));
  return 0;
}
