# Requirements Document

## Introduction

**Butterfly Effect — Dependency Blast Radius** is Module 2.2 of the Release Verdict Forge app. It lives on the `jira:projectPage` as Tab 1 ("Blast Radius"). The module reads all Jira tickets in a selected release (`fixVersion`) or project, traverses `blocks`/`is blocked by` issue links, propagates due-date delays through the dependency chain, and renders an interactive visual showing which tickets and teams are downstream of any late blocker. A what-if simulation lets the release manager ask "what if ticket X slips N days?" and see the revised cascade instantly without touching Jira.

The core engine (`graph.mjs`, `jira-data.mjs`) and frontend (`blast-radius.jsx`) are substantially complete. Tests T1–T7 pass. The remaining work before the **Codegeist feature freeze on December 20, 2026** is: (1) wire `getBlastRadiusFindings` into the resolver and document the Courtroom integration contract, (2) validate the what-if simulation input in the UI, (3) correct the summary strip label to match the spec, (4) add keyboard navigation to the list view, and (5) set up the monorepo structure and push with correct authorship.

> **Status legend used in this document**
> - ✅ Already implemented and tested
> - 🔧 Partially implemented — needs a targeted fix
> - ❌ Not yet implemented — must be built before feature freeze

---

## Glossary

- **Blast_Radius_Engine**: The pure-function module in `src/blast-radius/graph.mjs` that computes delay propagation given a graph input and optional simulation parameter.
- **Graph_Loader**: The data-fetching module in `src/blast-radius/jira-data.mjs` that queries Jira REST APIs and returns a normalized graph payload.
- **Forge_Adapter**: The module in `src/blast-radius/forge-adapter.js` that wires the Blast_Radius_Engine and Graph_Loader to Forge resolver entry points.
- **Blast_Radius_UI**: The React component in `src/frontend/blast-radius.jsx` that renders the dependency graph, summary strip, simulation controls, and detail drawer.
- **Resolver**: The Forge function handler in `src/resolvers/index.js` that exposes named actions to the frontend and to Courtroom/MCP callers.
- **BlastRadiusFindings**: The structured output object produced by `computeBlastRadius()` containing `projectKey`, `fixVersion`, `computedAt`, `riskLevel`, `activeBlockers`, `blockedItems`, `affectedOwners`, `impliedReleaseDate`, and `criticalChain`.
- **Courtroom**: Module 2.3 of Release Verdict (Tab 2 on the project page) that consumes BlastRadiusFindings to generate a release gate brief.
- **Simulation**: A read-only what-if mode in which the Blast_Radius_Engine recalculates the graph after adding N days of slip to a chosen ticket, without writing any data to Jira.
- **Fix_Version**: A Jira release version (`fixVersion` field) used to scope the graph to a specific release.
- **Critical_Chain**: The longest delayed dependency path ending at the latest projected completion date, as returned in `BlastRadiusFindings.criticalChain`.
- **Impacted_Date**: The earliest date by which a downstream ticket cannot finish, given its blockers' projected finish dates.
- **Slack**: The number of days by which a downstream ticket's due date exceeds its earliest blocker's projected finish. When a blocker's delay fits within a dependent's slack, the dependent is not impacted.
- **Monorepo**: The multi-app workspace structure where each Forge app (`release-verdict`, `butterfly-effect`) lives in its own subdirectory with its own `manifest.yml` and `AGENTS.md`.

---

## Requirements

### Requirement 1: Graph Traversal and Delay Propagation ✅

**User Story:** As a release manager, I want the system to traverse all `blocks`/`is blocked by` links starting from release tickets and propagate due-date delays downstream, so that I can see the full ripple effect of any late issue.

#### Acceptance Criteria

