/* Exercise the delegated handlers and the actual scheduler. No DOM or audio
   dependencies: record graph connections and starts, not synthesized audio. */
import { test } from "node:test";
import assert from "node:assert/strict";

class Element extends EventTarget {
  constructor(tag, attrs = {}, parent = null) {
    super();
    this.tag = tag;
    this.attrs = attrs;
    this.type = attrs.type;
    this.parent = parent;
  }
  getAttribute(k) { return this.attrs[k] ?? null; }
  hasAttribute(k) { return k in this.attrs; }
  matches(sel) {
    return sel.split(",").some((s) => {
      if (s === ":disabled") return this.disabled;
      const [, tag, name, value] = /^(\w*)\[?([\w-]*)(?:="?([\w-]+)"?)?\]?$/.exec(s);
      return (!tag || tag === this.tag) && (!name || this.hasAttribute(name)) &&
        (!value || value === this.getAttribute(name));
    });
  }
  closest(sel) { return this.matches(sel) ? this : this.parent?.closest(sel); }
  contains(node) { return node === this || !!node.parent && this.contains(node.parent); }
  fire(type, target, props = {}) {
    const { cancelled, ...rest } = props;
    const e = Object.assign(new Event(type, { cancelable: true }), rest);
    if (cancelled) e.preventDefault();
    Object.defineProperty(e, "target", { value: target });
    this.dispatchEvent(e);
  }
}

class AudioNode {
  constructor(context) { this.context = context; }
  gain = { setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {},
    linearRampToValueAtTime: (v) => this.context.peaks.push(v) };
  frequency = { setValueAtTime: (v) => { this.hz = v; }, exponentialRampToValueAtTime() {} };
  Q = {};
  connect(dest) {
    assert.equal(this.context, dest.context, "crossed the live and offline graphs");
    dest.inputs = (dest.inputs || 0) + 1;
    this.context.inputs = Math.max(this.context.inputs, dest.inputs);
  }
  disconnect() {}
  start() { this.context.starts.push(this.hz || "noise"); }
  stop(t) { this.context.last = Math.max(t, this.context.last); }
}

class Context {
  constructor(channels, length, rate) {
    this.sampleRate = rate || 100;
    this.length = length;
  }
  destination = new AudioNode(this);
  state = "running";
  currentTime = 0;
  buffers = [];
  starts = [];
  peaks = [];
  inputs = 0;
  last = 0;
  resumes = 0;
  resume() { this.resumes++; return Promise.resolve(); }
  change(state) { this.state = state; this.onstatechange?.(); }
  createGain() { return new AudioNode(this); }
  createAnalyser() { return new AudioNode(this); }
  createBufferSource() { return new AudioNode(this); }
  createOscillator() { return new AudioNode(this); }
  createBiquadFilter() { return new AudioNode(this); }
  createConvolver() { return new AudioNode(this); }
  createDynamicsCompressor() {
    return Object.assign(new AudioNode(this), { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} });
  }
  createBuffer(n, len) {
    const data = Array.from({ length: n }, () => new Float32Array(len));
    this.buffers.push(data);
    return { getChannelData: (i) => data[i] };
  }
  /* Expose a few samples of the actual impulse and noise buffers through
     the WAV encoder. Chrome covers the DSP itself. */
  startRendering() {
    const samples = Float32Array.from(this.buffers.flat().flatMap((a) => [...a.slice(0, 32)]));
    return { sampleRate: this.sampleRate, getChannelData: () => samples };
  }
}

let instance = 0;
async function setup(t, state = "running") {
  const contexts = [], offline = [], events = [], unlocks = [];
  const clock = { ms: 500 };
  t.mock.method(performance, "now", () => clock.ms);
  globalThis.document = new Element("document");
  globalThis.window = new Element("window");
  window.AudioContext = class extends Context {
    constructor() { super(); this.state = state; contexts.push(this); }
  };
  globalThis.OfflineAudioContext = class extends Context {
    constructor(...args) { super(...args); offline.push(this); }
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.OfflineAudioContext;
    delete globalThis.MutationObserver;
  });
  const f = await import("../src/foley.js?instance=" + ++instance);
  f.on("play", (e) => events.push(e.name));
  f.on("unlock", () => unlocks.push(contexts.at(-1).state));
  return { f, contexts, offline, events, unlocks, clock };
}

const keys = { "data-foley-press": "", "data-foley-release": "" };
const button = () => new Element("button", keys, document);

