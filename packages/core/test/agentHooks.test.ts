import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { addHooks, checkEdit, editedFiles, hookedAgents, hookFile, pathKey, recentChanges, removeHooks, runAgentCommand, writeAgentPrograms } from "../src";

function newRepository(): string {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "humanreadable-")));
  const git = (...args: string[]): Buffer => execFileSync("git", ["-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
  git("init", "-q");
  mkdirSync(path.join(root, ".humanreadable"));
  writeFileSync(path.join(root, ".gitignore"), ".humanreadable/\n");
  writeFileSync(path.join(root, "cart.py"), "def total(price):\n    data = price * 86400\n    return data\n");
  git("add", "-A");
  git("commit", "-q", "-m", "First");
  return root;
}

describe("agent hooks", () => {
  it("are added next to the settings of the user, once, and taken out without a trace", async () => {
    const root = newRepository();
    const settings = path.join(root, hookFile("claude"));
    mkdirSync(path.dirname(settings));
    const original = { permissions: { allow: ["Bash(ls:*)"] }, hooks: { PostToolUse: [{ matcher: "Bash", hooks: [] }] } };
    writeFileSync(settings, JSON.stringify(original));
    await addHooks(root, ["claude", "codex", "gemini", "copilot"]);
    await addHooks(root, ["claude", "codex", "gemini", "copilot"]);
    const changed = JSON.parse(readFileSync(settings, "utf8"));
    expect(changed.permissions).toEqual(original.permissions);
    expect(changed.hooks.PostToolUse.length).toBe(2);
    expect(await hookedAgents(root)).toEqual(["claude", "codex", "copilot", "gemini"]);
    // Files made for this computer only do not show up in git.
    expect(execFileSync("git", ["-C", root, "status", "--porcelain", "-uall"], { encoding: "utf8" })).toBe("?? .claude/settings.local.json\n");
    await removeHooks(root);
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual(original);
    expect(existsSync(path.join(root, hookFile("codex")))).toBe(false);
    expect(await hookedAgents(root)).toEqual([]);
  });

  it("leave settings that are not plain JSON alone", async () => {
    const root = newRepository();
    const settings = path.join(root, hookFile("gemini"));
    mkdirSync(path.dirname(settings));
    writeFileSync(settings, "{ // my settings\n}");
    expect(await addHooks(root, ["gemini"])).toEqual(["gemini"]);
    expect(readFileSync(settings, "utf8")).toBe("{ // my settings\n}");
  });

  it("start the check program, from every agent's command, and stay silent when it is missing", async () => {
    const root = newRepository();
    await addHooks(root, ["claude", "codex"]);
    const engine = path.join(root, "engine.cjs");
    writeFileSync(engine, "exports.runAgentCheck = (root) => console.log(root);");
    const claude = JSON.parse(readFileSync(path.join(root, hookFile("claude")), "utf8")).hooks.PostToolUse[0].hooks[0];
    const codex = JSON.parse(readFileSync(path.join(root, hookFile("codex")), "utf8")).hooks.PostToolUse[0].hooks[0];
    const { CLAUDE_PROJECT_DIR: _unset, ...environment } = process.env;
    const run = (): string[] => [
      execFileSync(claude.command, claude.args, { cwd: tmpdir(), encoding: "utf8", env: { ...environment, CLAUDE_PROJECT_DIR: root } }).trim(),
      execFileSync(codex.command, { cwd: root, encoding: "utf8", shell: true } as never).toString().trim(),
    ];
    expect(run()).toEqual(["", ""]);
    await writeAgentPrograms(root, engine);
    expect(run()).toEqual([root, root]);
  });
});

describe("the check after a change", () => {
  it("only tells what the change added, and tells it once", async () => {
    const root = newRepository();
    const fileName = path.join(root, "cart.py");
    const edit = { old_string: "    return data\n", new_string: "    tmp = data * 0.35\n    return tmp\n" };
    writeFileSync(fileName, readFileSync(fileName, "utf8").replace(edit.old_string, edit.new_string));
    const report = { session_id: "one", tool_name: "Edit", tool_input: { file_path: fileName, ...edit } };
    const told = await checkEdit(report, root);
    expect(told).toContain("This change to cart.py added 2 readability issues");
    expect(told).toContain('Line 3: "tmp" is a generic name');
    expect(told).not.toContain("86400");
    expect(await checkEdit(report, root)).toBe(undefined);
    expect(await checkEdit({ ...report, session_id: "two" }, root)).toContain("added 2");
  });

  it("compares a rewritten file with the last commit, and reads a new file as a whole", async () => {
    const root = newRepository();
    const rewritten = path.join(root, "cart.py");
    const isNew = path.join(root, "tax.py");
    writeFileSync(rewritten, "# Prices per day.\ndef total(price):\n    data = price * 86400\n    return data\n");
    writeFileSync(isNew, "def tax(price):\n    return price * 0.35\n");
    expect(await checkEdit({ tool_name: "write_file", tool_input: { file_path: "cart.py" } }, root)).toBe(undefined);
    expect(await checkEdit({ tool_name: "create", tool_input: { path: isNew } }, root)).toContain("tax.py added 1 readability issue:");
  });

  it("reads the files of a patch, and never looks outside the project", () => {
    const root = path.resolve("shop");
    const command = "*** Begin Patch\n*** Update File: src/cart.py\n@@\n-a\n+b\n*** Add File: tax.py\n+c\n*** Update File: ../other/secret.py\n*** End Patch";
    expect(editedFiles({ tool_name: "apply_patch", tool_input: { command } }, root)).toEqual([path.join(root, "src", "cart.py"), path.join(root, "tax.py")]);
    expect(editedFiles({ tool_name: "Read", tool_input: { file_path: "cart.py" } }, root)).toEqual([]);
  });
});

describe("the commands for agents", () => {
  it("fix the files, say what is left, and stay inside the project", async () => {
    const root = newRepository();
    const lines = ["def total(rows):", "    totalAmount = 0", "    for row in rows:", "        totalAmount += row.price * 1.35", "    # return total amount", "    return totalAmount", ""];
    writeFileSync(path.join(root, "cart.py"), lines.join("\n"));
    expect(await runAgentCommand(root, ["fix", "cart.py"])).toContain("cart.py: automatic fixes applied: 2");
    expect(readFileSync(path.join(root, "cart.py"), "utf8")).toContain("total_amount += row.price * 1.35\n    return total_amount");
    expect(await runAgentCommand(root, ["scan", "cart.py"])).toBe("cart.py: issues: 1\n- Line 4, HR004: The number 1.35 has no name");
    expect(await runAgentCommand(root, ["fix", "../secret.py"])).toContain("left out");
    expect(await runAgentCommand(root, ["fix"])).toContain("Usage");
  });
});

describe("recentChanges", () => {
  it("counts the commits of each file", async () => {
    const root = newRepository();
    expect((await recentChanges(root)).get(pathKey(path.join(root, "cart.py")))).toBe(1);
    expect((await recentChanges(tmpdir())).size).toBe(0);
  });
});
