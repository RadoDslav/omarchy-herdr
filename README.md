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
- Panes: `herdr --session <name> pane list` for running sessions (the herdr sidebar explorer is not counted)
- Windows: terminals opened from the panel get the window class `herdr.<name>`, so the panel can find them again with `hyprctl clients`. Terminals you open yourself are not tracked.
- Session names are passed as arguments, never through a shell, and anything outside `[A-Za-z0-9_-]` is ignored.

## Development

```bash
node tests/model.test.js
omarchy plugin validate .
```

## License

MIT
