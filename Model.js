// What the ArcAngel widget shows, as data: the backend's snapshot and the widget's ui state in, a view out.
// Panel.qml draws the view and turns its actions ("verb|arg|arg") into backend verbs. No Qt, no side effects.
// The shape (a snapshot in, rows and actions out, tones picked by contrast) follows 0xSero's omarchy-local-ai.

function ctx(n) { return n >= 1024 ? Math.round(n / 1024) + "K" : String(n || 0) }
function gb(n) { return (Math.round((n || 0) * 10) / 10) + " GB" }
function k(n) {
  n = n || 0
  return n >= 1e6 ? Math.round(n / 1e5) / 10 + "M" : n >= 1e3 ? Math.round(n / 100) / 10 + "K" : String(n)
}
function dur(s) {
  s = Math.max(0, Math.round(s || 0))
  return s < 60 ? s + "s" : s < 3600 ? Math.floor(s / 60) + "m" : Math.floor(s / 3600) + "h " + Math.floor(s % 3600 / 60) + "m"
}
function ago(t) {
  var s = Date.now() / 1000 - (t || 0)
  return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + "m ago" : s < 86400 ? Math.floor(s / 3600) + "h ago" : Math.floor(s / 86400) + "d ago"
}
function home(dir) { return (dir || "").replace(/^\/home\/[^\/]+/, "~") }
function find(list, key, v) { return (list || []).filter(function(x) { return x[key] === v })[0] || null }
function parse(text) { try { return JSON.parse(text) } catch (e) { return null } }

// APCA-W3 0.1.9 lightness contrast (Lc) of text on a background, from omarchy-local-ai: every text and line colour is
// picked by the Lc it must reach on the panel's surface, so any theme stays readable
function lum(c) { return 0.2126729 * Math.pow(c.r, 2.4) + 0.7151522 * Math.pow(c.g, 2.4) + 0.072175 * Math.pow(c.b, 2.4) }
function apca(text, bg) {
  var t = lum(text), b = lum(bg)
  if (t < 0.022) t += Math.pow(0.022 - t, 1.414)
  if (b < 0.022) b += Math.pow(0.022 - b, 1.414)
  if (Math.abs(b - t) < 0.0005) return 0
  var s = b > t ? (Math.pow(b, 0.56) - Math.pow(t, 0.57)) * 1.14 : (Math.pow(b, 0.65) - Math.pow(t, 0.62)) * 1.14
  return Math.abs(s) < 0.1 ? 0 : (s > 0 ? s - 0.027 : s + 0.027) * 100
}
function mix(a, b, t) { return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: 1 } }
function over(c, bg) { var a = c.a === undefined ? 1 : c.a; return mix(bg, c, a) }
function reach(from, to, bg, target) {
  if (Math.abs(apca(from, bg)) >= target) return mix(from, from, 0)
  if (Math.abs(apca(to, bg)) < target) return mix(to, to, 0)
  var lo = 0, hi = 1
  for (var i = 0; i < 24; i++) {
    var m = (lo + hi) / 2
    if (Math.abs(apca(mix(from, to, m), bg)) >= target) hi = m
    else lo = m
  }
  return mix(from, to, hi)
}
var LC = { ink: 90, value: 80, label: 60, rule: 15, alert: 60 }
function tones(ink, bg, surface, urgent) {
  var card = over(surface, bg), white = { r: 1, g: 1, b: 1 }, black = { r: 0, g: 0, b: 0 }
  var far = Math.abs(apca(white, card)) > Math.abs(apca(black, card)) ? white : black
  var top = reach(over(ink, bg), far, card, LC.ink)
  return { ink: top, value: reach(card, top, card, LC.value), label: reach(card, top, card, LC.label),
    rule: reach(card, top, card, LC.rule), alert: reach(urgent, top, card, LC.alert) }
}

var AGENT_NAMES = { opencode: "OpenCode", pi: "pi", omp: "omp", crush: "Crush", hermes: "Hermes" }
var MODEL_NAMES = { inkling: "Inkling 2 Mini", qwen4: "Qwen4-35B-A3B" }
var MODEL_NOTES = {
  inkling: "by Thinking Machines Lab: a compact mixture of experts, all on the card",
  qwen4: "by Qwen: 35B mixture of experts (3B active), its experts in system RAM with a cache on the card; needs 32 GB+ of RAM"
}
var SETUP_NAMES = { vram: "Full VRAM", offload: "Offload", dual: "Two cards", q2: "Q2", q4: "Q4",
  "q2-dual": "Q2, two cards", "q4-dual": "Q4, two cards" }
