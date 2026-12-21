# Release Verdict (`release-verdict`) — Codegeist App Requirements

> **Category:** Software Teams  
> **Target Persona:** Release Managers, Engineering Leads, and Developers shipping versioned releases in Jira & Confluence.  
> **Theme Alignment:** *"Build with context, ship with confidence"* — proactive workflow gates embedded directly in Jira, backed by cross-product context (Jira + Confluence + Teamwork Graph + Rovo).

---

## 1. Core Concept (One Cohesive Product)

A single Atlassian Forge app that connects three tightly linked capabilities into a closed feedback loop:

1. **Ghost of Projects Past** (Jira Issue Panel) — Warns about past incidents and rollbacks related to the current ticket.
2. **Butterfly Effect** (Jira Project Page — Tab 1) — Visualizes cascading delay impact across linked tickets and teams.
3. **Ticket Courtroom** (Jira Project Page — Tab 2) — Auto-prepares a proactive "Ship vs. Don't Ship" release gate using findings from both modules, captures the human release manager's verdict, and saves it to Confluence so it feeds back into the Ghost for future releases.
4. **MCP Release Check** (`rovo:mcp` — Optional Bonus-Prize Hook) — Exposes release readiness and historical risk checks to external AI coding agents (Claude Code, Cursor, Codex).

---

## 2. Feature Requirements

### 2.1 Ghost of Projects Past (Historical Risk Check)

- **Location:** Jira Issue Panel (`jira:issuePanel`)
- **Behavior:** Automatically runs when a user opens a Jira ticket (no chat window required). Searches historical Jira issues, issue comments, and Confluence pages (via Jira/Confluence APIs + Teamwork Graph API) for similar past work, rollbacks, postmortems, and previous Courtroom verdicts.
- **Expected Input:**
  - Active Jira issue context: `issueKey`, `summary`, `description`, `labels`, `components`.
  - Historical project data: past Jira issues (resolved/rolled back), issue comments, and Confluence pages (incident reports & saved Courtroom verdicts).
- **Expected Output:**
  - Risk status badge (`Low`, `Medium`, `High` historical risk).
  - Concise warning summary referencing past incidents (e.g., *"A similar feature was rolled back in March because customers were charged twice. Has this been fixed?"*).
  - Clickable links to the matching source Jira tickets and Confluence pages.
  - Actionable checklist/prompt for the developer to acknowledge or link a mitigation test.

---

### 2.2 Butterfly Effect (Dependency Blast Radius)

- **Location:** Jira Project Page (`jira:projectPage` — Tab 1: *Blast Radius*)
- **Behavior:** Reads all tickets in a selected release (`fixVersion`) or project, traverses issue links (`blocks` / `is blocked by`), checks due dates, statuses, and assignees, and highlights downstream ripple effects when an upstream ticket is delayed or at risk.
- **Expected Input:**
  - Selected Jira project and `fixVersion` (e.g., `Version 2.0`).
  - Ticket fields: `status`, `dueDate`, `assignee`, `issuelinks` (`blocks` / `is blocked by`), and team/component metadata.
  - Optional user simulation input: *"What if ticket X slips by N days?"*
- **Expected Output:**
  - Interactive visual dependency chain/graph showing upstream blockers and downstream impacted tickets (e.g., `Payment API (2 days late)` → `Checkout testing (Meena)` → `Version 2.0` → `Friday sale announcement (Marketing)`).
  - Visual cascade state: impacted nodes highlight in red/amber with exact delay propagation, affected assignees, and impacted dates.
  - Structured list of blocked items and affected owners passed to Ticket Courtroom.

---

### 2.3 Ticket Courtroom (Proactive Release Gate & Memory Loop)

- **Location:** Jira Project Page (`jira:projectPage` — Tab 2: *Release Courtroom*) + Rovo Agent
- **Behavior:** Acts as a **proactive release gate** (not a blank chat window). When a release manager opens a `fixVersion`, the app automatically aggregates all tickets in that release plus findings from **Ghost of Projects Past** and **Butterfly Effect**, and uses a Rovo agent to generate a structured two-sided release brief. The human release manager renders the final verdict, which is persisted to Confluence and indexed back into the Ghost.
- **Expected Input:**
  - Selected `fixVersion` (all tickets in the release, their statuses, and test/QA states).
  - Aggregated findings from **Ghost of Projects Past** (unresolved historical risks on tickets in this release).
  - Aggregated findings from **Butterfly Effect** (active blockers, overdue items, downstream impacts).
  - Human release manager's decision: Verdict (`Approve Release` / `Delay Release` / `Ship with Conditions`), target date (e.g., *"Delay to Monday"*), and rationale notes.
