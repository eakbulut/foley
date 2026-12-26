/* @foleyjs/vue — Vue 3 bindings for Foley */
import { bind, panFor, play, set } from "@foleyjs/core";

/* the attributes bind() handles, except click: that one has always listened on the
   element itself, so it still sounds under @click.stop. observe()'s are left out on
   purpose too: v-foley:change has always meant the native change event. */
const BOUND = ["hover", "press", "release", "toggle", "type"];

function apply(el, { arg = "click", value }) {
  if (BOUND.includes(arg)) {
    el.setAttribute("data-foley-" + arg, value || "");
    /* covers use without the plugin. Events are retargeted on their way out of a
       shadow root, so a custom element's own root has to be the one bound. */
    const root = el.getRootNode();
    bind(root.nodeType === 11 && root.host ? root : document);
    return;
  }
  const on = el._foley || (el._foley = {});
  /* one listener that reads the current cue: swapping listeners while their own
     event is being handled would drop the sound */
  if (!on[arg]) {
    const handler = () => play(handler.cue, { pan: panFor(el) });
    on[arg] = handler;
    el.addEventListener(arg, handler);
  }
  on[arg].cue = value || "tap";
}

function clear(el, { arg = "click" }) {
  if (BOUND.includes(arg)) { el.removeAttribute("data-foley-" + arg); return; }
  if (!el._foley || !el._foley[arg]) return;
  el.removeEventListener(arg, el._foley[arg]);
  delete el._foley[arg];
}

/* v-foley:[arg] can change its argument; Vue only hands us the old value */
const before = (binding, vnode, prevVnode) => prevVnode.dirs[vnode.dirs.indexOf(binding)];

/**
 * v-foley directive. Click and raw DOM events listen on the element; the rest write
 * the matching data-foley-* attribute and let bind() play it.
 *
 *   <button v-foley="'success'">Save</button>       click → success
 *   <a v-foley:hover="'tick'">Docs</a>              data-foley-hover="tick"
 *   <button v-foley:toggle :aria-pressed="on">      data-foley-toggle
 *   <div v-foley:dblclick="'pop'">                  any other argument is a DOM event
 */
export const vFoley = {
  mounted: apply,
  /* every directive clears before any applies, so two can trade arguments */
  beforeUpdate(el, binding, vnode, prevVnode) {
    const old = before(binding, vnode, prevVnode);
    if (old.arg !== binding.arg) clear(el, old);
  },
  updated(el, binding, vnode, prevVnode) {
    const old = before(binding, vnode, prevVnode);
    if (old.arg !== binding.arg || old.value !== binding.value) apply(el, binding);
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
