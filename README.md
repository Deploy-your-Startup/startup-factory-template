# Startup Factory template

Share the knowledge of building and operating startups, and contribute to the
shared tooling while keeping your own portfolio in your own accounts. See the
[vision](template/VISION.md) and [contribution guide](template/CONTRIBUTING.md).

This repository contains a Copier template with an empty startup registry and
public tooling repositories. It contains no operator portfolio or account setup.

## Create a factory

Requires macOS, Git and Startup CLI v0.1.52 or newer. The public onboarding
installs the CLI, connects GitHub and creates your own Factory before the first
startup. Install only the CLI without starting a project, then create a Factory:

```bash
curl -fsSL https://deploy-your-startup.com/install.sh | bash
gh auth login -h github.com -p https -s repo,workflow,read:packages,write:packages
gh auth setup-git
startup doctor
startup factory init --project-dir my-factory --setup
cd my-factory
startup bootstrap
```

The CLI selects its pinned, supported Factory template release by default.
Use `startup factory init --help` to see the default for your installed CLI;
pass `--version <release-tag>` only to deliberately select another release.
`--setup` installs missing workspace tools through Homebrew when available,
installs the declared mise runtimes and clones the public tooling.
Without Homebrew, follow the printed prerequisites
and rerun the same command. Existing Factory files survive retries. Initializing
the workspace creates no cloud resources. Bootstrap shows provider costs and
asks before creating the application and infrastructure.

The Factory becomes its own Git repository with a first commit, and onboarding
offers a private GitHub backup (Startup CLI v0.1.37 or newer). For an earlier
Factory without Git or GitHub, run `startup factory init --github --project-dir
<folder>`. Template updates need this committed history. Startups created in
`projects/startups` are registered automatically once their Git remote exists,
including when bootstrap needs to resume. Deployment status remains unset until
live verification. Use [Factory Hub](https://github.com/Deploy-your-Startup/startup-factory-hub) for discovery and delivery.

## Agent skills

`scripts/init.sh` installs the deployment skill from the Startup CLI. Manage ideas and feature requests in Factory Hub.

Additional integrations from the [skills repository](https://github.com/Deploy-your-Startup/skills)
are optional and are not installed automatically.

## Update an existing factory

From the factory's clean, committed Git root:

```bash
startup template update --version <release-tag> --dry-run
startup template update --version <release-tag>
```

Review changes, resolve conflicts, run `mise run test` and commit the new answers.
The registry and Factory settings are owner-managed and preserved. Their new
defaults must be reviewed manually. Applications and deployment roles have
separate update paths described in the generated README.

For an existing workspace without Copier metadata, adopt an explicit baseline
with `startup template adopt --template <template-source> --version <baseline>`.
Adoption only records the baseline; it does not apply prior template changes.
Review differences deliberately before claiming the workspace matches a release.

## Contribute and release

Edit the files under `template/`. Render the candidate into a disposable Git
repository and test creation plus updates from the previous release, including
preservation of owner configuration and custom files. Never add personal startup
lists, account identifiers, secrets or production context to this source.

Use an immutable Git release tag for distribution. Before publishing, verify
README commands against the released CLI and its pinned Factory default in a
complete quickstart, verify public release refs and download URLs, review the
license and run the lifecycle checks. No release is implied by a local render.

## Upgrading an existing workspace

Before updating, stop old discovery jobs and back up your workspace including
ignored files. Use the [Factory Hub migration guide](https://github.com/Deploy-your-Startup/startup-factory-hub/blob/main/docs/sprowi.md)
to import settings, tasks, experiments and local history. Review the import before
running `startup template update`. The update removes the previous agent runtime.
Keep the private backup outside version control.
