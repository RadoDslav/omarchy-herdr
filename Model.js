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

var STATES = ["idle", "working", "blocked", "done", "unknown"]

function clip(v, n) { return String(v === undefined || v === null ? "" : v).slice(0, n) }

// herdr's sidebar file explorer shows up as a pane but isn't one
function isSidebar(p) {
  var sidebarToken = Object.keys(p.tokens || {}).some(function(k) { return k.indexOf("herdr-sidebar") === 0 })
  return sidebarToken || (!p.agent && p.label === "Explorer")
}

// lines "name<TAB>pane-list-json" -> {name: {count, agents: [{agent, status, title}]}}
function parsePanes(text) {
  var out = Object.create(null)
  String(text).split("\n").forEach(function(line) {
    var i = line.indexOf("\t")
    if (i < 1 || !validName(line.slice(0, i))) return
    try {
      var panes = JSON.parse(line.slice(i + 1)).result.panes.filter(function(p) { return !isSidebar(p) })
      out[line.slice(0, i)] = {
        count: panes.length,
        agents: panes.filter(function(p) { return !!p.agent }).slice(0, 32).map(function(p) {
          return {
            pane: validPane(p.pane_id) ? p.pane_id : "",
            agent: clip(p.agent, 32),
            status: STATES.indexOf(p.agent_status) >= 0 ? p.agent_status : "unknown",
            title: clip(p.terminal_title_stripped, 120)
          }
        })
      }
    } catch (e) {}
  })
  return out
}

var PANE_RE = /^[A-Za-z0-9:_-]{1,64}$/
function validPane(id) { return typeof id === "string" && PANE_RE.test(id) }

// argv for `herdr agent <sub> <pane> ...` inside session `name`
function agentCmd(name, sub, pane, rest) {
  return herdrCmd(name).concat(["agent", sub, pane]).concat(rest || [])
}

// Approval prompt from an agent's visible screen, e.g. Claude Code / Codex:
//   Do you want to proceed?
//   ❯ 1. Yes
//     2. Yes, and don't ask again
//     3. No (esc)
// -> {question, options: [{key: "1", label: "Yes"}, ...], context}
// Uses the last block of consecutive numbered lines; question = up to 3 lines above it.
// Terminal text is untrusted: plain text only, clipped.
function parsePrompt(text) {
  var lines = String(text).split("\n").map(function(l) { return l.replace(/\s+$/, "") })
  var opt = /^[\s│|]*(?:[❯›>▶→*]\s*)?([1-9])[.)]\s+(\S.*)$/
  var end = -1, start = -1
  for (var i = lines.length - 1; i >= 0; i--) {
    var hit = opt.test(lines[i])
    if (hit && end < 0) end = i
    if (end >= 0) {
      if (hit) start = i
      else if (lines[i].trim() !== "" && !/^\s{4,}\S/.test(lines[i])) break  // allow wrapped option text
    }
  }
  var options = []
  if (start >= 0) {
    for (var j = start; j <= end; j++) {
      var mm = lines[j].match(opt)
      if (mm && !options.some(function(o) { return o.key === mm[1] }))
        options.push({ key: mm[1], label: clip(mm[2].replace(/[│|]\s*$/, "").trim(), 100) })
    }
  }
  // up to 3 non-empty lines above the options (question + command), stopping at a rule
  var above = []
  for (var k = start - 1; start >= 0 && k >= 0 && above.length < 3; k--) {
    var t = lines[k].replace(/^[\s│|]+|[\s│|]+$/g, "")
    if (/^[─━-]{3,}/.test(t)) break
    if (t !== "") above.unshift(clip(t, 120))
  }
  var question = above.join("\n")
  var context = lines.filter(function(l) { return l.trim() !== "" }).slice(-6)
    .map(function(l) { return clip(l, 120) }).join("\n")
  return { question: question, options: options.slice(0, 9), context: context }
}

function merge(sessions, wins, panes) {
  return sessions.map(function(s) {
    var has = function(o) { return !!o && Object.prototype.hasOwnProperty.call(o, s.name) }
    var p = has(panes) ? panes[s.name] : null
    return { name: s.name, running: s.running, win: has(wins) ? wins[s.name] : "",
             panes: p ? p.count : 0, agents: p ? p.agents : [] }
  })
}
