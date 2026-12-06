# ADR 0001: Tune factories from measured runs

- Status: accepted, partly implemented
- Date: 2026-12-06

## Context

A factory line has many settings: model, engine, instructions, checks, rounds
and budget. Changing one can make a run better, slower or more expensive. A
report of a single run shows what happened, but not whether the last change
helped. Without that, owners tune by feeling.

A new line is not finished when its file is valid. A car plant plans its line,
builds trial cars, adjusts one machine, measures again and only then starts
series production. A factory of agents needs the same phase: the first playbook
is a guess, and trial runs show which settings fit this startup and its tasks.

## Decision

Monitoring and knobs are core parts of the Factory. They form one loop: see
where the line loses time, money or quality, turn one knob, compare. Changing the
line is therefore normal work, not a repair. An owner sets a line up with trial
runs, relies on it once its results are steady, and returns to trial runs when the
model, the startup or the kind of task changes.

1. **Every setting that shapes a result is a knob.** It has one place in a
   versioned file. The station shows its value and path, and the run records the
   value it actually used, including overrides.
2. **Every handoff is a real artifact.** A station visit names its inputs and
   outputs. An input points to the visit that produced it and to its digest. The
   content stays with the run, and a later round shows what changed.
3. **Every step inside a station leaves a trace.** A visit keeps the setup, every
   command with its output and what the model did. Success is recorded like
   failure, because a passing station can be slow, wasteful or ignore its
   instructions.
4. **Every visit is measured.** The run records duration, outcome, round, model
   calls, tokens and cost. Waiting for a person is counted apart from working
   time. A missing measurement is shown as unknown, never as zero.
5. **Runs are comparable.** Each run carries a fingerprint of its settings. The
   Factory compares runs by these settings: share of verified runs, share that
   passed in the first round, rounds, time, cost per verified patch and the
   stations that stop or send work back. It shows the number of runs next to
   every figure, because a few runs prove little.
6. **The owner turns the knobs.** The Factory may point at a bottleneck and
   suggest a change. It does not change its own line.
7. **Measurements stay with the owner.** They live in the private run folder and
   are not sent to a service or to the shared template.

## Status

| Area | Today | Missing |
|---|---|---|
| Knobs | engine, model, reasoning effort, step limit, instructions, skills, checks, budget and rounds at their station; one view of all settings with the place that sets them; what changed since the previous run | versions of the agent CLIs in the sandbox images |
| Artifacts | every handoff is a file with a digest; inputs link to the visit that made them; difference between rounds | the rounds inside the one-station `sprowi.feature` line |
| Steps inside a station | output of the setup and of every check; commands, files and messages of the model; skills it never opened | a readable list for Copilot, for Discovery and for the one-station `sprowi.feature` line; their raw files are linked |
| Measurements | time, model calls, tokens and cost per visit, station and round; waiting time apart; unknown shown as unknown | none known |
| Comparison | a fingerprint of the settings per run; results, time and cost per verified patch and the stations that stop or send back work, for each set of settings of each line of a startup | Discovery runs |
| Trial runs | the same task can run again with other settings; nothing is delivered without the owner | a series of trial runs with one command; every run is started and approved by hand |

Update this table with the change that closes a gap.

## Consequences

- A new setting is complete when it is validated, shown as a knob and recorded.
- A new station is complete when it declares its artifacts and measurements.
- The run journal is data that later versions read. Changes to it stay readable
  or increase its version.

## Alternatives

- **Reports for single runs only:** explain one result but cannot show whether a
  change helped.
- **A hosted tracing service:** adds an account and sends prompts and code to
  another party. The journal already holds what we need.
- **Automatic tuning:** optimizes for what is easy to count and takes the
  decision away from the owner.
