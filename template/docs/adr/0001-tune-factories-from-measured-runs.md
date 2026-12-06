# ADR 0001: Tune factories from measured runs

- Status: accepted, partly implemented
- Date: 2026-12-06

## Context

A factory line has many settings: model, engine, instructions, checks, rounds
and budget. Changing one can make a run better, slower or more expensive. A
report of a single run shows what happened, but not whether the last change
helped. Without that, owners tune by feeling.

## Decision

Monitoring and knobs are core parts of the Factory. They form one loop: see
where the line loses time, money or quality, turn one knob, compare.

1. **Every setting that shapes a result is a knob.** It has one place in a
   versioned file. The station shows its value and path, and the run records the
   value it actually used, including overrides.
2. **Every handoff is a real artifact.** A station visit names its inputs and
   outputs. An input points to the visit that produced it and to its digest. The
   content stays with the run, and a later round shows what changed.
3. **Every visit is measured.** The run records duration, outcome, round, model
   calls, tokens and cost. Waiting for a person is counted apart from working
   time. A missing measurement is shown as unknown, never as zero.
4. **Runs are comparable.** Each run carries a fingerprint of its settings. The
   Factory compares runs by these settings: share of verified runs, share that
   passed in the first round, rounds, time, cost per verified patch and the
   stations that stop or send work back. It shows the number of runs next to
   every figure, because a few runs prove little.
5. **The owner turns the knobs.** The Factory may point at a bottleneck and
   suggest a change. It does not change its own line.
6. **Measurements stay with the owner.** They live in the private run folder and
   are not sent to a service or to the shared template.

## Status

| Area | Today | Missing |
|---|---|---|
| Knobs | engine, model, budget and rounds at model stations; the playbook is stored with the run | checks, instructions, reasoning effort and step limit; a view for the whole line; the round limit after a resume; what changed since the last run |
| Artifacts | named handoffs; prompts, patches and verdicts as files | links from an input to its source; digests in the report; feedback and check evidence as files; the difference between rounds |
| Measurements | tokens and cost per model call of a feature line; duration per check | duration per visit and round; waiting time; totals per station; usage of Discovery and interrupted calls |
| Comparison | a list of recent runs | settings fingerprint, figures across runs, comparison before and after a change |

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
