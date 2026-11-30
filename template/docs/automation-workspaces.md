# Automation workspaces

Keep recurring work independent of your development branch. Each named automation
gets its own clone of the Factory's remote default branch, outside the development
folder. Your local edits, staged files and current branch stay untouched.

```bash
scripts/automation.sh prepare discovery --seed sprowi/discovery/state
scripts/automation.sh path discovery
scripts/automation.sh run discovery -- scripts/sprowi.sh discover run
```

The path is `<factory-folder>-automation/discovery` beside the source Factory.
The clone reads committed owner configuration from the remote default branch.
Commit intentional configuration changes through your normal workflow first;
uncommitted development settings are not copied. `--source /absolute/factory`
selects the original Factory when invoked elsewhere. The helper also remembers
its source when called from a managed clone.

`prepare --seed` migrates only explicitly selected, Git-ignored private data.
Use it once before changing an existing schedule. The full discovery state includes
history, feedback and idempotency records; subsequent prepare calls leave the
runner's newer state alone. The runner becomes the authoritative home for those
records. Stop the old run before migration and point the existing schedule at the
runner; do not create a second schedule. The helper never installs a schedule.

Optional project context can be migrated as explicit ignored file snapshots, for
example `--seed projects/startups/sample/docs/product.md`. No application checkout,
credentials, local environment files or sibling projects are copied automatically.
These snapshots do not synchronize application repositories; refresh them explicitly
when their product descriptions change. Running a startup's implementation loop
requires that project's normal, separately prepared repository.

Use a different name for another job, such as `marketing-drafts`. This isolates Git
state and history; it grants no permission to contact people, publish, deploy or
spend. Continue using the job's existing sandbox and host authorization controls.
The host command after `--` is owner-trusted automation configuration, not input
from a model or research source.

Before each run the helper checks ownership, origin, branch and cleanliness, fetches
the remote and advances by fast-forward only. It never commits, stashes, resets,
force-pushes, resolves conflicts or publishes on its own. The invoked job retains
its normal private-repository and publishing checks. A lock serializes runs for
the same name; different names have separate clones. Inspect the PID in
`<runner>.lock/owner.json` before manually removing an interrupted run's stale lock.

A dirty runner, unpublished commit, changed origin, existing unmanaged directory or
unsafe migration path stops the operation with an error. Preserve and inspect that
state; do not delete or reset it to make a scheduled job pass. A partially failed
migration is likewise retained for explicit inspection rather than overwritten.

`scripts/tests/automation-workspace.test.mjs` exercises the real command, local
bare Git origins, dirty development trees, state migration, job execution and denied
paths. These offline tests do not prove GitHub access, Docker or provider availability.