var SETUP_NOTES = {
  vram: "everything on the card: fastest, with speculative decoding",
  offload: "a larger quant, some experts in system RAM: better answers, slower, needs ~32 GB RAM",
  dual: "experimental: the model split across both cards, a larger quant and more context",
  q2: "the faster quant: ~13 GB of experts in system RAM",
  q4: "better answers at ~90% of Q2's speed: ~20 GB of experts in system RAM, 48 GB of RAM recommended",
  "q2-dual": "experimental: split across both cards, each caching twice the experts",
  "q4-dual": "experimental: split across both cards, each caching twice the experts"
}
// the least RAM (GB) a Qwen4 recipe is offered with, as install.sh warns
var Q4_RAM = { q2: 20, q4: 28 }

// the model the installed setup runs ("inkling" when unknown, as before Qwen4)
function family(s) { return ((s.installed || {}).family) || "inkling" }

// cards the setup runs on (the two-card setup: two of the same card)
function cardCount(s) {
  var i = s.installed || {}
  return (i.setup === "dual" || i.tp || s.detectedCount >= 2) ? 2 : 1
}

// what the service is doing: ready (answering), loading (running, model not loaded yet), failed, stopped,
// external (a server answers but the service is not running it: Docker, or by hand), none (never set up)
function state(s) {
  var v = s.service || {}
  if (v.health) return v.active === "active" ? "ready" : "external"
  if (v.active === "failed") return "failed"
  if (v.active === "active" || v.active === "activating" || v.active === "reloading") return "loading"
  if (v.active === "deactivating") return "stopping"
  return s.installed ? "stopped" : "none"
}

// the bar mark: failed, busy, ready or idle
function mark(s) {
  var st = state(s || {})
  if (st === "failed") return "failed"
  if (st === "loading" || st === "stopping") return "busy"
  return st === "ready" || st === "external" ? "ready" : ""
}

var STATE_TEXT = { ready: "Running", external: "Running outside the service", loading: "Loading the model…",
  stopping: "Stopping…", failed: "Failed", stopped: "Stopped", none: "Not set up" }

// the card this machine has (detected), else the installed one
function card(s) {
  return find(s.cards, "id", s.detected) || find(s.cards, "id", (s.installed || {}).card) || null
}

function recipeFacts(r) {
  var f = [{ icon: "weights", text: r.quant }, { icon: "context", text: ctx(r.ctx) + " context" }, { icon: "memory", text: r.kv + "-bit KV" }]
  if (r.status === "untested") f.push({ icon: "", text: "untested" })
  return f
}

function hero(s) {
  var i = s.installed, st = state(s), c = card(s)
  var chips = []
  var q = family(s) === "qwen4"
  if (c) chips.push({ icon: "gpu", text: (i && (i.setup === "dual" || i.tp) ? "2 × " : "") + c.name })
  if (i) {
    chips.push({ icon: "weights", text: (i.model || "").replace(/^(Inkling-2-Mini|Qwen4-35B-A3B)-/, "").replace(/-\d{5}-of-\d{5}/, "").replace(/\.gguf$/, "") })
    if (i.ctx) chips.push({ icon: "context", text: ctx(i.ctx) })
    if (i.kv) chips.push({ icon: "memory", text: i.kv + "-bit KV" })
    if (q) chips.push({ icon: "speed", text: "MTP" + (i.spec === "copy" ? " + copy drafting" : " drafting") })
    else if (i.dflash2 || i.spec) chips.push({ icon: "speed", text: i.dflash2 ? "DFlash2" + (i.spec === "copy" ? " + copy" : "") : "copy drafting" })
    if (i.setup === "offload") chips.push({ icon: "", text: "offload" })
    if (i.setup === "dual" || i.tp) chips.push({ icon: "", text: "two cards · experimental" })
  }
  return { name: MODEL_NAMES[family(s)], chips: chips, state: STATE_TEXT[st], tone: st === "failed" ? "alert" : st === "ready" || st === "external" ? "ink" : "label" }
}