test("Enter and Space follow the control, leaving click to the browser", async (t) => {
  const { f, events, clock } = await setup(t);
  f.bind();
  for (const [tag, attrs, enter, space] of [
    ["button", {}, true, true], ["input", { type: "submit" }, true, true],
    ["summary", {}, true, true], ["div", { role: "button" }, true, true],
    ["a", { href: "#", role: "button" }, true, true],
    ["a", { href: "#" }, true, false], ["div", { role: "link" }, true, false],
    ["input", { type: "checkbox" }, false, true], ["input", { type: "radio" }, false, true],
    ["button", { role: "switch" }, true, true], ["div", { role: "switch" }, false, true], ["div", { role: "checkbox" }, false, true],
    ["select", {}, false, false], ["textarea", {}, false, false],
    ["input", { type: "text", role: "button" }, false, false],
  ]) {
    const el = new Element(tag, { ...keys, ...attrs, "data-foley-click": "" }, document);
    for (const [key, ok] of [["Enter", enter], [" ", space]]) {
      clock.ms += 100;
      document.fire("keydown", el, { key });
      clock.ms += 100;
      document.fire("keydown", el, { key, repeat: true });
      if (ok) document.fire("click", el);
      document.fire("keyup", el, { key });
      assert.deepEqual(events.splice(0), ok ? ["press", "tap", "release"] : [], tag + JSON.stringify(attrs) + key);
    }
  }
});

test("release follows the original key across focus changes and is cleared on blur", async (t) => {
  const { f, events, clock } = await setup(t);
  const root = new Element("div", {}, document);
  const el = new Element("button", { "data-foley-release": "pop" }, root);
  f.bind(root);
  root.fire("keydown", el, { key: " " });
  document.fire("keyup", button(), { key: "Enter" });
  assert.deepEqual(events, []);
  document.fire("keyup", button(), { key: " " });
  clock.ms += 100;
  document.fire("keyup", el, { key: " " });
  root.fire("keydown", el, { key: " " });
  window.fire("blur", window);
  document.fire("keyup", el, { key: " " });
  assert.deepEqual(events, ["pop"]);
});

test("release keeps its cue when the button is removed before keyup", async (t) => {
  const { f, events } = await setup(t);
  f.bind();
  const el = new Element("button", { "data-foley-release": "glide" }, document);
  document.fire("keydown", el, { key: "Enter" });
  delete el.attrs["data-foley-release"];
  document.fire("keyup", document, { key: "Enter" });
  assert.deepEqual(events, ["glide"]);
});

test('a bare JSX attribute, serialized as "true", plays the default cue', async (t) => {
  const { f, events } = await setup(t);
  f.bind();
  document.fire("pointerdown", new Element("button", { "data-foley-press": "true" }, document));
  assert.deepEqual(events, ["press"]);
});

test("chords, disabled controls and editing don't activate press or release", async (t) => {
  const { f, events } = await setup(t);
  f.bind();
  const el = button();
  const stroke = (props = {}) => {
    document.fire("keydown", el, { key: "Enter", ...props });
    document.fire("keyup", el, { key: "Enter" });
  };
  for (const k of ["ctrlKey", "metaKey", "altKey"]) stroke({ [k]: true });
  el.disabled = true; stroke();
  el.disabled = false; el.isContentEditable = true; stroke();
  el.isContentEditable = false; el.attrs = { ...keys, "aria-disabled": "true" }; stroke();
  assert.deepEqual(events, []);
});

test("a subtree never borrows an outer annotation", async (t) => {
  const { f, events } = await setup(t);
  const outer = new Element("div", { ...keys, "data-foley-click": "", "data-foley-hover": "" }, document);
  const root = new Element("div", {}, outer);
  const el = new Element("button", {}, root);
  f.bind(root);
  for (const ev of ["pointerdown", "pointerup", "click", "focusin", "keydown"]) root.fire(ev, el, { key: "Enter" });
  document.fire("keyup", el, { key: "Enter" });
  assert.deepEqual(events, []);
});

test("toggle prefers checked, then aria-checked, pressed, expanded", async (t) => {
  const { f, events, clock } = await setup(t);
  f.bind();
  for (const [attrs, checked, expected] of [
    [{ type: "radio", "aria-checked": "false" }, true, "on"],
    [{ type: "checkbox", "aria-pressed": "true" }, false, "off"],
    [{ "aria-checked": "mixed", "aria-pressed": "true" }, false, "off"],
    [{ "aria-checked": "true", "aria-pressed": "false" }, false, "on"],
    [{ "aria-pressed": "false", "aria-expanded": "true" }, false, "off"],
    [{ "aria-expanded": "true" }, false, "on"],
  ]) {
    const el = new Element(attrs.type ? "input" : "button", { "data-foley-toggle": "", ...attrs }, document);
    el.checked = checked;
    clock.ms += 100;
    document.fire("click", el);
    await null;
    assert.deepEqual(events.splice(0), [expected]);
  }
});

