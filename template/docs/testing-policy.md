# Testing policy and completion evidence

Integration tests are the default. Every behavior change needs a test of the
real application or tool; changed user flows also need E2E coverage. Use explicit
GIVEN / WHEN / THEN, independent fixtures and observable outcomes. Exercise real
persistence, scripts and public interfaces. Do not mock our own code; use local
stand-ins only for external boundaries that cannot run locally.
GIVEN / WHEN / THEN tests are the specification: do not write separate spec
documents. Specs that are not executed drift from the code; tests are checked
on every change. Record why a behaviour was chosen in an ADR or the change
description.

Unit tests are reserved for complex algorithms with meaningful edge cases or
invariants. Explain why isolated coverage is useful. They supplement integration
and E2E tests and never replace the required application scenarios. Routine
helpers, views, models and service workflows stay covered through integration
tests. Do not add unit tests merely to increase a coverage percentage.

## E2E coverage

Maintain a list of critical user flows and the integration/E2E scenarios that
cover them. For each affected flow cover success, invalid input and denied access
where applicable. A bug fix starts with a scenario reproducing the failure.
Browser checks should use the real running application and semantic locators;
tool E2E checks exercise the real command and its observable result.

A page-loading smoke test covers that specific scenario. It does not establish
that registration, writes, authorization, uploads or external integrations work.
Record uncovered flows in project documentation or issues and extend coverage as
those flows are changed. Keep optional provider checks explicit and record the
credentials or environment they require without storing secrets.


### Local and CI tests

`mise run test` installs the committed CLI dependency and lockfile into a local
virtual environment. The runner supplies that Python and CLI to integration
tests; a globally installed Startup CLI is not required or used. Normal user
commands keep using the globally installed CLI. Deployments use their own
`deployment/pyproject.toml` and `uv.lock`; there is no CLI tool pin in mise.

Run lint and all tests locally before completing code changes. Record failures
and skips. Read `run_e2e` in the project workflow: `false` skips CI browser tests;
`true` enables them.
Dependabot PRs always run E2E in CI. See [the shared testing decision](https://github.com/Deploy-your-Startup/deploy/blob/main/docs/adr/0005-local-or-ci-e2e.md).

## Coding-agent behavior

Start with the free preview. Before any live agent or judge call, show the
owner the scope, session count and token estimate. Obtain explicit approval
for that run and its token budget. Use the shared budgeted runner. Stop on
budget exhaustion, provider errors or missing usage. Never retry, wait for
a quota reset or increase a budget automatically. A full comparison matrix
requires a separate explicit request. Normal checks and releases stay offline
for these evaluations. Report skipped live checks.

Whenever a change introduces or modifies expected coding-agent behavior through
skills, AGENTS.md, prompts, templates or agent workflows, add or update a
behavioral evaluation in the shared
[Promptfoo suite](https://github.com/Deploy-your-Startup/cli/blob/main/evals/README.md), which has runnable examples.
Test realistic owner requests, with deterministic checks for verifiable outcomes
and an LLM judge for meaning. Include positive and negative scenarios and verify
that the evaluation detects the targeted failure. Report results and skipped
evaluations as completion evidence. The
[full rule](https://github.com/Deploy-your-Startup/cli/blob/main/docs/testing-policy.md#coding-agent-behavior) and
[ADR 0003](https://github.com/Deploy-your-Startup/cli/blob/main/docs/adr/0003-behavioral-agent-evaluations.md) live in the CLI
repository.

## CI and release evidence

A green pipeline means the enabled checks passed. It does not prove complete
coverage of every feature. Report executed, failed and skipped checks separately;
a skipped provider scenario is unverified, not a pass. State remaining gaps when
reporting completion. Local checks alone do not prove a production deployment.

Run all tests locally before completing code changes.
Every enabled shard must succeed before publishing or deployment. Use isolated
data for each shard, retain reports and failure logs, and clean up disposable
resources. Improve speed through caching and independent parallel checks rather
than removing required scenarios or hiding failures. Use the project's existing
make.sh and mise commands; shared workflows consume the same service contracts.

For concrete workflow triggers, skips and direct deployment exceptions, read the
[E2E execution guide](https://github.com/Deploy-your-Startup/deploy/blob/main/docs/e2e-execution.md).