function statsRows(s) {
  var t = s.stats, rows = []
  if (!t) return rows
  var last = t.last
  if (last) {
    rows.push({ type: "kv", label: "last answer", value: Math.round(last.gen_tok_s) + " tok/s",
      note: k(last.completion_tokens) + " tokens · " + ago(t.last_at) +
        (last.spec_drafted ? " · " + Math.round(100 * last.spec_accepted / Math.max(1, last.spec_drafted)) + "% of drafts kept" : "") })
  }
  if (t.requests > 0) rows.push({ type: "kv", label: "since start", value: (t.gen_tok_s ? Math.round(t.gen_tok_s) + " tok/s" : "–"),
    note: t.requests + (t.requests === 1 ? " answer · " : " answers · ") + k(t.completion_tokens) + " tokens out · " + k(t.prompt_tokens) + " in" })
  if (t.n_ctx) rows.push({ type: "meter", label: "context", value: k(t.ctx_used) + " / " + ctx(t.n_ctx), frac: Math.min(1, t.ctx_used / t.n_ctx) })
  return rows
}

function gpuRows(s) {
  var g = s.gpu || {}, c = card(s), rows = []
  if (c && g.vramUsedGb) {
    var n = (s.installed || {}).setup === "dual" ? 2 : 1, cap = c.vram * n
    rows.push({ type: "meter", label: n === 2 ? "memory, both cards" : "card memory", value: gb(g.vramUsedGb) + " / " + cap + " GB",
      frac: Math.min(1, g.vramUsedGb / cap) })
  }
  var f = []
  if (g.temp !== null && g.temp !== undefined) f.push({ icon: "temp", text: g.temp + "°C" + (g.vramTemp ? " · memory " + g.vramTemp + "°C" : "") })
  if (g.power !== null && g.power !== undefined) f.push({ icon: "power", text: g.power + " W" })
  if (g.fan) f.push({ icon: "fan", text: g.fan + " rpm" })
  if (f.length) rows.push({ type: "chips", items: f })
  return rows
}

// a model's recipes for a card: Inkling's from cards.tsv, Qwen4's from cards-qwen4.tsv (with two-card variants when
// the checkout has them), each { setup, quant, ctx, kv, status }
function recipesFor(s, c, fam) {
  if (fam !== "qwen4") return c.recipes || []
  var q = find(s.q4cards, "id", c.id), list = q ? q.recipes : []
  if (s.q4dual) list = list.concat(list.map(function(r) { return Object.assign({}, r, { setup: r.setup + "-dual" }) }))
  return list
}

// whether a recipe is the one installed
function isOn(s, c, fam, setup) {
  var i = s.installed
  if (!i || i.card !== c.id || family(s) !== fam) return false
  return fam === "qwen4" ? (i.tp ? i.setup + "-dual" : i.setup) === setup : i.setup === setup
}

// the recipes for the card: the installed one marked, the others offered as a switch. Two-card recipes only show with
// two of the card (or when one is installed).
function recipeRows(s, c, fam) {
  fam = fam || family(s)
  var rows = [], i = s.installed, same = !!i && family(s) === fam
  recipesFor(s, c, fam).forEach(function(r) {
    var on = isOn(s, c, fam, r.setup)
    if (/dual/.test(r.setup) && !on && cardCount(s) < 2) return
    var base = r.setup.replace(/-dual$/, ""), why = ""
    if (r.setup === "offload" && s.ramGb && s.ramGb < 28) why = "needs ~32 GB of RAM; this machine has " + s.ramGb + " GB"
    if (Q4_RAM[base] && s.ramGb && s.ramGb < Q4_RAM[base]) why = "needs at least " + Q4_RAM[base] + " GB of RAM; this machine has " + s.ramGb + " GB"
    rows.push({ type: "recipe", name: SETUP_NAMES[r.setup], note: SETUP_NOTES[r.setup], facts: recipeFacts(r), on: on, unfit: why,
      label: on ? "" : same ? "Switch" : "Set up", action: on || why ? "" : "setup|" + r.setup + "|" + c.id })
  })
  return rows
}

