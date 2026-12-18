# Release Verdict integrated app

This is the integrated Forge app submitted to Codegeist. Its Jira project page combines a live release feed, Butterfly Effect dependency analysis, Ghost historical risk, Courtroom verdict capture, and judge tools. Ghost also remains available in a Jira issue panel.

Historical matches are evidence to review, not proof that the current work is affected.

See the repository [README](../README.md) and [REQUIREMENTS.md](../REQUIREMENTS.md) for the judge workflow, current behavior, and limits.

## Requirements

See [Set up Forge](https://developer.atlassian.com/platform/forge/set-up-forge/) for instructions to get set up.

## Quick start

- Install dependencies and run checks from this directory:

```
npm ci --legacy-peer-deps
npm run lint
npm test
```

Deploy to development from this directory. The app ID in `manifest.yml` is already registered; do not register it again. Scope changes require a development deployment and installation upgrade/consent.

```
forge deploy -e development
forge install -e development --site <site>.atlassian.net --product jira
forge install -e development --site <site>.atlassian.net --product confluence
```

### Butterfly Effect (Blast Radius)

Open **Release Verdict → Blast Radius** on a Jira project. The page selects the
next unreleased fix version by release date, or shows the whole project if
there is none. Refresh to read Jira again. Change the project key or version
to inspect another release you have access to. Both the dependency steps and
the keyboard-friendly list link back to Jira.

- The graph reads paginated Jira search results and follows Blocks links in
  both directions, including outside the selected project/version. Linked
  issues are searched as the viewer; inaccessible issue details are never
  turned into graph nodes.
- Due dates are compared in the viewer's calendar. Unfinished overdue issues
  are projected to at least today. The live loader uses due dates only (no
  effort or story-point conversion). Simulation adds 0–60 days to the
  selected issue's projected finish when it has a planned date. Unscheduled work, cycles, or incomplete data
  can make the projected release date uncertain.
- Simulation runs in the browser and never writes to Jira. The reusable
  server function `getBlastRadiusFindings(selection)` in
  `src/blast-radius/forge-adapter.js` exposes live findings used by Courtroom
  and MCP tools. The judge seeder is explicit and writes only marked sample
  data; it reuses marked records when run again.

The MCP actions `check_release_readiness` and `get_historical_risks` are
read-only. Third-party MCP access is disabled by default; enable tools per
installation in Atlassian Administration. Release history scans are limited to
ten issues per request, and the app does not ingest test/QA outcomes.

Teamwork Graph uses curated, paginated GraphQL queries as the current user to
enrich Ghost matches with related Jira work, linked Confluence pages and
contributors, and Butterfly owners with team relationships. The app requires
`read:graph:issue:jira`, `read:graph:page:confluence`,
`read:graph:user:atlassian`, and `read:graph:team:atlassian`. Partial or empty
Graph lookups are called out in the UI; Jira/Confluence REST evidence remains
available. Live KAN verification showed KAN-4 related work KAN-8 and KAN-11
and a Confluence contributor.

Run `npm ci --legacy-peer-deps`, `npm run lint` and `npm test` from this app
directory. The tests cover T1–T7 from the PRD against fixtures, plus Jira
pagination, permission-safe loading, partial errors and selection validation.
On a Forge test site, repeat T1–T7 against real Jira tickets, including
resolving a blocker and refreshing, and verify that a restricted cross-project
issue is hidden when viewed by a user without access.
