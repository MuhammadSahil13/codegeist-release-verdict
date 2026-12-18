# Ghost of Projects Past

Ghost of Projects Past adds a Jira issue panel that searches Jira history and
Confluence pages for related incidents, rollbacks, postmortems, and prior
release verdicts. Developers can record a mitigation acknowledgement on the
issue. Its Rovo agent can also search using semantic keywords.

The app must be installed in Jira. Confluence is an optional compatible app;
install it as well to enable Confluence history search.

## Use with Release Verdict

Judges should install the integrated `release-verdict` app only; this standalone
app is optional. If both are installed, Jira shows two Ghost panels per ticket.
They agree on the match count, evidence, snippets, banner and "Mitigation check"
controls because both render from `packages/ghost-core/` (matching in
`index.mjs`/`analysis.mjs`, wording in `labels.mjs`) and save to the same Jira
issue property. Only the integrated app adds Teamwork Graph related-work lines.
`src/frontend/index.jsx` mirrors the integrated Ghost panel; a test in
`release-verdict/test/partial-views.test.mjs` fails if they drift apart.

## Development

```powershell
npm run lint
npm test
forge lint
```

Jira and Confluence requests run as the current user, so results follow that
user's product permissions.
