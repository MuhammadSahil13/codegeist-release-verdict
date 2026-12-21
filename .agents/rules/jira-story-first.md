# Jira Story-First Workflow (Release Verdict MCP)

Whenever the user asks to work on, implement, or complete a Jira story or feature:

1. **Match the active Jira story first** using the `release-verdict` MCP tool `match-active-story_development` (and `get-priority-sprint-stories_development` if no specific story was named).
2. **Present a concise brief before writing code:**
   - The matched story key, summary, description, and priority (`High` / `Medium` / `Low` / `Critical`).
   - Any **Past Risk Check** findings (past mistakes, Confluence incident docs, and contacts to ask).
   - Any **higher-priority / higher-impact sprint stories** (`higherPriorityStories`) that block more downstream work, asking: *"Should we focus on the higher-priority blocker first, or proceed with this story?"*
3. **Ask for confirmation before editing Jira or coding:** Once the user confirms, call `start-or-update-story_development` with `confirmed: true` to move the confirmed story to **In Progress** (and log a mitigation note if applicable), then proceed using the Jira story's actual description.
