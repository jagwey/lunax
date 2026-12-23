# Agent roles

Your main agent can hand parts of a job to sub-agents. A role tells a sub-agent what kind of worker it is: a reviewer looks for what will break and does not fix it, a tester runs things and writes the missing tests, a researcher backs claims with sources.

Open **Settings → Agent roles**. Lunax comes with Researcher, Builder, Reviewer, Tester, Designer, Bug hunter and Writer.

- **Turn a role off** with its switch. The main agent is no longer offered it.
- **Edit a role** by clicking its card. You can change its name, look, instructions and the "When to use it" line, which is what the main agent reads to pick a role. **Reset to original** brings a built-in role back.
- **Give a role its own model**, for example a cheap one for research and a strong one for reviews. Off, the role runs on the main agent's model. A model named in the task itself wins over the role's model.
- **Add your own** with **New role**.

Roles belong to the environment, so every project on it shares them. A change applies to the next task given to that role, not to sub-agents that are already running.

## Put the team to work

Type `/team` at the start of a message, on the web, desktop or phone. It becomes a request to split the task by role; write the task after it. **Start a team task** on the settings page opens a new thread with the same text.

You can also just say it: "have the reviewer check this", or name one of your own roles.

A sub-agent's role shows next to its name in the conversation, in the phone's **Agents** sheet and on the neural map.

## Limits

- Roles apply to sub-agents that Lunax starts. The ones a provider starts inside itself, such as Claude Code's own Task agents, keep the provider's own setup.
- A task sent to another environment carries the role's instructions, but not its model.
- Roles are edited on the web or desktop app. The phone shows and uses them.
