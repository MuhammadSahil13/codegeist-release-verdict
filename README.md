# Release Verdict

**Make the ship-or-delay call in Jira, with evidence you can open.** Release Verdict brings overdue blockers, related incidents, and the team's release decision into one project view. It was built for the Codegeist 2026 **Software Teams** category.

![Release Verdict demo: live release risks, dependency blockers, and the Rovo Agent in Jira](docs/demo/release-verdict-demo.gif)

## Judge walkthrough

Open a Jira project, then choose **Release Verdict** in the project navigation (check the overflow menu if needed). Use an existing release, or set up the sample scenario below. For the demo in this README, select **Shopping App v2.0** rather than **All project issues**.

| Step | What to try | What to look for |
| --- | --- | --- |
| 1. Start on **Home** | Select the release and wait for the live results. | A shared release view with the recommendation, blockers, past risks, and verdict status. |
| 2. Open **Blast** (Butterfly Effect) | Follow the overdue **Payment API** blocker to its linked work. Try a hypothetical slip. | The downstream impact and which dates absorb the delay. The simulation does not edit Jira. |
| 3. Open **Past Risks** (Ghost) | Open **Add one-click payment** in Jira and expand **Past Risk Check** in the issue's Apps section. | One integrated result with source links to similar issues or Confluence incidents. A match is a warning to review, not proof of a repeat incident. |
| 4. Open **Courtroom** | Compare the **Ship** and **Don't Ship** cases. | The evidence behind the recommendation. A human chooses the verdict. If you choose to save it, review the rationale and target space before confirming the Confluence write. |
| 5. Open **Advisor** | Try **What is blocked?**. On a Rovo-enabled site, click **Open Release Verdict Agent** and ask “Which live Jira releases are visible for project PLAT?” Replace `PLAT` with your project key. | The in-app briefing is read-only. The separate Rovo Agent can use live release context; any supported write requires an explicit confirmation. |

**Sample data on a fresh site.** Only use the seeder in a project and Confluence space designated for testing. In **Tools**, choose the space and click **Review sample scenario (Shopping App v2.0)**. Check the Jira project, space, and preview, then click **Confirm sample data** only if you want the writes. The scenario contains 20 linked Jira issues and three Confluence pages. Repeat runs reuse marked sample records. The app then reads those records from Jira and Confluence, not from a static demo screen.

## Setup and local checks

- Use a Jira Cloud site with Confluence and an account that can read the project and space. Creating demo records or publishing a verdict requires write access. You'll need site administration rights for installation.
- Install **only the integrated app** (`release-verdict/`) for the judge walkthrough. The standalone apps aren't prerequisites. Installing standalone Ghost alongside it can show a second Past Risk Check on an issue.
- For the native Agent, use a **Rovo-enabled** site. [Forge demo development sites](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/) include Rovo. When a site doesn't expose Rovo Chat, the in-app **Advisor** briefing still works independently.

For contributors with Forge access to this app, use Node.js 24 and the [Forge CLI](https://developer.atlassian.com/platform/forge/set-up-forge/). From the repository root:

```sh
cd release-verdict
npm ci --legacy-peer-deps
npm test
npm run lint
forge lint
```

For a development installation only, use the already registered app ID in `manifest.yml`. Do not register it again. From the same directory:

```sh
forge deploy -e development
forge install -e development --site YOUR-SITE.atlassian.net --product jira
forge install -e development --site YOUR-SITE.atlassian.net --product confluence
```

If Forge requires new permissions for an existing development install, use `forge install --upgrade` with the same environment, site, and product flags and review the scope prompt. A GitHub push does not deploy the app. These contributor commands are not a production judge-install link.

## What's verified and what to expect

- **Verified in development:** Shopping App v2.0 displayed live Jira data; Ghost finished **20/20** issues, Blast identified **one overdue blocker**, and the Rovo Agent's release list matched Jira on a Forge demo site. Counts reflect that sample release at test time.
- **Partial results are explicit.** Large releases or whole-project scans can return incomplete results. Use the displayed scan count and source status, and narrow the selection rather than reading a partial count as a release verdict. Teamwork Graph enriches team and related work information where available; a missing team lookup does not make a Jira assignee disappear. The app does not ingest CI or QA results.
- **Writes and optional MCP:** The read-only demo does not publish a Courtroom verdict or run external MCP. Courtroom provides a review step before publishing to Confluence. The manifest configures four read-only MCP tools and one confirmation-gated Jira write tool. External MCP requires admin exposure and client authorization; it isn't required for this walkthrough.

## Repository map

- [`release-verdict/`](release-verdict/) — integrated Forge app, manifest, tests, and [technical notes](release-verdict/README.md).
- [`apps/`](apps/) — standalone development apps for Butterfly Effect, Ghost of Projects Past, and Ticket Courtroom.
- [`packages/contracts/`](packages/contracts/) and [`packages/ghost-core/`](packages/ghost-core/) — shared data contracts and historical risk matching.
- [Requirements and implementation status](REQUIREMENTS.md) · [Contributor instructions](AGENTS.md) · [Codegeist 2026 rules](https://codegeist2026.devpost.com/rules).
