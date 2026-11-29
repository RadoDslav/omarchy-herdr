.pragma library

// herdr session names are used as argv (never a shell string); still reject anything odd.
// Must start with a letter/digit so a name can never be read as a command-line flag.
var NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

function validName(name) { return typeof name === "string" && NAME_RE.test(name) }

// Saved SSH machines (herdr machine add) appear as rows keyed "@<profile id>"
var MACHINE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
// ssh target: host, user@host, host:port or ssh://user@host:port; never starts with "-" (would be an ssh option)
var TARGET_RE = /^[A-Za-z0-9_\[][A-Za-z0-9@._:\/\[\]%+~-]{0,199}$/

function isMachineKey(key) { return typeof key === "string" && key.charAt(0) === "@" && MACHINE_ID_RE.test(key.slice(1)) }
// a row key: local session name or "@<machine id>"
function validKey(key) { return validName(key) || isMachineKey(key) }

// herdr argv prefix that targets a row: local session or saved machine
function baseCmd(key) {
  return isMachineKey(key) ? ["herdr", "--machine", key.slice(1)] : herdrCmd(key)
}

// argv that attaches a terminal UI to a row
function attachCmd(row) {
  if (!row.remote) return herdrCmd(row.name)
  return ["herdr", "--remote", row.target].concat(row.rsession ? ["--session", row.rsession] : [])
}

// herdr machine list --json -> enabled, valid profiles only
function parseMachines(text) {
  var list
  try { list = JSON.parse(text) } catch (e) { return [] }
  if (list && !Array.isArray(list)) list = list.machines || (list.result && list.result.machines) || []
  if (!Array.isArray(list)) return []
  var out = []
  list.forEach(function(p) {
    if (!p || p.enabled === false) return
    var id = String(p.id || p.profile_id || "")
    var target = String(p.ssh_target || p.target || p.ssh || p.host || "")
    var session = String(p.remote_session || p.session || "")
    if (!MACHINE_ID_RE.test(id) || !TARGET_RE.test(target) || (session !== "" && !validName(session))) return
    out.push({ id: id, label: clip(p.label || id, 40), target: target, session: session })
  })
  return out.slice(0, 16)
}

function herdrCmd(name) {
  return name === "default" ? ["herdr"] : ["herdr", "--session", name]
}

// terminal argv that opens a row in a window whose class is herdr.<row name>
function termCmd(term, row) {
  var cls = "herdr." + row.name
  var cmd = attachCmd(row)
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
      if (cls.indexOf("herdr.") === 0 && validKey(name) && /^0x[0-9a-f]+$/.test(c.address)) out[name] = c.address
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
    if (i < 1 || !validKey(line.slice(0, i))) return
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

// argv for `herdr agent <sub> <pane> ...` in a row (local session or "@machine")
function agentCmd(key, sub, pane, rest) {
  return baseCmd(key).concat(["agent", sub, pane]).concat(rest || [])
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

// machine rows; a machine counts as running (online) once its pane list answered
function mergeMachines(machines, wins, panes, checked) {
  return machines.map(function(mc, i) {
    var key = "@" + mc.id
    var has = function(o) { return !!o && Object.prototype.hasOwnProperty.call(o, key) }
    var p = has(panes) ? panes[key] : null
    return { name: key, label: mc.label, remote: true, target: mc.target, rsession: mc.session,
             firstRemote: i === 0, running: !!p, checked: !!checked,
             win: has(wins) ? wins[key] : "", panes: p ? p.count : 0, agents: p ? p.agents : [] }
  })
}

function merge(sessions, wins, panes) {
  return sessions.map(function(s) {
    var has = function(o) { return !!o && Object.prototype.hasOwnProperty.call(o, s.name) }
    var p = has(panes) ? panes[s.name] : null
    return { name: s.name, label: s.name, remote: false, running: s.running, win: has(wins) ? wins[s.name] : "",
             panes: p ? p.count : 0, agents: p ? p.agents : [] }
  })
}
