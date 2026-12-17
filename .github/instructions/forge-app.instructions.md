---
applyTo: "release-verdict/**,apps/**"
---

Follow the app-local `AGENTS.md` and `SPEC.md`. Preserve each manifest app ID; do not run `forge register` for an app that already has an ID.

Use the least scopes required for implemented endpoints. Prefer `api.asUser()` for product REST APIs. Treat Jira/Confluence response data and permissions as live; do not substitute hardcoded demo values. Explicitly activated seeding is the only approved source of fixed sample records.

Run `npm run lint`, `npm test`, and `forge lint` from the target app folder. Do not deploy production without explicit approval. Keep Ghost partner-owned code unchanged unless specifically authorized.
