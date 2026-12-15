# Use the project harness interactively

For a project with a versioned `startup-interface.yaml`, open the startup's
Git root. Use the same station and commit as the Factory. With a Hub checkout
that includes `scripts/startup-harness`, run that script by absolute path or
use the installed command below. It runs locally without a Windmill service.

1. Run `startup-harness --station specify list`. Choose the actual station.
2. Run `startup-harness --station specify activate skills.export` for each
   required package and any requested or relevant optional package. Substitute
   the actual ID. Follow the returned instructions within the user's task and
   permissions. If activation fails, report it before continuing.
3. Load referenced text with `startup-harness --station specify read skills.export references/roles.md`.
   Inspect the declared command before calling an approved action such as
   `startup-harness --station specify run scripts.policy`. Never infer approval
   for deployment, publication, credential access or destructive work from a skill.
4. Record the commit, package tree and observed outcome. Do not copy entire
   skill catalogs into the prompt. A local check never authorizes delivery.

These IDs are examples. If no package is configured, keep working with the
project's existing instructions. Single Markdown resources remain text.
For comparable runs use the same project files and change only one factor.
