# Integrated Release Verdict specification

## Forge modules

- `jira:projectPage`: live social-style project dashboard with feed, search, module navigation, and release selection. The initial selection is all project issues; the feed and alert count stay in a loading state until Jira, Ghost, and Confluence evidence loads.
- `jira:issuePanel`: Ghost historical-risk scan for the current Jira issue.
- `rovo:agent`: Past Mistake recognizer using the app's Jira/Confluence search actions.
- `rovo:mcp`: read-only release readiness and historical-risk tools.

## Data flows

- Jira dependency graph: paginated Jira search and Blocks links, loaded as the viewer.
- Historical risk: same-project Jira history and Confluence page search, returning source URLs. Current-release Jira issues and this app's own saved verdict pages are excluded from historical evidence. Historical matches are evidence to review, not proof that the current work is affected.
- Teamwork Graph: current-user, curated GraphQL lookups enrich Ghost findings with related Jira work, linked Confluence pages/contributors, and Butterfly owners with team relationships. Relay pagination is used; GraphQL errors and empty/partial results are surfaced while REST findings remain available.
- Courtroom: refreshes graph/history evidence server-side and creates a Confluence page with decision, rationale, snapshot, issue links, and historical source links.
- Seeder: explicit user action creates deterministic Shopping App v2.0 issues and pages; marked records are reused on subsequent runs.

## Limits

- Historical release scans process at most ten issues per request.
- The app does not supply test/QA pass data. Teamwork Graph may be partial when relationships are empty, unavailable, or inaccessible; it is not a clean bill of health.
- MCP external exposure is disabled until enabled by a site/org administrator.
- A Jira or Confluence permission failure is reported; missing evidence is never treated as proof of low risk.

## Presentation rules

- Counts: Blast reports late issues (every card the cascade marks late) separately from late blockers (late issues that still block open work). Affected owners are real assignees only; unassigned impacted issues are listed separately. All count labels use singular/plural grammar ("1 late blocker").
- Ghost: one count (`findingsCount`) is used by the headline, the evidence heading, and the dashboard. Confluence blueprint pages ("Template - ...") and pages sharing no keyword with the ticket are not evidence. Snippets end on a word boundary with an ellipsis. Related Jira links from Teamwork Graph show an assignee (filled from Jira REST when the graph omits it) or "Unassigned".
- Teamwork Graph: a not-ready status carries a `reason` with exact counts (for example, "1 of 1 lookup returned no team membership"). Empty team lookups are a partial result, and the REST cascade stays visible.
- Courtroom: Ship case holds positive evidence only and Don't Ship holds negative evidence only. Neutral limits (no test/QA data, matches are not proof) are caveats. An incomplete scan or graph is never listed as a positive.
- Loading: story cards show a loading state until their data arrives; `UNKNOWN` means a finished but incomplete or unavailable result. The Ghost panel shows a skeleton with explanatory text while scanning.
- Confluence space selectors are labelled "Confluence space" and show the space name, with the key or personal-space marker beside it.
- Installing a standalone app from `apps/` next to this app adds a second panel for that module. Install only this app for judging.
