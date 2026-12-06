# Factory concepts

This page defines the words we use for the Factory. Use them in code, reports,
documentation and conversations. How to run and edit a line is in
[The Factory hall](factory.md).

## The three core parts

| Part | Question it answers | Where it lives | Decision |
|---|---|---|---|
| **Line** | What happens, in which order and with which settings? | `factory.yaml` | [ADR 0001](adr/0001-tune-factories-from-measured-runs.md) |
| **Startup interface** | What can a line call in this startup, and how? | `startup-interface.yaml` in the startup | [ADR 0002](adr/0002-call-startups-through-their-interface.md) |
| **Observability** | What went in, what happened and what came out? | the run folder and its report | [ADR 0001](adr/0001-tune-factories-from-measured-runs.md) |

They only work together. Without the interface, a line fits one startup. Without
observability, changing the line is guessing. Without a line in a file, there is
nothing to change on purpose.

```text
   factory.yaml  ──asks for checks.test──▶  startup-interface.yaml
        ▲                                             │
        │ turn one knob                               │ runs mise run test
        │                                             ▼
     compare runs  ◀──artifacts, steps, time, cost──  the run
```

## Words

**The line**

| Word | Meaning |
|---|---|
| line | the stations one change passes through; in the file a *workflow* such as `feature` or `bugfix` |
| playbook | a `factory.yaml` with all its workflows; a run keeps the version it started with |
| station | one step of a line. `uses` is its type, `label` its name, and `crew` says who works there: a person, a model or a machine |
| setting | a value that shapes a result, such as the model, the checks or the budget |
| knob | a setting as the report shows it at its station, with the place to change it |
| skill | knowledge a model station reads before it starts |
| trial run | a run to set up or tune a line |

**The startup interface**

| Word | Meaning |
|---|---|
| action | a command with a name: `setup.*` prepares a sandbox, `checks.*` proves a change |
| resource | a Markdown document with a name that stations read |
| call | a station asks for a name, and the interface says what it means in this startup |

**A run**

| Word | Meaning |
|---|---|
| run | one task on its way through a line |
| visit | one stay of the run at a station; after rework a station has several |
| round | one pass from build to verdict; several build stations share a round |
| artifact | a file a station made or used: brief, patch, evidence, verdict, feedback |
| input, output | the artifacts a visit received and made, each with its digest |
| handoff | an output that becomes the input of a later visit |
| final handoff | the `factory.handoff` station at the end, where the verified patch waits for you |
| steps | what happened inside a visit: setup, commands with their output and what the model did |
| evidence | proof for a patch: results of the checks and the tests behind each scenario |
| hall | the drawing of a line; a run plays in it |

## See what a station did

A station is only tunable when its report answers these questions:

| Question | Report |
|---|---|
| What did it get, and from whom? | **Input** |
| With which settings did it work? | **Ran with** |
| What did it call? | **Setup** and **Checks** with their output, **Startup interface** |
| What did the model do? | **What the model did**: files, commands, messages, and skills it never opened |
| What did it hand on, and to whom? | **Output** and the difference to the previous patch |
| What did it cost? | time, tokens and cost of the visit |

## Call your own script

A line does not name scripts directly. Put the script into the startup, give it a
name in `startup-interface.yaml` and let a station ask for that name:

```yaml
# startup-interface.yaml
actions:
  checks.size:
    argv: [sh, scripts/size-report.sh]

# factory.yaml, at a sprowi.verify station
checks: [checks.size]
```

Exit code 0 lets the change pass. Any other code sends it back, with the script's
output as feedback for the builder. Such a script judges a change. It cannot
change it or create a file for a later station.
