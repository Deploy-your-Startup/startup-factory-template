# The Factory hall

Open the Factory overview and leave it open to follow your startup workshops.
Enter Discovery or a startup's hall to see its line, visits and handoffs.

```bash
./scripts/sprowi.sh factory open
./scripts/sprowi.sh factory run discovery --open
```

Discovery collects research on the host. Sprowi uses its sandbox to produce
and verify a shortlist. The hall turns yellow at **Choose an idea**. Open the
handoff to read the proposals, sources and review. For a registered startup,
add `--for <startup>` to focus the shortlist on its product.

A Factory shortlist lives in its private run folder. Choose a proposal marked
`test` to prepare a local experiment draft, then complete its hypothesis,
distribution and measurement plan:

```bash
./scripts/sprowi.sh factory select <run-id> <idea-file> <experiment-slug>
```

The existing `discover run` workflow files its own batches in `ideas/`.
[Read about Discovery and experiment measurement](sprowi.md#testing-a-startup-idea).

## Read the hall

Each station of the `factory.yaml` line is a block on the belt; stations off
the main line, such as **Stop**, stand in front of it on floor paths. A block
carries its symbol, a mark for its crew (person, agent, both or automated) and
its short name on the floor. Colour only marks what needs attention: blocks
light up once the run has visited them, the lamp blinks green while a station
runs, the block turns yellow when it waits for you, and the lamp turns red when
it failed. The rocket on its sled shows the workpiece: an outline while the
brief is planned, a hull under construction, a finished rocket when a verified
patch is ready, lifting off at the handoff, and grey after a stop.

## Run a feature

Create a Sprowi task with a brief and acceptance scenarios. The Factory resolves
its startup checks and stops at **Approve the brief**. Review the pinned
inputs, then approve that run:

```bash
./scripts/sprowi.sh new <startup> <task-title>
./scripts/sprowi.sh factory run feature --for <startup> --task <task> --open
./scripts/sprowi.sh factory approve <run-id>
```

Sprowi builds the change and verifies it in a separate sandbox. The handoff
requires a verified patch and a passing review. Take the local patch through
your normal review and delivery process.

## Connect a startup

Commit both files at the root of the startup repository. Its `factory.yaml`
defines the feature line. Start with the hub's `feature` workflow, set the
factory name and tune the stations for the startup. Point resource IDs in
`startup-interface.yaml` at existing Markdown documents. Declare setup and check actions as argument
lists using the repo's real commands. This example uses a project with
`mise run lint` and `mise run test`:

```yaml
version: 1
resources:
  testing.review-policy:
    path: docs/testing-policy.md
actions:
  setup.tools:
    argv: [mise, install]
  checks.lint:
    argv: [mise, run, lint]
  checks.test:
    argv: [mise, run, test]
```

`testing.review-policy` informs Sprowi's review. The Factory checks for the
resource and at least one `checks.*` action. Existing startups can still use
their Sprowi project profile while migrating. With an interface present, its
actions supply the checks and hub settings still supply the engine and limits.

## Adjust the production line

`factory.yaml` sets the stations, transitions, artifact labels and round limits.
Model stations (`sprowi.discovery`, `sprowi.feature`) choose their `engine`
(`claude`, `codex`, `opencode` or `copilot`) and `model`. A workflow's `budget`
caps each engine for the whole run with `costUsd`, `tokens` or `credits`:

```yaml
  feature:
    entry: prepare
    maxRounds: 2
    budget:
      claude: { costUsd: 3 }
    stations:
      build:
        uses: sprowi.feature
        label: Build, check and review
        engine: claude
        model: claude-sonnet-5-5
```

What the YAML leaves out comes from `sprowi/config.default.json`, which also
holds the credentials' Keychain services. `--engine` and `--model` override the
YAML for one run. Each model station's details show the settings it ran with
and the YAML path that sets them.
Run `./scripts/sprowi.sh factory check` after editing it. The Factory records
the resolved graph and visits in `sprowi/runs/_factory/<run-id>/`. The current
hall refreshes as the host records each visit. For any previous run, rebuild
the same report from its recorded data:

```bash
./scripts/sprowi.sh factory report <run-id> --open
```
