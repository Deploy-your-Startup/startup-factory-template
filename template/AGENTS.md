# Factory agent instructions

This hub stores registry and scripts. Application repositories live under `projects/`.
Startup Factory Hub: `projects/tooling/startup-factory-hub/` (Deploy-your-Startup/startup-factory-hub).
Read [VISION.md](VISION.md) before product, design or positioning changes.
Keep personal portfolio data out of shared templates.

Always write GitHub release titles and notes in English across Deploy Your Startup
tooling and templates. Review generated notes before publishing.
See [release guidance](CONTRIBUTING.md#tooling-releases).

See [project commands](docs/interactive-harness.md).

## Start with the task

- Only the Factory implements and verifies orders. Never finish them manually.
  On failure, use Factory Engineer and retry through the Factory.
- Reusable Factory rules, docs and scripts: propose a PR in the shared template
  recorded in `.copier-answers.yml`. See [CONTRIBUTING.md](CONTRIBUTING.md).
  Adopt releases via `startup template update`. Keep owner-specific changes local.
- Questions, reviews and planning: inspect local files; no automatic sync.
- Code changes: inspect status and the target repository's `AGENTS.md`, then
  sync only affected repositories with `scripts/sync.sh --project <name>`
  (repeatable), or `--hub` for this hub. Preserve existing changes. If sync
  fails, report it and distinguish local work from verified upstream state.
  Verify the intended base before creating a branch or worktree.
- Portfolio maintenance: use `scripts/sync.sh --all`. Add `--verbose` for
  per-repository details. No arguments also syncs all.
- New machine: `scripts/init.sh`. Sync does not apply template releases.

## References

Fix shared rules at their source.

| Task | Source |
|---|---|
| Code changes, checks, completion evidence | [Testing policy](docs/testing-policy.md) and the target repository's `AGENTS.md` |
| Agent instructions, skills, prompts | [Behavioral evaluations](docs/testing-policy.md#coding-agent-behavior). Preview only. Live runs require an explicit budget and approval. Full matrices require a separate request. |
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
