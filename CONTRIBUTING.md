# Contributing to Octane

Thanks for helping out. Octane is in beta: the runtime, compiler, and
SSR/hydration paths all work and carry a large behavioral test suite, but APIs
still move. Bug reports, regression tests, docs, new `@octanejs/*` bindings, and
core fixes are all welcome.

## Before you start

Octane is React-shaped and deliberately different in specific places, so
behavior that looks like a bug is sometimes the contract. Read
[docs/differences-from-react.md](./docs/differences-from-react.md) before
"fixing" any of these:

- Hooks are keyed by a compiler-assigned call-site slot, not call order, so a
  hook may sit behind a condition or after an early return.
- The compiler infers omitted hook dependencies. In default mode, an explicit
  array controls reruns and `null` means "run every render". In Strong mode,
  effects and imperative handles require inferred dependencies or an explicit
  array the compiler can prove equivalent.
- `useState` and `useReducer` return three members: `[state, update, getState]`.
- Events are native and delegated. There is no synthetic `onChange`: `onInput`
  is the per-keystroke handler and native `change` fires on blur.
- `class`/`className` composes clsx-style, so an array yields `"a b"`.
- Refs are plain props (`ref={cb}`, `ref={obj}`, `ref={[a, b]}`). There is no
  `forwardRef`.

Search the open issues and pull requests before opening a new one. For anything
larger than a contained fix, open an issue and agree on the approach first.

## Setup

Node.js 22.22.2 or newer (CI runs the suite on Node 24). The repo pins its
pnpm version in the `packageManager` field of `package.json`; run
`corepack enable` to use the pinned version.

```bash
git clone https://github.com/octanejs/octane.git
cd octane
pnpm install
pnpm test
```

## Repository layout

- [`packages/octane`](./packages/octane) is the runtime and the compiler
  together, including SSR and hydration. `src/runtime/` holds the client runtime,
  one module per concept that `src/runtime.ts` re-exports, and its comments are
  the design spec. Edit those modules directly. `node scripts/split-runtime.mjs
  check`, which `pnpm ci:workflow:test` runs, keeps module-scope initializers to
  their own module, drivers above their readers, and each module's order link;
  the tool's map and its other commands were for the one-time split.
- [`packages/app-core`](./packages/app-core) plus the Vite, Rspack, Rsbuild, and
  deployment-adapter packages are the app and build layer.
- The `@octanejs/*` bindings expose upstream libraries to Octane. The
  [generated status table](./docs/bindings-status.md) lists each binding's
  supported surface.
- [`examples/`](./examples) are runnable apps and Playwright regression
  fixtures, [`playground/`](./playground) is the scratch app,
  [`benchmarks/`](./benchmarks) holds the deterministic benchmark suites, and
  [`website/`](./website) is octanejs.dev, built with Octane itself.
- [`docs/packages.md`](./docs/packages.md) is the full generated inventory.

The playground is the quickest way to poke at the runtime by hand, and the
example apps double as Playwright regression fixtures:

```bash
pnpm --filter octane-playground dev
pnpm examples:check   # manifests, tooling contracts, production builds
pnpm examples:e2e     # browser journeys
```

Route a change to the package that owns the behavior. When an application,
binding, example, or benchmark exposes a defect in the runtime, compiler,
scheduler, SSR, hydration, app-core, or build tooling, add the regression test at
the owning package and repair it there. Do not hide it behind an
application-level workaround or a weakened test, and keep the real scenario as
end-to-end evidence.

## Writing code

- Read a nearby `.tsrx` file before writing one. The dialect reference is
  [`.rulesync/rules/tsrx-authoring.md`](./.rulesync/rules/tsrx-authoring.md):
  `@{ … }` return shorthand, `{expr as string}` text holes, the `@if`,
  `@for`, `@switch`, `@try` directive blocks, and sibling-scoped `<style>`
  blocks (a block styles its siblings and everything below them) with `$class`
  themes and `apply`.
- Type-check any program containing `.tsrx` with `octane-tsc -p <tsconfig>`,
  never plain `tsc`. Use `OctaneNode` for renderables, not `React.ReactNode`.
- Never write `declare module '*.tsrx'` in a published package's `src/`. It is
  ambient, ships in the tarball, and turns every import it covers into `any`.
  `pnpm tsrx-decls:check` enforces this.
