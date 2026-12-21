# Release Verdict — Feature Review Notes

> **Historical review notes — not current behavior.** Several proposals below were later implemented or superseded, including the one in-ticket Past Risk Check, advisor/MCP write tools, and compressed-window Courtroom handling. Use `REQUIREMENTS.md` Section 5 and the code for current behavior.

> **Scope:** Reviewing **Use Case #1 — Butterfly Effect (Blast Radius)** before moving to the next use case.

---

## 1. Butterfly Effect (Blast Radius) — Review Feedback

### A. Slack Absorption (`buffered` state) vs. Real Schedule Pressure
- **Current behavior** ([graph.mjs](release-verdict/src/blast-radius/graph.mjs)):
  - When `afterBlockers <= dueDate`, the downstream ticket is labeled `'buffered'` (*"N days of delay absorbed"*) and treated as not delayed.
- **Issue raised in review:**
  - If an upstream ticket is late by 2 days, the downstream ticket does **not** magically escape impact—its working window just shrank by 2 days. Calling it simply "absorbed / buffered" hides real execution risk.
- **Proposed change:**
  - Replace passive *"delay absorbed"* messaging with an explicit **compressed-window warning**:
    > *"Upstream is late by 2 days. This ticket can stay on track **only if completed in X fewer days (by [Due Date])**; otherwise it will push the schedule by 2 days."*
  - Treat downstream tickets with shrunk windows as **at-risk / impacted** rather than silently buffered.

---

### B. Clear Impacted Date & Priority-Aware What-If Simulator
- **When `afterBlockers > dueDate` (`impacted`):**
  - Keep showing the **exact projected `impactedDate`** clearly on every downstream ticket and on the release summary.
- **What-if simulation (`0–60` days) — Clean Trade-Off Summary:**
  - Keep the read-only What-if slip simulator, but present the result as a **clean, instant plain-English impact summary broken down by Jira priority**:
    > *"If **`[Story]`** slips by **+5 days** → **7 stories** in `Shopping App v2.0` get pushed by +5 days — including **2 High-Priority** stories (and 5 Low/Medium)."*
  - **Goal:** Let release managers quickly test different stories and immediately see **which story they can safely delay** (e.g., only Low-Priority tasks downstream) vs. **which story cannot slip** (High-Priority stories hit downstream).

---

### C. Surfacing Impact & Dependency-Based Priority Inside the Jira Ticket Modal
- **Current behavior** ([manifest.yml](release-verdict/manifest.yml)):
  - **No** — Butterfly Effect is currently shown **only on the Jira Project Page** (`More → Release Verdict → Blast Radius`). Inside a Jira ticket modal, only **Ghost Check** (`jira:issuePanel`) is shown (and requires clicking the hexagon Apps icon).
- **Proposed change:**
  1. **Show automatically on opening a ticket** (e.g., via `jira:issueContext` in the ticket sidebar, or a compact impact banner in the ticket view) so developers immediately see blast radius without extra clicks.
  2. **Show downstream blast count:** Display clearly **"Affects N downstream tickets"** right inside the ticket view.
  3. **Dependency-driven priority / focus allocation:**
     - Rank / highlight ticket priority based on how many downstream stories depend on it.
     - A ticket blocking multiple downstream stories gets elevated priority (**"Main / High-Impact Story — finish first to prevent N delays"**), while a standalone story with `0` downstream dependencies stays standard priority so the team allocates effort where it prevents cascading delays.

---

### D. Rovo Agent — Proactive Schedule Compression & Human-in-the-Loop Due-Date Updates
- **Concept:** Turn *"delay absorbed"* across downstream tickets into an actionable **Rovo Agent** recommendation rather than a passive label.
- **Flow:**
  1. The **Rovo Agent** reads the Butterfly Effect chain (upstream slip + all downstream tickets and their allocated slack/time buffers).
  2. It identifies stories that were allocated extra time and computes how combining absorption across those downstream tickets can keep the release on time (or ship faster).
  3. The Rovo Agent presents a concrete **Schedule Compression Recommendation** to the user:
     > *"Payment API slipped by 2 days, but combining available slack across Checkout Testing and Friday Sale Announcement keeps Version 2.0 on track (or releases faster). Here is the proposed compressed due-date plan — **shall we proceed?**"*
  4. **Human-in-the-loop approval:** Only after the user confirms, the Rovo Agent triggers a Forge Action (`UPDATE`) to compress/update the ticket due dates in Jira.

---

### E. Blast Radius UI & Plain-English Terminology Overhaul
- **Issue raised in review:** Labels like **"Upstream"** and **"Dependency step 1 / 2"** plus showing 15+ unrelated stories by default make the graph confusing on first glance.
- **Proposed terminology (intuitive Butterfly Effect language):**
  - `Upstream` → **`Delay Source`** (or **`Root Blocker`**)
  - `Dependency step 1 / 2 / 3` → **`Directly Blocked`** → **`2nd Ripple`** → **`Launch / Final Impact`**
