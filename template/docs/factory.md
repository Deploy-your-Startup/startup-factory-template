# Set up a feature run

Use a Startup Factory Hub version that supports version 1 station contracts.
Each startup owns its `factory.yaml` and `factory-interface.yaml`, normally
created by its startup template. The Factory workspace holds `projects.yaml`
and tooling; it does not supply or inherit a shared process definition.
Updates preserve a legacy workspace `factory.yaml` for reference. Review its
publication settings and move any required restrictions to each startup before
starting new runs. Configure each startup independently. Windmill runs the Hub workflow, including
plan review, owner approval, implementation, automated checks and independent
review. The result is a Git branch.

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

Commit the matching `factory.yaml` in the same startup. Change only the
settings you need. Here the owner accepts local evidence for the result branch.
Deployment and launch approval remain separate decisions.

```yaml
version: 1
extends: hub
workflows:
  feature:
    acceptance: local
    stations:
      verify:
        setup: [setup.dependencies]
        checks: [checks.test]
        step_seconds: 1800
      review:
        inputs: [testing.review-policy]
        instructions: Read the tests before the code.
```

Select all declared checks. Declare a report only if the command produces
fresh JUnit XML. The Hub checks the references before the first model call.
Open a station's **Projekt & YAML** tab to inspect the available actions
and settings. A new attempt reads a new snapshot. Existing attempts retain
their original settings.
