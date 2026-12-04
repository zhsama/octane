# Skill: Bridge a React package to Octane

Use this when a user wants a React ecosystem library to work in their Octane app.

## Check for an official binding first

Call `octane_bindings` and look up the React package. The local server returns
a flat map that includes upstream-maintained adapters. The hosted server's
`reactToOctane` map covers the Octane binding catalog. If a name is missing
there, call `octane_bridge_scan` with the React `source` and its `packageName`.
Check the returned `existingBinding` for an upstream adapter such as
`@tanstack/octane-table`.

For a package that needs inspection, use the scanner available on your server.

- **Local stdio server** — Call `octane_bridge_react_package` with `package`
  for an installed npm package or `path` for a local source directory.
  `projectRoot` sets the base for package resolution.
- **Hosted server** — Call `octane_bridge_scan` with the React `source`. Supply
  `packageName` to include the binding and vanilla-core lookups.

## Choose how the component runs

To use an existing React component in an Octane app, `ReactCompat` from
`octane/react` hosts it with React and React DOM. React owns the subtree's
hooks, events, and DOM. See the [interop guide](https://octanejs.dev/docs/react-compat).

For a native Octane port, reuse framework-independent modules, implement the
React adapter's hooks against Octane, and compile the component source with
Octane. Follow the workflow below for this path.

## Workflow

1. **Classify the library.** Find its vanilla core (`zustand/vanilla`,
   `@tanstack/query-core`, `jotai/vanilla`, `xstate`, `@floating-ui/dom`, a
   `*-core` dependency, or a pure internal module). Identify the React surface:
   hooks, components, providers, portals, refs.

2. **Work from a pinned upstream release.** Compare the published package with
   its tagged repository to find the source, tests, fixtures, and runner
   configuration. Record the version, the immutable source identity, and which
   artifact supplied each piece of evidence. Reuse framework-independent
   dependencies through their published imports. For code you copy or adapt,
   verify its license and preserve the required notices. Map each upstream
   surface to the port and record observable divergences. In the Octane
   monorepo, load the `octane-react-library-port` skill for these requirements.

3. **Map the React APIs.** Octane exports many familiar names. Consult the
   `react-divergences` skill for differences in their contracts. Available APIs include `useState`,
   `useReducer`, `useEffect`, `useLayoutEffect`, `useInsertionEffect`, `useMemo`,
   `useCallback`, `useRef`, `useContext`, `useId`, `useImperativeHandle`,
   `useSyncExternalStore` (full React 19 shape, including `getServerSnapshot`),
   `useTransition`, `useDeferredValue`, `useActionState`, `useOptimistic`,
   `useEffectEvent`, `useDebugValue` (accepted no-op), `use`, `startTransition`,
   `memo`, `lazy` (also accepts a bare component from the loader),
   `createContext`, `Suspense`, `createPortal`, `flushSync`, `createRoot`,
   `hydrateRoot`. Everything imports from `octane` (no separate `react-dom`);
   server rendering imports from `octane/server`, including the streaming
   `renderToPipeableStream`/`renderToReadableStream`.

4. **Handle the gaps:**
   - `forwardRef`: does not exist. Accept `ref` as a normal prop (React 19
     style) and drop the wrapper.
   - Class components: rewrite as function components. Error boundary classes
     become `<ErrorBoundary>` or the `@try { } @catch (e) { }` directive.
   - Synthetic `onChange` on standard text hosts: use native `onInput` when the
     callback means every edit. Octane events are native and delegated.
     Controlled `value`/`checked` follow React's semantics (the prop drives the
     DOM property and reasserts on commits), so per-edit controlled-input logic
     ports unchanged apart from the event name. Do not blanket-rewrite public
     callbacks, selects, or checkbox/radio handlers. A deliberate uncontrolled
     text commit may keep `onChange` with `suppressNativeChangeWarning`.
   - StrictMode double-invoke: does not exist; delete test expectations that
     count double renders.

5. **Custom hooks in plain `.ts` files.** The compiler can assign slots to hook
   calls in compiled `.ts` and `.js` modules. If a binding already declares
   hand-slotted sources in `package.json` under `octane.hookSlots.manual`,
   preserve the trailing caller slot and derive a distinct `subSlot` for each
   internal hook call in those files.

6. **Re-author shipped components in `.tsrx`.** `props.children` works, refs are
   props, lists use `@for (const x of xs; key x.id) { }`, conditionals use
   `@if`, dynamic text holes use `{expr as string}` unless the expression is
   provably a string.

7. **Run the package's own tests.** If the pinned release ships a suite, that is
   the parity oracle: it encodes what its maintainers care about, and it covers
   cases a suite written against your own bridge will not think to check. Run the
   framework-neutral suites unmodified against the core you reused. Port the
   React-binding ones case by case: fixtures re-authored in `.tsrx`,
   `@octanejs/testing-library` in place of `@testing-library/react`, upstream case
   names kept. Write down which upstream test files you ran, ported, or left out
   and why. Do not soften an upstream assertion to get it green; find out whether
   it is a bridge bug or a documented Octane divergence first.
   Prove the evidence machinery fails closed too: removing, renaming, skipping,
   or failing to execute a recorded case, or changing pinned evidence, must make
   validation fail. A green port suite is not trustworthy when its collector can
   silently go stale.

8. **Validate the rest.** Drive real DOM events against the bridged binding and,
   where possible, run the same fixture against the React original and compare
   rendered HTML after each step. Also test what HTML comparison cannot see:
   render counts, subscription add/remove, effect ordering, ref lifecycle.

## Verdict guide for the scan tool

The scanner classifies the React usage it recognizes in the supplied source.
Check the package's behavior and upstream tests before estimating porting work.

- `needs-rework` means the scan found an unsupported API, such as a rendered
  `SuspenseList`.
- `bridgeable-with-rewrites` means the scan found a class component or an API
  marked `rewrite` or `partial`, such as `findDOMNode`, with no unsupported API.
- `bridgeable` is the remaining case, including source with no recognized
  React API calls.
