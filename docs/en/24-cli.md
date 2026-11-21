# The Lunax CLI: asking Lunax from a terminal

*[Tiếng Việt](../24-cli-terminal.md) · **English***

Install a small package on your computer then type `rei "how is revenue this week"` right in the terminal, with no browser. The answer still comes from your own Lunax: the same brain, the same memory, the same attached MCPs, the same conversation history.

> **Read this line first:** the Lunax CLI **does not contain Lunax inside it**. It is the mouthpiece; at the other end there must be a Lunax server running, either on this machine or on a VPS. With no server the CLI can do nothing, and it says so plainly rather than reporting a vague network error.

## What this feature is

- **A third channel**, alongside the web dashboard and Telegram. The same Lunax, only a different place to stand.
- Ask one question and exit (`rei "..."`), or open a continuous session (`rei chat`).
- Connect to several Lunax instances: one profile for the home machine, one for the VPS, switched with `--profile`.
- Queue Kanban work, browse the brain, view loops, check server status, all from the terminal.
- **Composable in scripts**: the answer goes to stdout, everything else to stderr. So `rei "summarise this week" > report.md` produces exactly the content with no status lines mixed in.
- Lunax knows it is speaking through a terminal so it answers differently: no markdown tables, no embedded images, and file paths printed absolute so you can copy and run them.

## Installation

Python 3.9 or newer is required. The package pulls in exactly **one** library (`httpx`), so it installs fine on a machine that has never had Lunax.

```bash
pip install rei-cli
```

Installing from source (when you have cloned the Lunax repo):

```bash
pip install ./cli
```

That gives you the `rei` command. Check it with `rei --help`.

## Step 1: create a token in the dashboard

The Lunax server accepts no outside commands without a token. **No token exists by default**, so until you create one by hand this door is closed.

1. Open the Lunax dashboard, go to **Integrations** (the **Work** group in the left rail) and pick the **API token (for the CLI)** tab. It shares the page with webhooks, because both are doors for another program to call Lunax.
2. Give it a memorable name, "my laptop" for example, so a later revocation is unambiguous.
3. Choose the scope:
   - **Chat only** - reaches `/chat`, `/version`, `/health`, `/sessions`. Enough for asking questions and viewing history. Choose it if all you plan to do is ask.
   - **Full power** - like being signed in through a browser. Required for `rei task add`, `rei brain`, `rei loops`.
4. Click **Create token**. The string appears **exactly once**: the server hashes it when storing, and there is no way to see it again. Copy it right away.

Lose the token and you cannot look it up, only create a new one and revoke the old one. That is deliberate.

## Step 2: connect the CLI to your Lunax

```bash
rei login https://your-rei.com
```

It asks for the token, which you paste. Or give it directly:

```bash
rei login https://your-rei.com --token jvs_xxxxx
```

The CLI **actually tests the connection** before saving, so a wrong address or a wrong token surfaces here rather than at your first question.

