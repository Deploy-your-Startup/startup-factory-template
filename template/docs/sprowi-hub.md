# Sprowi as Hub lead

Product plan for the [Factory vision](../VISION.md). The interactions below
are proposed. The [Sprowi guide](sprowi.md) describes the commands available
today.

## One idea, two destinations

> **Owner** — I want studios to fill cancelled class spots from a waitlist.
>
> **Sprowi** — Your booking app already knows when a spot opens. We could
> offer it to the next person there. If you want to reach studios that use
> other booking tools, I’d build a separate Factory for a standalone claim
> link. Which audience do you want to test first?
>
> **Owner** — Start in the booking app. Leave the current build alone.
>
> **Sprowi** — I put “Claim a vacant spot” in the booking Factory’s inbox.
> The current build is still running. **Open order**

Sprowi should be reachable from the figure on the Factory floor, the ideas
workshop and each hall. Show the current scope beside the conversation. Carry
the selected idea through follow-ups like “Why there?”, “Make it smaller” or
“Actually, give it its own Factory.” Ask for the missing decision once. Always
let the owner leave an idea unassigned.

## First milestone — deliver the order

Start with a saved idea or use the owner's message directly as the source.
Show one editable preview with the problem, audience, smallest useful change,
how to tell if it helped and destination. Explain the fit using the startup's
`docs/product.md`, related orders and available observations. Flag overlap
and uncertainty. Offer the same actions through buttons and conversation.

| Owner's choice | What Sprowi does after confirmation | What the owner can open |
|---|---|---|
| **Send to an existing Factory** | Resolve the chosen Factory and its linked project. Save a separate order in that hall's inbox. Preserve active runs and unsent drafts. | The saved order with a link back to the idea and an option to start planning. |
| **Build a new Factory** | Set up the confirmed name, project, production line and checks. Connect an existing repository or create a new startup. Save the first order in the connected hall. | The new hall with its first order and connection status, or the exact step where setup stopped. |

**A new Factory can reuse a project.** If the owner wants a separate line for
an existing repository, create a Factory linked to that project. Leave its
other Factories intact. If several halls match, ask which one to use.

**A new startup also needs a repository.** Preview the template, repository
owner, visibility, costs and external changes. Hand approved setup to the
host's `startup bootstrap` workflow. Use `startup factory register` for a
startup created separately. Check the actual remote in `projects.yaml`, then
read back the Hub project, resolved commit and linked Factory. Reuse the hall
created by onboarding. A registry entry alone can survive a partial setup.
Show the last completed step and resume there if setup stops. Check the
project's declared actions in `startup-interface.yaml` against the chosen
line before planning. Surface missing checks instead of guessing commands.

**An order can wait.** Add a durable, owner-private inbox in the Hub. Its
entries reference the source idea and revision, chosen Factory, project and
editable brief. Keep a stable handoff ID across retries, including setup.
A double click or reconnect must reopen the same order. Check the destination
and revision again before writing. If either changed, show the difference and
ask again. Never choose a different hall silently.

**“Move it to its own Factory.”** Confirm the move and transfer the same
unstarted order. Once planning has begun, preserve the run and offer a
linked follow-up in the new hall.

**Start planning** hands the order to the existing Windmill flow. Link back
to the resulting run. Keep the existing plan review and approval before
implementation. Publishing, deployment, infrastructure changes and spending
each need explicit authority. A request to inspect the Factory grants none.

## Second milestone — bring ideas to the owner

- **“Show me ideas for this hall.”** Read the [idea collection](../ideas/README.md).
  The Hub pilot imports file, title and optional `## Ziel` (project name or
  `new-startup`). Treat that as a hint. Load the selected idea's evidence,
  objections and smallest test from the same revision. Show what is missing.
- **“Find something new.”** Offer portfolio discovery or a focused search
  with `ideas --for <project>`. Preview model use, budget, the automatic
  local commit and any configured push before requesting approval. Use the
  [existing runner](automation-workspaces.md) and its feedback history.
  Browsing ideas never runs discovery.
- **“Let's test this.”** Use the [experiment workflow](sprowi.md#testing-a-startup-idea).
  Only a `test` verdict permits `select`. Help clarify `sharpen` ideas and
  respect rejections. Agree on distribution, action, source, sample, thresholds
  and window before building the test. Link the experiment to the order.

## Third milestone — look around and follow up

On request, check the whole portfolio or just the current hall. Lead with
the most useful decision, then offer the rest. Prioritize a question blocking
work, a finished experiment awaiting a decision, then a fitting idea. Show
the source, time checked and a direct action. Say which halls were unavailable.
If nothing needs attention, say so.

With proactive hints enabled, surface one change on the Factory floor. For
example, when a new batch arrives, match it against the current products and
open orders. Explain why one idea belongs in a particular hall or deserves
its own Factory. Open the same editable preview when the owner picks it.

Give each hint a stable source and event ID. Retire it when the underlying
decision is resolved. Offer **Open**, **Remind me later** and **Dismiss**. Respect muted
halls and quiet hours. Reopening the Hub should neither repeat a dismissed
hint nor call a model. Use Windmill events and the existing discovery schedule.
Keep decisions and evidence private to the owner's instance.

> **Sprowi** — The waitlist test ended. Three of twelve invited people claimed
> a spot. We agreed on at least twenty invitations, so the result is
> inconclusive. Shall I draft a second test with more studios?

Start with recorded observations and `evaluate`. Later, collect only agreed
measurements from authorized sources. Missing observations remain unknown.
Preserve the original result when the owner chooses to continue, change or stop.

## Where to start building

1. **Hub** — Add the inbox and the two destination actions to the ideas
   workshop. Reuse Factory creation, project connections and the native order
   flow. Keep the line designer's coach focused on station configuration.
2. **CLI and Hub** — Connect resumable startup setup to the same handoff.
   Verify the installed Hub supports it. Surface a missing connection or
   incompatible version with a recovery action.
3. **Template and Hub** — Expose idea details and experiment results to
   authorized owners. Add the conversation and proactive hints on top of
   the same actions. Keep a single source for ideas and one execution flow.

For the first browser demo, send one idea to a busy hall, then create a
second Factory for the same project with a different idea. Refresh and open
both orders. Repeat a confirmation and try an unauthorized destination. Each
approved handoff should leave one order in the intended hall. Denied requests
should leave none. The running build should be unchanged.

Next, repeat with an empty portfolio. Interrupt startup setup after registration,
resume it and open the first order in the newly connected hall. Check that
there is one repository, one Factory and no build before approval.