- **Proposed UI enhancements:**
  1. **One-line plain-English headline at top:** e.g., *"1 overdue blocker (`Payment API`, 2 days late) threatens 4 downstream tickets across 2 people — pushing `Shopping App v2.0` past Friday."*
  2. **Clean 3-KPI header (remove cluttered/vague `affected / unaffected` stat dump):**
     - Replace the oversized, hard-to-read top metrics (`late blockers`, `impacted issues`, `affected owners`, `unaffected`) with **only 3 clear, high-value cards**:
       1. **Projected Ship Date:** e.g., `At Risk — Dec 20 (+2d slip)` or `On Track — Dec 18`.
       2. **Delay Source:** e.g., `1 Late Blocker (Payment API)` — clickable to focus it.
       3. **People & Work Hit:** e.g., `4 Downstream Tickets · 2 People (Meena, Mitch)` — names/teams directly visible instead of a meaningless raw count.
  3. **Remove `affected / unaffected` jargon & show ripple chain by default:**
     - Show **only the linked domino chain** on load, with a single quiet footer link (`15 standalone tickets not in this chain · Show all`) instead of loud `Hide unaffected` controls at the top.
  4. **Declutter top controls:** Keep **What-if Simulator** clean and compact (showing the priority-aware trade-off summary right beside the selector) and tuck **List View** into a secondary toggle so the headline, 3 KPIs, and domino chain sit cleanly above the fold.
  5. **Clear visual color coding:** Red for overdue/pushed dates, Amber for compressed-window / at-risk tickets, Green for cleared/Done, with clear cause → effect connectors (`└──►`) showing exactly what blocks what.

---

## 2. Ghost of Projects Past — Review Feedback

### A. Auto-Run Inside the Jira Ticket Modal (No Separate Rovo Chat Trip)
- **Current behavior:**
  - Ghost in the ticket modal is a `jira:issuePanel` (requires clicking the hexagon `⬡` Apps icon) and uses manual JS keyword extraction over only the last 40 updated Jira tickets.
  - Semantic keyword generation currently lives separately in Rovo Chat (`Release Verdict Ghost`).
- **Proposed change:**
  1. **Zero-click auto-open on ticket modal:** Trigger and display Ghost **automatically whenever a Jira ticket modal opens** (e.g., via `jira:issueContext` sidebar)—users should **not** have to switch over to Rovo Chat separately.
  2. **AI-driven semantic keyword extraction & full-history search:** Have the agent/AI extract relevant semantic keywords & synonyms from the ticket, search across **all** historical project tickets (server-side JQL) and Confluence pages, and generate the output directly inside the ticket modal.
  3. **Actionable recommendation + Go/No-Go criticality signal:**
     - Display a clear prompt: *"Have you solved this earlier? This problem happened before — ensure it is solved."*
     - Based on criticality (`HIGH` / `MEDIUM` / `LOW`), clearly indicate whether to **Go Ahead** or **Hold / Resolve First**.
  4. **User Ignore / Override option:** Allow the developer to explicitly **Ignore** (or **Mark Mitigated**) the warning if they verify it doesn't apply.

> **Technical Implementation Note (Forge Platform):** Forge UI resolvers cannot synchronously call a `rovo:agent` on modal load. To deliver automatic AI output *inside* the ticket modal with zero clicks, choose either:
> - **Option A (Runs on Atlassian / Free):** Trigger the Rovo Agent automatically via **Jira Automation** on ticket create/update and store its semantic keywords + recommendation on a Jira issue property, which `jira:issueContext` renders instantly on open.
> - **Option B (On-demand in resolver):** Upgrade server-side JQL + call an LLM directly from the resolver (`@forge/llm` with billing, or an external LLM API).

---

## 3. Ticket Courtroom — Review Feedback

### A. Integrate Rovo Agent for Actionable Release Rescue & Scope-Cut Suggestions
- **Current behavior:**
  - Courtroom builds static Ship / Don't Ship bullet lists using deterministic JS rules ([logic.mjs](release-verdict/src/courtroom/logic.mjs)), with no Rovo Agent reasoning—and currently lists `bufferedItems` under the "Ship" case.
- **Proposed change:**
  1. **Integrate Rovo Agent into Courtroom** so it produces a clear, actionable release-manager action plan:
     - **Root-cause delay diagnosis:** Explicitly highlight *what went late* and *which exact tickets caused the delay*.
     - **Story-by-story focus queue:** List remaining tickets one by one with **time needed**, **active blockers**, and **what to focus on next** in priority order.
     - **De-scoping ("Cut & Ship") recommendation:** If removing 1–2 blocked/late tickets lets the rest of the release ship on time, Rovo should proactively suggest:
       > *"If you remove [Ticket X, Ticket Y] from Version 2.0, the remaining tickets are clean and ready to release now. Shall we proceed?"*
       *(With human-in-the-loop confirmation before removing those tickets from the `fixVersion`.)*
  2. **Align with Review #1:** Remove `bufferedItems` from the "Ship" positive case (surface them as compressed-window risks instead).

