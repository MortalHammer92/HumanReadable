import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { DiskCheck } from "../src/diskCheck";

describe("the check of the disk", () => {
  it("notices a changed, a new and a deleted file, once each, without any event of the system", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "humanreadable-"));
    const names = ["cart.py", "price.py"].map((name) => path.join(root, name));
    writeFileSync(names[0]!, "total = 1\n");
    let changeCount = 0;
    const check = new DiskCheck({ listFiles: async () => names, isNeeded: () => false, onChange: () => (changeCount += 1) });
    const changesAfter = async (change: () => void): Promise<number> => {
      const before = changeCount;
      change();
      await check.look();
      await check.look();
      return changeCount - before;
    };
    try {
      await check.remember();
      expect(await changesAfter(() => undefined)).toBe(0);
      expect(await changesAfter(() => writeFileSync(names[0]!, "total = 1234\n"))).toBe(1);
      expect(await changesAfter(() => writeFileSync(names[1]!, "price = 1\n"))).toBe(1);
      expect(await changesAfter(() => rmSync(names[0]!))).toBe(1);
    } finally {
      check.dispose();
    }
  });
});
