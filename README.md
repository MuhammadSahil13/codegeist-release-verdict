# Release Verdict

Release Verdict is the integrated Forge app submitted to Codegeist 2026. Its Jira project page brings live dependency impact, Ghost historical risk, a Confluence-backed release decision, and judge tools into one home. The Ghost issue panel remains available on Jira tickets.

## Repository layout

- [`release-verdict/`](release-verdict/) is the integrated submission and the app judges should install.
- [`apps/butterfly-effect/`](apps/butterfly-effect/), [`apps/ghost-of-projects-past/`](apps/ghost-of-projects-past/), and [`apps/ticket-courtroom/`](apps/ticket-courtroom/) are independent development apps with separate manifests and app IDs.
- [`packages/contracts/`](packages/contracts/) contains shared TypeScript declarations for HistoricalRisk, Blast Radius, and Courtroom verdict payloads.
- [`packages/ghost-core/`](packages/ghost-core/) is the shared Ghost matching and scan contract used by the integrated and standalone Ghost apps.

Judges should install the integrated `release-verdict/` app only. The standalone Ghost app is optional for development; installing it alongside the integrated app intentionally adds a second issue panel, but both panels use the same Jira/Confluence matcher and evidence contract.

## What the integrated app does

- Reads Jira issues and Blocks links as the viewing user, computes overdue blockers and downstream impact, and supports a browser-only what-if simulation.
- Scans Jira and Confluence history for risk signals and displays source links and mitigation notes. Historical matches are evidence to review, not proof that the current work is affected.
- Builds a two-sided release brief and saves the chosen verdict, rationale, and evidence snapshot to an accessible Confluence space.
- Can seed a marked Shopping App v2.0 scenario of Jira issues, dependencies, and Confluence pages. It reuses existing records carrying its scenario markers.
- Configures four read-only Rovo MCP tools (release readiness, past risks, sprint ranking, and story matching) and one Jira write tool (start or update a story).

Teamwork Graph enrichment is implemented with current-user authorization and granular read scopes. It adds related Jira work items, linked Confluence pages/contributors, and affected teams where available; empty or failed lookups remain visibly partial while Jira/Confluence REST findings are retained. A live KAN check for KAN-4 returned related work items KAN-8 and KAN-11 and a Confluence page contributor. Release history scans all selected issues in bounded batches, shows progress, and caches per-issue results for the current selection; partial warnings appear only for failed scans or evidence sources. Jira has no app-supplied test or QA result data; the seeder creates sample records only when explicitly activated.

## Judge demo

1. Install the integrated `release-verdict/` development app in Jira and Confluence.
2. Open a Jira project and select the **Release Verdict** page.
3. Use the release selector or choose **All project issues**. The home feed and module cards are calculated from the live data available to the viewer.
4. Open **Blast** to inspect dependencies and simulate a slip; simulations do not edit Jira.
5. Open **Ghost** to review Jira and Confluence findings on the selected release issues. Historical matches are evidence to review, not proof that the current work is affected. Open Ghost directly on a ticket to scan that ticket.
6. Open **Court** to choose a decision and save the evidence and rationale to a Confluence space.
7. Open **Tools** to seed Shopping App v2.0 on a test project. The tool reuses marked issues/pages on repeat runs; it does not overwrite existing user content.
8. External MCP access is disabled by default. A site or org administrator must enable it per installation in Atlassian Administration. Use the read-only readiness check first; do not enable or run Jira write tools without approval.

## Development

Use Node.js 24 and the Forge CLI. Run commands from each app's own directory:

```powershell
Set-Location release-verdict
npm ci --legacy-peer-deps
npm run lint
npm test
```

For the standalone apps, repeat lint and tests from each `apps/<app-name>/` folder. Deploy only to the Forge development environment unless production deployment is explicitly approved. The integrated app already has an app ID; do not register it again. A GitHub push does not deploy a Forge app.

Read [AGENTS.md](AGENTS.md) and [REQUIREMENTS.md](REQUIREMENTS.md) before changing the monorepo. The integrated app's current behavior and limits are listed in the implementation status section of REQUIREMENTS.md.

## Codegeist

Deadline: December 22, 2026, 1:00 p.m. MST. See the [official rules](https://codegeist2026.devpost.com/rules). Do not claim capabilities that are not in the deployed integrated app.