- Changes to the runtime, compiler, scheduler, reconciler, SSR/hydration, or the
  build pipeline follow
  [`.rulesync/rules/core-engineering.md`](./.rulesync/rules/core-engineering.md):
  state the observable contract first, keep hot paths allocation-free, and never
  claim a performance win without a measurement.
- Compiler output is built as AST, copy-on-write. Never mutate a parsed AST and
  never assemble generated JavaScript as strings. Tests deep-freeze adopted
  parser ASTs, so an in-place write throws at the offending line.

## Maintaining a binding

For an existing binding, start with the
[binding update workflow](./.rulesync/skills/update-bindings/SKILL.md).
For direct upstream exports, verify the dependency, public types, and behavior
in a consuming application. For an Octane adapter, also test the lifecycle it
owns. A binding without validated ownership declarations keeps its existing
evidence requirements.

## Porting a React library

For a new React-library port, or when copying or rewriting a React
implementation in an existing binding, follow the
[React port workflow](./.rulesync/skills/octane-react-library-port/SKILL.md).
The following steps apply to the implementation being ported.

- Pin an immutable upstream release and record it in `packages/<name>/UPSTREAM.md`
  (package, version, tag commit, advertised range, oracle versions).
- Inspect both the published package and the canonical repository at that tag.
  Do not assume the registry tarball contains the release's source, tests,
  fixtures, snapshots, or runner configuration; fetch missing evidence from the
  tagged repository and record which artifact supplied it.
- Keep the upstream files pinned by the copied surface's lock byte-exact and
  unpublished under `packages/<name>/upstream/`. Mirror the upstream module
  layout for the corresponding Octane implementation in `src/`.
- Account for every upstream export in the `UPSTREAM.md` crosswalk: ported,
  reused verbatim from a framework-neutral core, divergence, or not applicable,
  each with evidence. An unfinished export is an explicit gap row, not silence.
- Where parity is unreachable (React internals, the synthetic event layer, class
  components), record the divergence in `UPSTREAM.md` and `status.json` with the
  reason, the alternative, and a behavioral test pinning Octane's behavior.

### Run the upstream suite

If the upstream package ships tests, they are the parity evidence to reach for
first. They encode the behavior its maintainers care about, which is exactly what
a port has to reproduce, and they cover cases a fresh suite written against your
own implementation will not think to check.

- Run the pristine upstream suite for the copied surface, then run its adapted
  counterpart against Octane.
- Port the React-binding suites case by case: re-author the fixtures in `.tsrx`,
  use [`@octanejs/testing-library`](./packages/testing-library) in place of
  `@testing-library/react`, keep the upstream case name, and cite the origin
  (`// Per <upstream path>:<line>`), the way the React conformance suite does.
  `node scripts/scaffold-react-port.mjs <react-test-file>` turns a React test
  file into a triage checklist to start from.
- Record the disposition of every upstream test file in `UPSTREAM.md`: run as-is,
  ported and where it now lives, or out of scope with the reason (React
  internals, `react-test-renderer`, StrictMode double-invoke, an API Octane does
  not expose).
- Never weaken an upstream assertion to make it pass. Triage the failure first;
  if it turns out to be a deliberate divergence, keep the case and assert
  Octane's behavior with an `// OCTANE DIVERGENCE:` rationale. Skipped and todo
  markers are not a tracking mechanism here: `pnpm test:markers:check` rejects
  them, so an unported case lives in the crosswalk instead.
- Add negative controls for the parity harness itself: removing, renaming,
  skipping, or failing to execute a recorded case, and changing pinned evidence,
  must make validation fail. The tests need tests too; otherwise a green harness
  can be a stale evidence collector.

### Configure parity execution

Follow [the React parity test-execution contract](./docs/react-parity-testing.md)
when a binding adds executable parity lanes. Keep the complete local project in
`vitest.config.js`, then declare which work belongs to the generic parity runner:

```js
testExecution: {
	group: 'react-parity',
	include: ['packages/example/tests/upstream/**/*.test.ts'],
}
```

Omit `testExecution.include` when the runner owns the complete project. When it
is present, it contains parity-owned patterns only;
`vitest.ci-sharded.config.js` derives the complement for ordinary shards. Do not
put package paths in `ci.yml`, create package-specific parity jobs, or encode
shard/Node/job details in the base project metadata. Package manifests under
`packages/*/audit/react-parity.json` are discovered automatically.

