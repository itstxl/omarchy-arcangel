import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

// ArcAngel: Inkling 2 Mini or Qwen4-35B-A3B on your Intel Arc card, one click to start it, one click to open your agent on it.
// Model.js turns the backend's snapshot into a view; this file draws it and runs the backend's verbs.
// Built on the shape of 0xSero's omarchy-local-ai (MIT): a snapshot polled from one bash backend, a pure view model,
// actions as "verb|arg|arg", tones picked by contrast, a keyboard ring over everything clickable.
Panel {
  id: root
  moduleName: "itstxl.arcangel"
  ipcTarget: "itstxl.arcangel"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  // the URL keeps a "%", "#" or "?" in the plugin's path encoded
  readonly property string cli: decodeURIComponent(String(Qt.resolvedUrl("bin/omarchy-arcangel")).replace(/^file:\/\//, ""))
  readonly property color theme: Commons.Color.popups.text
  readonly property color bg: Commons.Color.popups.background
  readonly property color surface: Util.alpha(theme, 0.06)
  readonly property color urgent: Commons.Color.urgent
  readonly property string mono: bar ? bar.fontFamily : Style.font.family
  // Nerd Font glyphs for the icon names Model.js uses
  readonly property var glyphs: ({ gpu: 0xf08ae, memory: 0xf035b, temp: 0xf050f, context: 0xf09aa, weights: 0xf01a7,
    speed: 0xf140c, power: 0xf140b, fan: 0xf0210, agent: 0xf07b7, folder: 0xf0256, mark: 0xf061a })
  function glyph(name) { return glyphs[name] ? String.fromCodePoint(glyphs[name]) : "" }

  readonly property var tones: Model.tones(theme, bg, surface, urgent)
  readonly property color ink: Qt.rgba(tones.ink.r, tones.ink.g, tones.ink.b, 1)
  readonly property color valueTone: Qt.rgba(tones.value.r, tones.value.g, tones.value.b, 1)
  readonly property color labelTone: Qt.rgba(tones.label.r, tones.label.g, tones.label.b, 1)
  readonly property color ruleTone: Qt.rgba(tones.rule.r, tones.rule.g, tones.rule.b, 1)
  readonly property color alertTone: Qt.rgba(tones.alert.r, tones.alert.g, tones.alert.b, 1)

  readonly property int gutter: Style.space(20)
  readonly property int edge: Style.space(8)
  readonly property int pad: gutter - edge
  readonly property int rowH: Style.space(22)
  readonly property int groupGap: Style.space(14)
  readonly property int topGap: Style.space(12)

  property var snap: ({})
  property var ui: ({ view: "home", problem: "", notice: "", pollProblem: "" })
  property var queue: []
  property bool again: false
  property bool discardPoll: false
  function draw(u) {
    try {
      return Model.build(snap, u)
    } catch (e) {
      return { title: "ARCANGEL", mark: "failed", rows: [{ type: "error", label: "could not read the backend's answer: " + e.message }] }
    }
  }
  readonly property var view: draw(ui)
  property int topTick: 0

  function nav(patch) {
    var moved = patch.view !== undefined && patch.view !== ui.view
    ui = Object.assign({}, ui, { problem: "", notice: "" }, patch)
    if (moved) topTick++
  }
  function home() { nav({ view: "home" }) }
  function stepBack(close) {
    if (ui.view === "model" && ui.customSetup) {
      nav({ customSetup: false })
      topTick++
    } else if (ui.view !== "home") home()
    else close()
  }

  // Keyboard: Up and Down (or Tab) move the ring through what can be clicked, in screen order; Enter clicks it
  property var clicks: []
  property var focused: null
  onTopTickChanged: focused = null
  function step(by) {
    var list = clicks.filter(function(c) { return c.enabled && c.action !== "" && c.width > 0 && c.visible })
      .map(function(c) { var p = c.mapToItem(body.contentItem, 0, 0); return { c: c, y: Math.round(p.y), x: p.x } })
      .sort(function(a, b) { return a.y - b.y || a.x - b.x })
    if (!list.length) return
    var at = list.findIndex(function(e) { return e.c === focused })
    var e = list[at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length]
    focused = e.c
    if (e.y < body.contentY + Style.space(8)) body.contentY = Math.max(0, e.y - Style.space(24))
    else if (e.y + e.c.height > body.contentY + body.height - Style.space(8))
      body.contentY = Math.min(body.contentHeight - body.height, e.y + e.c.height - body.height + Style.space(24))
  }
  function type(event) {
    if (event.key === Qt.Key_Down || (event.key === Qt.Key_Tab && !(event.modifiers & Qt.ShiftModifier))) { step(1); return true }
    if (event.key === Qt.Key_Up || event.key === Qt.Key_Backtab) { step(-1); return true }
    if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter) && focused) { activate(focused.action); return true }
    return false
  }

  function run(args) { queue.push(args); if (!verb.running) next() }
  function next() {
    if (!queue.length) return refresh()
    var args = queue.shift()
    verb.operation = args[0]
    verb.command = ["timeout", "--kill-after=5", args[0] === "switch" ? "150" : "60", cli].concat(args)
    verb.running = true
  }
  function refresh() { if (poll.running) again = true; else poll.running = true }

  // An action is "verb|arg|arg", from Model.js
  function activate(action) {
    var a = (action || "").split("|")
    switch (a[0]) {
    case "start": run(["start"]); break
    case "stop": run(["stop"]); break
    case "open": run(["open"]); break
    case "enable": run(["enable", a[1]]); break
    // install.sh runs in its own terminal; the panel closes so the terminal is in front
    case "setup":
    case "setup-custom":
      var args = a[0] === "setup-custom" ? ["setup", "--use-checkout", a[1]] : ["setup", a[1]]
      run(args.concat(a[2] ? [a[2]] : []))
      root.close()
      break
    case "agents": nav({ view: "agents" }); break
    // another model: kept setup swapped in (and the service restarted when it ran), or its recipes to set it up
    case "switch":
      if (ui.switching) break
      focused = null
      nav({ switching: a[1] })
      run(["switch", a[1]])
      break
    case "model":
    case "setup-source":
      nav({ view: "model", family: a[1], customSetup: a[0] === "setup-source" })
      if (a[0] === "setup-source") topTick++
      break
    case "set": run(["set", a[1], decodeURIComponent(a[2])]); home(); break
    // the agent's folder, chosen in the panel's own browser: no native dialog runs inside the shell
    case "folder": nav({ view: "folder", browse: null, browseStart: snap.folder || "" }); run(["dirs", snap.folder || ""]); break
    case "browse": run(["dirs", decodeURIComponent(a[1])]); break
    case "usefolder": run(["set", "folder", decodeURIComponent(a[1])]); home(); break
    case "home": stepBack(root.close); break
    case "log": run(["log"]); root.close(); break
    case "url": Quickshell.execDetached(["omarchy-launch-browser", a[1]]); root.close(); break
    }
  }

  function polled(code, text) {
    if (discardPoll) { discardPoll = false; return }
    var s = code === 0 ? Model.parse(text) : null
    var ok = !!s && !!s.service && Array.isArray(s.cards)
    if (ok) snap = s
    ui = Object.assign({}, ui, {
      pollProblem: ok ? "" : "Could not read ArcAngel's state; retrying.",
      switching: verb.running && verb.operation === "switch" ? ui.switching : ""
    })
  }
  Process {
    id: poll
    command: ["timeout", "--kill-after=5", "20", root.cli, "snapshot"]
    stdout: StdioCollector { id: pollOut; waitForEnd: true }
    onExited: function(code) { root.polled(code, pollOut.text); if (root.again) { root.again = false; Qt.callLater(root.refresh) } }
  }
  // A verb that fails says why on its last "arcangel:" line; the panel opens to show it
  function finished(code, operation, output, error) {
    if (operation === "dirs") {
      if (code === 0) { try { ui = Object.assign({}, ui, { browse: JSON.parse(output) }); topTick++ } catch (e) {} }
      return next()
    }
    if (operation === "switch" && poll.running) discardPoll = true
    if (code !== 0) {
      var m = (error || "").split("\n").filter(function(l) { return l.indexOf("arcangel: ") === 0 }).pop()
      queue = []
      if (!root.opened) root.open()
      ui = Object.assign({}, ui, { problem: code === 124 || code === 137 ? "That took too long; try again." : m ? m.slice(10) : "that did not work (see the log)" })
    } else if (operation === "open") {
      root.close()
    }
    next()
  }
  Process {
    id: verb
    property string operation: ""
    stdout: StdioCollector { id: verbOut; waitForEnd: true }
    stderr: StdioCollector { id: verbErr; waitForEnd: true }
    onExited: function(code) { root.finished(code, operation, verbOut.text, verbErr.text) }
  }
  // every 2 s while loading or open, 15 s closed
  Timer {
    interval: root.view.mark === "busy" || root.opened ? 2000 : 15000
    running: true; repeat: true; triggeredOnStart: true
    onTriggered: root.refresh()
  }
  onOpenedChanged: if (opened) { refresh(); if (!ui.problem) home() } else if (ui.problem) ui = Object.assign({}, ui, { problem: "" })

  // the bar icon: dim when stopped, lit when ready, urgent when failed, breathing while it loads
  // constant motion, so linear; with animations off (Style.duration gives 0) it holds at half strength instead
  property real breath: 1
  readonly property int breathMs: Style.duration(800)
  SequentialAnimation on breath {
    running: root.view.mark === "busy" && root.breathMs > 0
    loops: Animation.Infinite
    NumberAnimation { to: 0.35; duration: root.breathMs; easing.type: Easing.Linear }
    NumberAnimation { to: 1; duration: root.breathMs; easing.type: Easing.Linear }
    onRunningChanged: if (!running) root.breath = 1
  }
  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.glyph("mark")
    tooltipText: "ArcAngel"
    active: root.view.mark === "failed"
    opacity: root.view.mark === "" ? 0.45 : root.view.mark === "busy" && root.breathMs === 0 ? 0.7 : root.breath
    onPressed: function(code) {
      if (code === Qt.RightButton && root.view.mark === "ready" && root.snap.agent) root.activate("open")
      else root.toggle()
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: keys
    padding: 0
    contentWidth: panel.fittedContentWidth(Style.space(380))
    contentHeight: panel.fittedContentHeight(body.contentHeight, panel.screen ? panel.screen.height - Style.space(96) : 0)

    Rectangle { anchors.fill: parent; color: root.bg }
    Item {
      id: keys
      anchors.fill: parent
      focus: true
      Keys.onPressed: function(event) { if (root.type(event)) event.accepted = true }
      Keys.onEscapePressed: root.stepBack(root.close)

      Flickable {
        id: body
        anchors.fill: parent
        property int resetAt: root.topTick
        onResetAtChanged: contentY = 0
        contentHeight: content.implicitHeight
        clip: true
        interactive: contentHeight > height
        boundsBehavior: Flickable.StopAtBounds

        Column {
          id: content
          width: body.width
          topPadding: Style.space(16)
          bottomPadding: Style.space(16)
          spacing: 0

          // the top line: the name and version, or the way back
          Item {
            width: parent.width
            height: Style.space(16)
            Label {
              id: head
              x: root.gutter
              anchors.verticalCenter: parent.verticalCenter
              text: root.view.back ? "‹  " + (root.view.where || "") : root.view.title || "ARCANGEL"
              color: root.view.back ? root.ink : root.labelTone
              Click { action: root.view.back ? "home" : "" }
            }
            Label {
              visible: !root.view.back
              anchors.left: head.right
              anchors.leftMargin: Style.space(8)
              anchors.baseline: head.baseline
              text: root.view.version || ""
              color: Util.alpha(root.labelTone, 0.55)
              font.pixelSize: Style.font.caption
            }
          }

          Item {
            width: parent.width
            height: root.view.hero && hero.item ? root.topGap + hero.item.implicitHeight : 0
            Loader {
              id: hero
              active: !!root.view.hero
              x: root.edge
              y: root.topGap
              width: parent.width - 2 * root.edge
              sourceComponent: Component { Hero { h: root.view.hero } }
            }
          }

          Repeater {
            // keyed by position, so a refresh updates rows in place instead of rebuilding them
            model: (root.view.rows || []).length
            Item {
              required property int index
              readonly property var r: (root.view.rows || [])[index] || ({ type: "" })
              readonly property int gap: r.type === "sec" || r.type === "acts" || r.type === "links" || r.type === "error" ? root.groupGap
                : index === 0 ? root.topGap : r.type === "recipe" ? Style.space(6) : 0
              width: content.width
              height: gap + row.height
              Loader {
                id: row
                y: parent.gap
                width: parent.width
                sourceComponent: ({ sec: secC, kv: kvC, meter: meterC, chips: chipsC, acts: actsC, links: linksC, error: errorC,
                  notice: noticeC, pick: pickC, choice: choiceC, recipe: recipeC, modelChoice: modelChoiceC })[r.type] || textC
              }

              Component {
                id: secC
                Item {
                  height: root.rowH
                  Label { x: root.gutter; anchors.verticalCenter: parent.verticalCenter; text: (r.label || "").toUpperCase(); color: root.labelTone; font.pixelSize: Style.font.caption; font.letterSpacing: 1 }
                  Rectangle { x: root.gutter; width: parent.width - 2 * root.gutter; height: 1; anchors.bottom: parent.bottom; color: root.ruleTone }
                }
              }
              Component {
                id: textC
                Item {
                  height: t.implicitHeight + Style.space(6)
                  Label { id: t; x: root.gutter; y: Style.space(3); width: parent.width - 2 * root.gutter; wrapMode: Text.WordWrap; text: r.label || ""; color: root.labelTone }
                }
              }
              Component {
                id: errorC
                Item {
                  height: t.implicitHeight + Style.space(6)
                  Label { id: t; x: root.gutter; width: parent.width - 2 * root.gutter; wrapMode: Text.WordWrap; text: r.label || ""; color: root.alertTone }
                }
              }
              Component {
                id: noticeC
                Item {
                  height: t.implicitHeight + Style.space(6)
                  Label { id: t; x: root.gutter; width: parent.width - 2 * root.gutter; wrapMode: Text.WordWrap; text: r.label || ""; color: root.ink }
                }
              }
              // a label, its value, and a note under them
              Component {
                id: kvC
                Column {
                  topPadding: Style.space(6)
                  Item {
                    width: parent.width
                    height: root.rowH
                    Label { x: root.gutter; anchors.verticalCenter: parent.verticalCenter; text: r.label || ""; color: root.labelTone }
                    Right { margin: root.gutter; text: r.value || ""; color: root.ink; font.pixelSize: Style.font.title }
                  }
                  Label { visible: !!r.note; x: root.gutter; width: parent.width - 2 * root.gutter; wrapMode: Text.WordWrap; text: r.note || ""; color: root.labelTone; font.pixelSize: Style.font.caption }
                }
              }
              // a label, a value and a bar under them for how full it is
              Component {
                id: meterC
                Column {
                  topPadding: Style.space(6)
                  spacing: Style.space(4)
                  Item {
                    width: parent.width
                    height: root.rowH
                    Label { x: root.gutter; anchors.verticalCenter: parent.verticalCenter; text: r.label || ""; color: root.labelTone }
                    Right { margin: root.gutter; text: r.value || ""; color: root.valueTone }
                  }
                  Rectangle {
                    x: root.gutter
                    width: parent.width - 2 * root.gutter
                    height: Style.space(4)
                    radius: height / 2
                    color: root.surface
                    border.width: 1
                    border.color: root.ruleTone
                    Rectangle { width: Math.max(height, parent.width * (r.frac || 0)); height: parent.height; radius: height / 2; color: (r.frac || 0) > 0.97 ? root.alertTone : root.ink }
                  }
                }
              }
              Component {
                id: chipsC
                Item {
                  height: c.implicitHeight + Style.space(10)
                  Chips { id: c; x: root.gutter; y: Style.space(8); width: parent.width - 2 * root.gutter; items: r.items || []; tone: root.valueTone }
                }
              }
              Component {
                id: actsC
                Item {
                  height: acts.implicitHeight
                  Flow {
                    id: acts
                    x: root.gutter
                    width: parent.width - 2 * root.gutter
                    spacing: Style.space(8)
                    Repeater {
                      model: r.items || []
                      Btn { required property var modelData; label: modelData.label; action: modelData.action; primary: !!modelData.primary; halt: !!modelData.halt }
                    }
                  }
                }
              }
              Component {
                id: linksC
                Item {
                  height: links.implicitHeight
                  Flow {
                    id: links
                    x: root.gutter
                    width: parent.width - 2 * root.gutter
                    spacing: Style.space(16)
                    Repeater {
                      model: r.items || []
                      Label {
                        required property var modelData
                        text: modelData.label
                        color: root.valueTone
                        font.pixelSize: Style.font.caption
                        Click { action: modelData.action }
                      }
                    }
                  }
                }
              }
              // a choice made elsewhere: its label, its value and a way to change it
              Component {
                id: pickC
                Item {
                  height: root.rowH + Style.space(4)
                  Label { x: root.gutter; anchors.verticalCenter: parent.verticalCenter; text: r.label || ""; color: root.labelTone }
                  Right { id: pv; margin: root.gutter; text: (r.value || "") + "  ›"; color: root.ink; elide: Text.ElideMiddle; width: Math.min(implicitWidth, parent.width * 0.65) }
                  Click { action: r.action || "" }
                }
              }
              // one of a list: checked when it is the current one
              Component {
                id: choiceC
                Item {
                  height: root.rowH + Style.space(2)
                  Label { x: root.gutter; anchors.verticalCenter: parent.verticalCenter; width: parent.width - 2 * root.gutter - Style.space(90); elide: Text.ElideRight; text: r.label || ""; color: r.action || r.on ? root.ink : root.labelTone }
                  Right { margin: root.gutter; text: r.on ? "✓" : r.note || ""; color: r.on ? root.ink : root.labelTone; font.pixelSize: r.on ? Style.font.body : Style.font.caption }
                  Click { action: r.action || "" }
                }
              }
              Component {
                id: modelChoiceC
                Item {
                  height: Style.space(46)
                  Column {
                    x: root.gutter
                    anchors.verticalCenter: parent.verticalCenter
                    width: Math.max(0, selectModel.x - x - Style.space(10))
                    spacing: Style.space(2)
                    Label {
                      width: parent.width
                      elide: Text.ElideRight
                      text: r.name || ""
                      color: root.ink
                      font.bold: !!r.on
                    }
                    Label {
                      width: parent.width
                      elide: Text.ElideRight
                      text: r.note || ""
                      color: root.labelTone
                      font.pixelSize: Style.font.caption
                    }
                  }
                  Btn {
                    id: selectModel
                    anchors.right: parent.right
                    anchors.rightMargin: root.gutter
                    anchors.verticalCenter: parent.verticalCenter
                    label: r.label || ""
                    action: r.action || ""
                    primary: (r.action || "").indexOf("switch|") === 0
                  }
                }
              }
              // a setup from cards.tsv: its name, what it is, its facts, and Switch or Set up (none for the one in use)
              Component {
                id: recipeC
                Item {
                  height: card.height
                  Rectangle {
                    id: card
                    x: root.edge
                    width: parent.width - 2 * root.edge
                    height: col.implicitHeight + Style.space(20)
                    color: r.on ? root.surface : "transparent"
                    border.width: 1
                    border.color: r.on ? Util.alpha(root.ink, 0.35) : root.ruleTone
                    radius: Style.space(4)
                    Column {
                      id: col
                      x: root.pad
                      y: Style.space(10)
                      width: parent.width - 2 * root.pad
                      spacing: Style.space(4)
                      Item {
                        width: parent.width
                        height: Math.max(nm.implicitHeight, sw.implicitHeight)
                        Label { id: nm; anchors.verticalCenter: parent.verticalCenter; text: r.name + (r.on ? "  ✓ in use" : ""); color: root.ink }
                        Btn { id: sw; anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter; label: r.label || ""; action: r.action || "" }
                      }
                      Chips { width: parent.width; items: r.facts || []; tone: root.valueTone; size: Style.font.caption }
                      Label { width: parent.width; wrapMode: Text.WordWrap; text: r.unfit || r.note || ""; color: r.unfit ? root.alertTone : root.labelTone; font.pixelSize: Style.font.caption }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- pieces

  component Label: Text {
    textFormat: Text.PlainText
    color: root.valueTone
    font.family: root.mono
    font.pixelSize: Style.font.body
  }

  component Right: Label {
    property int margin
    anchors.right: parent.right
    anchors.rightMargin: margin
    anchors.verticalCenter: parent.verticalCenter
  }

  // facts as small icon-and-text pairs
  component Chips: Flow {
    id: chips
    property var items: []
    property color tone: root.labelTone
    property int size: Style.font.body
    spacing: Style.space(12)
    Repeater {
      model: chips.items
      Row {
        required property var modelData
        spacing: Style.space(4)
        Label { visible: !!modelData.icon; text: root.glyph(modelData.icon || ""); color: root.labelTone; font.pixelSize: chips.size }
        Label { text: modelData.text || ""; color: chips.tone; font.pixelSize: chips.size }
      }
    }
  }

  // a row, or the item it fills, that runs an action; nothing when the action is ""
  component Click: MouseArea {
    id: click
    property string action
    anchors.fill: parent
    enabled: action !== ""
    hoverEnabled: enabled
    cursorShape: Qt.PointingHandCursor
    onClicked: root.activate(action)
    Component.onCompleted: root.clicks.push(click)
    Component.onDestruction: {
      root.clicks = root.clicks.filter(function(c) { return c !== click })
      if (root.focused === click) root.focused = null
    }
    Rectangle {
      anchors.fill: parent
      anchors.margins: -Style.space(3)
      visible: click.containsMouse || root.focused === click
      color: Util.alpha(root.ink, 0.08)
      radius: Style.space(4)
      border.width: root.focused === click ? 1 : 0
      border.color: root.ink
    }
  }

  // primary is filled with ink, the rest outlined; Stop is outlined in alert so it is never mistaken for anything else
  component Btn: Rectangle {
    id: btn
    property string label
    property string action
    property bool primary
    property bool halt
    visible: label !== ""
    implicitWidth: btnText.implicitWidth + Style.space(24)
    implicitHeight: btnText.implicitHeight + Style.space(10)
    width: implicitWidth
    height: implicitHeight
    color: primary ? root.ink : "transparent"
    radius: Style.space(4)
    border.width: primary ? 0 : 1
    border.color: halt ? root.alertTone : root.ruleTone
    opacity: action === "" ? 0.5 : 1
    Label {
      id: btnText
      anchors.centerIn: parent
      text: btn.label
      color: btn.primary ? Qt.rgba(root.bg.r, root.bg.g, root.bg.b, 1) : btn.halt ? root.alertTone : root.ink
    }
    Click { action: btn.action }
  }

  // the top of the page: the model, what runs it, and whether it is up
  component Hero: Column {
    property var h
    spacing: Style.space(4)
    Item {
      x: root.pad
      width: parent.width - 2 * root.pad
      height: nm.implicitHeight
      Label {
        id: nm
        width: Math.max(0, runState.x - Style.space(8))
        elide: Text.ElideRight
        text: h.name
        color: root.ink
        font.pixelSize: Style.font.title
      }
      Label {
        id: runState
        anchors.right: parent.right
        anchors.baseline: nm.baseline
        text: h.state || ""
        color: h.tone === "alert" ? root.alertTone : h.tone === "ink" ? root.ink : root.labelTone
      }
    }
    Chips { x: root.pad; width: parent.width - 2 * root.pad; items: h.chips || []; tone: root.valueTone; size: Style.font.caption }
  }
}