test("toggle reads the state a scripted click's handler renders afterwards", async (t) => {
  const { f, events } = await setup(t);
  f.bind();
  const el = new Element("span", { role: "switch", "aria-checked": "false", "data-foley-toggle": "" }, document);
  document.fire("click", el);
  el.attrs["aria-checked"] = "true";
  await null;
  assert.deepEqual(events, ["on"]);
});

test("a cancelled native checkbox stays silent", async (t) => {
  const { f, events } = await setup(t);
  f.bind();
  const el = new Element("input", { type: "checkbox", "data-foley-toggle": "" }, document);
  el.checked = true;
  document.fire("click", el, { cancelled: true });
  await null;
  assert.deepEqual(events, []);
});

test("a click still sounds when its handler removed the element, centered", async (t) => {
  const { f, events } = await setup(t);
  f.bind();
  const el = new Element("button", { "data-foley-click": "drop" }); /* no parent: detached */
  document.fire("click", el);
  assert.deepEqual(events, ["drop"]);
  f.set({ localize: 1 });
  el.isConnected = false;
  el.getBoundingClientRect = () => ({ left: 0, width: 0 });
  window.innerWidth = 1000;
  assert.equal(f.panFor(el), 0);
});

test("a toggle inside or beside a label sounds its own click", async (t) => {
  const { f, events, clock } = await setup(t);
  f.bind();
  const attrs = { "data-foley-toggle": "", "aria-checked": "true" };
  const label = new Element("label", {}, document);
  const radix = new Element("button", attrs, label);          /* the thumb is the target */
  const base = new Element("span", attrs, label);             /* its hidden input is the control */
  const hidden = new Element("input", { type: "checkbox" }, label);
  const sibling = new Element("label", { "data-foley-toggle": "" }, document);
  sibling.control = hidden;
  for (const [target, control] of [[new Element("span", {}, radix), radix], [new Element("span", {}, base), hidden], [sibling, hidden]]) {
    label.control = control;
    clock.ms += 100;
    document.fire("click", target);
    await null;
    assert.equal(events.splice(0).length, 1);
  }
});

test("binding many roots adds no document listeners per root", async (t) => {
  const { f } = await setup(t);
  const seen = new Set();
  for (const target of [document, window]) {
    t.mock.method(target, "addEventListener", (type, fn, opts) => { seen.add(fn); });
  }
  f.bind(new Element("div", {}, document));
  const once = seen.size;
  f.bind(new Element("div", {}, document));
  assert.equal(seen.size, once, "every global listener must be shared, or removed roots stay in memory");
});

test("keyup is captured, click is not, and pointerup may unlock", async (t) => {
  const { f } = await setup(t);
  const calls = [];
  t.mock.method(document, "addEventListener", (type, fn, capture) => { calls.push(type + (capture ? ":capture" : "")); });
  f.bind();
  assert.ok(calls.includes("keyup:capture"), "an app stopping keyup would swallow the release");
  assert.ok(calls.includes("pointerup:capture"), "touch unlocks audio on pointerup");
  assert.ok(calls.includes("click") && !calls.includes("click:capture"), "toggles read state after the app updates it");
});

test("shipped source avoids ?. and ??, which older bundlers cannot parse", async () => {
  const { readFileSync } = await import("node:fs");
  for (const p of ["src/foley.js", "packages/react/src/index.js", "packages/vue/src/index.js"]) {
    assert.doesNotMatch(readFileSync(new URL("../" + p, import.meta.url), "utf8"), /\?\.(?!\d)|\?\?/, p);
  }
});

test("a wrapping label sounds only the forwarded click", async (t) => {
  const { f, events, clock } = await setup(t);
  f.bind();
  const label = new Element("label", { "data-foley-toggle": "" }, document);
  const input = label.control = new Element("input", { type: "checkbox" }, label);
  document.fire("click", new Element("span", {}, label));
  clock.ms += 100;
  input.checked = true;
  document.fire("click", input);
  await null;
  assert.deepEqual(events, ["on"]);
});