1. WHEN a Jira project key and optional `fixVersion` are provided, THE Graph_Loader SHALL fetch all tickets in that scope via JQL and paginate until `isLast` is true or no further `nextPageToken` is returned.
2. WHEN an issue link has `type.outward === 'blocks'`, THE Blast_Radius_Engine SHALL add a directed edge from the blocking ticket to the blocked ticket.
3. WHEN an issue link has `type.inward === 'is blocked by'`, THE Blast_Radius_Engine SHALL add a directed edge from the blocking ticket to the blocked ticket.
4. THE Blast_Radius_Engine SHALL traverse edges in topological order so that a downstream ticket's delay is calculated only after all its upstream blockers have been processed.
5. WHEN a ticket's status category is `done`, THE Blast_Radius_Engine SHALL treat that ticket's finish date as null and SHALL NOT propagate any delay from it to downstream tickets.
6. WHEN an upstream ticket is late by D days and a downstream ticket has no slack, THE Blast_Radius_Engine SHALL set the downstream ticket's `impactedDate` to `upstream.plannedDate + D + downstream.remainingDays`.
7. WHEN an upstream ticket's projected finish date falls within a downstream ticket's slack, THE Blast_Radius_Engine SHALL record `absorbedSlack` on the downstream ticket and SHALL NOT mark it as impacted.
8. IF a dependency cycle is detected, THEN THE Blast_Radius_Engine SHALL record the cycle path and SHALL exclude the back-edge from scheduling while retaining all tickets in the output.
9. WHEN a linked ticket is outside the selected `fixVersion`, THE Graph_Loader SHALL still fetch and include that ticket in the graph nodes with `inRelease: false`.
10. WHEN a linked ticket is inaccessible to the current user, THE Graph_Loader SHALL omit that ticket from nodes and edges and SHALL set `graph.partial = true`.
11. WHEN the linked-issue request count reaches 500 issues, THE Graph_Loader SHALL stop further expansion and SHALL set `graph.limited = true`.

> **Correctness properties for property-based testing (Blast_Radius_Engine)**
>
> PBT-1 (Invariant — done tickets are silent): FOR ALL graphs where a ticket T has `done: true`, `computeBlastRadius(graph).items.find(i => i.key === T.key).state` SHALL equal `'neutral'` and no downstream ticket's `impactedDate` SHALL differ from `computeBlastRadius(graphWithoutT)`.
>
> PBT-2 (Invariant — slack absorption): FOR ALL graphs where downstream ticket D has `plannedDate` strictly later than upstream ticket U's `finish`, `computeBlastRadius(graph).items.find(i => i.key === D.key).state` SHALL equal `'neutral'`.
>
> PBT-3 (Idempotence): FOR ALL valid graph inputs G, `computeBlastRadius(computeBlastRadius(G))` SHALL throw (since the output is not a valid input) but `computeBlastRadius(G)` called twice on the same unmodified G SHALL return structurally equal results.
>
> PBT-4 (Metamorphic — monotone delay): FOR ALL graphs and simulations with days1 < days2, every ticket's `delayDays` in `computeBlastRadius(G, {key, days: days2})` SHALL be greater than or equal to its `delayDays` in `computeBlastRadius(G, {key, days: days1})`.
>
> PBT-5 (Round-trip — graph input immutability): FOR ALL graph inputs G, `computeBlastRadius(G)` SHALL NOT mutate G. `JSON.stringify(G)` before and after the call SHALL be equal.

---

### Requirement 2: Cross-Project Link Traversal ✅

**User Story:** As a release manager, I want the system to follow dependency links that point to tickets outside my project so that I can see when a Marketing or Platform ticket is in the downstream blast radius.

#### Acceptance Criteria

1. WHEN a blocking link's target key belongs to a different Jira project, THE Graph_Loader SHALL issue a `search` JQL request for that key to rehydrate it under the caller's permission context.
2. THE Graph_Loader SHALL batch external key lookups in groups of up to 50 keys per request to avoid Jira query length limits.
3. WHEN an external ticket is returned by the search, THE Graph_Loader SHALL add it to the graph nodes with `inRelease: false`.
4. WHEN the embedded link stub contains fields such as `summary`, THE Graph_Loader SHALL discard those embedded fields and use only the rehydrated search result, so that data the caller cannot view is not leaked.
5. IF a batch search for external tickets throws an error, THEN THE Graph_Loader SHALL set `graph.partial = true` and SHALL continue processing remaining batches.

