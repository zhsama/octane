# @octanejs/zustand

[zustand](https://github.com/pmndrs/zustand) for the [octane](https://github.com/octanejs/octane) UI framework.

## Installation

```sh
npm install @octanejs/zustand
pnpm add @octanejs/zustand
```

zustand separates a framework-agnostic **vanilla store** (`createStore`) from a tiny
**React binding** (`create` + `useStore`) built on `useSyncExternalStore`. This package
reuses the vanilla store unchanged (re-exported verbatim from `zustand/vanilla`) and
reimplements only the binding on top of octane's `useSyncExternalStore`. The public
surface matches zustand 1:1 — most zustand code works by changing the import.

```tsx
// before
import { create } from 'zustand';
// after
import { create } from '@octanejs/zustand';

const useBearStore = create((set) => ({
  bears: 0,
  increase: () => set((s) => ({ bears: s.bears + 1 })),
}));

function BearCounter() @{
  const bears = useBearStore((s) => s.bears);
  <h1>{bears as string} bears</h1>
}
```

## Entry points

| import | what you get | notes |
| --- | --- | --- |
| `@octanejs/zustand` | `create`, `useStore`, `createStore` | the React binding, octane-bound |
| `@octanejs/zustand/vanilla` | `createStore` + types | re-exported verbatim from zustand |
| `@octanejs/zustand/shallow` | `shallow`, `useShallow` | `shallow` verbatim; `useShallow` octane-bound |
| `@octanejs/zustand/middleware` | `persist`, `devtools`, `subscribeWithSelector`, `combine`, `redux`, `createJSONStorage`, … | re-exported verbatim (all framework-agnostic) |
| `@octanejs/zustand/traditional` | `createWithEqualityFn`, `useStoreWithEqualityFn` | octane-bound (selector + equality fn) |

## How it works

Name your bound hook `useBearStore` (or another `use*` name) so the compiler
recognizes each call site. Calls to `useBearStore(a)` and `useBearStore(b)` in
one component have independent subscriptions.

Ordinary custom hooks receive the arguments you pass. This binding opts into
`octane.hookSlots.manual`, so its implementation also receives the caller's
slot. `useStore` forwards that slot to `useSyncExternalStore`.

## Selecting object slices — `useShallow`

A selector that returns a fresh object/array each call (`(s) => ({ a: s.a })`) never
compares Object.is-equal, so it violates `useSyncExternalStore` snapshot stability
and reaches the maximum update depth guard. Wrap it with `useShallow` to cache
the selection by shallow equality:

```tsx
import { useShallow } from '@octanejs/zustand/shallow';

function Sliced() @{
  const { a, b } = useBearStore(useShallow((s) => ({ a: s.a, b: s.b })));
  // re-renders only when a or b actually changes
}
```

## Equality functions — `traditional`

For the equality-fn pattern, `@octanejs/zustand/traditional` provides
`createWithEqualityFn` / `useStoreWithEqualityFn`:

```tsx
import { createWithEqualityFn } from '@octanejs/zustand/traditional';
import { shallow } from '@octanejs/zustand/shallow';

const useStore = createWithEqualityFn((set) => ({ a: 0, b: 0 }), shallow);
const { a } = useStore((s) => ({ a: s.a })); // bails out via shallow
```

For most object-slice selections, prefer `useShallow` — the v5-recommended approach.

## Status

Current scope, known divergences, and verification status are tracked in the
generated [bindings status table](../../docs/bindings-status.md), sourced from
this package's [`status.json`](./status.json).
