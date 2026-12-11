---
'octane': patch
---

Eliminate superlinear algorithmic bottlenecks across the compiler, SSR runtime, and client runtime.

- **Compiler**: adopt `#octane/compiler-parser` across bundler and boundary passes, replace $O(E\cdot|S|)$ `slot-hooks` edit slicing and $O(N^3)$ `plain-hook-memo` suffix allocation with linear passes, memoize `strong-mode` callback/callable analysis to prevent $O(2^D)$ call-DAG blowups, and convert remaining component-graph fixed-point loops in `compile.js` to $O(V + E)$ reverse-edge worklists.
- **SSR runtime**: replace per-component `CSS`/`HEAD` `Map`/`Set` snapshots with pass-local undo logs, lazily allocate `HookPass` maps for hookless components, index stream boundary descendants for linear pruning, and memoize `serverDescNeedsBlocks`.
- **Client runtime**: replace $O(N \cdot D \cdot \log N)$ commit post-order sorting with $O(N + U)$ sparse-forest DFS and generation-guarded alive-ancestor caching, gate `inInactiveSubtree` on an active `INACTIVE_BLOCKS` set, index hydration closing markers and union-find range coalescing, cache `descNeedsBlocks` per render pass, replace $O(N^2)$ de-opt portal child lookup and `PARKED_ITEMS` `splice` with linear cursor/`Map` structures, and batch `vtFlush` DOM reads before style writes.
