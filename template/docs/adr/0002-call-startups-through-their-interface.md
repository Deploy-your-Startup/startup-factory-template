# ADR 0002: Call startups through their interface

- Status: accepted, implemented for feature lines
- Date: 2026-12-06

## Context

One Factory works on startups with different stacks. Each has its own commands
to install tools, lint and test, and its own rules for a good change. If a line
contained those commands, every startup would need its own line, and an
improvement to one line would not help the others. If an agent guessed them, the
owner could not rely on the proof.

## Decision

A line names **what** it needs. The startup says **how** it does it. Two files
keep the two apart:

| File | Says | Example |
|---|---|---|
| `factory.yaml` | which stations run, in which order and with which settings | `checks: [checks.test]` |
| `startup-interface.yaml` | what the names mean in this repository | `checks.test: { argv: [mise, run, test] }` |

```text
factory.yaml                startup-interface.yaml          the startup

verify ── checks.test ────▶ checks.test: argv, report ────▶ mise run test
   ▲                                                            │
   └───────────────── exit code and JUnit report ◀──────────────┘
```

1. **Stations never contain a startup's command.** They ask for an ID, and
   `startup-interface.yaml` is the only place that resolves it.
2. **The interface has two kinds of entries.** `actions` are commands: `setup.*`
   prepares the sandbox and `checks.*` proves a change. `resources` are Markdown
   documents a station reads, such as `testing.review-policy`.
3. **A command is an argument list,** not a shell line. What runs is exactly what
   the file says.
4. **Proof comes back in a common format.** A check answers with its exit code,
   and with a JUnit report when its tests prove scenarios. The line needs to know
   nothing about the test framework.
5. **The startup owns its interface.** The file is committed in its repository and
   read at the commit the run is pinned to. The builder cannot change it or the
   playbook, so it cannot weaken its own checks.
6. **Gaps stop a run early.** A missing document, an unknown check or a check that
   no station runs is refused before the first model call.

## Consequences

- The report and `factory check --for <startup>` list what a startup offers and
  which station uses it. An entry that no station uses is marked.
- An owner adds a script by giving it a `checks.*` name. A station that runs a
  script to create something for a later station does not exist yet.
- The same line works for every startup that offers the names it asks for.
- A startup can replace its test runner without touching the line.
- A new kind of station that needs something from a startup adds an ID to the
  interface, its validation and its documentation in the same change.
- Every startup needs this small file. The application templates should ship it.
- Startups without the file can use their Sprowi project profile until they
  migrate.

## Alternatives

- **Commands in `factory.yaml`:** one file less, but every startup needs its own
  line and shared improvements stop being shared.
- **Fixed commands such as `./make.sh test` in every repository:** simple, but
  excludes existing projects and cannot say where the test report is.
- **Let the agent find the commands:** needs no file, but the builder would then
  choose how its own work is checked.
