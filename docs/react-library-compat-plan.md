# Validating Octane via real React libraries — plan

> This document covers adapting React library bindings so they run **on Octane**.
> For the inverse architecture—rendering compiled Octane islands inside an existing
> real React 19 tree—see
> **[react-hosted-octane-compat-plan.md](./react-hosted-octane-compat-plan.md)**.

> The June 2026 pilot used selected upstream tests to measure hook, effect, store,
> context, and Suspense behavior. For work on an existing binding, follow
> [binding maintenance](../.rulesync/skills/update-bindings/SKILL.md). For copied
> or rewritten React implementations, the [port workflow](../.rulesync/skills/octane-react-library-port/SKILL.md)
> requires an inventory and disposition for every applicable upstream test.

## 1. The honest reframe

"Just rename `react` → `octane` and it renders" is **false** for Octane, and the
reason is architectural: **Octane is a compiler framework, not a runtime VDOM.**

- [`createElement`](../packages/octane/src/runtime/elements.ts) produces a
  descriptor carrying the type, props, key, ref, and children. Octane compiles
  templates into DOM operations. The `octane/jsx-runtime` package subpath
  provides JSX type declarations for source compiled by Octane.
- The compiler assigns call-site slots to stateful hooks. Slots can be symbols
  or numbers. Ordinary custom hooks receive their original arguments. A binding
  that declares manual slot handling can receive a trailing slot in its hook
  implementation.

For an existing component compiled for React's JSX runtime, [`ReactCompat`](./react-compat.md)
lets React own that subtree inside an Octane app.

The pilot explored a native port. It reused each library's framework-independent
core, implemented its React-facing hooks against Octane, and ran selected
upstream test components through the differential harness.

A pass-rate then measures real-world hook parity, **not** whether React renders
unchanged.

## 2. Strategy (three legs, applied per library)

1. **Core reuse** — import the library's vanilla kernel unchanged (it imports nothing
   from React, so it runs on Octane as-is). Its existing pure-logic unit tests run as
   a free green baseline.
2. **Binding re-implementation** — re-author the thin React binding against Octane
   hooks. Almost everything reduces to
   `useSyncExternalStore(subscribe, getSnapshot[, getServerSnapshot])` (Octane ships a
   full React-19-shape, tearing-tested implementation) plus
   `useState`/`useReducer`/`useEffect`/`useLayoutEffect`/`useMemo`/`useCallback`/
   `useRef`/`useContext`/`createContext`/`use`/`createPortal`/`flushSync`.
   Octane exports a no-op `useDebugValue`. Components receive `ref` as a prop.
3. **Test porting** — the pilot sampled tests. For a port, account for the
   applicable upstream suite and route each case to the appropriate harness:
   - **DOM output over an event sequence** → the **differential rig**
     (`mountDifferential`): same `.tsrx` compiled to both Octane and React, byte-equal
     `innerHTML` after each `step()`, React is the oracle, divergence throws.
   - **Render-count / selector-bailout / subscription bookkeeping / effect order** →
     **Octane-only conformance** (`mount`/`act`/`flushEffects`/`createLog`) — the rig
     is `innerHTML`-only and **blind** to these.
   - **Keyed-reorder node identity** → the **identity harness**
     (`snapshotKeyed`/`diffIdentity`) — Octane's LIS reconciler moves a *different set*
     of nodes than React's `lastPlacedIndex` even at identical final DOM.

Executable binding parity follows the repository-wide
[React parity test-execution contract](./react-parity-testing.md). The complete
local Vitest project declares parity ownership with `testExecution.group` and,
for a mixed project, the parity-owned `testExecution.include` patterns. The
generic Node 24 parity job discovers package manifests automatically; the
ordinary sharded config derives and runs the non-parity complement. Package
paths and package-specific parity jobs do not belong in `ci.yml`.

## 3. Ranked targets

