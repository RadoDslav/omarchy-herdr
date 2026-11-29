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

const p = parsePanes('work\t{"result":{"panes":[{"tokens":{"herdr-sidebar-explorer":"1"}},{"pane_id":"p1"},{"pane_id":"p2"}]}}\nbad\tnot-json\n')
assert.deepStrictEqual({ ...p }, { work: 2 }, "sidebar pane not counted")

assert.deepStrictEqual(merge(s, w, p), [{ name: "work", running: true, win: "0x5599", panes: 2 }])
// names that could be read as flags, or that hit Object.prototype
assert.deepStrictEqual(parseSessions('{"sessions":[{"name":"-e"},{"name":"--help"},{"name":""},{"name":5}]}'), [])
assert.ok(validName("a-b_1") && !validName("-x") && !validName("a".repeat(65)))
assert.deepStrictEqual(parseWindows('[{"class":"herdr.-x","address":"0x1"}]')["-x"], undefined)
assert.deepStrictEqual(merge([{ name: "constructor", running: true }], parseWindows("[]"), parsePanes("")),
  [{ name: "constructor", running: true, win: "", panes: 0 }])
assert.deepStrictEqual(merge([{ name: "toString", running: true }], {}, {}), [{ name: "toString", running: true, win: "", panes: 0 }])
assert.deepStrictEqual(Object.keys(parsePanes("-x\t{}\n")), [])
console.log("ok")
