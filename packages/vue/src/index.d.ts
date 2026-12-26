import type { App, Directive } from "vue";
import type { CueName, set } from "@foleyjs/core";

/** v-foley directive: v-foley="'success'", v-foley:hover="'tick'", v-foley:toggle. */
export declare const vFoley: Directive<HTMLElement, CueName | undefined>;

/** app.use(FoleyPlugin, settings?) — registers v-foley, applies settings, and calls bind(). */
export declare const FoleyPlugin: {
  install: (app: App, options?: Parameters<typeof set>[0]) => void;
};

export * from "@foleyjs/core";
