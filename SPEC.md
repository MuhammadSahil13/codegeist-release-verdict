# Monorepo specification

## App boundaries

- `release-verdict/` is the single integrated Codegeist submission. It hosts the project-page dashboard, the Ghost Jira issue panel, Courtroom, Rovo MCP tools, and the optional scenario seeder.
- `apps/butterfly-effect/`, `apps/ghost-of-projects-past/`, and `apps/ticket-courtroom/` are standalone Forge apps, each with its own app ID and deployment lifecycle.
- `packages/contracts/` is reserved for contracts shared by multiple app folders. Do not introduce a dependency from one standalone app into another app's runtime bundle.

## Runtime behavior

- Jira/Confluence operations are user-authorized and should respect the caller's permissions.
- The dashboard is a live view of the current project selection; simulations are read-only.
- HistoricalRisk results preserve partial/unavailable status and source links.
- Courtroom saves the human decision and evidence snapshot to a user-selected accessible Confluence space.
- Seeder writes only when explicitly activated and uses deterministic marker labels/page titles for repeat-run reuse.
- MCP tools are read-only. External MCP connectivity is opt-in per site installation.

## Compatibility and release

- Use the runtime specified by each app manifest and run its own validation scripts.
- Do not replace app IDs or deploy to production without explicit approval.
- Ensure app descriptions and demos reflect shipped behavior and known limits.