| # | Library | Effort | Why it's here | What passing proves |
|---|---|---|---|---|
| 1 | **zustand** | S | Binding is literally `useStore = useSyncExternalStore(api.subscribe, () => selector(api.getState()))`; vanilla `createStore` is pure; clicks only — **runs on the existing rig with zero harness work**. | `useSyncExternalStore` honors React 18/19's external-store contract under a real, widely-deployed binding. |
| 2 | **valtio** | M | `useSnapshot` = uSES + useMemo + useRef + useLayoutEffect; Proxy access-tracking populated by **synchronous** render-body/text-hole reads. | layout-effect-after-DOM ordering; Octane evaluates setup scope + `{expr as string}` synchronously; render-optimization bail-out (via a render-counter conformance test). |
| 3 | **jotai** | M | Binding is `useReducer` + `useEffect(store.sub)` (**not** uSES) → validates a different subscription path + re-render minimization. | useReducer force-update + useEffect lifecycle; write-only `useSetAtom` non-rerender; derived-atom bail-out. |
| 4 | **react-redux** (hooks only) | M | The canonical selector-memoization + custom-equality bail-out + context-store pattern the ecosystem copies. | uSES + useContext + useMemo/useCallback/useRef compose into selector-with-equality bailout. *(Exclude `connect()`.)* |
| 5 | **@xstate/react** | M | Whole `xstate` reused unchanged; binding is useState-lazy + effect lifecycle + uSES + selector shim. | effect-driven subscribe/unsubscribe timing; selector bailout under a real machine core. |
| 6 | **@tanstack/react-query** | L | `query-core` (v5, no react-dom) reused; binding adds 3-arg uSES + context + Suspense throw-to-suspend. **Strongest end-to-end proof** (store + context + suspense). | getServerSnapshot, suspense throw/reveal, context — but async-heavy. |
| 7 | **react-hook-form** | L | First lib that exercises Octane's **divergences as strengths**: uncontrolled inputs, native delegated input/change/blur/submit, callback-ref attach/detach timing. `createFormControl` engine (~1.3k LOC) is pure. | the least-tested, highest-value ref-and-native-event workload, with React as oracle. |
| 8 | **@floating-ui/react** | L | refs-as-props + native events + portal + useId + layout-effect, in aggregate. `@floating-ui/dom` core is vanilla. | binding plumbing (refs/effects/portal/events/state). *Not* positioning (jsdom has no layout). `flushSync` re-entrancy from an effect is the likely snag. |

*(Deliberately deferred / out of first slices: `connect()` HOC, valtio
`proxyMap`/`proxySet`, RHF `useFieldArray` identity, FloatingFocusManager, downshift
legacy class render-prop, usehooks-ts DOM hooks gated on jsdom matchMedia/observer
fidelity.)*

## 4. Harness pieces proposed for the pilot

- **Native non-click event drivers** on the rig: `input`/`change`/`blur`/`keydown`/
  `pointerdown`/`submit` helpers that dispatch the *same* native event on the matched
  element in **both** containers before the diff. (`delegateEvents` already lists
  click/input/change/keydown/submit.)
- **Async `step` variant** that advances fake timers and drains **both** runtimes
  (`drainPassiveEffects` + React `act`) + microtasks before comparing — for
  promise/timer libraries (Query, xstate delays). Force notification batching
  synchronous so commit boundaries line up.
- **Binding-alias resolution** in `_setup.ts` / the Vite plugin: a library specifier
  appearing literally in a `.tsrx` resolves to the **Octane** binding on the Octane
  side and the **React** binding on the React side (mirrors the existing
  `octane → react` rewrite).
- The pilot proposed a no-op `useDebugValue` shim. Bindings can now import `useDebugValue` directly from `octane`.
- A **render-count conformance pattern** (`createLog` + effect counter, or a counter
  prop projected to DOM text) for the bail-out behaviors the `innerHTML` rig can't see.
- A **vanilla-core vendoring convention** so each library's kernel is pulled in
  unchanged and its pure unit tests run as a baseline.
- A shared **`useSyncExternalStoreWithSelector` reimpl** (over Octane
  useRef/useMemo/useEffect/uSES) for zustand-traditional, react-redux, xstate.

## 5. Phases

The maintained binding catalog now also includes
`@octanejs/alien-signals`, a thin port of `react-alien-signals@0.3.0` over the
framework-neutral `alien-signals@1.0.4` core. Its focused suite covers external
store subscriptions, computed values, effect and scope ownership, SSR, and
hydration rather than the differential DOM harness.

Target #5 has landed as [`@octanejs/xstate`](../packages/xstate) (a port of
`@xstate/react@6.1.0`), alongside
[`@octanejs/xstate-store`](../packages/xstate-store) (`@xstate/store-react@2.0.0`),
which the ranked table did not anticipate. Both carry the full six-lane evidence
model: the vendored upstream suite run unchanged against React, the same case
identities re-run on Octane, both type suites, and — for `@octanejs/xstate` — a
differential lane. `docs/bindings-status.md` is the generated source of truth for
what is landed; this table stays a record of the original ranking.

- **P0 — Bootstrap (1–2d):** audit existing assets (rig, `_setup.ts` rename mechanics,
  conformance + identity helpers, the two existing store fixtures), add the
  `useDebugValue` shim, decide the binding-alias mechanism, set the citation
  convention (each ported `it(...)` → a `step()` name).
- **P1 — Zustand (2–3d):** the zero-friction proof on the existing click-only rig.
  Lands a real third-party pass-rate fast and validates the whole methodology.
- **P2 — Valtio + Jotai + react-redux + xstate (1.5–2wk):** the uSES/subscription
  cohort. Adds the binding-alias + render-count conformance + `{sync:true}` fixtures;
  per-library pass-rate table.
- **P3 — Harness extension (1wk, overlaps):** native event drivers + async step.
- **P4 — TanStack Query (1–1.5wk):** strongest end-to-end (store + context + suspense);
  share one `QueryClient` across both rig sides; settle-then-compare.
- **P5 — react-hook-form + @floating-ui/react (1.5–2wk):** refs/native-events/portals/
  uncontrolled.