The configuration is saved at `~/.rei/config.json` with `600` permissions (only the machine's owner can read it). That file holds the token, so keep it out of repos and public backups.

### Several Lunax instances at once

```bash
rei login http://localhost:7777 --name home
rei login https://rei.company.com --name company --brain brain-company
rei --profile company "how is the company side this week"
rei profiles          # list saved profiles, the * marks the default
```

### Setting it through environment variables (for CI, Docker, servers)

These variables override the configuration file, useful when you do not want the token on disk:

| Variable | Meaning |
|---|---|
| `REI_URL` | the Lunax server address |
| `REI_TOKEN` | the API token |
| `REI_BRAIN` | the default brain |
| `REI_PROFILE` | the default profile name |

## Everyday use

### Asking one question

```bash
rei "how is revenue this week"
rei "summarise last week's notes"
```

No subcommand is needed, typing the question runs it. Sitting at the terminal you see progress lines alongside (which MCP Lunax is calling, which file it is reading), then the answer.

### A continuous session

```bash
rei chat
```

Type, Enter, read the answer, type again. The whole session shares one conversation id so Lunax keeps the thread: asking "and last month?" is understood as being about what you just discussed. `Ctrl+D` or `/thoat` exits.

To resume the same thread on a later run, set the session id yourself:

```bash
rei chat --session sales-august
```

### Composing in scripts

This is the CLI's most valuable reason to exist. The answer goes to stdout and progress to stderr, so redirecting gives a clean file:

```bash
rei "write a summary of this week's sales" > weekly-report.md
rei -q "how are things today" | mail -s "Rei" boss@company.com
```

The `-q` flag also turns off the progress lines. On failure the CLI exits non-zero and **prints nothing to stdout**, so `&&` behaves correctly in a script.

### Checking the status

```bash
rei status
```

It reports the Lunax version, whether a newer one exists, which brain engine is running, where the token saving level is set, and how much was saved over the last 24 hours.

### Queueing work, browsing the brain, viewing loops

These commands need a **full power** token.

```bash
rei task add "draft a post about the new product"     # queue one Kanban job
rei task add "run the monthly report" --mode auto     # suggest (default) | auto | full
rei tasks                                              # see the jobs and which column they are in

rei brain ls                                           # list the brain root
rei brain ls "05 - Data Cache"
rei brain cat "Memory/MEMORY.md"

rei loops                                              # which loops are on, at what level
```

Queued work runs in the background on the server. The result returns to wherever you queued it from, and progress is on the **Work** page of the dashboard or from `rei tasks` again.

### Starting Lunax on this very machine

If the machine has Lunax installed (the repo cloned):

```bash
rei up
```

It finds the install (through the `REI_HOME` variable, the current folder, or `~/rei-os`), starts it, then saves a `local` profile so `rei "..."` works next time. If Lunax is already running, it recognises that and does not start a second one.

When it cannot find an install it says so plainly: **`rei up` does not contain the server inside it**, and there are only three ways forward (set `REI_HOME`, run from inside the Lunax folder, or `rei login` to a Lunax somewhere else).

## Managing tokens

Go to **Integrations > API tokens** in the dashboard (Work group). The list shows the name, the first 12 characters, the scope, and the **last used** time; a token you do not recognise being used regularly is the sign to revoke it right away.

Clicking **Revoke** kills the token instantly, any machine using it loses its connection at once, and it cannot be undone.

A few things worth knowing about how Lunax keeps tokens:

- **Only a hash is on disk** (SHA-256). Whoever can read the server's config file still cannot obtain the token.
- **A token cannot create a token.** Creating a new one requires a signed-in browser. If a token leaks, whoever holds it cannot mint another, so revoking ends it.
- **But a token can revoke itself.** Losing a laptop with no way to open a browser still lets you take the credential down.
- **More than 10 wrong tokens in 5 minutes blocks that IP for 15 minutes**, and each failure is written into `auth_audit.jsonl` (only the first 12 characters, because log files are often attached to bug reports). A token-guessing run becomes visible instead of running silently for months.

## When something goes wrong

**"Not connected to any Lunax"** - run `rei login <address>` first.

**A 401 or "invalid token"** - the token is wrong or was revoked. Create a new one at Integrations > API tokens then `rei login` again.

**A 403 on `rei task add` or `rei brain ls`** - your token is the **chat only** kind. Create a **full power** token for these commands.

**Temporarily blocked** - too many wrong tokens in a row. Wait 15 minutes, or restart the Lunax server.

**Cannot connect** - check that the Lunax server is still running (`rei status`, or open the dashboard in a browser). If Lunax is on a VPS, check the port and the domain.

**Vietnamese text renders wrong on Windows** - run `chcp 65001` in the terminal first, or use Windows Terminal instead of the old cmd.exe.

See also [17 - Troubleshooting and FAQ](17-troubleshooting.md).

## Why the CLI cannot run on its own

A fair question: why not build a standalone agent in the terminal with no server at all?

Because almost everything that makes Lunax what it is demands a **long-lived** process: loops on a cycle, reminders waiting for their time, the MCP Hub holding connections to the POS and the ads platform, the capability store holding the registry, the token-saving runtime learning turn by turn. A CLI that exits when you finish typing is no home for those.

Building a second implementation means copying all of it then letting the two drift apart, and whichever has fewer users keeps its bugs quietly. So the CLI goes through **the very same core** the dashboard and Telegram use. In exchange: a new feature added to Lunax appears in the CLI immediately, with nothing to fix in two places.

Design details in the [CLI spec](../dev/2026-08-cli-spec.md).

## Related

- [02 - Chat and voice](02-chat-and-voice.md) - the web channel.
- [11 - The Telegram channel](11-telegram.md) - the phone channel.
- [14 - Security and accounts](14-security-and-accounts.md) - passwords, sign-in, secret-key encryption.
- [21 - Work (Kanban)](21-kanban-work.md) - where the work `rei task add` queues actually runs.