- **Expected Output:**
  - **Proactive Release Brief** rendered directly on the page:
    - **"Ship" Case:** Concrete positive evidence (e.g., *"18 of 20 tickets are Done; login and cart tests passed."*).
    - **"Don't Ship" Case:** Concrete risk evidence (e.g., *"Payment API is 2 days late; double-charge incident from March has no linked regression test."*).
  - **Human Verdict Controls:** One-click decision actions + rationale input.
  - **Confluence Verdict Page:** Automatically created/updated Confluence page recording the verdict, timestamp, release version, evidence snapshot, and rationale.
  - **Closed Loop Confirmation:** The saved Confluence verdict is immediately discoverable by **Ghost of Projects Past** on future related tickets.

---

### 2.4 Atlassian MCP Tool Exposure (Bonus-Prize Module)

- **Location:** Forge `rovo:mcp` module
- **Behavior:** Exposes read-only release risk intelligence so developers working in IDEs (Claude Code, Cursor, Codex) can check risk without leaving their editor.
- **Expected Input:**
  - `check_release_readiness(projectKey, fixVersion)` — Release identifier.
  - `get_historical_risks(issueKey)` — Ticket key.
- **Expected Output:**
  - Structured JSON summary containing risk level, active blockers (from Butterfly Effect), historical warnings (from Ghost), and latest Courtroom verdict link.

---

### 2.5 Judge Sandbox Seeder (Demo Utility)

- **Location:** Settings/Utility drawer on the Jira Project Page
- **Behavior:** Allows judges testing on a fresh demo site to seed a realistic sample dataset in one click, while keeping all app logic 100% dynamic on live Jira/Confluence data.
- **Expected Input:**
  - Target Jira project key and Confluence space key.
  - User clicks **"Seed Sample Scenario (Shopping App v2.0)"**.
- **Expected Output:**
  - Creates ~20 realistic Jira tickets (including `fixVersion: Version 2.0`, linked `blocks` chains, overdue `Payment API`, `Add one-click payment`, `Checkout testing`, `Friday sale announcement`) and 2–3 Confluence pages (including the March double-charge incident report).
  - Any subsequent manual edit by a judge (changing a due date, resolving a blocker, adding a ticket) dynamically updates Ghost, Butterfly Effect, and Courtroom outputs.

---

## 3. End-to-End Golden Journey (Demo Scenario)

1. **Historical Warning (Ghost):** Ravi opens Jira ticket **"Add one-click payment"**. The Ghost panel immediately warns: *"A similar feature was rolled back in March because customers were charged twice. See the incident report. Has this been fixed?"*
2. **Blast Radius (Butterfly Effect):** The release manager opens the project page for **"Version 2.0: new checkout"**. **"Payment API"** is 2 days late; the graph turns red step-by-step showing it blocks **"Checkout testing" (Meena)** → **"Version 2.0"** → **"Friday sale announcement" (Marketing)**.
3. **Release Gate (Ticket Courtroom):** On the Courtroom tab, the **Ship** case cites 18/20 tickets Done and passing login/cart tests; the **Don't Ship** case cites the late Payment API and missing double-charge regression test.
4. **Human Verdict & Loop Closure:** The release manager chooses **"Delay to Monday"** and saves. The app creates a Confluence verdict page. Opening a related payment ticket immediately surfaces this new verdict in **Ghost of Projects Past**.

---

## 4. Technical & Hackathon Constraints

