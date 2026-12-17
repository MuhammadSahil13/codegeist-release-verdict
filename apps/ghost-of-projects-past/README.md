# Ghost of Projects Past

Ghost of Projects Past adds a Jira issue panel that searches Jira history and
Confluence pages for related incidents, rollbacks, postmortems, and prior
release verdicts. Developers can record a mitigation acknowledgement on the
issue. Its Rovo agent can also search using semantic keywords.

The app must be installed in Jira. Confluence is an optional compatible app;
install it as well to enable Confluence history search.

## Development

```powershell
npm run lint
npm test
forge lint
```

Jira and Confluence requests run as the current user, so results follow that
user's product permissions.
