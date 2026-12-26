/* Demo site accessibility, consent, designer, and sound-set regression guards. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cues, getSpec, normalizeSpec } from "../src/foley.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const page = read("index.html");
const scriptMatch = page.match(/<script type="module">([\s\S]*)<\/script>/);
const script = scriptMatch ? scriptMatch[1] : "";

function contrastRatio(hexA, hexB) {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(hexA), l2 = lum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("hero stage hides only decorative children, not the focusable cue pills", () => {
  const stageTag = page.match(/<div class="panel stage"[^>]*>/);
  assert.ok(stageTag, "hero stage element missing");
  assert.ok(!stageTag[0].includes("aria-hidden"), "stage wrapper must not hide focusable buttons");
  assert.ok(/<span class="cap stage-cap"[^>]*aria-hidden="true"/.test(page), "stage-cap should be aria-hidden");
  assert.ok(/<svg class="stage-burst"[^>]*aria-hidden="true"/.test(page), "stage-burst should be aria-hidden");
  assert.ok(/<span class="stage-word sfx"[^>]*aria-hidden="true"/.test(page), "stage-word should be aria-hidden");
});

test("cue tiles use a plain container with sibling play and download buttons", () => {
  const buildBoard = script.match(/\(function buildBoard\(\) \{[\s\S]*?\n\}\)\(\);/);
  assert.ok(buildBoard, "buildBoard() not found");
  const body = buildBoard[0];
  assert.ok(!body.includes('setAttribute("role", "button")'), "tile container must not be role=button");
  assert.ok(!body.includes('addEventListener("keydown"'), "tile container must not swallow Enter/Space on WAV button");
  assert.ok(body.includes('class="chip-play"'), "tile missing sibling play button");
  assert.ok(body.includes('class="dl"'), "tile missing sibling download button");
});

test("letter shortcuts exclude select elements and have a persisted toggle", () => {
  assert.ok(page.includes('class="pill-toggle" id="shortcuts-toggle"'), "shortcuts pill toggle missing");
  assert.ok(script.includes('t.tagName === "SELECT"'), "letter shortcuts must exclude SELECT");
  assert.ok(script.includes("if (!ui.shortcuts) return;"), "letter shortcuts must gate on ui.shortcuts");
  assert.ok(script.includes("store.save({ shortcuts:"), "shortcuts preference must persist via store");
});

test("mute is persisted, applied before any sound, and synced with the masthead", () => {
  assert.ok(page.includes('id="top-mute"'), "masthead mute button missing");
  assert.ok(script.includes("store.save({ muted:"), "mute preference must persist via store");
  const applyIdx = script.indexOf("if (saved.muted) set({ muted: true })");
  const bindIdx = script.indexOf("bind();");
  assert.ok(applyIdx > 0 && applyIdx < bindIdx, "saved mute must apply on load before bind()");
});

test("designer sliders have label-for names, switch uses aria-checked, and status text is polite", () => {
  assert.ok(script.includes('lab.htmlFor = inputId'), "designer sliders must bind label[for] to input[id]");
  assert.ok(/id="demo-switch"[^>]*role="switch"[^>]*aria-checked="false"/.test(page), "#demo-switch must use aria-checked");
  assert.ok(!/id="demo-switch"[^>]*aria-pressed/.test(page), "#demo-switch must not use aria-pressed");
  assert.ok(page.includes('.switch[aria-checked="true"]'), "switch CSS must target aria-checked");
  for (const id of ["save-status", "switch-status", "upload-label", "step-val", "midi-status", "set-status", "dz-note"]) {
    assert.ok(new RegExp(`id="${id}"[^>]*aria-live="polite"`).test(page), `#${id} needs aria-live="polite"`);
  }
  assert.ok(!/id="stage-word"[^>]*aria-live/.test(page), "stage-word must not be a live region");
  assert.ok(!/id="stage-cap"[^>]*aria-live/.test(page), "stage-cap must not be a live region");
});

test("focus ring --cyan meets 3:1 contrast on every surface across site and docs", () => {
  const indexCyan = page.match(/--cyan:(#[0-9a-fA-F]{6})/);
  const docsCyan = read("scripts/build-docs.mjs").match(/--cyan:(#[0-9a-fA-F]{6})/);
  const designCyan = read("DESIGN.md").match(/cyan:\s*"(#[0-9a-fA-F]{6})"/);
  assert.ok(indexCyan && docsCyan && designCyan, "cyan token missing in one of the owned files");
  assert.equal(indexCyan[1].toUpperCase(), docsCyan[1].toUpperCase(), "docs focus token out of sync with index.html");
  assert.equal(indexCyan[1].toUpperCase(), designCyan[1].toUpperCase(), "DESIGN.md focus token out of sync with index.html");
  assert.ok(page.includes("--c-motion:#0EA5D9"), "motion family plate must stay #0EA5D9");
  for (const [name, bg] of [["paper", "#FFFFFF"], ["night", "#121212"], ["yellow", "#FFE01B"], ["yellow-deep", "#F5C800"]]) {
    const cr = contrastRatio(indexCyan[1], bg);
    assert.ok(cr >= 3, `--cyan ${indexCyan[1]} on ${name} (${bg}) is ${cr.toFixed(2)}:1, expected >= 3:1`);
  }
});

test("reduced-motion testimonials stay reachable and hide duplicate balloons", () => {
  const hiddenIdx = page.indexOf(".quotes{overflow:hidden;");
  const scrollIdx = page.indexOf(".quotes{overflow-x:auto;");
  assert.ok(hiddenIdx > 0 && scrollIdx > hiddenIdx, "reduced-motion .quotes scroll rule must come after .quotes{overflow:hidden}");
  assert.ok(page.includes('.quotes-track .quote[aria-hidden="true"]{display:none}'), "reduced-motion mode must hide duplicate balloons");
  assert.ok(script.includes('q.setAttribute("tabindex", "0")'), "reduced-motion testimonials must be keyboard-focusable");
});

test("playground uses data-foley-* attributes where covered without double-firing", () => {
  assert.ok(/id="save-btn"[^>]*data-foley-press[^>]*data-foley-release/.test(page), "#save-btn should use data-foley-press/release");
  const saveDemo = script.match(/\(function saveDemo\(\) \{[\s\S]*?\n\}\)\(\);/)[0];
  assert.ok(!saveDemo.includes("pointerdown") && !saveDemo.includes("pointerup"), "saveDemo should not hand-wire press/release");
  assert.ok(/id="demo-switch"[^>]*data-foley-toggle/.test(page), "#demo-switch should carry data-foley-toggle");
  assert.ok(/data-foley-hover="tick">Day<\/button>/.test(page), "#demo-seg should use data-foley-hover");
  assert.ok(/id="demo-type"[^>]*data-foley-type="thock"/.test(page), "#demo-type should carry data-foley-type");
});

test("designer keeps #set-cue in step with the active seed and persists it", () => {
  assert.ok(script.includes('seedSel.value = "on";\n    setCue.value = "on";'), "default open must sync setCue to on");
  assert.ok(script.includes("seedSel.value = name;\n    setCue.value = name;"), "Surprise me must sync setCue");
  assert.ok(script.includes("setCue: scEl ? scEl.value :"), "setCue must persist through store");
});

test("theme switch and Clear protect custom sets with in-page undo, never confirm()", () => {
  assert.ok(!/\bconfirm\s*\(/.test(script), "must not use blocking confirm() dialogs");
  assert.ok(page.includes('id="theme-undo"') && page.includes('id="set-undo"'), "in-page undo notices missing");
  assert.ok(script.includes('offerSetUndo("theme"') && script.includes('offerSetUndo("set"'), "both theme switch and Clear must offer undo");
});

test("designer exposes set name field, Copy set code button, and single-override removal", () => {
  assert.ok(page.includes('id="set-name"'), "set name input missing");
  assert.ok(page.includes('id="set-code"'), "Copy set code button missing");
  assert.ok(page.includes('id="set-overrides"'), "override chips container missing");
  assert.ok(script.includes("delete next.cues[n]"), "single-override deletion missing");
});

test("Air disables on cues without noise/cluster and Space works on dry cues while preserving neutral", () => {
  assert.ok(script.includes("function hasAirLayer(") && script.includes("input.disabled = disabled"), "Air disable guard missing");
  assert.ok(script.includes("function isDrySpec("), "dry-cue Space detection missing");
  /* run the page's own derive(), not a copy of it */
  const body = script.slice(script.indexOf("function hasAirLayer("), script.indexOf("function current()"));
  const run = new Function("normalizeSpec", "dz", body + "; return derive();");
  const derive = (base, m) => run(normalizeSpec, { base, macros: { pitch: 0, length: 1, air: 1, space: 1, ...m } });
  for (const name of Object.keys(cues)) {
    const base = getSpec(name);
    assert.deepEqual(derive(base), base, `${name}: neutral dials must not alter the cue`);
    if (base.every((l) => !(l.send > 0))) {
      assert.ok(derive(base, { space: 2 }).every((l) => l.send > 0), `${name}: raised Space must add room to a dry cue`);
    }
    assert.ok(derive(base, { air: 0 }).every((l) => l.kind === "tone" || l.peak === 0), `${name}: Air at 0 must silence noise`);
  }
});

