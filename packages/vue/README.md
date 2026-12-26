# @foleyjs/vue

Vue 3 bindings for [Foley](https://github.com/eakbulut/foley) — sound effects for the interface, performed live.

```sh
npm install @foleyjs/core @foleyjs/vue
```

```js
import { createApp } from "vue";
import { FoleyPlugin } from "@foleyjs/vue";

createApp(App).use(FoleyPlugin, { volume: 0.7, theme: "soft" }).mount("#app");
```

```html
<button v-foley="'success'">Save</button>
<a v-foley:hover="'tick'">Docs</a>
<button v-foley:press="'thock'">Key</button>
<button v-foley:toggle :aria-pressed="on" @click="on = !on">Dark mode</button>
<div v-foley:dblclick="'pop'">Card</div>
```

The plugin registers the `v-foley` directive, applies your settings, and wires any `data-foley-*` attributes. `theme` also takes a [sound set](https://github.com/eakbulut/foley#sound-sets). Everything from `@foleyjs/core` is also re-exported.

## The directive

`v-foley:click`, `:hover`, `:press`, `:release`, `:toggle`, and `:type` write the matching `data-foley-*` attribute, with the same defaults. With no argument it means click. Any other argument is a DOM event name. Changing the value changes the cue.

`:toggle` reads the control's state after your click handler runs, so your code has to update it, as `on` does above.

Those six play from a listener on the document, so `@click.stop` on the element silences its click cue. You can also register `vFoley` without the plugin; the first one mounted calls `bind()` for the whole page.

## Appearing and changing elements

Call `observe()` once, after mounting, to sound elements that enter, leave, or change state. The initial render is silent.

```js
import { observe } from "@foleyjs/vue";

observe();
```

```html
<div v-if="saved" role="status" data-foley-enter="bubble" data-foley-exit="whoosh">Saved</div>
```

Write these attributes directly: `v-foley:change` listens for the native `change` event. With server rendering, register the plugin on both sides and call `observe()` in the browser.

[Full documentation →](https://github.com/eakbulut/foley#readme) · [Live demo →](https://usefoley.dev/)

MIT © eakbulut and Foley contributors.
