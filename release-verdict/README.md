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
installation in Atlassian Administration. Release history scans all selected
issues in bounded batches, show progress, and cache per-issue results for the
current selection. The app does not ingest test/QA outcomes.

Judges should install this integrated app only. The standalone Ghost app under
`apps/ghost-of-projects-past/` is optional and creates a second issue panel if
installed alongside this app; both panels use the shared Ghost matcher and
Jira/Confluence evidence contract.

If both Ghost apps are installed, Jira shows two panels per ticket. They do not
disagree: matching, scoring, evidence, the match count, banner, snippets and the
"Mitigation check" controls all come from `packages/ghost-core/` (including its
shared `labels.mjs`), and both save to the same Jira issue property. The only
difference is that this app adds Teamwork Graph related-work lines under a
match; those never change the count or the evidence set. Install only this app
to get exactly one Ghost panel per ticket.

Evidence status is one shared state (`evidenceStatus()` in
`src/dashboard/history.mjs`) read by Home, Blast, Ghost and Courtroom. The
release scan covers every selected issue (highest-risk, late and blocking
issues first, three requests at a time, one automatic retry per issue) and shows
"Scanning n/total". A partial warning appears only when an issue scan or a
Jira/Confluence source really failed, with the exact scanned/total counts and
the reason. Failed scans are retried on the next load; successful ones are
cached for the current selection. Teamwork Graph team and related-work lookups
are enrichment, not evidence: when they return nothing they show a quiet note
with the reason and never turn the evidence status partial.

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
