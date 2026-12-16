import * as path from "node:path";
import type { ProjectReport } from "@humanreadable/core";

const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";
const INFORMATION_URI = "https://github.com/MortalHammer92/HumanReadable";

/**
 * The report in SARIF 2.1.0, the format GitHub code scanning reads: uploaded from a workflow, each
 * issue shows up on the line it concerns in pull requests. Paths are relative to `root`.
 */
export function toSarif(report: ProjectReport, root: string, version: string): object {
  const issues = report.files.flatMap((file) => file.issues.map((issue) => ({ file, issue })));
  const rules = [...new Map(issues.map(({ issue }) => [issue.ruleId, issue.ruleName])).entries()].map(([id, name]) => ({
    id,
    name,
    shortDescription: { text: name.replace(/-/g, " ") },
  }));
  return {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: "HumanReadable", version, informationUri: INFORMATION_URI, rules } },
        results: issues.map(({ file, issue }) => ({
          ruleId: issue.ruleId,
          level: issue.severity === "warning" ? "warning" : "note",
          message: { text: issue.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: path.relative(root, file.fileName).split(path.sep).join("/") },
                // SARIF counts lines and columns from 1.
                region: {
                  startLine: issue.start.row + 1,
                  startColumn: issue.start.column + 1,
                  endLine: issue.end.row + 1,
                  endColumn: issue.end.column + 1,
                },
              },
            },
          ],
        })),
      },
    ],
  };
}
