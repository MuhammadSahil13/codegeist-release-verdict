# Repository guidance

- Keep the integrated Codegeist submission in `release-verdict/`; standalone Forge apps under `apps/` keep separate manifests and identities.
- Read this file, `SPEC.md`, and the target app's `AGENTS.md` and `SPEC.md` before changing app behavior.
- Do not re-register an app with an existing manifest ID. Do not change partner-owned implementation without explicit authorization.
- Forge REST calls should use the current user's authorization where possible, validate inputs, surface failures, and use only scopes needed by implemented behavior.
- Keep all project and issue data live. Fixed sample content is allowed only inside the explicitly activated judge seeder.
- Never commit `node_modules`, `.env`, credentials, tokens, or generated secrets. Never add unsupported Teamwork Graph claims.
- Run the target app's lint, tests, and `forge lint` after relevant changes. Deploy only to development unless production is explicitly approved.
- Preserve commit author identity requested by the user and do not add AI co-author trailers.
