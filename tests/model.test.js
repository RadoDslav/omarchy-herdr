// Run: node tests/model.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
eval(fs.readFileSync(path.join(__dirname, "..", "Model.js"), "utf8").replace(".pragma library", ""))

assert.deepStrictEqual(herdrCmd("default"), ["herdr"])
assert.deepStrictEqual(herdrCmd("work"), ["herdr", "--session", "work"])

assert.deepStrictEqual(termCmd("ghostty", "work"), ["ghostty", "--class=herdr.work", "--gtk-single-instance=false", "-e", "herdr", "--session", "work"])
assert.deepStrictEqual(termCmd("foot", "default"), ["foot", "--app-id", "herdr.default", "herdr"])
assert.deepStrictEqual(termCmd("alacritty", "a")[0], "alacritty")
assert.deepStrictEqual(termCmd("nonsense", "a")[0], "ghostty")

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

assert.deepStrictEqual(merge(s, w, p), [{ name: "work", running: true, win: "0x5599", panes: 3, agents: p.work.agents }])
// names that could be read as flags, or that hit Object.prototype
assert.deepStrictEqual(parseSessions('{"sessions":[{"name":"-e"},{"name":"--help"},{"name":""},{"name":5}]}'), [])
assert.ok(validName("a-b_1") && !validName("-x") && !validName("a".repeat(65)))
assert.deepStrictEqual(parseWindows('[{"class":"herdr.-x","address":"0x1"}]')["-x"], undefined)
assert.deepStrictEqual(merge([{ name: "constructor", running: true }], parseWindows("[]"), parsePanes("")),
  [{ name: "constructor", running: true, win: "", panes: 0, agents: [] }])
assert.deepStrictEqual(merge([{ name: "toString", running: true }], {}, {}), [{ name: "toString", running: true, win: "", panes: 0, agents: [] }])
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
console.log("ok")
