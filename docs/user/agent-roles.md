# Agent roles

Your main agent can hand parts of a job to sub-agents. A role tells a sub-agent what kind of worker it is: a reviewer looks for what will break and does not fix it, a tester runs things and writes the missing tests, a researcher backs claims with sources.

Open **Settings → Agent roles**. Lunax comes with Researcher, Builder, Reviewer, Tester, Designer, Bug hunter and Writer.

- **Turn a role off** with its switch. The main agent is no longer offered it.
- **Edit a role** by clicking its card. You can change its name, look, instructions and the "When to use it" line, which is what the main agent reads to pick a role. **Reset to original** brings a built-in role back.
- **Give a role its own model**, for example a cheap one for research and a strong one for reviews. Off, the role runs on the main agent's model. A model named in the task itself wins over the role's model.
- **Add your own** with **New role**, or let Lunax write it (below).

Roles belong to the environment, so every project on it shares them. A change applies to the next task given to that role, not to sub-agents that are already running.

## Let Lunax make a role

Say it in any chat: "make me a security auditor role and give it to Codex". **Ask Lunax for a role** on the settings page opens a new thread with that request started for you.

Lunax first looks up how the job is done, in official documentation, in your project and on the web. Then it writes the instructions, picks the provider and model you named or the one that suits the job, and saves the role. A role with only a title and a line or two is refused, so it cannot be a name tag. It changes a role the same way: "have the reviewer run on Opus", "turn the tester off".

This needs a chat with full access or the default access mode.

## How a role works

A role is a sub-agent's whole job. On top of its own instructions every role gets the same way of working: find out how the job is done well today before starting, prefer primary sources and check that they fit the version in use, compare the real options for correctness, cost to run and cost to maintain, say what was not checked, and hand back work outside the role instead of doing it badly.

## Put the team to work

Type `/team` at the start of a message, on the web, desktop or phone. It becomes a request to split the task by role; write the task after it. **Start a team task** on the settings page opens a new thread with the same text.

You can also just say it: "have the reviewer check this", or name one of your own roles.

A sub-agent's role shows next to its name in the conversation, in the phone's **Agents** sheet and on the neural map.

## Limits

- Roles apply to sub-agents that Lunax starts. The ones a provider starts inside itself, such as Claude Code's own Task agents, keep the provider's own setup.
- A task sent to another environment carries the role's instructions, but not its model.
- Roles are edited on the web or desktop app. The phone shows and uses them.