test("change compares adjacent writes per element and attribute, in delivery order", async (t) => {
  const { f, events, clock } = await setup(t);
  let deliver, options;
  globalThis.MutationObserver = class {
    constructor(cb) { deliver = cb; }
    observe(root, opts) { options = opts; }
  };
  f.observe();
  const a = new Element("div", { "data-foley-change": "", "data-state": "a", open: "" });
  const b = new Element("div", { "data-foley-change": "tick", "data-state": "b" });
  const write = (target, oldValue, attributeName = "data-state") => ({ type: "attributes", target, oldValue, attributeName });
  f.on("play", () => { clock.ms += 100; }); /* don't let cooldown mask duplicates */
  deliver([write(a, "a"), write(a, "a"), write(b, "x"), write(a, "", "open"), write(a, "b"), write(b, "b")]);
  assert.deepEqual(events, ["switch", "tick", "switch"]);
  assert.equal(options.attributeOldValue, true);
});

for (const method of ["play", "playSpec", "bind", "observe"]) {
  test(method + " is inert during server rendering", async (t) => {
    const f = await import("../src/foley.js");
    t.mock.method(performance, "now", () => 500);
    f.set({ duck: 0.5 });
    assert.equal(f.get().duck, 0.5);
    const args = method === "play" ? ["tick"] : method === "playSpec" ? [f.getSpec("tick")] : [];
    const result = f[method](...args);
    if (method === "observe") result();
    else assert.equal(result, undefined);
  });
}

test("the first play has no cooldown even before 60ms", async (t) => {
  const { f, clock } = await setup(t);
  clock.ms = 2;
  assert.ok(f.play("tick"));
  assert.equal(f.play("tick"), undefined);
});

test("duck applies even before the audio graph exists", async (t) => {
  const { f } = await setup(t);
  const gains = [];
  t.mock.method(Context.prototype, "createGain", function () {
    const node = new AudioNode(this);
    gains.push(node);
    return node;
  });
  f.set({ volume: 0.6, duck: 0.25 });
  f.play("tick");
  assert.equal(gains[0].gain.value, 0.15);
});

