# Herdr sessions for Omarchy

A small [herdr](https://herdr.dev) session dashboard in the Omarchy bar.

![Herdr sessions panel](preview.png)

Click the bar icon to see every herdr session and control it:

| Icon | Action |
|---|---|
| `>_` | Open the session in a new terminal window (starts it if stopped) |
| 👁 | Focus the session's terminal window |
| ✕ | Close the terminal window (the session keeps running) |
| ▶ | Start the session in the background, no window |
| ■ → ✓ | Stop the session (click twice to confirm; kills its agents) |
| + | Create a new session: type a name, press Enter |

Running sessions show four small squares, one filled per open pane (`+N` past four).
Click a running session's name to expand its agents: agent name, terminal title and state
(`working` accent, `blocked` urgent, `done` green; `idle` and `unknown` are dimmed).

Click a **blocked** agent to answer it from the panel: a box opens below with what the agent is asking
(read from its screen) and its numbered options as buttons. A button sends that number key to the agent;
**Enter** confirms the highlighted option, **Esc** cancels. The box closes when the agent is no longer blocked.
Works with prompts shaped like Claude Code's and Codex's (`❯ 1. Yes`); for anything else it shows the last
screen lines plus Enter/Esc.
The bar icon shows how many sessions are running. The list refreshes every 2 seconds.

## SSH machines

herdr sessions on other computers show up under **SSH machines**, using herdr's own saved machines.
Add one once, in a terminal (herdr asks before installing or starting anything on the remote):

```bash
herdr machine add me@build-server            # or a host from ~/.ssh/config
herdr machine add pi@10.0.0.5 --remote-session agents --label pi
```

Each machine row shows online/offline, its pane squares and agents, and blocked prompts can be answered
like local ones (all through `herdr --machine <id> …`). The `>_` button opens a terminal running
`herdr --remote <target>`. Starting and stopping remote sessions isn't offered: herdr doesn't forward session
management over SSH. Machines are polled at most every 5 seconds while the panel is open, with an 8-second
timeout per machine. Authentication stays with OpenSSH; if a machine shows offline, run
`herdr machine status` or `herdr machine reconnect <id>` in a terminal.

## Requirements

- Omarchy with the Quickshell-based shell (`omarchy plugin` command available)
- herdr on `PATH`
- Hyprland (focus/close use `hyprctl`)
- One of: ghostty (default), alacritty, kitty, foot

## Install

```bash
omarchy plugin add https://github.com/RadoDslav/omarchy-herdr.git --enable
```

Pick the terminal in the widget's settings, or set it in `~/.config/omarchy/shell.json`:

```json
{ "id": "radodslav.herdr", "terminal": "alacritty" }
```

## Keybinding

Add to `~/.config/hypr/bindings.lua` (pick a free key):

```lua
o.bind("SUPER + SHIFT + H", "Herdr sessions", { panel = "radodslav.herdr" })
```

## How it works

- Sessions: `herdr session list --json`
- Panes and agents: `herdr --session <name> pane list` for running sessions, only while the panel is open (the herdr sidebar explorer is not counted)
- Blocked prompts: `herdr agent read <pane> --source visible` while that prompt box is open
- Windows: terminals opened from the panel get the window class `herdr.<name>`, so the panel can find them again with `hyprctl clients`. Terminals you open yourself are not tracked.

## Security

- Every command runs as an argument list, never through a shell string; session names are only ever passed as arguments.
- Session names must match `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`; anything else from herdr is ignored, and a name can't start with `-`, so it can't be read as a flag.
- Window addresses must look like `0x<hex>` before they reach `hyprctl dispatch`.
- SSH machine profiles are only used if the id, SSH target and session look safe: a target can't start with `-` (so it can't become an ssh option) and can't contain spaces or shell characters. Disabled profiles are skipped.
- All displayed text is plain text, never rich text.
- Stop needs two clicks; it kills every agent in the session. Close only closes the window.
- Answering a blocked agent sends only fixed keys (`1`–`9`, `enter`, `esc`) with `herdr agent send-keys`; nothing read from the screen is ever sent back. A number is sent alone, never followed by an automatic Enter, so one click can't also approve a following prompt.
- No network access, no files written. It runs `herdr session list`, `herdr pane list` (only while the panel is open), and `hyprctl clients` every 2 seconds, plus `herdr agent read` for an open prompt box.

## Development

```bash
node tests/model.test.js
omarchy plugin validate .
```

## License

MIT