- **P6 — Scorecard & divergence ledger (3–4d):** per-library matrix; classify each
  fail as **(a) genuine Octane bug**, **(b) intentional divergence**, or **(c) jsdom/
  environment artifact**; roll up a "real-world React-binding parity %" with caveats;
  feed genuine bugs back as regression fixtures, record divergences in
  `react-parity-migration-plan.md`.

## 6. What a pass-rate proves — and doesn't

**Proves** (React as live oracle, real third-party code): `useSyncExternalStore`
external-store contract (subscribe/unsubscribe, fresh getSnapshot per commit,
getServerSnapshot, tearing prevention, store-swap re-subscription); commit/batching
timing; effect ordering (child-first mount, parent-first deletion); useState lazy-init,
useReducer force-update, useMemo/useCallback/useRef identity, useContext propagation,
`use()`/Suspense throw-to-suspend+reveal, useId stability, native delegated events,
callback-ref timing, createPortal bubble-out, and the form-control model
(uncontrolled at the time; controlled `value`/`checked` shipped 2026-07-08) —
for the cases these libraries actually depend on.

**Does NOT prove:** that React **components** run unchanged (they're re-authored in
`.tsrx`); runtime-VDOM features Octane lacks by design (synthetic `onChange`,
`forwardRef`, StrictMode double-invoke, class components, RSC/
Fizz/SuspenseList, react-dom internals/test-renderer — controlled-input
reassertion was on this list until the 2026-07-08 reversal shipped it); pixel positioning (no jsdom
layout); concurrent mid-render interleaving (Octane is synchronous); and the **specific
set of physically-moved nodes** in keyed reorders (LIS ≠ React; final DOM identical,
move set not — `innerHTML` can't see it).

Every failure is triaged as **bug vs intentional-divergence vs environment-artifact**
before it counts against parity.

For event ports, preserve public component/library callbacks named `onChange`.
Only rewrite a callback when it is wired to a standard text-entry DOM host and is
meant to observe every edit; that host uses `onInput`. Native commit-on-blur text
behavior may keep `onChange` with `suppressNativeChangeWarning`, while selects and
checkbox/radio hosts keep native `onChange` without suppression. The compiler's
`OCTANE_NATIVE_TEXT_ONCHANGE` warning and the development final-props fallback are
the migration audit, not permission for a blanket source-text replacement.

## 7. Key risks

- **Partly circular:** Octane already ships uSES + ported React's `useSyncExternalStore-test.js`,
  so the base shim proves little new — weight scoring toward the *with-selector* layer,
  real bindings, and render-count/bailout behavior.
- **Rig is `innerHTML`-only** → blind to render-counts, selector/proxy bailout, and
  keyed move-sets (the headline optimizations of valtio/redux/RHF). Needs dedicated
  conformance/identity tests or these silently "pass".
- **jsdom fidelity** is the confounder (focus/activeElement/relatedTarget, layout/
  getBoundingClientRect, matchMedia/observers, MutationObserver) — can masquerade as
  Octane bugs. Defer + triage.
- **Async libraries** need deterministic timer-advance + dual-runtime draining or
  snapshots race.
- **StrictMode render-count expectations** in upstream tests assume double-invoke;
  Octane's counts are cleaner (a plus) but expected numbers must be adjusted.
- **Authoring tax is real:** `.map()`→`@for(key)`, class ErrorBoundary→`@try`,
  `renderHook`→DOM-projecting `.tsrx` wrapper, `forwardRef`→refs-as-props. "Port the
  suite" is really "rewrite a curated slice" — pass-rate is over that slice, disclosed.
- **`flushSync` re-entrancy from an effect** (floating-ui) is the likeliest hard snag.

## 8. Original pilot checklist — Zustand

No new harness needed. Against the existing click-only differential rig:

1. `tests/_vendor/zustand/vanilla.ts` (zustand's `createStore`, unchanged) +
   `binding.ts` implementing `create`/`useStore` as
   `useSyncExternalStore(api.subscribe, () => selector(api.getState()))` + a no-op
   `useDebugValue` shim.
2. `tests/_fixtures/zustand-counter.tsrx` (modeled on `sync-external-store.tsrx`):
   ```tsrx
   function Counter(props) @{
     const n = useStore(props.store, (s) => s.count);
     <div>
       <p class="value">{n as string}</p>
       <button onClick={() => props.store.setState((s) => ({ count: s.count + 1 }))}>{'inc'}</button>
     </div>
   }
   ```
   plus a multi-consumer / selector-bailout sibling fixture.
3. `tests/differential/zustand.test.ts` → `mountDifferential('_fixtures/zustand-counter.tsrx', 'Counter', { store })`,
   asserting byte-identical `innerHTML` via `step()` after each click (React = oracle).
4. `tests/conformance/zustand-conformance.test.ts` → subscribe-on-mount /
   unsubscribe-on-unmount (`listenerCount`) + selector-equality re-render suppression
   (`createLog`).

This lands a real third-party-binding pass-rate immediately and proves the methodology
end-to-end with zero harness work.