Fill the remaining gaps (DOM output over event sequences, render counts, effect
ordering, ref lifecycle, keyed reorder identity) with differential and
Octane-only tests as the skill describes.

## Tests

Every bug fix needs a test that fails before the fix and passes after it.

Tests protect behavior a consumer can observe, not the route the implementation
takes to get there: assert rendered output, state, effects, refs, events, and
diagnostics rather than private helper names or exact internal call order. The
full policy is [`.rulesync/rules/testing.md`](./.rulesync/rules/testing.md).

Core tests live under `packages/octane/tests`: top-level files for runtime
behavior, `compiler/` for suites that only compile source, `conformance/` for
ports of `facebook/react` cases, `differential/` for the same fixture run
through both Octane and React, and `hydration/` for server-render-then-adopt
tests.

```bash
pnpm test                                    # full suite
pnpm test --silent=false                     # show test console output
./node_modules/.bin/vitest run packages/octane/tests/<file>.test.ts --reporter=verbose
```

A committed test must execute and pass. `pnpm test:markers:check` fails CI on
skipped or expected-failure markers, so an intentional divergence is an ordinary
passing assertion with an `// OCTANE DIVERGENCE:` comment.

## Generated files

Several checked-in files are generated and verified in CI. Edit the source and
run the generator instead of hand-editing the output:

