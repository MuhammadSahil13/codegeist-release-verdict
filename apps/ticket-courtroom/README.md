# Ticket Courtroom

Ticket Courtroom builds a Jira release brief from live fix-version issues,
dependency links, and project-level Jira/Confluence history. It presents both
the Ship and Don't Ship cases, then lets the release manager record a verdict,
target date or conditions, and rationale as a Confluence page.

Open the app from a Jira project page, choose a fix version, and enter a
Confluence space key when saving a decision. Jira is required; Confluence is an
optional compatible app and must be installed to search history and save
verdicts. Automated test and QA results are not inferred by this app.

Read-back uses the declared read:page:confluence scope with the current user's
access. When approved for deployment, an existing install may need a scope
upgrade. Updating requires an exact managed page, a reviewed version and
before/after values, and separate confirmation. Unmarked older pages and
pages with reported drafts or inconclusive draft checks are refused.

## Development

```powershell
npm run lint
npm test
forge lint
```
