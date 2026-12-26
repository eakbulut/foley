import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

const corePkg = readJson("package.json");
const reactPkg = readJson("packages/react/package.json");
const vuePkg = readJson("packages/vue/package.json");

/* ---------- package metadata ---------- */

test("framework packages share the core's version", () => {
  assert.equal(reactPkg.version, corePkg.version);
  assert.equal(vuePkg.version, corePkg.version);
});

test("framework packages declare core as a compatible peer", () => {
  for (const pkg of [reactPkg, vuePkg]) {
    const peer = pkg.peerDependencies["@foleyjs/core"];
    assert.ok(peer, pkg.name + " missing @foleyjs/core peer dependency");
    assert.equal(peer, "^" + corePkg.version, pkg.name + " peer range out of sync");
  }
});

test("framework packages are public, scoped, and MIT", () => {
  for (const pkg of [reactPkg, vuePkg]) {
    assert.ok(pkg.name.startsWith("@foleyjs/"));
    assert.equal(pkg.publishConfig.access, "public");
    assert.equal(pkg.license, "MIT");
    assert.ok(pkg.repository.directory.startsWith("packages/"));
  }
});

/* ---------- actual imports ---------- */

test("@foleyjs/react exports a working useFoley and re-exports the core", async () => {
  const mod = await import("../packages/react/src/index.js");
  assert.equal(typeof mod.useFoley, "function");
  assert.equal(typeof mod.play, "function", "core re-export missing");
  assert.equal(Object.keys(mod.cues).length, 30);
});

test("@foleyjs/vue exports a well-formed directive and plugin", async () => {
  const mod = await import("../packages/vue/src/index.js");
  assert.equal(typeof mod.vFoley.mounted, "function");
  assert.equal(typeof mod.vFoley.unmounted, "function");
  assert.equal(typeof mod.FoleyPlugin.install, "function");
  assert.equal(typeof mod.play, "function", "core re-export missing");
});

/* no DOM here: just enough of an element to record what the directive does to it */
function fakeEl() {
  const attrs = {}, listeners = {}, events = [];
  return {
    attrs, listeners, events,
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    addEventListener: (ev, fn) => { events.push(["add", ev]); listeners[ev] = fn; },
    removeEventListener: (ev, fn) => {
      assert.equal(fn, listeners[ev], "removed a listener that was never added");
      events.push(["remove", ev]); delete listeners[ev];
    },
    getRootNode: () => globalThis.document,
  };
}
async function withVue(run) {
  const mod = await import("../packages/vue/src/index.js");
  const had = globalThis.document, hadWindow = globalThis.window;
  const binds = [];
  globalThis.document = { nodeType: 9, addEventListener: (ev) => binds.push(ev) };
  globalThis.window = { addEventListener() {} }; /* bind() is inert without one */
  try { run(mod, binds); } finally {
    if (had === undefined) delete globalThis.document; else globalThis.document = had;
    if (hadWindow === undefined) delete globalThis.window; else globalThis.window = hadWindow;
  }
}
/* Vue passes both vnodes; the previous binding is only reachable through them */
function update(vFoley, el, old, next) {
  vFoley.beforeUpdate(el, next, { dirs: [next] }, { dirs: [old] });
  vFoley.updated(el, next, { dirs: [next] }, { dirs: [old] });
}

test("vue directive attaches and removes its listener", () => withVue(({ vFoley }) => {
  const el = fakeEl();
  const binding = { value: "tick", arg: "dblclick" };
  vFoley.mounted(el, binding);
  assert.deepEqual(el.attrs, {}, "a raw DOM event must not invent an attribute");
  vFoley.unmounted(el, binding);
  assert.deepEqual(el.events, [["add", "dblclick"], ["remove", "dblclick"]]);
}));

test("vue directive hands every attribute bind() handles to bind()", () => withVue(({ vFoley }, binds) => {
  const src = readFileSync(join(root, "src/foley.js"), "utf8");
  const body = src.match(/export function bind\(root\) \{[\s\S]*?\n\}/)[0];
  const args = new Set([...body.matchAll(/data-foley-(\w+)/g)].map((m) => m[1]));
  assert.ok(args.size >= 6, "expected to find the attributes in bind()");
  args.delete("click"); /* listens on the element: @click.stop must not silence it */
  for (const arg of args) {
    const el = fakeEl();
    vFoley.mounted(el, { value: "pop", arg });
    assert.deepEqual(el.attrs, { ["data-foley-" + arg]: "pop" });
    vFoley.unmounted(el, { value: "pop", arg });
    assert.deepEqual(el.attrs, {}, `v-foley:${arg} left its attribute behind`);
    assert.deepEqual(el.events, [], `v-foley:${arg} must not add a second implementation`);
  }
  assert.ok(binds.includes("click"), "without the plugin, mounting must call bind()");
}));

