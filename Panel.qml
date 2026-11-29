import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

Panel {
  id: root
  moduleName: "radodslav.herdr"
  ipcTarget: "radodslav.herdr"

  property var sessions: []   // [{name, running, win}]
  property var rawSessions: []
  property var wins: ({})
  property var panes: ({})    // session name -> {count, agents}
  property var machines: []   // saved SSH machines (herdr machine add)
  property var mpanes: ({})   // "@<machine id>" -> {count, agents}; present = online
  property bool mchecked: false
  property string armed: ""   // session whose Stop awaits confirm
  property string selected: "" // session whose agent list is expanded
  // blocked agent whose prompt is shown: {session, pane, agent}
  property var promptSel: null
  property var prompt: ({ question: "", options: [], context: "" })

  readonly property int runningCount: sessions.filter(function(s) { return s.running }).length

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  function refresh() {
    if (!listProc.running) listProc.running = true
    if (!machListProc.running) machListProc.running = true
    if (!winProc.running) winProc.running = true
  }

  function rebuild() {
    sessions = Model.merge(rawSessions, wins, panes).concat(Model.mergeMachines(machines, wins, mpanes, mchecked))
  }

  property real lastMachPoll: 0

  function refreshMachines() {
    if (machines.length === 0) { mpanes = ({}); return }
    // SSH round trips: poll machines at most every 5 s
    if (machProc.running || Date.now() - lastMachPoll < 5000) return
    lastMachPoll = Date.now()
    // ids go in as argv; timeout so an unreachable host can't hang the poll
    machProc.command = ["bash", "-c",
      'for m; do printf "@%s\\t%s\\n" "$m" "$(timeout 8 herdr --machine "$m" pane list 2>/dev/null)"; done',
      "_"].concat(machines.map(function(mc) { return mc.id }))
    machProc.running = true
  }

  function refreshPanes() {
    var names = rawSessions.filter(function(s) { return s.running }).map(function(s) { return s.name })
    if (names.length === 0) { panes = ({}); rebuild(); return }
    if (paneProc.running) return
    // names go in as argv, never into the script text
    paneProc.command = ["bash", "-c",
      'for s; do if [ "$s" = default ]; then a=(); else a=(--session "$s"); fi; printf "%s\\t%s\\n" "$s" "$(herdr "${a[@]}" pane list 2>/dev/null)"; done',
      "_"].concat(names)
    paneProc.running = true
  }

  function hypr(expr) { Quickshell.execDetached(["hyprctl", "dispatch", expr]) }
  function focusWin(a) { hypr('hl.dsp.focus({ window = "address:' + a + '" })'); root.close() }
  function closeWin(a) { hypr('hl.dsp.window.close({ window = "address:' + a + '" })') }

  // row: a session row, or {name} for a new local session
  function openTerm(row) {
    if (row.remote ? !Model.isMachineKey(row.name) : !Model.validName(row.name)) return
    // own process + class herdr.<name> so the window can be found to focus/close later
    Quickshell.execDetached(Model.termCmd(root.setting("terminal", "ghostty"), row))
    root.close()
  }

  function start(n) { Quickshell.execDetached(Model.herdrCmd(n).concat(["server"])) }

  function selectPrompt(session, agent) {
    if (promptSel && promptSel.session === session && promptSel.pane === agent.pane) { promptSel = null; return }
    if (!Model.validPane(agent.pane)) return
    promptSel = { session: session, pane: agent.pane, agent: agent.agent }
    prompt = { question: "", options: [], context: "" }
    readPrompt()
  }

  function readPrompt() {
    if (!promptSel || promptProc.running) return
    promptProc.command = Model.agentCmd(promptSel.session, "read", promptSel.pane, ["--source", "visible", "--lines", "40"])
    promptProc.running = true
  }

  // keys are fixed tokens only ("1".."9", "enter", "esc"); never text from the screen
  function sendKey(key) {
    if (!promptSel || !/^([1-9]|enter|esc)$/.test(key)) return
    Quickshell.execDetached(Model.agentCmd(promptSel.session, "send-keys", promptSel.pane, [key]))
    promptReread.restart()
  }

  // drop the prompt view once the agent is no longer blocked
  function checkPrompt() {
    if (!promptSel) return
    var s = sessions.filter(function(x) { return x.name === promptSel.session })[0]
    var a = s ? s.agents.filter(function(x) { return x.pane === promptSel.pane })[0] : null
    if (!a || a.status !== "blocked") promptSel = null
    else readPrompt()
  }

  function stop(s) {
    // two-click confirm: stopping kills every agent in the session
    if (armed !== s.name) { armed = s.name; disarm.restart(); return }
    armed = ""
    if (s.win) closeWin(s.win)
    Quickshell.execDetached(["herdr", "session", "stop", s.name])
  }

  // panes are only shown in the panel, so only poll them while it is open
  onOpenedChanged: if (opened) { lastMachPoll = 0; refresh() }

  Timer { interval: 2000; running: true; repeat: true; triggeredOnStart: true; onTriggered: root.refresh() }
  Timer { id: disarm; interval: 3000; onTriggered: root.armed = "" }

  Process {
    id: listProc
    command: ["herdr", "session", "list", "--json"]
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: { root.rawSessions = Model.parseSessions(text); root.rebuild(); if (root.opened) root.refreshPanes() } }
  }

  Process {
    id: machListProc
    command: ["herdr", "machine", "list", "--json"]
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: { root.machines = Model.parseMachines(text); root.rebuild(); if (root.opened) root.refreshMachines() } }
  }

  Process {
    id: machProc
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: { root.mpanes = Model.parsePanes(text); root.mchecked = true; root.rebuild(); root.checkPrompt() } }
  }

  Process {
    id: paneProc
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: { root.panes = Model.parsePanes(text); root.rebuild(); root.checkPrompt() } }
  }

  Process {
    id: promptProc
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: root.prompt = Model.parsePrompt(text) }
  }

  Timer { id: promptReread; interval: 700; onTriggered: root.readPrompt() }

  Process {
    id: winProc
    command: ["hyprctl", "clients", "-j"]
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: { root.wins = Model.parseWindows(text); root.rebuild() } }
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: ""
    labelText: root.runningCount > 0 && !vertical ? String(root.runningCount) : ""
    slotSize: Style.bar.iconSlot * (labelText !== "" ? 1.6 : 1)
    tooltipText: ""
    onPressed: function(b) { root.toggle() }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(300))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    content: PanelKeyCatcher {
      anchors.fill: parent
      implicitHeight: column.implicitHeight
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }

      Column {
        id: column
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        spacing: Style.space(8)

        Item {
          width: parent.width
          implicitHeight: Math.max(header.implicitHeight, addBtn.implicitHeight)

          PanelSectionHeader {
            id: header
            anchors.left: parent.left
            anchors.verticalCenter: parent.verticalCenter
            text: "Herdr sessions"
            foreground: root.bar.foreground
            fontFamily: root.bar.fontFamily
          }

          Act {
            id: addBtn
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            iconText: newField.visible ? "" : ""
            tooltipText: newField.visible ? "Cancel" : "New session"
            onClicked: {
              newField.visible = !newField.visible
              newField.text = ""
              if (newField.visible) newField.forceActiveFocus()
            }
          }
        }

        TextField {
          id: newField
          visible: false
          width: parent.width
          placeholderText: "new session name, Enter to open"
          foreground: root.bar.foreground
          font.family: root.bar.fontFamily
          validator: RegularExpressionValidator { regularExpression: /([A-Za-z0-9][A-Za-z0-9_-]{0,63})?/ }
          onAccepted: {
            if (text === "") return
            var n = text
            visible = false
            text = ""
            root.openTerm({ name: n, remote: false })
          }
          Keys.onEscapePressed: { visible = false; text = "" }
        }

        Text {
          visible: root.sessions.length === 0
          textFormat: Text.PlainText
          text: "No sessions"
          color: root.bar.foreground
          opacity: 0.6
          font.family: root.bar.fontFamily
          font.pixelSize: Style.font.bodySmall
        }

        Repeater {
          model: root.sessions

          Column {
            id: sess
            required property var modelData
            width: column.width
            spacing: Style.space(4)

          PanelSectionHeader {
            visible: !!modelData.firstRemote
            topPadding: Style.space(6)
            text: "SSH machines"
            foreground: root.bar.foreground
            fontFamily: root.bar.fontFamily
          }

          Item {
            width: parent.width
            implicitHeight: Math.max(info.implicitHeight, actions.implicitHeight)

            // click the name area to show/hide this session's agents
            MouseArea {
              anchors.left: parent.left
              anchors.right: actions.left
              anchors.top: parent.top
              anchors.bottom: parent.bottom
              enabled: modelData.running
              cursorShape: modelData.running ? Qt.PointingHandCursor : Qt.ArrowCursor
              onClicked: root.selected = root.selected === modelData.name ? "" : modelData.name
            }

            Text {
              id: dot
              anchors.left: parent.left
              anchors.verticalCenter: parent.verticalCenter
              textFormat: Text.PlainText
              text: "●"
              color: root.bar.foreground
              opacity: modelData.running ? 1 : 0.3
              font.pixelSize: Style.font.bodySmall
            }

            Column {
              id: info
              anchors.left: dot.right
              anchors.leftMargin: Style.space(6)
              anchors.right: actions.left
              anchors.rightMargin: Style.space(4)
              anchors.verticalCenter: parent.verticalCenter

              Text {
                width: parent.width
                textFormat: Text.PlainText
                text: modelData.label + (modelData.win ? "  ▣" : "")
                color: root.bar.foreground
                font.family: root.bar.fontFamily
                font.pixelSize: Style.font.bodySmall
                font.bold: true
                elide: Text.ElideRight
              }
              Row {
                spacing: Style.space(6)

                Text {
                  anchors.verticalCenter: parent.verticalCenter
                  textFormat: Text.PlainText
                  text: modelData.remote
                    ? (modelData.running ? "ssh · online" : (modelData.checked ? "ssh · offline" : "ssh · checking"))
                    : (modelData.running ? "running" : "stopped")
                  color: root.bar.foreground
                  opacity: 0.5
                  font.family: root.bar.fontFamily
                  font.pixelSize: Style.font.caption
                }

                // panes open in a running session: 4 squares, filled per pane, +N past 4
                Row {
                  visible: modelData.running && modelData.panes > 0
                  anchors.verticalCenter: parent.verticalCenter
                  spacing: Style.space(2)

                  Repeater {
                    model: 4
                    Rectangle {
                      required property int index
                      anchors.verticalCenter: parent.verticalCenter
                      width: Style.space(6); height: width; radius: 1
                      color: index < modelData.panes ? root.bar.foreground : "transparent"
                      border.width: 1
                      border.color: root.bar.foreground
                      opacity: index < modelData.panes ? 0.9 : 0.3
                    }
                  }

                  Text {
                    visible: modelData.panes > 4
                    anchors.verticalCenter: parent.verticalCenter
                    textFormat: Text.PlainText
                    text: "+" + (modelData.panes - 4)
                    color: root.bar.foreground
                    opacity: 0.6
                    font.family: root.bar.fontFamily
                    font.pixelSize: Style.font.caption
                  }
                }
              }
            }

            Row {
              id: actions
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(4)

              Act { visible: !!modelData.win; iconText: "\uf06e"; tooltipText: "Focus window"; onClicked: root.focusWin(modelData.win) }
              Act { visible: !!modelData.win; iconText: "\uf00d"; tooltipText: "Close window"; onClicked: root.closeWin(modelData.win) }
              Act { visible: !modelData.win; iconText: "\uf120"; tooltipText: "Open in terminal"; onClicked: root.openTerm(modelData) }
              Act { visible: !modelData.running && !modelData.remote; iconText: "\uf04b"; tooltipText: "Start"; onClicked: root.start(modelData.name) }
              Act {
                visible: modelData.running && !modelData.remote
                iconText: root.armed === modelData.name ? "\uf00c" : "\uf04d"
                tooltipText: root.armed === modelData.name ? "Click again to stop" : "Stop session"
                active: root.armed === modelData.name
                onClicked: root.stop(modelData)
              }
            }
          }

          // agents in the selected session
          Rectangle {
            visible: root.selected === modelData.name && modelData.running
            width: parent.width
            implicitHeight: agentCol.implicitHeight + Style.space(12)
            radius: Style.space(4)
            color: Qt.rgba(root.bar.foreground.r, root.bar.foreground.g, root.bar.foreground.b, 0.06)

            Column {
              id: agentCol
              anchors.left: parent.left
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              anchors.leftMargin: Style.space(10)
              anchors.rightMargin: Style.space(10)
              spacing: Style.space(4)

              Text {
                visible: modelData.agents.length === 0
                textFormat: Text.PlainText
                text: "No agents"
                color: root.bar.foreground
                opacity: 0.5
                font.family: root.bar.fontFamily
                font.pixelSize: Style.font.caption
              }

              Repeater {
                model: modelData.agents

                Item {
                  required property var modelData
                  width: agentCol.width
                  implicitHeight: agentName.implicitHeight

                  // a blocked agent opens its prompt below
                  MouseArea {
                    anchors.fill: parent
                    enabled: modelData.status === "blocked"
                    cursorShape: enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
                    onClicked: root.selectPrompt(sess.modelData.name, modelData)
                  }

                  Text {
                    id: agentName
                    anchors.left: parent.left
                    width: Style.space(70)
                    textFormat: Text.PlainText
                    text: modelData.agent
                    color: root.bar.foreground
                    font.family: root.bar.fontFamily
                    font.pixelSize: Style.font.caption
                    font.bold: true
                    elide: Text.ElideRight
                  }
                  Text {
                    anchors.left: agentName.right
                    anchors.right: agentState.left
                    anchors.rightMargin: Style.space(6)
                    textFormat: Text.PlainText
                    text: modelData.title
                    color: root.bar.foreground
                    opacity: 0.5
                    font.family: root.bar.fontFamily
                    font.pixelSize: Style.font.caption
                    elide: Text.ElideRight
                  }
                  Text {
                    id: agentState
                    anchors.right: parent.right
                    textFormat: Text.PlainText
                    text: modelData.status
                    // theme has no green, so done uses a fixed one
                    color: modelData.status === "working" ? Commons.Color.accent
                         : modelData.status === "blocked" ? Commons.Color.urgent
                         : modelData.status === "done" ? "#73c991" : root.bar.foreground
                    opacity: ["working", "blocked", "done"].indexOf(modelData.status) >= 0 ? 1 : 0.5
                    font.family: root.bar.fontFamily
                    font.pixelSize: Style.font.caption
                    font.bold: ["working", "blocked", "done"].indexOf(modelData.status) >= 0
                  }
                }
              }
            }
          }

          // options the selected blocked agent is asking for
          Rectangle {
            visible: !!root.promptSel && root.promptSel.session === sess.modelData.name && sess.modelData.running
            width: parent.width
            implicitHeight: promptCol.implicitHeight + Style.space(16)
            radius: Style.space(4)
            color: "transparent"
            border.width: 1
            border.color: Commons.Color.urgent

            Column {
              id: promptCol
              anchors.left: parent.left
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              anchors.leftMargin: Style.space(10)
              anchors.rightMargin: Style.space(10)
              spacing: Style.space(6)

              Text {
                width: parent.width
                textFormat: Text.PlainText
                text: (root.promptSel ? root.promptSel.agent : "") + " is asking"
                color: Commons.Color.urgent
                font.family: root.bar.fontFamily
                font.pixelSize: Style.font.caption
                font.bold: true
              }

              Text {
                width: parent.width
                textFormat: Text.PlainText
                text: root.prompt.options.length > 0 ? root.prompt.question : root.prompt.context
                visible: text !== ""
                wrapMode: Text.Wrap
                maximumLineCount: 6
                elide: Text.ElideRight
                color: root.bar.foreground
                opacity: 0.8
                font.family: root.bar.fontFamily
                font.pixelSize: Style.font.caption
              }

              Repeater {
                model: root.prompt.options
                Act {
                  required property var modelData
                  width: promptCol.width
                  leftAlign: true
                  bordered: true
                  text: modelData.key + ". " + modelData.label
                  tooltipText: "Send " + modelData.key
                  onClicked: root.sendKey(modelData.key)
                }
              }

              Row {
                spacing: Style.space(4)
                Act { bordered: true; text: "Enter"; tooltipText: "Confirm the highlighted option"; onClicked: root.sendKey("enter") }
                Act { bordered: true; text: "Esc"; tooltipText: "Cancel / deny"; onClicked: root.sendKey("esc") }
              }
            }
          }
          }
        }
      }
    }
  }

  component Act: Button {
    foreground: root.bar.foreground
    fontFamily: root.bar.fontFamily
    iconSize: Style.font.bodySmall
    fontSize: Style.font.caption
    horizontalPadding: Style.space(6)
    verticalPadding: Style.space(4)
  }
}
