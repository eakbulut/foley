import type * as core from "@foleyjs/core";

/** The core's own functions, picked rather than redeclared so the types cannot drift. */
export type FoleyHandle = Pick<typeof core,
  "play" | "set" | "get" | "toWav" | "toBuffer" | "on" | "bind">;

/** Wires data-foley-* attributes on mount and applies initial settings. */
export declare function useFoley(options?: Parameters<typeof core.set>[0]): FoleyHandle;

export * from "@foleyjs/core";