---

### Requirement 3: BlastRadiusFindings Output Contract ✅ / ❌ (wiring gap)

**User Story:** As a Courtroom module or MCP caller, I want a named resolver action that returns a structured `BlastRadiusFindings` object so that I can consume release risk data without re-implementing graph logic.

#### Acceptance Criteria

1. THE Blast_Radius_Engine SHALL produce a `BlastRadiusFindings` object containing: `projectKey` (string), `fixVersion` (string), `computedAt` (ISO-8601 string), `riskLevel` (`'high'` | `'medium'` | `'low'`), `activeBlockers` (array), `blockedItems` (array), `affectedOwners` (array), `impliedReleaseDate` (YYYY-MM-DD string or null), and `criticalChain` (array of issue keys). ✅
2. WHEN `activeBlockers` is non-empty, THE Blast_Radius_Engine SHALL set `riskLevel` to `'high'`. WHEN `activeBlockers` is empty and `blockedItems` is non-empty, THE Blast_Radius_Engine SHALL set `riskLevel` to `'medium'`. OTHERWISE THE Blast_Radius_Engine SHALL set `riskLevel` to `'low'`. ✅
3. THE Resolver SHALL expose a `getBlastRadiusFindings` action that accepts `{ projectKey, versionId, timeZone }` and returns the BlastRadiusFindings object produced by `getBlastRadiusFindings()` in the Forge_Adapter. ❌
4. WHEN `getBlastRadiusFindings` is called, THE Forge_Adapter SHALL call `computeBlastRadius(await loadBlastRadius(selection)).findings` and return the result. ❌
5. THE Resolver SHALL handle errors from `getBlastRadiusFindings` and return `{ error: string }` with a human-readable message rather than throwing. ❌

---

### Requirement 4: What-If Simulation ✅ / 🔧 (input validation gap)

**User Story:** As a release manager, I want to simulate what happens if a specific ticket slips by N days so that I can evaluate risk before committing to a release date, without changing anything in Jira.

#### Acceptance Criteria

1. WHEN the user selects a non-Done ticket from the simulation selector and enters a valid integer N between 0 and 60 inclusive, THE Blast_Radius_UI SHALL pass `{ key, days: N }` to `computeBlastRadius` and display the simulated cascade alongside the live state. ✅
2. WHEN the simulation is active, THE Blast_Radius_UI SHALL display each issue whose state or `impactedDate` changed from the live baseline with a "Simulated change" lozenge and a before/after date comparison. ✅
3. WHEN the user resets the simulation, THE Blast_Radius_UI SHALL revert to displaying live data and clear all simulation lozenges. ✅
4. WHEN the user enters a value that is not a whole number between 0 and 60 (such as `3.5`, `abc`, `-1`, or `61`), THE Blast_Radius_UI SHALL display an inline validation message "Enter a whole number from 0 to 60" and SHALL NOT pass the invalid value to `computeBlastRadius`. 🔧
5. THE Blast_Radius_UI SHALL pass a validated integer (not a float or NaN) to `computeBlastRadius` for all simulation executions, so the engine never receives a non-integer `days` value. 🔧
6. THE Blast_Radius_Engine SHALL NOT write any data to Jira during a simulation. ✅

---

### Requirement 5: Dependency Graph View ✅

**User Story:** As a release manager, I want to see tickets arranged by dependency depth (level 0 = upstream roots, level 1 = direct dependents, etc.) so that I can read the cascade as a chain.

#### Acceptance Criteria