test("all exports derive filenames from the active set name", () => {
  assert.ok(script.includes("function activePrefix()"), "shared activePrefix() helper missing");
  assert.ok(script.includes('activePrefix() + "-" + name'), "single WAV export must follow active set name");
  assert.ok(script.includes('activePrefix() + "-cues.zip"'), "zip export must follow active set name");
  assert.ok(script.includes('pref + "-sprite.wav"') && script.includes('pref + "-sprite.json"'), "sprite export must follow active set name");
  assert.ok(script.includes('activePrefix() + "-custom.wav"') && script.includes('activePrefix() + "-custom.json"'), "designer exports must follow active set name");
});

test("a sound set needs a sound: names and package files are rejected", () => {
  const src = script.match(/const SET_KEYS[\s\S]*?\n\}/)[0];
  const isSetShape = new Function(src + "; return isSetShape;")();
  for (const bad of [null, [], "x", {}, { name: "foley", version: "1.0.0" }]) assert.equal(isSetShape(bad), false);
  for (const good of [{ cues: {} }, { transform: { pitch: 1 } }, { pitch: 0.8 }]) assert.equal(isSetShape(good), true);
});

test("names inherited from Object are neither cues nor themes", async () => {
  const f = await import("../src/foley.js?inherited");
  f.set({ theme: { name: "x", cues: { constructor: getSpec("tick"), toString: getSpec("tick") } } });
  assert.deepEqual(f.getSet().cues, {});
  f.set({ theme: "constructor" });
  assert.equal(f.get().theme, "x");
  assert.equal(f.getSpec("constructor"), null);
});

test("value readouts are not live regions", () => {
  for (const tag of page.match(/<output [^>]*>/g)) assert.ok(tag.includes('aria-live="off"'), tag);
  assert.equal((script.match(/createElement\("output"\)/g) || []).length, (script.match(/out\.setAttribute\("aria-live", "off"\)/g) || []).length);
});
