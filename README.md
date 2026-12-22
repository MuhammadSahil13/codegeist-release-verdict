# Release Verdict

**Release Verdict helps software teams decide whether to ship by putting Jira blockers, past incidents, and the evidence behind the call in one place.**

[Watch the demo GIF](https://github.com/MuhammadSahil13/codegeist-release-verdict/blob/main/demo.gif) · [Install for judges](#install-for-judges) · [See how it works](#under-the-hood)

In the **Shopping App v2.0** demo, the team is about to ship one-click payment. The Payment API is overdue, and a previous incident shows how retries can charge a customer twice. Would you ship? Release Verdict brings those clues together and recommends **Wait**, so the team knows what to check before releasing.

![Release Verdict demo: live release risks, dependency blockers, and the Rovo Agent in Jira](demo.gif)

## Highlights

- **See what slips when a ticket slips.** Trace blockers with Blast Radius and try a delay without editing Jira.
- **Catch a familiar risk before it repeats.** Ghost links to similar issues and incident pages so you can review what went wrong last time.
- **Make a decision the team can revisit.** Courtroom brings together the case for shipping or waiting. Keep the decision in Confluence, or ask the optional Rovo Agent to explain the evidence.

## Install for judges

**Judges: install the integrated Release Verdict app only** (App ID: `06d41cdf-56c9-4fc0-9f1a-700257d37e61`) in **Jira and Confluence** using the installation link in step 1 below. Do not install the standalone or Dev apps. After installing, seed **Shopping App v2.0** (step 4) so the demo data is ready. **You need:** An Atlassian Cloud test site with Jira and Confluence, and a site admin to install the app. Rovo is optional; it is required only for the Rovo Chat Agent.

1. Open [Install Release Verdict (production)](https://developer.atlassian.com/console/install/06d41cdf-56c9-4fc0-9f1a-700257d37e61?signature=AYABeDFnxuaiPCy9rlCefupJO5sAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB337cKxFRax3w2GJflUU3IwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDE1QzpZzlu%2BZiawB7wIBEIA7RdzUyP5APddVj7tOv72VwWyB7c12diJPPQ6X8AuL6S7qZBeN3wR1AME40SmyD0eVbm%2FlDkDyGk3SalkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHVNWBuT7EU2eSCKvT6OVPrAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMOCwMSHsHaBs%2BNFhxAgEQgDuk7I88jrIvCFdGSSzyE6KtEPskQ89G04BFmLqMAMwNi5CD2CnkfDTTp5KO8JqfqYVwkD053CzjHn6JkgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAVggQ%2BA9EvU6OO6MdH3sZ8QAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw9Gb91Ma7j7eirM%2BwCARCAOwj0DN2LYmtbLjBBJuF%2F0hEOUlcmPtDQXcKu8a148TEXtZren%2F2WzKA6GtI%2FWw7YoqvCLhfrVGoNBP3lAgAAAAAMAAAQAAAAAAAAAAAAAAAAAFeLEuMLNLEGcO908lvSyJn%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKV1oeHmXybRRfZllNm04icrWtyBIRb5BVkqJgLUYkigaCm25S2%2FOnCAs6vPR7%2B7FoTZodMtIOWpMAfNCsyJLQA4gk%3D&product=jira&product=confluence). No repository clone or Forge CLI is required.
2. Sign in as a site admin, select your test site, and follow the prompts to review permissions and install Release Verdict for **Jira and Confluence**.
3. Open a Jira project on that site and select **Release Verdict** in the project navigation (check the overflow menu if needed). Don't select **Release Verdict Dev** if both appear.
4. Use an existing release or, in a test project and space, follow the sample-data steps in the [judge walkthrough](#judge-walkthrough). Select **Shopping App v2.0** to follow the demo. The in-app Advisor works without Rovo.

If your site isn't offered in the installer, check that you're signed into the right Atlassian account and that the site has both Jira and Confluence. See [Atlassian's Forge installation and sharing guide](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app).

## Quick start

1. On a test site with the integrated app installed, open your Jira project and choose **Release Verdict**.
2. Select **Shopping App v2.0** if it exists, or choose an existing release. If the app isn't installed, see [judge installation](#install-for-judges) or [development setup](#setup-and-local-checks).
3. Open **Blast** to follow the overdue blocker, then **Advisor** for the recommendation and supporting evidence.

## Judge walkthrough

Open a Jira project, then choose **Release Verdict** in the project navigation (check the overflow menu if needed). Use an existing release, or set up the sample scenario below. For the demo in this README, select **Shopping App v2.0** rather than **All project issues**.

| Step | What to try | What to look for |
| --- | --- | --- |
| 1. Start on **Home** | Select the release and wait for the live results. | A shared release view with the recommendation, blockers, past risks, and verdict status. |
| 2. Open **Blast** (Butterfly Effect) | Follow the overdue **Payment API** blocker to its linked work. Try a hypothetical slip. | The downstream impact and which dates absorb the delay. The simulation does not edit Jira. |
| 3. Open **Past Risks** (Ghost) | Open **Add one-click payment** in Jira and expand **Past Risk Check** in the issue's Apps section. | One integrated result with source links to similar issues or Confluence incidents. A match is a warning to review, not proof of a repeat incident. |
| 4. Open **Courtroom** | Compare the **Ship** and **Don't Ship** cases. | The evidence behind the recommendation. A human chooses the verdict. If you choose to save it, review the rationale and target space before confirming the Confluence write. |
| 5. Open **Advisor** | Try **What is blocked?**. On a Rovo-enabled site, click **Open Rovo Chat (no prompt sent)**, then review and type or paste “Which live Jira releases are visible for project PLAT?” into Rovo. Replace `PLAT` with your project key. | The in-app briefing is read-only. Opening Rovo sends no prompt; the separate Agent can use live release context after you send a question. Any supported write requires an explicit confirmation. |

**Sample data on a fresh site.** Only use the seeder in a project and Confluence space designated for testing. In **Tools**, choose the space and click **Review sample scenario (Shopping App v2.0)**. Check the Jira project, space, and preview, then click **Confirm sample data** only if you want the writes. The scenario contains 20 linked Jira issues and three Confluence pages. Repeat runs reuse marked sample records. The app then reads those records from Jira and Confluence, not from a static demo screen.

## Under the hood

![How Release Verdict reads Jira and Confluence evidence, with optional Rovo, MCP and Teamwork Graph integrations.](docs/architecture/release-verdict.svg)

- **Start with the work.** Choose a release in Jira or open a ticket. Forge loads the relevant Jira issues, dates, and links. Ghost looks for similar issues and incident pages; Courtroom looks for the saved verdict in Confluence. Teamwork Graph can add related work and team context if it has a match.
- **See where the answer came from.** Blast Radius explains which work is linked to a blocker, and its what-if view runs without editing Jira. Ghost links back to the evidence it found. Advisor summarizes the evidence in Jira. On a Rovo-enabled site, the separate Agent uses Forge actions to answer questions; authorized MCP clients have their own smaller toolset.
- **Keep the decision with the team.** Evidence reads follow the viewer's Jira and Confluence permissions and the app's installed scopes. Writes are separate: review the proposed change, confirm it, and let Jira or Confluence enforce the user's permissions. Where the Agent checks the result afterward, it reports an update as verified only if the read-back matches. Courtroom can publish a verdict; the Agent can update an existing managed verdict page, not create one. External MCP needs admin exposure and client OAuth, and it includes one confirmation-gated story update alongside four read tools.

**What it can't tell you:** Large scans or restricted sources can leave the picture incomplete, and missing Graph results don't erase visible Jira evidence. A historical match is a reason to investigate, not proof the problem has returned. Release Verdict doesn't read CI or QA results. If Rovo Chat is unavailable, the read-only Advisor still works.

**Code:** [Forge manifest](release-verdict/manifest.yml) · [UI resolvers](release-verdict/src/resolvers/index.js) · [Rovo and MCP entry points](release-verdict/src/index.js).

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

## Built with

- **Atlassian Forge and UI Kit** for the Jira project page and in-ticket view.
- **Jira and Confluence REST APIs** for release work, incident evidence, and saved verdict pages.
- **Rovo, MCP and Teamwork Graph** for optional chat actions, client tools, and extra team context.

## Team and what's next

Built for Codegeist 2026 **Software Teams** by the [Release Verdict contributors](https://github.com/MuhammadSahil13/codegeist-release-verdict/graphs/contributors).

The next validation priorities are testing Courtroom publishing and external MCP on a clean install, and making whole-project scans more complete without hiding partial results.

## Repository map

- [`release-verdict/`](release-verdict/) — integrated Forge app, manifest, tests, and [technical notes](release-verdict/README.md).
- [`apps/`](apps/) — standalone development apps for Butterfly Effect, Ghost of Projects Past, and Ticket Courtroom.
- [`packages/contracts/`](packages/contracts/) and [`packages/ghost-core/`](packages/ghost-core/) — shared data contracts and historical risk matching.
- [Requirements and implementation status](REQUIREMENTS.md) · [Contributor instructions](AGENTS.md) · [Codegeist 2026 rules](https://codegeist2026.devpost.com/rules).