test("vue directive defaults to click, on the element itself", () => withVue(({ vFoley }, binds) => {
  const el = fakeEl();
  vFoley.mounted(el, { value: undefined });
  assert.deepEqual(el.attrs, {});
  assert.equal(el.listeners.click.cue, "tap");
  assert.deepEqual(binds, [], "a click cue alone must not wire the whole page");
}));

test("vue directives can trade arguments in one update", () => withVue(({ vFoley }) => {
  const el = fakeEl();
  const old = [{ value: "ping", arg: "click" }, { value: "thock", arg: "press" }];
  const next = [{ value: "ping", arg: "press" }, { value: "thock", arg: "click" }];
  old.forEach((b) => vFoley.mounted(el, b));
  for (const hook of ["beforeUpdate", "updated"]) next.forEach((b) => vFoley[hook](el, b, { dirs: next }, { dirs: old }));
  assert.deepEqual(el.attrs, { "data-foley-press": "ping" });
  assert.equal(el.listeners.click.cue, "thock");
}));

test("vue directive follows value and argument changes", () => withVue(({ vFoley }) => {
  const el = fakeEl();
  const steps = [
    { value: "tick", arg: "hover" },
    { value: "pop", arg: "hover" },
    { value: "pop", arg: "dblclick" },
    { value: "bell", arg: "dblclick" },
    { value: "bell", arg: "press" },
  ];
  vFoley.mounted(el, steps[0]);
  update(vFoley, el, steps[0], steps[1]);
  assert.deepEqual(el.attrs, { "data-foley-hover": "pop" });
  update(vFoley, el, steps[1], steps[2]);
  assert.deepEqual(el.attrs, {});
  const first = el.listeners.dblclick;
  update(vFoley, el, steps[2], { ...steps[2] });
  assert.equal(el.listeners.dblclick, first, "an unrelated re-render must not re-wire");
  update(vFoley, el, steps[2], steps[3]);
  assert.equal(el.listeners.dblclick, first, "swapping listeners mid-event would drop the sound");
  assert.equal(first.cue, "bell");
  update(vFoley, el, steps[3], steps[4]);
  assert.deepEqual(el.listeners, {});
  assert.deepEqual(el.attrs, { "data-foley-press": "bell" });
}));

/* ---------- package docs and types ---------- */

test("the React handle's types name exactly what useFoley returns", () => {
  const js = readFileSync(join(root, "packages/react/src/index.js"), "utf8");
  const dts = readFileSync(join(root, "packages/react/src/index.d.ts"), "utf8");
  const returned = js.match(/useMemo\(\(\) => \(\{([^}]*)\}/)[1].match(/\w+/g);
  const typed = [...dts.match(/Pick<typeof core,([^>]*)>/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(typed.sort(), returned.sort());
});

test("package READMEs cover observe()", () => {
  for (const pkg of [reactPkg, vuePkg]) {
    const readme = readFileSync(join(root, pkg.repository.directory, "README.md"), "utf8");
    assert.ok(readme.includes("observe()"), pkg.name + " README never mentions observe()");
    assert.ok(/initial render/i.test(readme), pkg.name + " README must say the initial render is silent");
  }
});

/* ---------- demo stays honest about the packages ---------- */

test("the canonical domain is consistent everywhere", () => {
  const home = corePkg.homepage;
  assert.equal(home, "https://usefoley.dev/");
  assert.equal(reactPkg.homepage, home);
  assert.equal(vuePkg.homepage, home);
  const page = readFileSync(join(root, "index.html"), "utf8");
  assert.ok(page.includes('og:url" content="' + home), "og:url out of sync with homepage");
  assert.ok(page.includes(home + "assets/og-image.png"), "og:image not on the canonical domain");
  const deploy = readFileSync(join(root, ".github/workflows/deploy.yml"), "utf8");
  assert.ok(deploy.includes('echo "usefoley.dev" > _site/CNAME'), "Pages deploy must write the CNAME file");
});

test("agents.md is served and linked, and knows about the framework packages", () => {
  const agents = readFileSync(join(root, "agents.md"), "utf8");
  assert.ok(agents.includes("@foleyjs/react"), "agents.md should recommend the React package");
  assert.ok(agents.includes("@foleyjs/vue"), "agents.md should recommend the Vue package");
  const page = readFileSync(join(root, "index.html"), "utf8");
  assert.ok(page.includes('href="agents.md"'), "demo should link agents.md");
  const deploy = readFileSync(join(root, ".github/workflows/deploy.yml"), "utf8");
  assert.ok(deploy.includes("agents.md"), "Pages deploy must ship agents.md or the site link 404s");
});

test("demo's recipes step references the published packages", () => {
  const page = readFileSync(join(root, "index.html"), "utf8");
  assert.ok(page.includes("@foleyjs/react"), "demo should mention @foleyjs/react");
  assert.ok(page.includes("@foleyjs/vue"), "demo should mention @foleyjs/vue");
  assert.ok(!page.includes("recipes/react"), "demo still references the retired recipes folder");
});
