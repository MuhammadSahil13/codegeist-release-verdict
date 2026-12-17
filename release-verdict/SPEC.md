# Integrated Release Verdict specification

## Forge modules

- `jira:projectPage`: live social-style project dashboard with feed, search, module navigation, and release selection.
- `jira:issuePanel`: Ghost historical-risk scan for the current Jira issue.
- `rovo:agent`: Past Mistake recognizer using the app's Jira/Confluence search actions.
- `rovo:mcp`: read-only release readiness and historical-risk tools.

## Data flows

- Jira dependency graph: paginated Jira search and Blocks links, loaded as the viewer.
- Historical risk: same-project Jira history and Confluence page search, returning source URLs.
- Courtroom: refreshes graph/history evidence server-side and creates a Confluence page with decision, rationale, snapshot, issue links, and historical source links.
- Seeder: explicit user action creates deterministic Shopping App v2.0 issues and pages; marked records are reused on subsequent runs.

## Limits

- Historical release scans process at most ten issues per request.
- The app does not supply test/QA pass data or a Teamwork Graph integration.
- MCP external exposure is disabled until enabled by a site/org administrator.
- A Jira or Confluence permission failure is reported; missing evidence is never treated as proof of low risk.
