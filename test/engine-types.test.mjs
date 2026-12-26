import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("read settings and play events admit custom sound sets and spec ids", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "foley-types-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "custom.ts");
  const root = fileURLToPath(new URL("../", import.meta.url));
  writeFileSync(file, `
    import { get, on, type PlayEvent, type Settings } from ${JSON.stringify(join(root, "src/foley.js"))};
    const settings: Settings = { ...get(), theme: "Acme" };
    const custom: PlayEvent = { name: "my cue", family: null };
    on("play", (e) => {
      // @ts-expect-error playSpec has no family
      const family: string = e.family;
    });
  `);
  try {
    execFileSync(join(root, "node_modules/.bin/tsc"), [
      "--noEmit", "--strict", "--moduleResolution", "bundler", "--module", "esnext", "--target", "es2022", file,
    ], { encoding: "utf8", stdio: "pipe" });
  } catch (e) {
    assert.fail(e.stdout || e.message);
  }
});
