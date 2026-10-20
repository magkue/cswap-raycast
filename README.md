# ccswap for Raycast

Claude Code account usage and switching from Raycast: see every account's rate
limits at a glance, switch accounts with a hotkey, and keep per-directory
account mappings.

> ### Requires the `ccswap` fork — not upstream claude-swap
>
> This extension talks to **[`ccswap`](https://github.com/magkue/claude-swap)**,
> a fork of [claude-swap](https://github.com/realiti4/claude-swap). It will not
> work against an upstream `cswap` install, because it depends on four things
> the fork adds:
>
> - `list --json` carrying each account's **live sessions** and **icon**
> - **`--max-age`** on `list`/`status`, used to control refresh freshness
> - **`map --json`**, so directory mappings are read as data rather than
>   screen-scraped
> - **`ccswap login`**, which renews one account's login without touching the
>   default login
>
> The fork installs as `ccswap` and deliberately does not ship upstream's
> `cswap`/`claude-swap` entry points, so it can be installed alongside an
> existing claude-swap without shadowing it. Both share `~/.claude-swap-backup`
> — the same accounts and the same usage store.

Everything here goes through `ccswap … --json`, never the files under
`~/.claude-swap-backup`: the JSON is versioned and additive, the on-disk layout
is internal and would break on every upgrade.

## Setup

1. Install the fork:
   ```bash
   git clone https://github.com/magkue/claude-swap.git
   cd claude-swap
   git checkout ccswap
   uv tool install --editable . --with rumps
   ```
2. Install this extension into Raycast:
   ```bash
   npm install
   npm run dev      # registers it with Raycast; Ctrl-C once it is up
   ```
3. Set **ccswap Executable** in the extension preferences. Raycast does not
   inherit your shell `PATH`, so the default is the explicit
   `~/.local/bin/ccswap` rather than a bare command name. Adjust it if `uv`
   installed the tool elsewhere (`which ccswap`).

## Configuration

All user configuration lives in **Raycast's own preference storage** — open the
command in Raycast and press `⌘,`. Nothing configurable is stored in this
repository, and there is no `.env` file: a Raycast extension does not read one,
because preferences are the mechanism Raycast provides for exactly this. The
available preferences are the ccswap executable path, the terminal used for
re-login, the menu bar title mode, how many accounts appear in the title, and
the background refresh freshness.

The repository contains no secrets, tokens, or credentials of any kind. Account
credentials are handled entirely by ccswap (macOS Keychain) and never pass
through this extension.

## Commands

| Command | Mode | What it is for |
| --- | --- | --- |
| **Claude Usage** | view | All accounts, all limits, live sessions, and account management. |
| **Claude Usage Menu Bar** | menu bar | At-a-glance 5h usage for the accounts you are actually working on. |
| **Switch Claude Account** | no-view | Takes the account as an argument — see hotkeys below. |
| **Manage Claude Directory Mappings** | view | Map directories to accounts so `ccswap run` picks the right one. |

### Per-account switch hotkeys

`Switch Claude Account` takes the account as a Raycast *argument*, so one
command covers every account. To get a hotkey per account, create a Quicklink
with the argument prefilled (e.g. `work`, `private`) and bind that. The argument
accepts anything ccswap resolves: slot number, alias, or email.

There is deliberately no "switch to best quota" command: accounts here are
context-bound (work stays work), so the strategy switchers upstream offers do
not fit this workflow.

## What the menu bar shows

The title lists the accounts **in play** — those with a live Claude Code
session, plus the globally active account (what a *new* `claude` will use even
when idle) — ordered by 5h percentage descending, so the account nearest its
limit is leftmost and survives truncation. A `⚠` is appended when a limit the
title does *not* show crosses 95%.

An account that needs a login (*re-login needed*, *no stored credentials*) is
left out of the title even with a session open against it. Its number would be
its last reading from before the login died — possibly months old — and a
session still attached to a dead login is usually a forgotten terminal. It stays
in the dropdown, with a **Log in Again…** row.

The dropdown gives each account a section with one row per limit. The bar leads
each row's title so it starts at a fixed offset behind a fixed-size icon, which
is what lets fill lengths be compared down the column in a proportional font;
the icon carries both which limit it is and how severe it is.

Severity is a deliberately calm grey → yellow → orange ramp (under 60% / 60–85%
/ above 85%), not a green-red traffic light: a healthy account stays visually
quiet. A limit also goes to the top of the ramp regardless of percentage when
ccswap's pace projection says the window will not last to its reset, which is a
truer warning than any raw number.

The account's own state indicator is computed from **rate limits only** — 5h, 7d,
and per-model weekly windows. Extra usage is excluded: it is a billing ceiling
rather than something that stops Claude Code mid-sentence, and letting it drive
the indicator left accounts permanently amber over a spend figure. It is still
shown, and still coloured, on its own row.

## Logging an account in again

**Log in Again…** (in the dropdown, and `⌘L` in the usage view — `↵` on an
account that needs it) opens a terminal running `ccswap login <slot>`. Raycast
cannot drive the browser sign-in itself, so it hands that one step to the
terminal chosen in **Terminal for Re-Login** (Terminal, iTerm, or Ghostty) and
picks up the result on the next refresh. The command is typed into the
terminal's shell rather than run as its process, so the window stays open and
shows the outcome.

For any account but the active one, `ccswap login` signs in through a throwaway
profile and stores the result into that account's slot: the default login and
every running Claude Code session are left alone. The first use asks macOS to
let Raycast control the terminal app.

The usage view's detail pane shows when each stored login expires, so a re-login
can happen before the account stops working rather than after.

## Freshness

`ccswap --max-age SECONDS` expresses the freshness bar. Opening the menu (or the
usage view) asks for 60s; the background tick uses the **Background Freshness**
preference, 300s by default. `launchType` is what separates the two — Raycast
marks interval-triggered runs as `Background`.

`--max-age` is a hint, never a guarantee: a failed fetch still serves the
last-good measurement and rate-limit backoff is never bypassed. Every account
therefore shows its data age ("now", "4m ago"), so an old number can never read
as a current one.

## Fish integration

The usage view installs two fish functions that together decide which account a
command runs against:

| Command | Resolves to | Account used |
| --- | --- | --- |
| `claude` | `ccswap run --share-history -- $argv` | Follows the current directory's mapping |
| `cc` | `command claude $argv` | Whichever account is globally active |

They are installed and removed as one unit, because `cc` only needs to change
*because* `claude` is wrapped: fish resolves a bare `claude` inside a function to
the wrapper, so a `cc` that called `claude` would silently start routing through
ccswap the moment the wrapper appeared. `command` is fish's builtin for "skip
functions and run the binary", which is what keeps `cc` a genuine escape hatch.

Naming the wrapper `claude` is deliberate: it is what the VS Code extension types
into the terminal, so mappings apply there too. Two properties make shadowing it
safe:

- **No recursion.** `ccswap run` resolves the real binary with `shutil.which` and
  `execvpe`s it directly, never through a shell, and fish functions are not
  inherited by child processes.
- **No behavior change outside mapped directories.** `ccswap run` with no mapping
  for the cwd is documented as equivalent to typing `claude`.

`--share-history` keeps one unified conversation history across accounts. Without
it, each account accumulates its own `projects/` and `history.jsonl` inside its
session profile, so switching accounts would hide past conversations; with it,
the profile's history is merged back into `~/.claude` and shared. It is a ccswap
flag, so it sits *before* the `--` that hands the remaining arguments to claude.
`cc` needs no equivalent — bypassing ccswap means it reads `~/.claude` directly,
which is the unified history.

An existing hand-written `cc.fish` is copied to `cc.fish.pre-ccswap` before being
replaced, and restored verbatim when the integration is disabled. Files carry a
marker comment, so nothing this extension did not write is ever overwritten or
deleted. Already-running fish shells keep the cached functions until
`functions -e claude cc` or a new shell.

## Switching caveat

On macOS credentials live in the Keychain, which Claude Code caches for about
30 seconds — a switch is not instant, and the HUD says so. Running sessions are
not warned about; that is deliberate.

## Not implemented

macOS Focus → account mapping. It is feasible by reading
`~/Library/DoNotDisturb/DB/Assertions.json` (which needs Full Disk Access
granted to Raycast) or by wiring a Shortcuts automation to `ccswap switch`, but
neither is built.

## License

MIT — see [LICENSE](LICENSE).