// the models: the one running marked; another set up before switches at once (its setup kept), else Set up › shows its
// recipes. None for Docker, whose model is chosen in the checkout's .env.
function modelRows(s, c) {
  var rows = [], i = s.installed || {}, cur = family(s)
  if (i.route) return rows
  ;["inkling", "qwen4"].forEach(function(f) {
    if (f === "qwen4" && !recipesFor(s, c, f).length) return
    var on = f === cur, k = (s.saved || {})[f], facts = [], note = MODEL_NOTES[f], label = "", action = ""
    if (k) {
      facts.push({ icon: "weights", text: (k.model || "").replace(/^(Inkling-2-Mini|Qwen4-35B-A3B)-/, "").replace(/-\d{5}-of-\d{5}/, "").replace(/\.gguf$/, "") })
      if (k.ctx) facts.push({ icon: "context", text: ctx(k.ctx) + " context" })
      if (k.kv) facts.push({ icon: "memory", text: k.kv + "-bit KV" })
      if (k.tp) facts.push({ icon: "", text: "two cards" })
    }
    if (!on) {
      if (k && k.present) { label = "Switch"; action = "switch|" + f }
      else { label = "Set up ›"; action = "model|" + f; if (k) note = "its model file is gone: set it up again" }
    }
    rows.push({ type: "recipe", name: MODEL_NAMES[f], note: note, facts: facts, on: on, label: label, action: action })
  })
  return rows.length > 1 ? rows : []
}

function agentRows(s) {
  var rows = []
  if (!(s.agents || []).length) {
    rows.push({ type: "text", label: "No supported agent is installed. ArcAngel serves the OpenAI chat API: OpenCode, pi, omp, Crush and Hermes work with it." })
    return rows
  }
  rows.push({ type: "pick", label: "agent", value: AGENT_NAMES[s.agent] || s.agent, action: "agents" })
  rows.push({ type: "pick", label: "folder", value: home(s.folder), action: "folder" })
  return rows
}

function homeView(s, ui) {
  var st = state(s), c = card(s), rows = []
  var v = { title: "ARCANGEL", version: s.version || "", mark: mark(s), rows: rows }
  if (ui.problem) rows.push({ type: "error", label: ui.problem })
  else if (ui.pollProblem) rows.push({ type: "error", label: ui.pollProblem })
  if (ui.notice) rows.push({ type: "notice", label: ui.notice })

  if (!s.repo && !s.installed) {
    rows.push({ type: "text", label: "ArcAngel runs Inkling 2 Mini and Qwen4-35B-A3B on Intel Arc cards with its own SYCL engine. Set up clones it into ~/.local/src/arcangel, builds it for your card, downloads the model and adds a systemd user service. It asks for your password only to install packages." })
  }
  if (!c) {
    rows.push({ type: "error", label: s.repo ? "No supported Intel Arc card found (cards.tsv lists the B570, B580, B50, B60, B70 and 140V)." : "No ArcAngel checkout yet: Set up clones one, then detects the card." })
    if (!s.repo) rows.push({ type: "acts", items: [{ label: "Set up ArcAngel ›", action: "setup|vram|", primary: true }] })
    return v
  }

  v.hero = hero(s)
  if (st === "none") {
    rows.push({ type: "sec", label: "Inkling 2 Mini on the " + c.name })
    rows = rows.concat(recipeRows(s, c, "inkling"))
    var qr = recipeRows(s, c, "qwen4")
    if (qr.length) { rows.push({ type: "sec", label: "Qwen4-35B-A3B on the " + c.name }); rows = rows.concat(qr) }
    v.rows = rows
    return v
  }

  var acts = []
  if (st === "ready" || st === "external") acts.push({ label: "Open " + (AGENT_NAMES[s.agent] || "agent") + " ›", action: s.agent ? "open" : "", primary: true })
  if (st === "stopped" || st === "failed") acts.push({ label: st === "failed" ? "Start again" : "Start", action: "start", primary: true })
  if (st === "ready" || st === "loading") acts.push({ label: "Stop", action: "stop", halt: true })
  if (st === "failed") acts.push({ label: "Log", action: "log" })
  rows.push({ type: "acts", items: acts })
  if (st === "loading") rows.push({ type: "text", label: "Loading takes about a minute: the weights go to the card and the kernels warm up." })
  if (st === "external") rows.push({ type: "text", label: "A server answers on port " + (s.service || {}).port + " but the arcangel service is not running it (Docker, or started by hand), so Start and Stop are not offered here." })

  if (st === "ready" || st === "external") {
    var sr = statsRows(s)
    if (sr.length) { rows.push({ type: "sec", label: "Speed" }); rows = rows.concat(sr) }
    else if (!s.stats) rows.push({ type: "text", label: "Speed shows once ArcAngel is updated and restarted (its server reports /stats from 2026-11-29)." })
  }
  if (st !== "stopped" && st !== "none") {
    var gr = gpuRows(s)
    if (gr.length) { rows.push({ type: "sec", label: "Card" }); rows = rows.concat(gr) }
  }
  rows.push({ type: "sec", label: "Agent" })
  rows = rows.concat(agentRows(s))
  var mr = modelRows(s, c)
  if (mr.length) { rows.push({ type: "sec", label: "Model" }); rows = rows.concat(mr) }
  rows.push({ type: "sec", label: "Setup" })
  rows = rows.concat(recipeRows(s, c))
  rows.push({ type: "links", items: [
    { label: (s.service || {}).enabled ? "Starts at login ✓" : "Start at login", action: "enable|" + ((s.service || {}).enabled ? "off" : "on") },
    { label: "Log", action: "log" }, { label: "Site", action: "url|https://github.com/itstxl/arcangel" }] })
  v.rows = rows
  return v
}

