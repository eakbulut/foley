# @foleyjs/react

React bindings for [Foley](https://github.com/eakbulut/foley) — sound effects for the interface, performed live.

```sh
npm install @foleyjs/core @foleyjs/react
```

```jsx
import { useFoley } from "@foleyjs/react";

function App() {
  const { play } = useFoley({ volume: 0.7, theme: "soft" });
  return (
    <>
      <button data-foley-press data-foley-release onClick={() => play("success")}>
        Save
      </button>
      <a data-foley-hover="tick">Docs</a>
    </>
  );
}
```

`useFoley()` calls `bind()` once on mount (StrictMode-safe — it's idempotent) and returns `{ play, set, get, toWav, toBuffer, on, bind }`. Everything from `@foleyjs/core` is also re-exported, so one import covers both.

`theme` also takes a [sound set](https://github.com/eakbulut/foley#sound-sets).

## Appearing and changing elements

Call `observe()` once to sound elements that mount, unmount, or change state. Put it in a component that stays mounted, like the parent here: it returns its own cleanup, and the initial render is silent.

```jsx
import { useEffect, useState } from "react";
import { observe } from "@foleyjs/react";

function Toasts() {
  const [saved, setSaved] = useState(false);
  useEffect(() => observe(), []);
  return (
    <div role="status">
      <button onClick={() => setSaved(!saved)}>Save</button>
      {saved && <p data-foley-enter="bubble" data-foley-exit="whoosh">Saved</p>}
    </div>
  );
}
```

## Toggles

`data-foley-toggle` reads the control's state after your click handler runs, so keep that state in the markup:

```jsx
import { useState } from "react";

function DarkMode() {
  const [on, setOn] = useState(false);
  return (
    <button data-foley-toggle aria-pressed={on} onClick={() => setOn(!on)}>Dark mode</button>
  );
}
```

## Next.js

Call `useFoley()` in one client component and render it in your root layout. Server Components can use `data-foley-*` attributes as they are.

```tsx
// app/foley.tsx
"use client";
import { useFoley } from "@foleyjs/react";

export function Foley() {
  useFoley({ volume: 0.7 });
  return null;
}
```

```tsx
// app/layout.tsx
import { Foley } from "./foley";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><Foley />{children}</body>
    </html>
  );
}
```

[Full documentation →](https://github.com/eakbulut/foley#readme) · [Live demo →](https://usefoley.dev/)

MIT © eakbulut and Foley contributors.
