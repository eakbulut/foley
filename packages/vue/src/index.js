/* @foleyjs/vue — Vue 3 bindings for Foley */
import { bind, panFor, play, set } from "@foleyjs/core";

/* the attributes bind() handles. observe()'s are left out on purpose: v-foley:change
   has always meant the native change event. */
const BOUND = ["click", "hover", "press", "release", "toggle", "type"];

function apply(el, { arg = "click", value }) {
  if (BOUND.includes(arg)) { el.setAttribute("data-foley-" + arg, value || ""); return; }
  clear(el, { arg });
  const handler = () => play(value || "tap", { pan: panFor(el) });
  (el._foley || (el._foley = {}))[arg] = handler;
  el.addEventListener(arg, handler);
}

function clear(el, { arg = "click" }) {
  if (BOUND.includes(arg)) { el.removeAttribute("data-foley-" + arg); return; }
  if (!el._foley || !el._foley[arg]) return;
  el.removeEventListener(arg, el._foley[arg]);
  delete el._foley[arg];
}

/**
 * v-foley directive. Writes the matching data-foley-* attribute and lets bind() play it.
 *
 *   <button v-foley="'success'">Save</button>       data-foley-click="success"
 *   <a v-foley:hover="'tick'">Docs</a>              data-foley-hover="tick"
 *   <button v-foley:toggle :aria-pressed="on">      data-foley-toggle
 *   <div v-foley:dblclick="'pop'">                  any other argument is a DOM event
 */
export const vFoley = {
  mounted(el, binding) {
    apply(el, binding);
    /* covers use without the plugin. Events are retargeted on their way out of a
       shadow root, so a custom element's own root has to be the one bound. */
    const root = el.getRootNode();
    bind(root.nodeType === 11 && root.host ? root : document);
  },
  updated(el, binding, vnode, prevVnode) {
    /* v-foley:[arg] can change its argument; Vue only hands us the old value */
    const old = prevVnode.dirs[vnode.dirs.indexOf(binding)];
    if (old.arg === binding.arg && old.value === binding.value) return;
    if (old.arg !== binding.arg) clear(el, old);
    apply(el, binding);
  },
  unmounted: clear,
};

/**
 * App plugin: registers the directive, applies settings, wires data-foley-* markup.
 *
 *   import { FoleyPlugin } from "@foleyjs/vue";
 *   app.use(FoleyPlugin, { volume: 0.7, theme: "soft" });
 */
export const FoleyPlugin = {
  install(app, options) {
    if (options) set(options);
    app.directive("foley", vFoley);
    if (typeof document !== "undefined") bind();
  },
};

/* everything from the core, so one import covers both */
export * from "@foleyjs/core";
