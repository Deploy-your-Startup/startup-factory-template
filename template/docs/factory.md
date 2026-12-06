# The Factory hall

[Factory concepts](factory-concepts.md) defines the words used here and the three
core parts: the line, the startup interface and observability.

Open the Factory overview and leave it open to follow your startups.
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
brief is planned, a hull after the build, fins and nose as checks and reviews
pass, and grey after a stop. Several build stations share the hull in line order.
Work that is sent back drives the way back and loses the parts that are made again.

The blocks rise when you first open a run. The open hall then follows the line:
the rocket drives to each new station, which works on it. When the patch is
verified, the launch board counts down once and the rocket lifts off. **Play run**
shows it all again. With reduced motion set in your system, the hall shows each
state without movement.

Select a station visit to see its evidence: prompt, findings, checks with their
duration and output, what the model did, the tests behind each scenario, the
patch, and the tokens and cost. The top of the report shows the run's total and
the command that continues it.

**Input** and **Output** list the files a visit received and passed on. Each
input links to the visit that made it, each output to the visits that used it.
The short code is the start of the file's SHA-256, so you can see that two
stations worked with the same file. From the second patch on, a build also shows
what it changed since the previous one.

**Time and usage** shows where the run spent its time, tokens and money, by
station and by round. Waiting for you is counted apart from working. A model call
that was stopped, or an engine that reports no cost, makes the figure "at least"
or "unknown", never zero.

**Settings** lists everything that shaped the run besides the task and the code:
stations, models, limits, checks, protected paths and the texts the models read,
each with its value and the place that sets it. It names what changed since the
previous run of the same line. The short code is a fingerprint of all values, so
two runs with the same code ran with the same settings.

## Run a feature

Create a Sprowi task with a brief and acceptance scenarios. The Factory resolves
its startup checks, lets a model review the plan and stops at **Approve the
brief**. The plan review already uses model budget. Read the pinned inputs and
any open points, then approve that run:

```bash
./scripts/sprowi.sh new <startup> <task-title>
./scripts/sprowi.sh factory run feature --for <startup> --task <task> --open
./scripts/sprowi.sh factory approve <run-id>
```

After the approval the line works on its own:

1. **Build** writes the change in a sandbox.
2. **Checks** applies the patch to a clean checkout in a second sandbox without
   credentials, runs the startup's checks and looks for a passing test per scenario.
3. **Review** judges the checked patch and the tests that ran.
4. **Rework** sends a failed check, an unproven scenario or a finding back to
   Build, up to `maxRounds`. It stops early when the same problem returns twice.

The handoff accepts only the exact patch that passed the checks and the review.
Use the local `result.patch`, or push it and open a pull request, a draft by
default:

```bash
./scripts/sprowi.sh factory deliver <run-id>
```

### Prove every scenario

Each `##` heading in `acceptance-tests.md` is one scenario with GIVEN, WHEN and
THEN. Its ID comes from the heading, or from a tag you put there:

```markdown
## An empty cart cannot be ordered [scenario:empty-cart]

- GIVEN an empty cart
- WHEN the visitor opens the checkout
- THEN the order button is disabled
```

