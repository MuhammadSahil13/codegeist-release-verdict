# Release Verdict

Release Verdict is an Atlassian Forge app for [Codegeist 2026](https://codegeist2026.devpost.com/), in the **Apps for Software Teams** category. It helps release managers answer a concrete question inside Jira: **If this ticket slips, what else moves?**

## What’s in this repository

- **Integrated Codegeist submission:** [`release-verdict/`](release-verdict/) combines Butterfly Effect (dependency blast radius) and Ghost of Projects Past (historical Jira/Confluence risk checks).
- **Standalone development apps:** [`apps/butterfly-effect/`](apps/butterfly-effect/), [`apps/ghost-of-projects-past/`](apps/ghost-of-projects-past/), and [`apps/ticket-courtroom/`](apps/ticket-courtroom/) are independent Forge apps with their own app IDs and manifests. The Courtroom app builds a release brief and saves human verdicts to Confluence.
- The judge sandbox seeder and MCP release checks remain future work described in [the project requirements](REQUIREMENTS.md).

The standalone apps are separate installations and do not replace or change `release-verdict/`, which remains the Codegeist submission.

## Try Blast Radius

After installing the Forge app on a Jira test site, open a project and go to **Release Verdict → Blast Radius**. Pick a release with a few issues linked using Jira’s **Blocks** link. Give the issues planned dates, then try:

1. Find an overdue upstream issue and inspect the tickets and owners it affects.
2. Simulate a three-day slip and compare the dates with the live view. Select **Reset to live** to clear the simulation.
3. Update the upstream issue’s status or dates in Jira, then use **Refresh live data** to recompute the graph.
4. Switch to **Accessible list** for the same issue details in a keyboard-friendly view.

## Developer setup

Use Node.js compatible with the app’s Forge runtime (Node.js 24), the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), contributor access to the existing Forge app, and a Jira test site where you can install it.

```sh
cd release-verdict
npm ci --legacy-peer-deps
npm run lint
npm test
```

The Forge manifest is in [release-verdict/manifest.yml](release-verdict/manifest.yml). From that directory, follow Atlassian’s [deploy](https://developer.atlassian.com/platform/forge/cli-reference/deploy/) and [install](https://developer.atlassian.com/platform/forge/cli-reference/install/) instructions to use the development environment on a test site. A GitHub push alone does not deploy the app.

## Codegeist submission

**Deadline: December 22, 2026, at 1:00 p.m. Arizona time (noon Pacific).** See the [official rules](https://codegeist2026.devpost.com/rules).

- Provide an external [Forge installation link](https://developer.atlassian.com/platform/forge/distribute-your-apps/) and test it on a separate site before sharing it with judges.
- Publish a public YouTube demo under five minutes. Show the same dependency chain in the live view, after simulation, and after a Jira edit.
- Select **Apps for Software Teams** on Devpost and explain how Release Verdict uses Forge and Jira. Claim bonus categories only for capabilities demonstrated in the submitted build.

The judge installation and demo links aren’t published here yet.