1. THE Blast_Radius_UI SHALL render tickets grouped into columns by their `level` value, with level 0 labelled "Upstream" and subsequent levels labelled "→ Dependency step N". ✅
2. WHEN a ticket is late (`state === 'late'`), THE Blast_Radius_UI SHALL apply a danger-border card style. WHEN a ticket is impacted (`state === 'impacted'`), THE Blast_Radius_UI SHALL apply a warning-border card style. ✅
3. WHEN a ticket is on the Critical_Chain, THE Blast_Radius_UI SHALL render an "inprogress" lozenge labelled "Critical chain" on that ticket's card. ✅
4. WHEN a ticket has `inRelease: false`, THE Blast_Radius_UI SHALL display "Outside selection" text on that ticket's card. ✅
5. WHERE "Hide unaffected" is toggled, THE Blast_Radius_UI SHALL exclude tickets with `state === 'neutral'` from the rendered graph. ✅
6. WHEN no dependency edges exist for the loaded data, THE Blast_Radius_UI SHALL display the message "No dependencies recorded. Add a Blocks link in Jira to build a chain." ✅
7. THE Blast_Radius_UI SHALL provide pagination controls ("Earlier steps" / "Later steps") that shift the visible window of levels by one, and "Zoom in" / "Zoom out" controls that adjust the number of simultaneously visible levels between 1 and 6. ✅

---

### Requirement 6: Accessible List View ✅ / ❌ (keyboard navigation gap)

**User Story:** As a release manager who relies on keyboard navigation, I want to browse the full issue list without a mouse so that the tool is usable with assistive technology.

#### Acceptance Criteria

1. THE Blast_Radius_UI SHALL provide an "Accessible list" view that renders all filtered issues as sequential cards without the level-column layout. ✅
2. WHEN the list view is active, each issue card SHALL have `role="article"` and `tabIndex={0}` so that keyboard users can reach it with the Tab key. ❌
3. WHEN an issue card is focused and the user presses Enter, THE Blast_Radius_UI SHALL open the detail drawer for that issue, equivalent to clicking the "Details" button. ❌
4. THE Blast_Radius_UI SHALL paginate the list view in groups of 30 issues with "Previous issues" and "Next issues" controls. ✅
5. WHEN the filtered list is empty and tickets exist in the loaded data, THE Blast_Radius_UI SHALL display "No issues match the current filters." ✅

---

### Requirement 7: Summary Strip 🔧 (label wording)

**User Story:** As a release manager, I want a one-line summary of release health at a glance so that I can quickly assess risk without reading every card.

#### Acceptance Criteria

1. THE Blast_Radius_UI SHALL render a summary strip containing: count of late blockers, count of impacted issues, count of affected owners, and the earliest safe release date. ✅
2. WHEN `impliedReleaseDate` is non-null, THE Blast_Radius_UI SHALL label it "Earliest safe release date:" rather than "Earliest projected release:". 🔧
3. WHEN release date evidence is incomplete (uncertain dates, partial graph, cycle, or limited graph), THE Blast_Radius_UI SHALL append "(incomplete evidence)" to the release date value. ✅
4. WHEN affected owners exist, THE Blast_Radius_UI SHALL list each owner's name and their affected ticket keys below the summary strip. ✅
5. WHEN affected component or label groups exist, THE Blast_Radius_UI SHALL list those group names below the owner list. ✅

---

### Requirement 8: Filtering and Grouping ✅

**User Story:** As a release manager working with a large release, I want to filter the graph by component or label so that I can focus on my team's tickets.

#### Acceptance Criteria

1. WHEN the loaded data contains tickets with component or label groups, THE Blast_Radius_UI SHALL render a "Component or label" dropdown populated with the unique group names. ✅
2. WHEN a group is selected, THE Blast_Radius_UI SHALL show only tickets whose `groups` array includes that group name, in both graph and list views. ✅
3. WHEN the group filter is cleared, THE Blast_Radius_UI SHALL restore the full unfiltered view. ✅
4. THE Blast_Radius_UI SHALL provide a "Hide unaffected" toggle that, when active, excludes tickets with `state === 'neutral'` from both graph and list views. ✅

---

### Requirement 9: Version Selection and Data Loading ✅

**User Story:** As a release manager, I want to pick any `fixVersion` from a dropdown or enter a project key manually so that I can analyze different releases without navigating away.

#### Acceptance Criteria

