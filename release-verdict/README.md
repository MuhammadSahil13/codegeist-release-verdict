# Forge Hello World

This project contains a Forge app written in Javascript that displays `Hello World!` in a Jira issue panel. 

See [developer.atlassian.com/platform/forge/](https://developer.atlassian.com/platform/forge) for documentation and tutorials explaining Forge.

## Requirements

See [Set up Forge](https://developer.atlassian.com/platform/forge/set-up-forge/) for instructions to get set up.

## Quick start

- Modify your app frontend by editing the `src/frontend/index.jsx` file.

- Modify your app backend by editing the `src/resolvers/index.js` file to define resolver functions. See [Forge resolvers](https://developer.atlassian.com/platform/forge/runtime-reference/custom-ui-resolver/) for documentation on resolver functions.

- Build and deploy your app by running:
```
forge deploy
```

- Install your app in an Atlassian site by running:
```
forge install
```

- Develop your app by running `forge tunnel` to proxy invocations locally:
```
forge tunnel
```

### Notes
- Use the `forge deploy` command when you want to persist code changes.
- Use the `forge install` command when you want to install the app on a new site.
- Once the app is installed on a site, the site picks up the new app changes you deploy without needing to rerun the install command.

## Support

See [Get help](https://developer.atlassian.com/platform/forge/get-help/) for how to get help and provide feedback.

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
  `src/blast-radius/forge-adapter.js` exposes live findings for future
  caller-authorized Courtroom/MCP integrations. Those consumers and the judge
  seeder are not implemented by this module.

Run `npm ci --legacy-peer-deps`, `npm run lint` and `npm test` from this app
directory. The tests cover T1–T7 from the PRD against fixtures, plus Jira
pagination, permission-safe loading, partial errors and selection validation.
On a Forge test site, repeat T1–T7 against real Jira tickets, including
resolving a blocker and refreshing, and verify that a restricted cross-project
issue is hidden when viewed by a user without access.
