# Release Verdict integrated app

This is the integrated Forge app built for Codegeist. Its Jira project page combines a live release feed, Butterfly Effect dependency analysis, Ghost historical risk, Courtroom verdict capture, and judge tools. On a ticket, it shows one in-ticket Past Risk Check result.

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

The app configures four read-only MCP tools and one human-confirmed Jira
write tool. Third-party MCP access is disabled by default; enable tools per
installation in Atlassian Administration. Release history scans all selected
issues in bounded batches, show progress, and cache per-issue results for the
current selection. The app does not ingest test/QA outcomes.

Judges should install this integrated app only. The standalone Ghost app under
`apps/ghost-of-projects-past/` is optional for development. If both apps are
installed, Jira can show two in-ticket results; install only this integrated
app for exactly one Past Risk Check result per ticket.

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
available.

Run `npm ci --legacy-peer-deps`, `npm run lint` and `npm test` from this app
directory. The tests cover T1–T7 from the PRD against fixtures, plus Jira
pagination, permission-safe loading, partial errors and selection validation.
On a Forge test site, repeat T1–T7 against real Jira tickets, including
resolving a blocker and refreshing, and verify that a restricted cross-project
issue is hidden when viewed by a user without access.

## Judge path and Advisor availability

Use this integrated app for the judge demo. Standalone Ticket Courtroom is a
legacy development surface, not the judge path. If standalone Ghost is also
installed, the site may show a second ticket panel; keep the installations
unchanged unless the site owner approves a change.

The Advisor tab includes a read-only live-evidence briefing. Its Rovo Chat
button is shown as available only when Forge reports that Rovo is enabled on
the current site. Opening it does not send a prompt: review the optional draft
in Advisor, then type or paste any question into Rovo Chat yourself. MCP client
access needs separate admin exposure and OAuth. Configured tools are not
evidence of a successful connection.

In Rovo Chat, preview the exact change and confirm it separately before invoking
a write. Existing managed verdict updates, the release-risk label, eligible
workflow transitions, and exact issue comments are Rovo actions, not new
external MCP tools. The original read-only MCP requirement still conflicts
with the separately configured, unchanged story write tool.
An accepted write without successful read-back is unverified; inspect before
retrying. Judge smoke tests should not execute writes without approval.

## Judge smoke test

- Use a fresh Forge demo site with Jira and Confluence. Install **only Release Verdict**. Standalone Ghost and Ticket Courtroom are separate development apps, not prerequisites.
- In the Jira project open **Release Verdict → Tools**. Preview the sample scenario, verify the target project and Confluence space, and confirm only if you intend to create demo records.
- Compare **Home**, **Blast**, **Past Risks**, and **Courtroom** on the same release selection. Confirm the alert total agrees with the alert cards. Blast reports impacted and buffer-absorbed work separately, and withholds dates when the dependency data is incomplete or cyclic.
- On the one-click payment ticket, expand **Past Risk Check**. On a clean install there is one result. Review the incident and verification-plan links.
- In **Advisor**, use read-only prompts such as “What is blocking this release?” or “Make a rescue plan without changing Jira.” The briefing works without Rovo. The separate Release Verdict Agent in Rovo Chat requires Rovo on that site.
- For external MCP, enable the installation’s tools in Atlassian Administration and connect a client through Atlassian authorization. List the definitions, then call only the read-only check-release-readiness tool with the project key. Configured tools do not prove a live connection. Do not run the Jira write tool in a judge smoke test.
- Open an existing Courtroom verdict in Confluence. Do not present a TEST ONLY page as a real decision. Creating a page, changing Jira, and seeding demo data require confirmation of the exact changes.

A development deployment is not an external judge install link. Follow the organizer's rules and Atlassian distribution instructions separately.
