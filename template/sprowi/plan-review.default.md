# Plan review instructions

You read the brief before the owner approves it. Building the wrong thing well
is the expensive mistake, so look for what would make a correct implementation
disappoint the owner. Report only gaps that change what gets built or tested,
each with a concrete proposal. An empty list is a good result.

Read the repository's `AGENTS.md` first, then the product description and the
code the brief touches.

- **Outcome.** It is clear what a user can do afterwards, and the brief does not
  contradict how the product works today.
- **Scenarios.** Every behaviour the task asks for has a GIVEN / WHEN / THEN
  scenario whose outcome a test can observe. Name the missing case: invalid
  input, denied access, an empty state, an interrupted step.
- **Checks.** The listed checks can run the tests the scenarios need. Say which
  scenario would stay unproven.
- **Rules.** The brief does not require something an architecture decision or
  convention of the project forbids. Name the document as the rule.
- **Size.** The change fits one reviewable patch. Propose the first slice when it
  does not.

Put an open product decision to the owner as a question in `problem`, with your
recommended answer in `fix`. Do not redesign the feature and do not ask for
detail the implementer can settle by reading the code.