A test proves the scenario when it ran, passed and has `[scenario:empty-cart]`
in its name. The Factory reads that from the JUnit file a check writes, so name
the file in `startup-interface.yaml` as shown [below](#connect-a-startup). A
brief without scenarios needs no report.

### Continue a stopped run

Stopped by you, by the budget or after the last round: the run keeps its brief,
your approval and the latest patch. Continue at the station that stopped, with a
fresh budget and fresh rounds:

```bash
./scripts/sprowi.sh factory resume <run-id> --rounds 2
```

A changed startup revision, brief or patch needs a new run. Ctrl-C stops the
line and removes its sandboxes. After a crash, check `sbx ls` for leftovers.

## Connect a startup

A line asks for names such as `checks.test`. The startup's
`startup-interface.yaml` says what they mean there, so the same line works for
every stack. [ADR 0002](adr/0002-call-startups-through-their-interface.md)
explains the split.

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
    report: reports/junit.xml
```

`report` is the JUnit XML file the check writes while it runs. Keep it out of
Git. Pytest writes one with `--junitxml`, Vitest and Playwright with their
`junit` reporter.

`testing.review-policy` informs Sprowi's review. The Factory checks for the
resource and at least one `checks.*` action. Existing startups can still use
their Sprowi project profile while migrating. With an interface present, its
actions supply the checks and hub settings still supply the engine and limits.

## Adjust the production line

[ADR 0001](adr/0001-tune-factories-from-measured-runs.md) explains why settings,
artifacts and measurements belong together.

`factory.yaml` sets the stations, transitions, artifact labels and round limits.
These stations make up a feature line:

| `uses` | What it does | Outcomes |
|---|---|---|
| `feature.prepare` | pins the brief and resolves the checks | `ready`, `failed` |
| `sprowi.plan-review` | looks for gaps in the brief | `passed`, `findings`, `failed` |
| `factory.approval` | waits for you | `approved` |
| `sprowi.implement` | writes the patch | `patched`, `failed` |
| `sprowi.verify` | runs the checks and proves the scenarios | `passed`, `failed` |
| `sprowi.review` | judges the checked patch | `passed`, `findings`, `failed` |
| `factory.rework` | sends a problem back, counting rounds | `retry`, `exhausted` |
| `factory.handoff`, `factory.stop` | end the line | |

You can reorder, repeat or drop stations, but not the guarantees: without an
approval there is no build, and without checks and a review there is no handoff.
Split the checks over several `sprowi.verify` stations with
`checks: [checks.lint]`; together they must run every check the startup offers.
Split the build the same way: lead `patched` to another `sprowi.implement`, for
example from "Build the backend" to "Build the frontend". Each works on the patch
of the one before and is told by `label` and `instructions` which part is its own.
Together they count as one round.
The older `sprowi.feature` station still builds, checks and reviews in one step,
without scenario proof or resume.

### Choose the look

`look` changes the hall, not the work: it is optional and never counts as a
setting of the run. A workflow and each of its stations can have one:

```yaml
  feature:
    look: { countdown: 10, finale: fireworks, sign: Tea and rockets }
    stations:
      verify:
        uses: sprowi.verify
        look: { icon: shield, short: Lint, work: scan }
```

| Workflow `look` | Values | Default |
|---|---|---|
| `opening` | `rise`, `none` | `rise` |
| `countdown` | seconds from 0 to 10; 0 lifts off at once | `5` |
| `finale` | `liftoff`, `fireworks`, or `none` to stay on the pad without a countdown | `liftoff` |
| `sign` | up to 16 characters | `Startup works` |

`countdown` and `finale` need a line with a `factory.handoff`.

| Station `look` | Values | Default |
|---|---|---|
| `icon` | `draft`, `scan`, `stamp`, `build`, `flask`, `lens`, `shield`, `wrench`, `launch`, `stop`, `package` | from `uses` |
| `short` | the name on the floor, up to 14 characters | from `uses` |
| `work` | what moves while it works: `scan`, `think`, `stamp`, `build`, `test`, `inspect`, `repair`, `none` | from `uses` |

### Choose models and limits

Model stations choose their `engine` (`claude`, `codex`, `opencode` or
`copilot`) and `model`. A workflow's `budget` caps each engine for the whole run
with `costUsd`, `tokens` or `credits`:

```yaml
  feature:
    entry: prepare
    maxRounds: 3
    budget:
      claude: { costUsd: 5 }
    stations:
      implement:
        uses: sprowi.implement
        label: Build the change
        engine: claude
        model: claude-haiku-5-5
        effort: high
        maxSteps: 60
        instructions: |
          Write the failing test first.
        skills: [deploy-your-startup]
```

| Setting | Effect |
|---|---|
| `effort` | how long the model thinks: `none`, `low`, `medium`, `high`, `xhigh` or `max`; the model has to support the level, and Claude has no `none` |
| `maxSteps` | ends a call after this many steps, with Claude and OpenCode only |
| `instructions` | a text every model call of this station gets, in addition to the review instructions and the startup's `AGENTS.md` |
| `skills` | up to eight agent skills this station reads before it starts |

### Give a station skills

Name a skill by its folder. The Factory takes the first `SKILL.md` it finds:

1. in the startup at the pinned commit: `skills/`, `.agents/skills/`, `.claude/skills/`
2. in the same folders of the hub
3. among your installed skills, such as `~/.agents/skills/` and `~/.claude/skills/`

A missing skill stops the run before the first model call. The run keeps a copy
of each skill. You read it at the approval, and the station works with exactly
that text. A changed skill counts as a changed setting in the comparison. The
sandbox sees only the skills its station names, never your other installed ones.

A skill gives knowledge, not access. The `deploy-your-startup` skill tells the
build how these startups are structured, but the sandbox has no `startup` CLI,
no Vault password and no server. Deploying stays your step after the handoff.

### Add another line

`workflows` can hold lines with names of your choice, such as `bugfix` with
fewer stations. A line that starts with `feature.prepare` takes a startup task:

```bash
./scripts/sprowi.sh factory run bugfix --for <startup> --task <task> --open
```

Each line of a startup has its own hall and its own comparison.

### See and override the settings

What the YAML leaves out comes from `sprowi/config.default.json`, which also
holds the credentials' Keychain services. `--engine` and `--model` override the
YAML for one run. Each station's details show the settings it ran with
and the place that sets them.
Run `./scripts/sprowi.sh factory check` after editing it. The Factory records
the resolved graph and visits in `sprowi/runs/_factory/<run-id>/`. The current
hall refreshes as the host records each visit. For any previous run, rebuild
the same report from its recorded data:

```bash
./scripts/sprowi.sh factory report <run-id> --open
```

## Run a line in

Like a production line in a plant, a new line needs trial runs before you rely on
it. Pick a few typical tasks, run them, turn one knob and run them again. You can
run the same task as often as you like: each patch stays on your machine until
you deliver it. Every run uses model budget, so start with small tasks. Return to
this phase when you change the model or the startup takes on another kind of work.

### Find out whether a change helped

Change one setting, commit it in the startup and look at the difference before
the next run:

```bash
./scripts/sprowi.sh factory check --for <startup>
```

After some runs, open the startup's hall. **Compare settings** has one row per
set of settings, the latest first, with what changed since the row below:

- how many runs ended with a verified patch, and how many in the first round
- the rounds, the working time and the cost per verified patch
- the station that stopped most runs, and the one that sent most work back

Time and cost include the runs that failed or were interrupted, because they are
part of the price of a patch. A run that still works or waits for you does not
count yet. Every figure shows the number of runs behind it. A few runs prove
little, and an easy task makes any settings look good, so compare similar tasks.
Discovery runs record their settings but are not compared.
