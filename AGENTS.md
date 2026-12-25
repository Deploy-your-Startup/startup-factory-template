# Factory template development

This repository is the sole source of the reusable Factory template. Edit shared
workspace files in `template/`; `copier.yml` defines rendering and preservation.
Owner portfolios consume tagged releases through Copier. Never copy an owner's
registry, configuration, tasks, secrets or Git history into this repository.
Read [VISION.md](template/VISION.md) and the generated
[agent instructions](template/AGENTS.md) before changes.

Follow [Testing policy and completion evidence](template/docs/testing-policy.md);
user flows are tested end to end with the real CLI and real Git repositories.

Changes to expected agent behavior through skills, AGENTS.md, prompts or agent
workflows need a [behavioral evaluation](template/docs/testing-policy.md#coding-agent-behavior)
([ADR 0003](https://github.com/Deploy-your-Startup/cli/blob/main/docs/adr/0003-behavioral-agent-evaluations.md),
[examples](https://github.com/Deploy-your-Startup/cli/blob/main/evals/README.md)).

Preview evaluations only. Live runs require explicit owner approval of scope and
token budget. Never run a full matrix without a separate explicit request.

Run `mise run test`. The harness reuses `template/pyproject.toml` and
`template/uv.lock` as the sole test dependency definition. uv installs the CLI and its locked
dependencies into a local virtual environment. The test runner selects that
Python and CLI for every child suite; no global CLI installation is needed.
The suite validates privacy, renders a workspace, adopts an existing workspace,
previews and applies updates, preserves owner configuration and customizations,
and runs the generated workspace's integration tests.

These offline tests do not establish real GitHub OAuth, macOS Keychain, cloud
provisioning, paid engines or Docker Sandbox execution. Report uncovered flows
and failed/skipped checks. Keep the separate CLI's required macOS onboarding E2E
gate enabled. Before release, review documentation, license, CLI compatibility,
public refs and template contents together. Use immutable release tags.

Write GitHub release titles and notes in English for all Deploy Your Startup
tooling, including templates, regardless of the conversation language. Review
generated notes before publishing. See [release guidance](template/CONTRIBUTING.md#tooling-releases).

## User-facing writing

Write Factory READMEs, setup instructions and command output for people using
the Factory, not for its maintainers. Keep them short: explain the benefit,
what happens automatically and the next action the user needs to take.
Keep contribution workflows and implementation details in contributor docs;
include them in user instructions only when needed to complete a task.
Describe available behavior accurately; do not present planned skills or
integrations as released features.