- **Platform:** Atlassian Forge (UI Kit / Custom UI, Jira & Confluence REST APIs, Forge KVS for lightweight state).
- **AI & Context Stack:**
  - Use **Teamwork Graph API** (preview, no allowlisting required) + **Rovo Agent** (enabled on judges' test sites).
  - **Avoid `@forge/llm`** unless billing is explicitly attached (no free hackathon credits for Forge LLMs).
- **Dynamic Data Only:** Zero hardcoded demo paths—all UI views must compute live from Jira/Confluence APIs so judges can modify tickets and see real-time changes.
- **Submission Notes for Judges:**
  - Explicitly note that **MCP tools** need to be toggled on in app settings to test the `rovo:mcp` capability.
  - Include instructions for the one-click **Seed Sample Scenario** utility for quick verification on a fresh sandbox.

---

## 5. Implementation status

Sections 1-4 above are the original requirements, kept for history. Where they conflict with this section or Khushal's later UI spec (one in-ticket Past Risk Check result, no separate panel, plain-language UI), this section wins. This section records what the integrated app in `release-verdict/` implements in code today; it does not by itself prove deployment or live Jira behavior. Module and data-flow detail is in `release-verdict/README.md` and the code. Jira, Confluence, and Teamwork Graph requests run as the current user, and all project and issue data is read live.

| Req | Status | Notes |
| --- | --- | --- |
| 2.1 Ghost of Projects Past | Implemented in code | The integrated app uses one `jira:issueContext` Past Risk Check on the same ticket and no `jira:issuePanel`. It scans same-project Jira history and Confluence pages through the shared matcher in `packages/ghost-core/`. The UI leads with a plain-language risk summary, why it matters, and a next step, with evidence after. Teamwork Graph enriches integrated findings with related Jira work and linked Confluence pages/contributors. Matches are evidence to review, not proof. A scan that cannot finish reports risk not known yet, never a clean bill of health. |
| 2.2 Butterfly Effect | Implemented | Project page. Follows Blocks links, reports late issues, late blockers (late issues that still block open work), impacted issues, and separately buffer-absorbed issues. Impact and owner counts match the cascade cards; unrelated no-delay issues are collapsed behind a count toggle. Unassigned work is reported separately and never counted as an owner. The what-if simulation is read-only. Inaccessible links are omitted and reported as a partial graph. Teamwork Graph team lookups are best effort: empty or failed lookups show a partial status with the reason while Jira REST owners and cascade stay visible. |
| 2.3 Ticket Courtroom | Implemented, with differences | The Ship and Don't Ship cases are built deterministically from live Jira and shared Ghost evidence, not by a Rovo agent. Ship lists positive evidence only. Compressed-window/buffered work is schedule pressure in Don't Ship, not positive Ship evidence. Neutral limits are shown as caveats. A verdict is saved as a new Confluence page in a user-selected space that Ghost can later discover. Managed verdict pages can be updated by exact page ID after review and confirmation. The update checks the project, release, space and page version, and reads back the result. Older unmarked pages are not eligible. Updates stop when Confluence reports a draft or returns an inconclusive draft check. |
| 2.4 MCP tools and advisor | Implemented in code | `rovo:mcp` configures four read-only tools (`check_release_readiness`, `get_historical_risks`, `get_priority_sprint_stories`, `match_active_story`) and one human-confirmed Jira write tool (`start_or_update_story`). The Release Verdict Advisor proposes rescue/compression/Cut & Ship plans; write actions require explicit confirmation. A site or org admin must enable external MCP access per installation. |
| 2.5 Judge seeder | Implemented, with differences | Lives in the Tools view of the project page, not a settings drawer. It runs only on explicit user action, creates marked Shopping App v2.0 issues and Confluence pages, and reuses marked records on repeat runs. The "Confluence space" selector lists the user's accessible spaces by name, defaults to "Software Development" (SD) when present, and passes the selected key exactly as listed (personal space keys are case-sensitive). |

### Known gaps and limits

- Test and QA results are not available to the app. The "tests passed" example in 2.3 and in the golden journey cannot be produced unless that evidence is present in connected Jira or Confluence content. The app shows a caveat instead of claiming it.
- Release-level historical scans run in bounded batches of three issue requests, prioritize known high-risk/late/blocking work, show progress, and cache per-issue results for the current release selection. Partial warnings include exact scanned/total counts and source reasons and appear only when an issue or evidence source actually fails.
- The Ghost panel does not prompt the developer to link a mitigation test; it records a free-text mitigation note.
- The standalone apps under `apps/` are separate installations. Installing standalone Ghost next to `release-verdict` can add a second in-ticket result and breaks the one-result ticket spec. Judges should install the integrated app only; standalone Ghost is optional for development.

### Behavior rules

- Blast reports late issues separately from late blockers (late issues that still block open work), and impacted and buffer-absorbed counts use the same cascade state across Home, Blast, and Court. Affected-owner totals count only unique visible assignees. Structured Blast findings include a single Unassigned entry plus the affected ticket keys for escalation.
- Ghost uses one match count and shared evidence set across the integrated in-ticket result and standalone Ghost UI. Confluence blueprint pages ("Template - ...") and pages sharing no keyword with the ticket are not evidence. Snippets end on a word boundary with an ellipsis and full text is available on hover. Related Jira links from Teamwork Graph show an assignee or "Unassigned".
- A Teamwork Graph status that is not ready carries a reason with exact counts, and the REST cascade stays visible.
- Courtroom's Ship case is positive evidence only and Don't Ship is negative evidence only. Neutral limits are shown as caveats, and an incomplete scan is never a positive.
- Story cards show a loading state until their data arrives; UNKNOWN means a finished but incomplete or unavailable result.