1. WHEN the page loads, THE Blast_Radius_UI SHALL detect the current Jira project key from the Forge view context and automatically trigger a data load for that project. ✅
2. THE Graph_Loader SHALL retrieve all non-archived `fixVersion` records for the selected project and return them sorted by `releaseDate` ascending. ✅
3. WHEN versions are loaded, THE Blast_Radius_UI SHALL pre-select the earliest unreleased version by `releaseDate`. ✅
4. WHEN the user selects a different version or enters a project key and clicks "Load project", THE Blast_Radius_UI SHALL discard the existing graph and load fresh data for the new selection. ✅
5. WHEN a data load is in progress, THE Blast_Radius_UI SHALL display a spinner with the message "Reading Jira issues and dependency links…" and disable the version selector and reload controls. ✅
6. IF a data load fails, THEN THE Blast_Radius_UI SHALL display a section message with appearance `error` and the failure reason from the API error. ✅
7. WHEN `graph.partial` is true, THE Blast_Radius_UI SHALL display a "Partial graph" warning section message indicating a linked-issue request failed. ✅
8. WHEN `graph.limited` is true, THE Blast_Radius_UI SHALL display a "Partial graph" warning indicating the linked-issue limit was reached. ✅
9. THE Blast_Radius_UI SHALL display a "Computed [timestamp] · N visible issues loaded (M in selection)" line showing `data.computedAt` formatted with `toLocaleString()`. ✅

---

### Requirement 10: Monorepo Directory Structure ❌

**User Story:** As the developer (Khushal), I want each Forge app to live in its own subdirectory with its own manifest and documentation so that the submission is clean and each module is independently deployable.

#### Acceptance Criteria

1. THE Monorepo SHALL contain at least the directories `apps/release-verdict/` and `apps/butterfly-effect/` (or the existing `release-verdict/` and `hello-world/` structure documented clearly), each containing its own `manifest.yml`, `AGENTS.md`, `README.md`, and `src/` tree. ❌
2. WHEN the monorepo root `README.md` is read, THE README SHALL list each app module, its Forge module type, its Jira surface, and the command to deploy it. ❌
3. THE Monorepo SHALL contain a `.kiro/steering/` directory with at minimum one steering document describing the app's overall architecture and module boundaries. ❌

---

### Requirement 11: GitHub Authorship ❌

**User Story:** As the developer (Khushal), I want all commits to the submission repository to be authored as **Khushal Sai Kolagani \<khushalsai594@gmail.com\>** so that my Codegeist submission is correctly attributed.

#### Acceptance Criteria

1. WHEN a commit is created for any change in this spec, THE Git_Author SHALL be set to `Khushal Sai Kolagani <khushalsai594@gmail.com>` using `git commit --author`. ❌
2. THE Commit_Message for each gap fix SHALL reference the requirement it closes (e.g., `fix(blast-radius): wire getBlastRadiusFindings resolver [Req 3]`). ❌
3. WHEN all gap fixes are committed, THE Developer SHALL push the branch to the remote GitHub repository before December 20, 2026 at end of day. ❌

---

## Summary: What Needs to Be Done Before December 20, 2026

The following five items are the only remaining gaps. Everything else is implemented and tested.

| # | Gap | Requirement | Effort |
|---|-----|-------------|--------|
| 1 | Add `getBlastRadiusFindings` resolver entry in `src/resolvers/index.js` and wire it to the existing `Forge_Adapter.getBlastRadiusFindings` | Req 3.3 – 3.5 | ~30 min |
| 2 | Validate simulation input in `blast-radius.jsx` to reject non-integer or out-of-range values before calling `computeBlastRadius` | Req 4.4 – 4.5 | ~30 min |
| 3 | Change the summary strip label from "Earliest projected release:" to "Earliest safe release date:" in `blast-radius.jsx` | Req 7.2 | ~5 min |
| 4 | Add `role="article"` and `tabIndex={0}` to list-view issue cards, and handle Enter key to open the detail drawer | Req 6.2 – 6.3 | ~1 hour |
| 5 | Commit all changes with author `Khushal Sai Kolagani <khushalsai594@gmail.com>` and push to GitHub | Req 11 | ~15 min |
