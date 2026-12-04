# Codex references for Octane

Use these repository-local references when operating with Codex or other coding agents.

## Load order

1. Start with the [repository instructions](../AGENTS.md) to find the workflow for the task.
2. Read its [RuleSync skill](../.rulesync/skills/) and any references it names.
3. Check the owning implementation and tests before relying on a summary.

`pnpm rules:generate` copies maintainer skills to `.agents/skills/`,
`.claude/skills/`, `.cursor/skills/`, `.gemini/skills/`, and `.github/skills/`.
The local MCP server also serves the source skill by name through `octane_skill`
when connected to the Octane monorepo.

## Hard rules

- Edit shared rules in `.rulesync/rules/` and maintainer workflows in `.rulesync/skills/`, then run `pnpm rules:generate`.
- Do not assume React behavior is automatically desired. Check intentional divergences.
- Add failing tests before fixes whenever possible.
- Prefer targeted validation, but report exactly what ran.
