---
targets: ['*']
description: 'Cursor Cloud VM setup: Node PATH, targeted test/typecheck, example dev servers'
globs:
  - '.cursor/**'
  - '.cursor/environment.json'
---

# Cursor Cloud specific instructions

These notes apply on a Cursor Cloud VM. Local machines can ignore them.

- Check `node --version` and `command -v node` against the root
  `package.json` engine range. If `/exec-daemon/node` takes precedence over
  a compatible nvm installation, prepend that installation's `bin` to
  `PATH` in the shell that runs the toolchain.
- `pnpm test` runs the package prechecks and root Vitest projects.
  `octane-prod` reruns selected core runtime tests with production compiler
  settings. While iterating, use `pnpm exec vitest run <file.test.ts>`
  and add `--project <name>` to select one configuration.
- Typecheck is per-project through `octane-tsc` (TypeScript 7 with the tsrx
  content mapper), e.g. `./node_modules/.bin/octane-tsc -p packages/octane/tsconfig.json`.
  Never use plain `tsc` for a program containing `.tsrx`.
- Run an app in dev with `pnpm --filter <pkg> dev`. `draftboard-example`
  (port 5228) and `octane-playground` are client-only and need no network.
  `hacker-news-example` dev (`node server.mjs tsrx`) fetches the live Hacker News
  API, so it depends on network egress.
- Use `pnpm format:files [path...]` to format the diff and
  `pnpm format:files:check [path...]` to check it. The repo-wide command is
  `pnpm format:check`. Prettier ignores `.md` files.
