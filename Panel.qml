import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Model.js" as Model

Panel {
  id: root
  moduleName: "radodslav.herdr"
  ipcTarget: "radodslav.herdr"

  property var sessions: []   // [{name, running, win}]
  property var rawSessions: []
  property var wins: ({})
  property var panes: ({})    // session name -> pane count
  property string armed: ""   // session whose Stop awaits confirm

  readonly property int runningCount: sessions.filter(function(s) { return s.running }).length

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  function refresh() {
    if (!listProc.running) listProc.running = true
    if (!winProc.running) winProc.running = true
  }

  function rebuild() { sessions = Model.merge(rawSessions, wins, panes) }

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

  function openTerm(n) {
    if (!Model.validName(n)) return
    // own process + class herdr.<name> so the window can be found to focus/close later
    Quickshell.execDetached(Model.termCmd(root.setting("terminal", "ghostty"), n))
    root.close()
  }

  function start(n) { Quickshell.execDetached(Model.herdrCmd(n).concat(["server"])) }

  function stop(s) {
    // two-click confirm: stopping kills every agent in the session
    if (armed !== s.name) { armed = s.name; disarm.restart(); return }
    armed = ""
    if (s.win) closeWin(s.win)
    Quickshell.execDetached(["herdr", "session", "stop", s.name])
  }

  // panes are only shown in the panel, so only poll them while it is open
  onOpenedChanged: if (opened) refresh()

  Timer { interval: 2000; running: true; repeat: true; triggeredOnStart: true; onTriggered: root.refresh() }
  Timer { id: disarm; interval: 3000; onTriggered: root.armed = "" }

  Process {
    id: listProc
    command: ["herdr", "session", "list", "--json"]
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: { root.rawSessions = Model.parseSessions(text); root.rebuild(); if (root.opened) root.refreshPanes() } }
  }

  Process {
    id: paneProc
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: { root.panes = Model.parsePanes(text); root.rebuild() } }
  }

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
            root.openTerm(n)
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

          Item {
            required property var modelData
            width: column.width
            implicitHeight: Math.max(info.implicitHeight, actions.implicitHeight)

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
                text: modelData.name + (modelData.win ? "  ▣" : "")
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
                  text: modelData.running ? "running" : "stopped"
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
              Act { visible: !modelData.win; iconText: "\uf120"; tooltipText: "Open in terminal"; onClicked: root.openTerm(modelData.name) }
              Act { visible: !modelData.running; iconText: "\uf04b"; tooltipText: "Start"; onClicked: root.start(modelData.name) }
              Act {
                visible: modelData.running
                iconText: root.armed === modelData.name ? "\uf00c" : "\uf04d"
                tooltipText: root.armed === modelData.name ? "Click again to stop" : "Stop session"
                active: root.armed === modelData.name
                onClicked: root.stop(modelData)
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
    horizontalPadding: Style.space(6)
    verticalPadding: Style.space(4)
  }
}
