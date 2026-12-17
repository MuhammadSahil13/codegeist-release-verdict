# Requirements Document

## Introduction

When the AI agent (Kiro) commits and pushes changes to GitHub on behalf of the user, those commits must carry the user's Git identity — their configured name and email — not any default agent identity. This ensures the project's Git history accurately reflects the human author, satisfies Codegeist submission rules that attribute work to the developer, and keeps the GitHub contribution graph meaningful.

## Glossary

- **User**: The human developer working in the Kiro session who owns the repository.
- **Agent**: The Kiro AI assistant that may stage, commit, and push changes on behalf of the User.
- **Git_Identity**: The combination of `user.name` and `user.email` stored in Git configuration, which Git records as the author and committer of each commit.
- **Author**: The Git author field of a commit, representing who wrote the change.
- **Committer**: The Git committer field of a commit, representing who created the commit object.
- **Local_Config**: The repository-level `.git/config` file containing Git settings scoped to that repository.
- **Global_Config**: The user-level `~/.gitconfig` file containing Git settings scoped to the current OS user.
- **Commit**: A Git commit object created by the Agent on behalf of the User.
- **Push**: A Git push operation that sends local commits to a remote GitHub repository.

## Requirements

### Requirement 1: Resolve User Git Identity Before Committing

**User Story:** As a User, I want the Agent to use my configured Git name and email when it commits, so that all commits in the GitHub history show my identity.

#### Acceptance Criteria

1. WHEN the Agent is about to create a Commit, THE Agent SHALL read the Git_Identity from the Local_Config of the target repository.
2. IF the Git_Identity is not present in the Local_Config, THEN THE Agent SHALL read the Git_Identity from the Global_Config.
3. IF the Git_Identity is not present in either the Local_Config or the Global_Config, THEN THE Agent SHALL stop the commit operation and report to the User that no Git name or email is configured.
4. THE Agent SHALL use the resolved `user.name` as both the Author name and the Committer name for every Commit it creates.
5. THE Agent SHALL use the resolved `user.email` as both the Author email and the Committer email for every Commit it creates.

---

### Requirement 2: Never Use an Agent-Default Identity

**User Story:** As a User, I want commits created by the Agent to never carry a generic or agent-owned identity, so that my contribution history is not polluted with non-human authors.

#### Acceptance Criteria

1. THE Agent SHALL NOT create a Commit using any identity other than the User's resolved Git_Identity.
2. IF the resolved `user.name` or `user.email` is an empty string, THEN THE Agent SHALL treat the Git_Identity as not present and apply Requirement 1, Acceptance Criterion 3.
3. WHEN the Agent sets commit author and committer environment variables (`GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`), THE Agent SHALL set all four variables to values derived exclusively from the resolved Git_Identity.

---

### Requirement 3: Identity Verification Before Push

**User Story:** As a User, I want the Agent to verify that every commit it is about to push carries my identity, so that no incorrectly attributed commit reaches GitHub.

#### Acceptance Criteria

1. WHEN the Agent is about to execute a Push, THE Agent SHALL inspect the author name and email of each local Commit that is not yet present on the remote branch.
2. IF any such Commit has an author name or email that does not match the resolved Git_Identity, THEN THE Agent SHALL abort the Push and report the mismatched commits to the User.
3. WHEN all outgoing Commits have author fields matching the resolved Git_Identity, THE Agent SHALL proceed with the Push.

---

### Requirement 4: Transparent Reporting to the User

**User Story:** As a User, I want the Agent to tell me which identity it is using before it commits or pushes, so that I can catch misconfiguration early.

#### Acceptance Criteria

1. WHEN the Agent resolves a Git_Identity and is about to create a Commit, THE Agent SHALL report the resolved `user.name` and `user.email` to the User before executing the commit command.
2. WHEN the Agent cannot resolve a Git_Identity, THE Agent SHALL provide the User with the exact Git commands needed to configure `user.name` and `user.email` at the Global_Config level.
3. WHERE the User has explicitly confirmed the identity in a prior step of the same session, THE Agent SHALL skip re-reporting for subsequent Commits in that session unless the resolved identity changes.

---

### Requirement 5: Local Config Takes Precedence Over Global Config

**User Story:** As a User, I want per-repository Git identity settings to override my global settings, so that I can use different identities for different projects without the Agent ignoring the per-repo configuration.

#### Acceptance Criteria

1. WHEN both a Local_Config and a Global_Config define a Git_Identity, THE Agent SHALL use the Local_Config values and ignore the Global_Config values for that repository.
2. THE Agent SHALL NOT merge or combine fields from Local_Config and Global_Config (e.g., using `user.name` from one and `user.email` from the other).
3. WHEN the Agent reads Git_Identity, THE Agent SHALL invoke `git config --local user.name` and `git config --local user.email` first, before falling back to the global scope.
