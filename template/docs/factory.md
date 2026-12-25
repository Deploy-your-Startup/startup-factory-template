# Set up a feature run

Commit the complete `factory.yaml` from the startup template in the startup
repository. It declares every station, transition and publication setting.
A startup without this file has no feature workflow. Windmill runs the
revision selected for the order. The workspace holds the project registry.
Older inherited workflows need a complete project file before another run.
Keep any restrictions on publishing when you migrate.

Use `factory-interface.yaml` for project commands and resources. The legacy
name `startup-interface.yaml` also works. Keep only one interface.

## Choose a test command

For a project with an executable test script, run this from your Factory.

```sh
python3 scripts/factory-interface.py example-app ./scripts/test --ci
```

The helper writes a new `factory-interface.yaml` in the startup checkout.
It never guesses a command, runs it or overwrites an existing file. Review
and commit the interface on the startup branch your Factory uses. Keep
credentials out of both files. Use commands you trust on the worker.

## Customize one startup

For a project that needs setup and project-specific documents, you can
write the interface directly. Every path is relative to the project root.

```yaml
version: 1
resources:
  testing.review-policy: {path: docs/testing.md}
actions:
  setup.dependencies: {argv: [./scripts/install]}
  checks.test: {argv: [./scripts/test, --ci], report: build/junit.xml}
```

Keep the rest of the generated workflow intact. For this interface, edit
the existing `workflows.feature.stations.verify` entry as follows.

```yaml
verify:
  kind: script
  setup: [setup.dependencies]
  checks: [checks.test]
  step_seconds: 1800
  on: {pass: review, failed: rework}
```

On the review station, set `inputs: [testing.review-policy]`. For a UI change,
describe the visual evidence in the project's pull request template. The
`publish` agent writes the title and description. The publisher attaches
verified comparisons when the project check supplies them.

Select all declared checks. Declare a report only if the command produces
fresh JUnit XML. The Hub checks the references before the first model call.
Open a station's **Project & YAML** tab to inspect the available actions
and settings. A new attempt reads a new snapshot. Existing attempts retain
their original settings.
