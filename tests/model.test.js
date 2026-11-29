// Run: node tests/model.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
eval(fs.readFileSync(path.join(__dirname, "..", "Model.js"), "utf8").replace(".pragma library", ""))

assert.deepStrictEqual(herdrCmd("default"), ["herdr"])
assert.deepStrictEqual(herdrCmd("work"), ["herdr", "--session", "work"])

assert.deepStrictEqual(termCmd("ghostty", { name: "work" }), ["ghostty", "--class=herdr.work", "--gtk-single-instance=false", "-e", "herdr", "--session", "work"])
assert.deepStrictEqual(termCmd("foot", { name: "default" }), ["foot", "--app-id", "herdr.default", "herdr"])
assert.deepStrictEqual(termCmd("alacritty", { name: "a" })[0], "alacritty")
assert.deepStrictEqual(termCmd("nonsense", { name: "a" })[0], "ghostty")

const s = parseSessions('{"sessions":[{"name":"work","running":true},{"name":"a;b","running":false}]}')
assert.deepStrictEqual(s, [{ name: "work", running: true }], "odd names are dropped")
assert.deepStrictEqual(parseSessions("garbage"), [])

const w = parseWindows('[{"class":"herdr.work","address":"0x5599"},{"class":"foot","address":"0x1"},{"class":"herdr.x","address":"bad\\""}]')
assert.deepStrictEqual({ ...w }, { work: "0x5599" })

const p = parsePanes('work\t' + JSON.stringify({ result: { panes: [
  { tokens: { "herdr-sidebar-explorer": "1" } },
  { label: "Explorer" },
  { pane_id: "p1" },
  { pane_id: "p2", agent: "claude", agent_status: "working", terminal_title_stripped: "Fix bug" },
  { pane_id: "p3", agent: "codex", agent_status: "<b>evil</b>", terminal_title_stripped: "x".repeat(500) },
] } }) + '\nbad\tnot-json\n')
assert.strictEqual(p.work.count, 3, "sidebar panes not counted")
assert.deepStrictEqual(p.work.agents[0], { pane: "p2", agent: "claude", status: "working", title: "Fix bug" })
assert.strictEqual(p.work.agents[1].status, "unknown", "unknown states are normalized")
assert.strictEqual(p.work.agents[1].title.length, 120, "titles are clipped")
assert.strictEqual(p.bad, undefined)

assert.deepStrictEqual(merge(s, w, p), [{ name: "work", label: "work", remote: false, running: true, win: "0x5599", panes: 3, agents: p.work.agents }])
// names that could be read as flags, or that hit Object.prototype
assert.deepStrictEqual(parseSessions('{"sessions":[{"name":"-e"},{"name":"--help"},{"name":""},{"name":5}]}'), [])
assert.ok(validName("a-b_1") && !validName("-x") && !validName("a".repeat(65)))
assert.deepStrictEqual(parseWindows('[{"class":"herdr.-x","address":"0x1"}]')["-x"], undefined)
assert.deepStrictEqual(merge([{ name: "constructor", running: true }], parseWindows("[]"), parsePanes("")),
  [{ name: "constructor", label: "constructor", remote: false, running: true, win: "", panes: 0, agents: [] }])
assert.deepStrictEqual(merge([{ name: "toString", running: true }], {}, {}), [{ name: "toString", label: "toString", remote: false, running: true, win: "", panes: 0, agents: [] }])
assert.deepStrictEqual(Object.keys(parsePanes("-x\t{}\n")), [])
// agent commands and pane ids
assert.deepStrictEqual(agentCmd("work", "send-keys", "w1:p2", ["1"]), ["herdr", "--session", "work", "agent", "send-keys", "w1:p2", "1"])
assert.ok(validPane("w1:p2") && !validPane("-x;rm") && !validPane(""))

// approval prompts
const claude = [
  "────────────────",
  " Bash command",
  "   rm -rf build && npm run build",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and don't ask again for npm run build commands in",
  "      /home/u/proj",
  "   3. No, and tell Claude what to do differently (esc)",
  "",
  " Enter to confirm · Esc to cancel",
].join("\n")
const cp = parsePrompt(claude)
assert.deepStrictEqual(cp.options.map(o => o.key), ["1", "2", "3"])
assert.strictEqual(cp.options[0].label, "Yes")
assert.ok(cp.question.endsWith("Do you want to proceed?"))
assert.ok(!cp.question.includes("─"), "stops at the rule")

const codex = "  Would you like to run the following command?\n  $ cargo test\n\n› 1. Yes, proceed (y)\n  2. Yes, and don't ask again (a)\n  3. No (esc)\n"
assert.deepStrictEqual(parsePrompt(codex).options.map(o => o.label), ["Yes, proceed (y)", "Yes, and don't ask again (a)", "No (esc)"])

const none = parsePrompt("just output\nno choices here")
assert.deepStrictEqual(none.options, [])
assert.ok(none.context.includes("no choices"))
assert.strictEqual(parsePrompt("❯ 1. " + "x".repeat(500)).options[0].label.length, 100, "labels clipped")
// SSH machines
const ms = parseMachines(JSON.stringify([
  { id: "m1", label: "Build box", ssh_target: "me@build", remote_session: "agents", enabled: true },
  { id: "m2", label: "pi", ssh_target: "ssh://pi@10.0.0.5:2222" },
  { id: "m3", label: "off", ssh_target: "x", enabled: false },
  { id: "m4", label: "evil", ssh_target: "-oProxyCommand=touch /tmp/pwn" },
  { id: "-m5", label: "evil id", ssh_target: "ok" },
  { id: "m6", label: "evil session", ssh_target: "ok", remote_session: "--help" },
  { id: "m7", label: "spaces", ssh_target: "host; rm -rf ~" },
]))
assert.deepStrictEqual(ms.map(m => m.id), ["m1", "m2"], "disabled and unsafe profiles dropped")
assert.deepStrictEqual(parseMachines('{"machines":[{"id":"a","ssh_target":"h"}]}').map(m => m.id), ["a"])
assert.deepStrictEqual(parseMachines("garbage"), [])
assert.deepStrictEqual(parseMachines("[]"), [])

assert.ok(isMachineKey("@m1") && !isMachineKey("m1") && !isMachineKey("@-x"))
assert.deepStrictEqual(baseCmd("@m1"), ["herdr", "--machine", "m1"])
assert.deepStrictEqual(agentCmd("@m1", "send-keys", "w1:p1", ["esc"]), ["herdr", "--machine", "m1", "agent", "send-keys", "w1:p1", "esc"])

const mrows = mergeMachines(ms, parseWindows('[{"class":"herdr.@m1","address":"0xbeef"}]'),
  parsePanes('@m1\t{"result":{"panes":[{"pane_id":"w1:p1","agent":"claude","agent_status":"blocked"}]}}\n@m2\t\n'), true)
assert.deepStrictEqual(mrows.map(r => [r.name, r.running, r.win, r.panes, r.firstRemote]),
  [["@m1", true, "0xbeef", 1, true], ["@m2", false, "", 0, false]], "online = pane list answered")
assert.deepStrictEqual(attachCmd(mrows[0]), ["herdr", "--remote", "me@build", "--session", "agents"])
assert.deepStrictEqual(attachCmd(mrows[1]), ["herdr", "--remote", "ssh://pi@10.0.0.5:2222"])
assert.deepStrictEqual(termCmd("ghostty", mrows[0]).slice(0, 2), ["ghostty", "--class=herdr.@m1"])
console.log("ok")