| Output | Source | Command |
| --- | --- | --- |
| `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, and rules in `.agents/memories/`, `.claude/rules/`, `.cursor/rules/`, `.gemini/memories/`, `.github/instructions/` | `.rulesync/rules/` | `pnpm rules:generate` |
| Tool skills in `.agents/skills/`, `.claude/skills/`, `.cursor/skills/`, `.gemini/skills/`, and `.github/skills/` | `.rulesync/skills/` | `pnpm rules:generate` |
| `docs/packages.md` | workspace manifests | `pnpm packages:inventory` |
| `docs/bindings-status.md` | each binding's `status.json` | `pnpm bindings:status` |
| `docs/parity-gaps.md` | test pins | `pnpm parity:gaps` |
| `docs/binding-parity-gaps.md` | binding parity data | `pnpm binding-parity:gaps` |
| `docs/react-parity-coverage.md` | React parity ledger and [pinned React revisions](./packages/octane/audit/react-upstreams.json) | Run `pnpm react-parity:generate -- --baseline <baseline> --react-root <checkout>` for each of `stable` and `canary`, with its checkout at the pinned commit. |
| Production error catalog and formatters | `octane` error-code sources | `pnpm error-codes:generate` |
| `@octanejs/cli` data snapshot | binding and error-code catalogs | `pnpm cli:data` |
| Lucide and Phosphor icon sources | upstream icon sets | `pnpm lucide:generate`, `pnpm phosphor-icons:generate` |
| shadcn registry | `packages/shadcn` sources | `pnpm shadcn:registry` |

CI checks these outputs in the lint job. For React parity coverage,
`pnpm react-parity:validate` checks the report against the committed inventories
and ledger.

## Before you push

```bash
pnpm format:files             # write, while iterating
pnpm format:check             # repo-wide gate, when you need one
pnpm typecheck
pnpm test
```

`format:files` and `format:files:check` default to the union of the staged and
unstaged Git diffs; pass files or directories to override that. Reach for the
repo-wide `format:check` only when a change can affect files outside your diff.

Markdown is hand-authored and excluded from Prettier, so a docs-only change has
no formatting to fix. A targeted test run is fine for a small change, as long as
the pull request says what you ran and what you did not.

## Changesets

Add a changeset for user-facing package changes and skip it for docs-only,
test-only, or internal tooling work:

```bash
pnpm changeset
```

While packages are 0.x, use `patch` for fixes and `minor` for new features or
intentional beta-line changes in any package, including bindings. `major` is
reserved for 1.0. Changesets v3 patch-bumps peer dependents when their dependency
range needs updating; it no longer promotes them to a major release. Review
compatibility when changing peer ranges. CI validates both declared bumps and
the computed release plan.

## Commits and pull requests

- Branch names are `feat/…`, `fix/…`, `docs/…`, `test/…`, and so on for the
  other types.
- Commit subjects are conventional commits, scoped where it helps:
  `fix(compiler): render the non-JSX arm of ternary child holes`.
- The pull request body should say what changed, why, and what you ran to
  validate it. Call out anything you deliberately left unverified.
- Every pull request carries exactly one type label: `feat`, `fix`, `docs`,
  `test`, `perf`, `refactor`, `chore`, or `ci`. You do not apply it;
  `.github/workflows/label-pr.yml` reads it off a conventional-commit title and
  falls back to the `feat/…`, `fix/…`, or other type-prefixed head branch when
  the title does not declare one. `bug` and `enhancement` belong to issues.

On an open draft, the required `lint` and `typecheck` status reporters can pass
while their underlying jobs are skipped. The `ready_for_review` event starts a
new run whose `classify changeset release` job selects validation for the diff.
A full run includes sharded tests on Node 24, typechecking, lint and generated-file
checks, heavy integrations, example browser journeys, and website integration
tests. Documentation-only changes can take a lighter path on a tested base.

Before marking a PR ready, run relevant local validation, resolve actionable
review threads on the current head, and confirm the head contains the live base
and GitHub reports it mergeable without conflicts. Recheck after the final push.
An agent asked to take a PR through completion may mark it ready once those
checks pass, unless asked to keep it in draft. Merging requires separate
authorization.

Keep the PR ready while CI runs. Verify every required and relevant check
succeeds on the current head before reporting the PR as merge-ready.

### Bundle size

There are no committed byte budgets. The `PR bench` workflow measures every
production bundle on the base and the merge commit and lists each byte change
in the pull request's benchmark comment; nothing about bytes fails a check.
Read the rows your change moved, and say in the description why any growth is
worth it.

The dedicated `Bundle size` workflow still gates what each bundle may contain:
every public-import scenario must execute, retain only what it imports, and
keep its compiler-specialized app root, and client-only bundles must retain no
hydration code. CI calls it as `bundle size / bundle size checks` and includes
it in the coverage required before publishing.

## AI-assisted contributions

Agent-written changes are welcome, with one rule: tick the provenance box in the
pull request template whenever an agent produced the diff, no matter which
account pushes it.

```md
- [x] An agent produced this diff (`agent-authored`)
```

An agent commits under a human's credentials, so the author field cannot show
this and the box is the only signal that separates the two. Leaving it clear or
omitting the section is a positive claim that a human wrote the diff.

`.github/workflows/label-pr.yml` reads the box and applies the `agent-authored`
label for you. It runs with the repository's own token rather than yours, so this
works identically from a fork and needs nothing from a maintainer. The same
workflow converts the pull request back to draft if it was opened ready, because
a label added by the repository token cannot trigger another workflow. The
separate `draft-agent-prs.yml` workflow remains a fallback for labels applied by
a maintainer or GitHub App.

Only a checked box means agent-authored. An empty box or missing section is
treated as human-authored, removes a stale `agent-authored` label, and leaves the
label check successful. Agents must therefore keep and tick the section;
`gh pr create --fill` drops the template and would make an agent-produced diff
look human-authored, so use `--body-file` instead.

When an agent updates an existing pull request body, it must merge its changes
into the current body rather than replace it from a template. Bot-managed
regions are opaque and must be preserved byte-for-byte, including Cursor
Bugbot's `<!-- CURSOR_SUMMARY -->` through `<!-- /CURSOR_SUMMARY -->` block.
The agent refetches immediately before the edit and verifies the body afterward
so a concurrent bot update is not silently lost.

Start coding agents at [the repository instructions](./AGENTS.md) for the
applicable rules and task skills. Edit shared instructions in `.rulesync/rules/`
and task skills in `.rulesync/skills/`, then run `pnpm rules:generate`.

## Reporting bugs

A good report includes the Octane version, the build integration in use (Vite,
Rspack, or Rsbuild), the smallest `.tsrx` or `.tsx` reproduction you can manage,
and the expected versus actual behavior. If the surprise is a difference from
React, check the differences doc first so the report can say whether the
divergence is the documented one. For a minified production error, decode it
with `pnpm dlx @octanejs/cli explain <error>`.

## License

Octane is MIT licensed. By contributing, you agree that your contributions are
licensed under the same terms.
