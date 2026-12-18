# Release Verdict requirements and scenario

This document records the intended behavior for the integrated Codegeist submission. See the root README and `release-verdict/SPEC.md` for current implementation details and limitations.

## Product

Release Verdict helps Jira project teams evaluate release risk from live issue status, due dates, dependency links, historical Jira/Confluence findings, and a human-recorded release decision. Jira, Confluence, and Teamwork Graph requests run as the current user.

## Capabilities

### Ghost of Projects Past

- Runs in a Jira issue panel.
- Searches historical Jira issues/comments and Confluence pages for overlapping work and risk signals.
- Shows linked sources and lets users record mitigation acknowledgements.
- Historical matches are evidence to review, not proof that the current work is affected.

### Butterfly Effect

- Runs on the Jira project page for a selected fix version or all project issues.
- Follows Jira Blocks links, computes overdue and impacted work, and identifies affected owners.
- Provides a client-side what-if delay simulation that does not write to Jira.
- Inaccessible linked issues are omitted; partial graph data is reported.

### Ticket Courtroom

- Builds a ship case and a do-not-ship case from the current Jira dependency snapshot and Ghost history.
- Allows a user to select Approve Release, Delay Release, or Ship with Conditions, provide rationale and target date/conditions, and save the evidence snapshot to a selected Confluence space.
- The saved page includes release issue links and historical source links so Ghost can discover it later.
- The app does not ingest test/QA outcomes unless they are represented in connected Jira/Confluence content.

### Judge tools

- The optional Shopping App v2.0 seeder creates marked Jira issues, dependency links, and Confluence pages only after user activation. Repeated runs reuse records with the scenario markers.
- The read-only Rovo MCP tools are `check_release_readiness(projectKey, fixVersion)` and `get_historical_risks(issueKey)`. External MCP exposure requires a site/org admin to enable tools per installation.

### Teamwork Graph

- Uses curated, paginated GraphQL operations for related Jira work items, linked Confluence pages and contributors, and user-to-team relationships.
- Requires `read:graph:issue:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`, and `read:graph:team:atlassian`.
- Graph results enrich REST evidence; empty or failed Graph lookups remain partial/unavailable and never replace or clear REST findings.
- Verified live on `codegeist2026k.atlassian.net`: Ghost on KAN-4 displayed related Jira work KAN-8 and KAN-11 and a Confluence contributor.

## Sample journey

1. A developer opens an issue about one-click payment and Ghost finds a related double-charge incident or saved release verdict.
2. A release manager checks live overdue blockers and their dependency impact in Blast Radius.
3. Courtroom weighs current dependency and history evidence against shipping.
4. The release manager records a decision such as “Delay to Monday” in Confluence.
5. Ghost can discover the saved verdict on related tickets through Confluence search.

## Constraints

- There are no hardcoded feed results; feed items derive from the current Jira/Confluence responses.
- The seeder is the only feature that creates its explicitly described demo dataset.
- Historical scans are capped; incomplete or unavailable results must remain visible as partial/unknown rather than being presented as a clean bill of health.
- Teamwork Graph can be partial when individual relationships are empty or unavailable; its status and result count remain visible.
- Test-result integrations are not implemented; do not claim app-supplied test/QA outcomes.
