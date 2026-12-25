# Use the project harness interactively

For a project with a versioned `factory-interface.yaml`, open the startup's
Git root. Use the same station and commit as the Factory. Check
`startup factory skills --help` for support. The first call uses Git and uv
to cache the engine. No running Windmill service is required. Append
`--station implement` to select another station. The default is `specify`.

1. Run `startup factory skills list`. Choose the actual station.
2. Run `startup factory skills activate skills.export` for each
   required package and any requested or relevant optional package. Substitute
   the actual ID. Follow the returned instructions within the user's task and
   permissions. If activation fails, report it before continuing.
3. Load referenced text with `startup factory skills read skills.export references/roles.md`.
   Inspect the declared command before calling an approved action such as
   `startup factory actions run scripts.policy`. Never infer approval
   for deployment, publication, credential access or destructive work from a skill.
4. Record the commit, package tree and observed outcome. Do not copy entire
   skill catalogs into the prompt. A local check never authorizes delivery.

These IDs are examples. If no package is configured, keep working with the
project's existing instructions. Single Markdown resources remain text.
For comparable runs use the same project files and change only one factor.