### B. Zero-Friction UI Placement (No Extra Buried Button)
- **Reviewer goal:** Opening Releases should immediately show the Courtroom verdict & Rovo guidance—not require hunting through extra separate buttons/tabs.
- **Implementation note:** Forge does not provide an extension point directly inside Jira's built-in Releases list, so the cleanest native placement is making the **Courtroom brief + Rovo action plan** appear front-and-center automatically as soon as the user opens **Release Verdict** (no extra tab click required).

### C. Agent-Drafted One-Line Recommendation & Optional Confluence Release Info Sync
- **Streamline the verdict form:** Instead of forcing the release manager to manually write a full Confluence verdict from scratch, let the **Rovo Agent pre-draft the verdict** and place a crisp **one-line recommendation right below the release action**:
  > *"Recommendation: Delay `Shopping App v2.0` to Monday (or defer `Payment API` and ship 18/20 now) — **Is this acceptable?**"*
- **Keep Confluence publishing optional (1-word toggle / optional):** Do not force a heavy Confluence verdict form—keep saving to Confluence optional (e.g., a clean `"Optional: Sync to Confluence"` toggle).
- **Confluence Release Listing / Release Info:** When confirmed/synced, write that same concise release decision and status into the team's **Confluence Release Info / Release Listing** page so stakeholders have a single release log (and Ghost still picks it up for the memory loop).

---

## 4. Rovo Agent & Atlassian MCP — Review Feedback

### A. Atlassian MCP (`rovo:mcp`) — Upgrade to Active Sprint-Aware & Write-Capable Agent
- **Keep existing read tools:** `check-release-readiness` and `get-historical-risks`.
- **Proposed upgrade (IDE Coding-Agent Workflow using our own priority listing):**
  1. **Priority Focus Recommendation (`get-priority-sprint-stories`):**
     - Expose our own dependency-ranked listing (ordered by downstream blast radius + urgency + Ghost risk) so the IDE can proactively guide the developer:
       > *"The highest-priority story for you right now is `[KEY]` (blocks N downstream tickets). Which story shall we focus on today?"*
  2. **Story-First Task Matching (Before Writing Code):**
     - Whenever the developer asks the IDE to work on a task, the IDE queries MCP to find the matching active Jira story in the current sprint (along with its real requirements and Ghost warnings) and proceeds from the **story** rather than guessing from a loose prompt—asking first:
       > *"This is the relevant active story I found in your sprint: `[KEY]: [Summary]`. Can I start working on it?"*
  3. **Write Capabilities (Human-Confirmed):**
     - Upgrade MCP from strictly read-only to support confirmed write actions (e.g., moving the confirmed story to **In Progress**, logging mitigation notes, or updating ticket status/comments directly from the IDE).

### B. Standalone Rovo Chat Agent for Ghost (`Release Verdict Ghost`) — Remove / De-prioritize
- **Issue raised in review:** Making users leave a ticket, open the Rovo Agents menu, and manually ask about a ticket key adds unnecessary friction.
- **Decision:** Do **not** require a separate Rovo Chat agent for ticket-level Ghost checks—historical risk warnings should run and display **automatically when the ticket modal opens** (per Section 2). Keep Rovo/AI focused on proactive, actionable recommendations directly in the workflow (schedule compression in Section 1.D and release de-scoping in Section 3.A).

---

## 5. Judge Tools / Sandbox Seeder — Review Feedback
- **Issue raised in review:** Seeding into an existing busy project (like `MOBL`) mixes the 20 demo stories with pre-existing demo stories, forcing judges to manually switch **Fix Version** to `Shopping App v2.0` and manually toggle **Hide unaffected**.
- **Proposed change:**
  1. **Create a clean dedicated Jira Space/Project when seeding** (e.g., `Shopping App Demo`) so judges immediately see only the clean seeded scenario with zero background noise.
  2. **Zero manual filtering after seeding:** Automatically focus the app on the newly seeded space + **`Shopping App v2.0`** fix version with the **impact-chain-only view** enabled by default—so judges click **Seed** once and immediately see the clean Butterfly Effect cascade, Ghost warnings, and Courtroom brief.

---

## 6. Review Checklist Summary

- [x] **Use Case #1:** Butterfly Effect (Blast Radius) — *reviewed*
- [x] **Use Case #2:** Ghost of Projects Past — *reviewed*
- [x] **Use Case #3:** Ticket Courtroom — *reviewed*
- [x] **Use Case #4:** Rovo Agent & Atlassian MCP — *reviewed*
- [x] **Use Case #5:** Judge Tools / Sandbox Seeder — *reviewed*