test("a rejected resume can recover on a later gesture, and unlock fires once", async (t) => {
  const { f, contexts, unlocks } = await setup(t, "suspended");
  f.bind();
  document.fire("keydown", button(), { key: "x" });
  const ctx = contexts[0];
  assert.deepEqual(unlocks, []);
  ctx.resume = async () => { throw Error("blocked"); };
  document.fire("keydown", button(), { key: "x" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(unlocks, []);
  ctx.resume = async () => { ctx.state = "running"; };
  document.fire("keydown", button(), { key: "x" });
  await Promise.resolve();
  assert.deepEqual(unlocks, ["running"]);
  ctx.change("interrupted");
  document.fire("keydown", button(), { key: "x" });
  await Promise.resolve();
  assert.equal(ctx.state, "running");
  ctx.change("running");
  assert.deepEqual(unlocks, ["running"]);
});

test("a gesture retries an interrupted context", async (t) => {
  const { f, contexts } = await setup(t);
  f.bind();
  f.play("tick");
  const ctx = contexts[0];
  ctx.change("interrupted");
  document.fire("pointerdown", document);
  assert.equal(ctx.resumes, 1);
});

test("closing the context replaces the whole graph without emitting a second unlock", async (t) => {
  const { f, contexts, unlocks } = await setup(t);
  f.play("tick");
  contexts[0].change("closed");
  f.play("tap");
  assert.equal(contexts.length, 2);
  assert.equal(contexts[1].starts.length, 2);
  assert.equal(f.getAnalyser().context, contexts[1]);
  assert.deepEqual(unlocks, ["running"]);
});

test("only the newest blocked request starts, including the unlocking key's own cue", async (t) => {
  const { f, contexts, events } = await setup(t, "suspended");
  f.bind();
  const old = f.play("chime");
  f.play("ping");
  document.fire("keydown", button(), { key: "Enter" });
  old.stop();
  const ctx = contexts[0];
  assert.deepEqual(events, ["chime", "ping", "press"]);
  assert.deepEqual(ctx.starts, []);
  ctx.change("running");
  ctx.change("running");
  assert.equal(ctx.starts.length, 2);
  assert.equal(ctx.starts[1], "noise");
  assert.deepEqual(events, ["chime", "ping", "press"]);
});

test("a blocked one-shot expires at one second or can be stopped", async (t) => {
  const { f, contexts, clock } = await setup(t, "suspended");
  f.play("tick");
  const ctx = contexts[0];
  clock.ms += 1000;
  ctx.change("running");
  ctx.change("interrupted");
  f.playSpec([{ kind: "tone" }]).stop();
  ctx.change("running");
  assert.deepEqual(ctx.starts, []);
  ctx.change("suspended");
  f.play("hover");
  clock.ms += 999;
  ctx.change("running");
  assert.equal(ctx.starts.length, 1);
});

test("loops wait, skip interruptions, recover on a new graph and obey stop", async (t) => {
  const { f, contexts, clock } = await setup(t, "suspended");
  const intervals = new Set();
  t.mock.method(globalThis, "setInterval", (fn) => { intervals.add(fn); return fn; });
  t.mock.method(globalThis, "clearInterval", (fn) => intervals.delete(fn));
  const repeat = () => intervals.forEach((fn) => fn());
  const h = f.play("hover", { loop: true });
  f.play("tick", { loop: true }).stop();
  const ctx = contexts[0];
  clock.ms += 2000;
  repeat();
  assert.deepEqual(ctx.starts, []);
  ctx.change("running");
  assert.equal(ctx.starts.length, 1);
  ctx.change("interrupted");
  repeat();
  assert.equal(ctx.starts.length, 1);
  ctx.change("running");
  repeat();
  assert.equal(ctx.starts.length, 2);
  ctx.change("closed");
  f.unlock();
  contexts[1].change("running");
  repeat();
  assert.equal(contexts[1].starts.length, 1);
  h.stop(); h.stop();
  assert.equal(intervals.size, 0);
});

test("a transform copies only known wave pairs", async (t) => {
  const { f } = await setup(t);
  const wave = { triangle: "sine", square: "typo", bogus: "sine", sine: ["triangle"] };
  f.set({ theme: { transform: { wave } } });
  wave.triangle = "square";
  assert.deepEqual(f.getSet().transform.wave, { triangle: "sine" });
});

test("throwing mid-voice restores transpose, gain and routing for exports and live play", async (t) => {
  const { f, contexts, offline } = await setup(t);
  f.set({ transpose: 3 });
  f.unlock();
  const ctx = contexts[0];
  t.mock.method(ctx, "createOscillator", () => { throw Error("voice"); }, { times: 1 });
  assert.throws(() => f.play("hover", { pitch: 8, volume: 0.2 }), /voice/);
  assert.equal(f.get().transpose, 3);
  await f.toBuffer("glide");
  assert.equal(offline[0].peaks[0], f.getSpec("glide")[0].peak);
  f.play("pop");
  assert.equal(ctx.starts.length, 2);
});

test("a failure while building an offline graph can't strand live audio there", async (t) => {
  const { f, contexts } = await setup(t);
  f.unlock();
  t.mock.method(OfflineAudioContext.prototype, "createConvolver", () => { throw Error("room"); }, { times: 1 });
  await assert.rejects(f.toWav("ping"), /room/);
  f.play("ping");
  assert.equal(contexts[0].starts.length, 2);
  assert.ok(await f.toWav("tick"));
});

test("buffers, WAVs and sprites repeat exactly, including noise and the room", async (t) => {
  const { f } = await setup(t);
  const spec = f.getSpec("swoosh");
  for (const render of [() => f.toBuffer("tick"), () => f.toBufferSpec(spec)]) {
    const first = await render(), second = await render();
    assert.deepEqual(first.getChannelData(0), second.getChannelData(0));
  }
  for (const render of [() => f.toWav("tick"), () => f.toWavSpec(spec), async () => (await f.toSprite()).blob]) {
    const first = await render(), second = await render();
    assert.ok(Buffer.from(await first.arrayBuffer()).equals(Buffer.from(await second.arrayBuffer())));
  }
});

test("multi-voice renders mix in pairs for a stable floating-point sum", async (t) => {
  const { f, offline } = await setup(t);
  await f.toBuffer("chime");
  assert.equal(offline[0].inputs, 2);
});

test("export length fits the last transformed voice and its room, without slowing short cues", async (t) => {
  const { f, offline } = await setup(t);
  f.set({ theme: { attack: 6, decay: 6 } });
  await f.toBuffer("tick");
  assert.ok(offline[0].length <= 2.8 * 44100);
  for (const kind of ["tone", "cluster", "noise"]) {
    await f.toBufferSpec([{ kind, at: 1.5, n: 12, step: 0.2, a: 0.5, d: 2.5, send: 1 }]);
    const ctx = offline.at(-1);
    assert.ok(ctx.length / ctx.sampleRate >= ctx.last + 1.4, kind);
  }
});

test("a custom id and null family reach play listeners", async (t) => {
  const { f } = await setup(t);
  const events = [];
  f.on("play", (e) => events.push(e));
  f.playSpec([{ kind: "tone" }], { id: "my cue" });
  assert.deepEqual(events, [{ name: "my cue", family: null }]);
});
