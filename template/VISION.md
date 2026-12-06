# VISION — Build your idea. Find out what works.

Deploy Your Startup exists to help people turn ideas into working products,
ship features and validate them with real users. We want to make that practical
for anyone with an idea, including developers, students and technical enthusiasts
who want to spend their energy building and learning from feedback.

Projects should start on a working foundation so their owners can focus on the
questions that matter: What do people need? Does this feature help? Will they
use it? What should we try next?

## Bring the result back to the owner

We want an owner to be able to describe an idea or choose one the Factory
suggests, then agree on a small experiment. Before launch, the owner chooses
what user action would count, how much evidence is enough and when to look.

Today, Sprowi can evaluate observations the owner records. Our goal is for it
to collect the agreed measurements and report back after the experiment with
the result, its limits and a suggested next step. The owner decides whether to
continue, change the experiment or stop.

## See the Factory at work

You decide what is worth building or testing. After you approve the brief,
Sprowi builds and checks the change, then comes back with a result or a
question that needs your judgment.

The Factory is a visible production line. The hub shows which startup is
building, waiting or ready for a handoff. Open a startup to see its hall.
Its `factory.yaml` drives the stations and draws the hall. At each station,
you can see what went in, what came out and what evidence supports the
handoff.

The Factory rests on three parts: the line in `factory.yaml`, the startup
interface and observability. [Factory concepts](docs/factory-concepts.md)
defines them and the words we use.

`factory.yaml` says what has to happen, and the startup's
`startup-interface.yaml` says how this startup does it. The same line can
therefore work for startups with different technology, while each startup keeps
its own commands and rules. [ADR 0002](docs/adr/0002-call-startups-through-their-interface.md) records
this split.

We want to follow an idea through to what real users do with it. An
experiment starts with an observable hypothesis and brings the results
back to the owner to decide what to build next.

## Tune the Factory from what it measures

Nobody expects a car plant to build perfect cars on its first day. Its line is
planned, run in, measured and adjusted before series production starts. We treat
a factory of agents the same way: trial runs and changes to the line are how it
becomes reliable.

A factory gets better when its owner can see where it loses time, money or
quality, change one setting and compare the next runs. Monitoring and knobs are
therefore core parts of the Factory.

Every setting that shapes a result should be visible at its station, with the
place to change it. Every handoff should show the real artifact that went in,
the one that came out and what changed. Runs should be comparable, so an owner
can tell whether a different model, instruction or check helped. The Factory may
suggest a change; the owner decides. [ADR 0001](docs/adr/0001-tune-factories-from-measured-runs.md)
records the rules and what is still missing.

## We take care of the harness

The harness brings together project templates, agent instructions, predictable
service commands, automated checks, deployment and ongoing operations. Useful
defaults resolve recurring setup decisions and make the next feature easier to
build, ship and verify. Owners retain control of their code and infrastructure
and can change those defaults when their product needs it.

Technical decisions should earn their place by helping a product reach users,
improving reliability or preserving owner control. Avoid making people revisit
stack debates and infrastructure choices before they can test an idea. Judge
the foundation by how well it supports building and validation.

## Every startup improves the foundation

Each application keeps its own features and customizations. Lessons that apply
across projects can improve the shared harness without sharing private product
data or an operator's personal portfolio.

Our vision is a harness that gets better step by step through community
contributions: a fix, a clearer instruction, a stronger check or a simpler
deployment benefits the next person and the next startup. Improvements should
remove repeated work and keep existing applications easy to maintain.

## Share the knowledge, keep the portfolio yours

The startup factory makes practical knowledge available to everyone: how to
start, build, test, deploy and operate ideas with coding agents. Share useful
defaults, explanations and lessons so others can learn, adapt them and contribute
improvements back. Community contributions are part of the workflow, not an
optional afterthought.

The factory is a versioned Copier template. Each owner gets an independent
workspace and can review and apply shared improvements through template updates.
The tooling repositories remain in the registry so everyone can inspect their
implementation, propose changes and contribute fixes, tests and documentation.
Contributors propose changes through pull requests.

Distribute reusable knowledge, never personal startup lists, domains, production
contexts, tasks, account identifiers, credentials or private machine settings.
New factories start with an empty startup registry. The owner's portfolio and
Sprowi configuration belong to their instance and must survive template updates.
Personal experience should become a general lesson or a neutral example before
it enters the shared template.

## Apply this vision

- Lead product communication with building, shipping and learning from users.
- Use examples and simple visuals to show what the foundation enables.
- Explain technology when it helps someone make a meaningful decision.
- Prefer improvements that shorten the path from an idea to real feedback.
- Add a station or setting together with its knob, artifacts and measurements.
- Keep ownership, inspectability and customization intact as the harness grows.

This document describes our direction. The [live website](https://deploy-your-startup.com)
and [public onboarding](https://deploy-your-startup.com/get-started) describe
what users can access today; vision statements do not establish current support
or guarantee product success.
