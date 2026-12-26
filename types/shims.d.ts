/* Stand-ins for what the doc snippets import but this repo does not install, just
   precise enough to check Foley's side of the call. Used only by test/types.test.mjs. */

declare module "vue" {
  export type Directive<El, Value> = { mounted?: (el: El, binding: { value: Value }) => void };
  export type Plugin<Options extends unknown[]> = { install: (app: App, ...options: Options) => void };
  export interface App {
    use<Options extends unknown[]>(plugin: Plugin<Options>, ...options: Options): App;
    mount(root: string): void;
  }
  export function createApp(root: unknown): App;
}

declare module "react" {
  export function useEffect(effect: () => void | (() => void), deps?: unknown[]): void;
  export function useState<T>(initial: T): [T, (next: T) => void];
}

declare namespace React { type ReactNode = unknown; }
declare namespace JSX {
  interface IntrinsicElements { [tag: string]: Record<string, unknown>; }
}

/* names the snippets take from the reader's app */
declare const App: unknown;
declare function work(): Promise<void>;
