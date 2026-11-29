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
The bar icon shows how many sessions are running. The list refreshes every 2 seconds.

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
- Windows: terminals opened from the panel get the window class `herdr.<name>`, so the panel can find them again with `hyprctl clients`. Terminals you open yourself are not tracked.

## Security

- Every command runs as an argument list, never through a shell string; session names are only ever passed as arguments.
- Session names must match `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`; anything else from herdr is ignored, and a name can't start with `-`, so it can't be read as a flag.
- Window addresses must look like `0x<hex>` before they reach `hyprctl dispatch`.
- All displayed text is plain text, never rich text.
- Stop needs two clicks; it kills every agent in the session. Close only closes the window.
- No network access, no files written. It runs `herdr session list`, `herdr pane list` (only while the panel is open), and `hyprctl clients` every 2 seconds.

## Development

```bash
node tests/model.test.js
omarchy plugin validate .
```

## License

MIT
