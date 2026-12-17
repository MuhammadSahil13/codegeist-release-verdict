# Butterfly Effect

Butterfly Effect visualizes how overdue Jira issues can affect dependent work.
Open a Jira project and select **Butterfly Effect** to inspect a release or the
whole project, review blocking links, and simulate a due-date slip without
changing Jira issues.

## Development

```powershell
npm run lint
npm test
forge lint
```

The app reads Jira projects, fix versions, issues, due dates, assignees, and
issue links using the current user's Jira access. It does not write Jira data.
