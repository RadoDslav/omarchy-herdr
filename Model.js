.pragma library

// herdr session names are used as argv (never a shell string); still reject anything odd.
// Must start with a letter/digit so a name can never be read as a command-line flag.
var NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

function validName(name) { return typeof name === "string" && NAME_RE.test(name) }

function herdrCmd(name) {
  return name === "default" ? ["herdr"] : ["herdr", "--session", name]
}

// terminal argv that opens herdr session `name` in a window whose class is herdr.<name>
function termCmd(term, name) {
  var cls = "herdr." + name
  var cmd = herdrCmd(name)
  if (term === "alacritty") return ["alacritty", "--class", cls, "-e"].concat(cmd)
  if (term === "kitty") return ["kitty", "--class", cls].concat(cmd)
  if (term === "foot") return ["foot", "--app-id", cls].concat(cmd)
  return ["ghostty", "--class=" + cls, "--gtk-single-instance=false", "-e"].concat(cmd)
}

function parseSessions(text) {
  try {
    return (JSON.parse(text).sessions || [])
      .filter(function(s) { return validName(s.name) })
      .map(function(s) { return { name: s.name, running: s.running === true } })
  } catch (e) { return [] }
}

// session name -> hyprland window address, for terminals opened with class herdr.<name>
function parseWindows(text) {
  var out = Object.create(null)
  try {
    JSON.parse(text).forEach(function(c) {
      var cls = String(c["class"] || "")
      var name = cls.slice(6)
      if (cls.indexOf("herdr.") === 0 && validName(name) && /^0x[0-9a-f]+$/.test(c.address)) out[name] = c.address
    })
  } catch (e) {}
  return out
}

// lines "name<TAB>pane-list-json" -> {name: count}; herdr's sidebar explorer pane is not a real pane
function parsePanes(text) {
  var out = Object.create(null)
  String(text).split("\n").forEach(function(line) {
    var i = line.indexOf("\t")
    if (i < 1 || !validName(line.slice(0, i))) return
    try {
      out[line.slice(0, i)] = JSON.parse(line.slice(i + 1)).result.panes.filter(function(p) {
        return !Object.keys(p.tokens || {}).some(function(k) { return k.indexOf("herdr-sidebar") === 0 })
      }).length
    } catch (e) {}
  })
  return out
}

function merge(sessions, wins, panes) {
  return sessions.map(function(s) {
    var has = function(o) { return !!o && Object.prototype.hasOwnProperty.call(o, s.name) }
    return { name: s.name, running: s.running, win: has(wins) ? wins[s.name] : "", panes: has(panes) ? panes[s.name] : 0 }
  })
}
