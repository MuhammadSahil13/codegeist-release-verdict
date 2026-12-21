# Ghost of Projects Past

Ghost of Projects Past adds a Jira issue panel that searches Jira history and
Confluence pages for related incidents, rollbacks, postmortems, and prior
release verdicts. Developers can record a mitigation acknowledgement on the
issue. Its Rovo agent can also search using semantic keywords.

The app must be installed in Jira. Confluence is an optional compatible app;
install it as well to enable Confluence history search.

## Use with Release Verdict

Judges should install the integrated `release-verdict` app only; this standalone
app is optional for development. If both are installed, Jira can show two
in-ticket results, so do not install both for the one-result ticket experience.
`src/frontend/index.jsx` mirrors the integrated Past Risk Check UI; a test in
`release-verdict/test/partial-views.test.mjs` fails if they drift apart.

## Development

```powershell
npm run lint
npm test
forge lint
```

Jira and Confluence requests run as the current user, so results follow that
user's product permissions.
