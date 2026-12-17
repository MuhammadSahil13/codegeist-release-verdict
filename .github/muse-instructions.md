# Copilot instructions

Follow root `AGENTS.md` and `SPEC.md`, then the target app's local instructions. Keep each Forge app in its own directory and retain its existing app ID.

Use live Jira/Confluence data and existing app patterns. Keep writes behind explicit user actions, call APIs as the current user, validate inputs, and surface errors. Do not claim Teamwork Graph, test-result integration, or other unsupported capabilities. Never commit secrets, partner work as another author, or generated AI co-author trailers.

Run the app-local lint/tests and Forge manifest lint before deployment. Deploy only to development unless the user specifically authorizes production.
