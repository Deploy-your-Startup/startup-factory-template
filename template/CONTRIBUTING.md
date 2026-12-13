# Contribute what you learn

Everyone can contribute useful defaults, fixes, tests and documentation. The
`tooling` entries in `projects.yaml` point to the public source repositories;
`./scripts/init.sh` makes their code available locally. Read the relevant
repository's AGENTS.md and contributor documentation first.

Choose the repository that owns the change. Create a branch from its current
main and run its checks. With write access, push the branch to that repository
and open a pull request. For a single-file change, you can also use the pencil
icon on GitHub and follow the prompts to propose your edit.
Never push personal application code or portfolio data into a tooling repository.

For Factory improvements, use the template source recorded as `_src_path` in
`.copier-answers.yml`. Work on that source's `template/` files, test a generated
workspace and open your PR there. After the PR is merged and included in a
release, other Factory owners can adopt your improvement with
`startup template update --version <release-tag>`.

Turn personal experience into neutral, reproducible examples. Exclude startup
names, private domains, production contexts, account IDs, credentials and task
history. Share the explanation and the reusable improvement. Add integration and
E2E coverage for affected behavior and state any remaining verification gaps.

## Tooling releases

Deploy Your Startup has an international audience. Use English for GitHub
release titles, notes, changelog entries and upgrade instructions across all
tooling repositories, including templates. Check generated text for untranslated
PR titles and summaries. Keep commands and identifiers exact. When a control
has a localized label, explain it in English and quote the label as it appears.

To translate an existing release, edit its title and notes in place. Preserve
links, credits, compatibility warnings and migration steps. Leave the tag,
target commit and release assets unchanged.
