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
