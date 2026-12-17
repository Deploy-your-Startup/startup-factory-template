# Factory agent instructions

This hub holds the registry and scripts;
application code lives in separate repositories under `projects/`.
For work on the Startup Factory Hub application, use
`projects/tooling/startup-factory-hub/` (Deploy-your-Startup/startup-factory-hub).
Read [VISION.md](VISION.md) before product, design or positioning changes.
Keep personal portfolio data out of shared templates.

Write GitHub release titles and notes in English for all Deploy Your Startup
tooling, including templates, regardless of the conversation language. Review
generated notes before publishing. See [release guidance](CONTRIBUTING.md#tooling-releases).

## Start with the task

- Reusable Factory rules, docs and scripts: propose a PR in the shared template
  recorded in `.copier-answers.yml`. See [CONTRIBUTING.md](CONTRIBUTING.md).
  After merge and release, other Factory owners can adopt the improvement with
  `startup template update`. Keep owner-specific changes in this instance.
- Questions, reviews and planning: inspect local files; no automatic sync.
- Code changes: inspect status and the target repository's `AGENTS.md`, then
  sync only affected repositories with `scripts/sync.sh --project <name>`
  (repeatable), or `--hub` for this hub. Preserve existing changes. If sync
  fails, report it and distinguish local work from verified upstream state.
  Verify the intended base before creating a branch or worktree.
- Portfolio maintenance: use `scripts/sync.sh --all`. Add `--verbose` for
  per-repository details. No arguments retains full sync for compatibility.
- New machine: `scripts/init.sh`. Sync does not apply template releases.

## Read details when needed

Read only the sources relevant to the task, before taking the corresponding
operation. Fix shared rules at their source instead of duplicating them here.

| Task | Source |
|---|---|
| Code changes, checks, completion evidence | [Testing policy](docs/testing-policy.md) and the target repository's `AGENTS.md` |
| Skills, AGENTS.md, prompts and agent workflows | [Behavioral evaluation rule](docs/testing-policy.md#coding-agent-behavior), [ADR 0003](https://github.com/Deploy-your-Startup/cli/blob/main/docs/adr/0003-behavioral-agent-evaluations.md), [examples](https://github.com/Deploy-your-Startup/cli/blob/main/evals/README.md) |
| Registry, setup, Git policy, template and shared deployment updates, portfolio operations | [Operations](docs/operations.md) |
| Deployment, new workloads, CPU and memory limits, secrets, clusters, backups, upgrades and legal onboarding | `deploy-your-startup` skill; read before operating infrastructure or writing manifests |

`projects.yaml` is the registry source of truth. Verify Actions, DNS, HTTPS and
cluster access before setting deployment fields. Run `mise run registry:check`
after registry changes. Use `mise -C <project> run <task>` for project runtimes.

Before completing code changes, run lint and all local tests, including browser
E2E where available; record failures and skips. Run `mise run test` for this hub.

Ask before destructive operations, secret rotation, force-pushes, restores, and
VM or cluster changes. Never log or commit secrets, infer private addresses, or
claim public launch readiness with legal or security gaps. Local checks do not
prove production deployment.