function agentsView(s, ui) {
  var rows = [{ type: "text", label: "The agent Open starts, in a terminal, pointed at ArcAngel. Its own config is not changed. Claude Code and Codex need the Anthropic and Responses APIs, which ArcAngel does not serve." }]
  ;["opencode", "pi", "omp", "crush", "hermes"].forEach(function(a) {
    var has = (s.agents || []).indexOf(a) >= 0
    rows.push({ type: "choice", label: AGENT_NAMES[a], note: has ? "" : "not installed", on: s.agent === a, action: has && s.agent !== a ? "set|agent|" + a : "" })
  })
  return { title: "ARCANGEL", back: true, where: "Agent", mark: mark(s), rows: rows }
}

function folderView(s, ui) {
  var b = ui.browse, rows = []
  if (!b) return { title: "ARCANGEL", back: true, where: "Folder", mark: mark(s), rows: [{ type: "text", label: "…" }] }
  rows.push({ type: "kv", label: "in", value: home(b.path) })
  rows.push({ type: "acts", items: [{ label: "Use this folder", action: "usefolder|" + encodeURIComponent(b.path), primary: true }] })
  var recent = (s.folders || []).filter(function(f) { return f !== b.path }).slice(0, 4)
  if (recent.length && b.path === ui.browseStart) {
    rows.push({ type: "sec", label: "Recent" })
    recent.forEach(function(f) { rows.push({ type: "choice", label: home(f), action: "usefolder|" + encodeURIComponent(f) }) })
    rows.push({ type: "sec", label: "Folders" })
  }
  if (b.parent) rows.push({ type: "choice", label: "‹ " + home(b.parent), action: "browse|" + encodeURIComponent(b.parent) })
  ;(b.dirs || []).forEach(function(d) { rows.push({ type: "choice", label: d, action: "browse|" + encodeURIComponent(b.path.replace(/\/$/, "") + "/" + d) }) })
  return { title: "ARCANGEL", back: true, where: "Folder", mark: mark(s), rows: rows }
}

// a model not set up yet: its recipes for the card, each a Set up
function modelView(s, ui) {
  var f = ui.family === "qwen4" ? "qwen4" : "inkling", c = card(s), rows = []
  var v = { title: "ARCANGEL", back: true, where: MODEL_NAMES[f], mark: mark(s), rows: rows }
  if (ui.problem) rows.push({ type: "error", label: ui.problem })
  rows.push({ type: "text", label: MODEL_NOTES[f] + ". Set up runs ArcAngel's installer in a terminal: it downloads the model (and builds the engine if needed); the current model's setup is kept for switching back." })
  if (!c) return v
  v.rows = rows.concat(recipeRows(s, c, f))
  return v
}

function build(s, ui) {
  s = s || {}
  ui = ui || {}
  if (!s.service) return { title: "ARCANGEL", mark: "", rows: [{ type: "text", label: ui.pollProblem || "…" }] }
  if (ui.view === "agents") return agentsView(s, ui)
  if (ui.view === "folder") return folderView(s, ui)
  if (ui.view === "model") return modelView(s, ui)
  return homeView(s, ui)
}
