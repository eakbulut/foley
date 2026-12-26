/* Drives the demo in headless Chrome, because the unit tests only read its source.
   Usage: npm run check:page   (CHROME=/path/to/chrome to override) */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => existsSync(p));
if (!bin) { console.error("Chrome not found; set CHROME"); process.exit(1); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml" };
const server = createServer((req, res) => {
  const path = normalize(new URL(req.url, "http://x").pathname);
  try {
    const body = readFileSync(join(root, path === "/" ? "index.html" : path));
    res.setHeader("content-type", TYPES[extname(path === "/" ? ".html" : path) || ".html"] || "application/octet-stream");
    res.end(body);
  } catch (e) { res.statusCode = 404; res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const home = "http://127.0.0.1:" + server.address().port + "/";

const profile = mkdtempSync(join(tmpdir(), "foley-page-"));
const chrome = spawn(bin, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run",
  "--mute-audio", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
try {
  const port = await new Promise((r, no) => {
    chrome.stderr.on("data", (d) => { const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(d); if (m) r(m[1]); });
    setTimeout(() => no(new Error("Chrome did not start")), 15000).unref();
  });
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const waiting = new Map(), errors = [];
  let loaded = () => {};
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) waiting.get(d.id)(d);
    else if (d.method === "Page.loadEventFired") loaded();
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description);
  };
  const cdp = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  /* helpers available to every page expression */
  const LIB = `const $ = (s) => document.querySelector(s), click = (s) => $(s).click(),
    stored = () => JSON.parse(localStorage.getItem("foley-demo") || "{}"),
    type = (s, v) => { $(s).value = v; $(s).dispatchEvent(new Event("input", { bubbles: true })); },
    pause = (ms) => new Promise((r) => setTimeout(r, ms)), f = await import("/src/foley.js");`;
  const run = async (code) => {
    const r = (await cdp("Runtime.evaluate", { expression: `(async () => { ${LIB} ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true })).result;
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const open = async (hash = "") => {
    await cdp("Page.navigate", { url: "about:blank" });
    await sleep(100);
    const done = new Promise((r) => { loaded = r; });
    await cdp("Page.navigate", { url: home + hash });
    await done;
    await sleep(250);
  };
  const size = (width) => cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
  const fresh = async () => { await open(); await run(`localStorage.clear();`); await open(); };
  const mouse = async (type, x, y) => cdp("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
  const link = (set) => "#set=" + Buffer.from(JSON.stringify(set)).toString("base64");
  const save = `$("#set-name").value = "Mine"; click("#set-apply");`;
  const THEIRS = { name: "Theirs", transform: { pitch: 0.8 }, cues: {} };

  await cdp("Runtime.enable");
  await cdp("Page.enable");
  await size(1280);

  const check = async (name, fn) => {
    try { await fresh(); await fn(); console.log("ok   " + name); }
    catch (e) { failed++; console.log("FAIL " + name + "\n     " + e.message.replaceAll("\n", "\n     ")); }
  };

  await check("a broken link leaves the saved set alone", async () => {
    await run(save);
    await open("#set=garbage");
    assert.deepEqual(await run(`return [f.get().theme, stored().soundSet.name, getComputedStyle($("#link-notice-go")).display];`), ["Mine", "Mine", "none"]);
  });
  await check("a shared set keeps the visitor's own until they change it, and Undo restores it", async () => {
    await run(save);
    await open(link(THEIRS));
    assert.deepEqual(await run(`return [f.get().theme, stored().soundSet.name, $("#set-undo").hidden];`), ["Theirs", "Mine", false]);
    await run(`click("#set-undo-btn");`);
    assert.deepEqual(await run(`return [f.get().theme, stored().soundSet.name, location.hash, document.activeElement.id];`), ["Mine", "Mine", "", "set-clear"]);
  });
  await check("editing after opening a shared set survives a reload", async () => {
    await open(link(THEIRS));
    await run(`type("#set-name", "Edited"); `);
    assert.equal(await run(`return location.hash;`), "");
    await open();
    assert.equal(await run(`return f.get().theme;`), "Edited");
  });
  await check("import rejects files that are not sets, and offers undo when it replaces one", async () => {
    const put = (o) => `const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(JSON.stringify(o))}], "s.json"));
      $("#set-file").files = d.files; $("#set-file").dispatchEvent(new Event("change")); await pause(150);`;
    await run(save);
    await run(put({ name: "pkg", version: "1.0.0" }));
    assert.equal(await run(`return stored().soundSet.name;`), "Mine");
    await run(put(THEIRS));
    assert.deepEqual(await run(`return [stored().soundSet.name, $("#set-undo").hidden];`), ["Theirs", false]);
    await run(`click("#set-undo-btn");`);
    assert.equal(await run(`return stored().soundSet.name;`), "Mine");
  });
  await check("a set named after a theme stays a set across a reload", async () => {
    await run(`click('[data-theme="soft"]'); type("#set-name", "glass");`);
    const state = `return [f.get().theme, JSON.stringify(f.getSet().transform), $('[data-theme="glass"]').getAttribute("aria-pressed")];`;
    const before = await run(state);
    assert.deepEqual([before[0], before[2]], ["glass set", "false"]);
    await open();
    assert.deepEqual(await run(state), before);
  });
  await check("a second theme click keeps the undo offer", async () => {
    await run(save + `click('[data-theme="glass"]'); click('[data-theme="soft"]'); click("#theme-undo-btn");`);
    assert.deepEqual(await run(`return [f.get().theme, Object.keys(f.getSet().cues).length, $("#theme-seg").contains(document.activeElement)];`), ["Mine", 1, true]);
  });
  await check("removing an override moves focus to Undo", async () => {
    await run(save + `$(".dz-ov-rm").focus(); click(".dz-ov-rm");`);
    assert.equal(await run(`return document.activeElement.id;`), "set-undo-btn");
  });
  await check("layer edits survive a reload", async () => {
    await run(`click("#dz-mode"); click("#dz-layers .dz-add"); type("#dz-param-d", "0.5"); await pause(500);`);
    const spec = `return JSON.stringify(stored().dzSpec);`;
    const before = await run(spec);
    await open();
    await sleep(500);
    assert.equal(await run(spec), before);
  });
  await check("a copied cue link does not undo later edits", async () => {
    await run(`click("#dz-link"); type("#dz-macro-pitch", "5"); await pause(500);`);
    assert.equal(await run(`return location.hash;`), "");
    await open();
    assert.equal(await run(`return $("#dz-macro-pitch").value;`), "5");
  });
  await check("typing a name does not repeat the status announcement", async () => {
    assert.equal(await run(`let n = 0; new MutationObserver((r) => { n += r.length; }).observe($("#set-status"), { childList: true, characterData: true, subtree: true });
      for (const v of ["B", "Br", "Bra"]) type("#set-name", v); await pause(50); return n;`), 0);
  });
  await check("with hover on, one mouse click on a tile plays twice, not three times", async () => {
    const [x, y] = await run(`click("#hover-toggle"); const p = $('.chip[data-cue="pop"] .chip-play'); p.scrollIntoView({ block: "center" });
      await pause(700); window.heard = []; f.on("play", (e) => heard.push(e.name)); const r = p.getBoundingClientRect(); return [r.x + 40, r.y + 40];`);
    await mouse("mouseMoved", x, y); await sleep(150);
    await mouse("mousePressed", x, y); await sleep(150);
    await mouse("mouseReleased", x, y); await sleep(150);
    assert.deepEqual(await run(`return heard;`), ["pop", "pop"]);
  });
  await check("the demo switch sounds its new state once, and mute survives a reload", async () => {
    assert.deepEqual(await run(`const heard = []; f.on("play", (e) => heard.push(e.name));
      click("#demo-switch"); await pause(120); click("#demo-switch"); await pause(120); return heard;`), ["on", "off"]);
    await run(`click("#top-mute"); await pause(300);`);
    await open();
    assert.deepEqual(await run(`return [f.get().muted, $("#mute-toggle").getAttribute("aria-pressed")];`), [true, "true"]);
  });
  await check("nothing scrolls sideways, even with a long set name", async () => {
    await run(`type("#set-name", "W".repeat(40));`);
    for (const w of [1280, 1000, 768, 390, 360]) {
      await size(w);
      await sleep(100);
      assert.ok(await run(`return document.documentElement.scrollWidth;`) <= w, "overflow at " + w); /* innerWidth grows with it on phones */
    }
    await size(1280);
  });
  if (errors.length) { failed++; console.log("FAIL page errors\n" + errors.join("\n")); }
  ws.close();
} finally {
  chrome.kill();
  server.close();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true }); } catch (e) { /* Chrome may still be writing */ }
}
process.exit(failed ? 1 : 0);
