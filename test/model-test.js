// node test/model-test.js: Model.build over snapshots in every state, checking each view's rows and actions
const fs = require("fs"), path = require("path"), assert = require("assert")
const M = new Function(fs.readFileSync(path.join(__dirname, "..", "Model.js"), "utf8") + "; return { build, state, mark }")()

const b580 = { id: "b580", chip: "bmg_g21", vram: 12, name: "Arc B580 (12 GB)", recipes: [
  { setup: "vram", quant: "Q2_K_XL", kv: 4, ctx: 98304, status: "tested" },
  { setup: "offload", quant: "Q4_K_XL", kv: 4, ctx: 98304, layers: "0-5,18-23", status: "tested" }] }
const base = () => ({ version: "0.1.0", repo: "/r", detected: "b580", cards: [b580],
  installed: { card: "b580", setup: "vram", model: "Inkling-2-Mini-UD-Q2_K_XL.gguf", ctx: 98304, kv: 4, spec: "copy", dflash2: true },
  service: { active: "active", sub: "running", enabled: false, up: 60, health: true, port: 8082 },
  stats: { requests: 1, prompt_tokens: 30, completion_tokens: 209, gen_s: 2.3, gen_tok_s: 88.7, last_at: Date.now() / 1000,
    last: { gen_tok_s: 88.7, completion_tokens: 209, spec_drafted: 148, spec_accepted: 123 }, n_ctx: 98304, ctx_used: 238 },
  gpu: { temp: 48, vramTemp: 50, power: 38, fan: 0, vramUsedGb: 10.6 }, ramGb: 31, agents: ["opencode", "pi"], agent: "pi", folder: "/home/u/Work", folders: [] })
const acts = v => v.rows.filter(r => r.type === "acts").flatMap(r => r.items.map(i => i.action))
const types = v => v.rows.map(r => r.type)
const models = v => v.rows.filter(r => r.type === "modelChoice")
const model = (v, name) => models(v).find(r => r.name === name)
const recipes = (s, family = "inkling", customSetup = false) => M.build(s, { view: "model", family, customSetup })
const recipe = (v, name) => v.rows.find(r => r.type === "recipe" && r.name === name)

let s = base(), v = M.build(s, {})
assert.equal(v.mark, "ready"); assert.deepEqual(acts(v), ["open", "stop"])
assert.ok(v.rows.some(r => r.type === "kv" && r.value === "89 tok/s"))
assert.equal(model(v, "Inkling 2 Mini").action, "model|inkling")
assert.ok(!types(v).includes("recipe"))
assert.ok(recipe(recipes(s), "Full VRAM").on)
assert.equal(recipe(recipes(s), "Offload").action, "setup|offload|b580")

s = base(); s.service.health = false; s.stats = null; v = M.build(s, {})
assert.equal(v.mark, "busy"); assert.deepEqual(acts(v), ["stop"])

s = base(); Object.assign(s.service, { active: "inactive", health: false }); s.stats = null; v = M.build(s, {})
assert.equal(v.mark, ""); assert.deepEqual(acts(v), ["start"]); assert.ok(!types(v).includes("meter"))

s = base(); Object.assign(s.service, { active: "failed", health: false }); v = M.build(s, {})
assert.equal(v.mark, "failed"); assert.deepEqual(acts(v), ["start"])

// a server the service does not run (Docker): Open, but no Start or Stop
s = base(); s.service.active = "inactive"; v = M.build(s, {})
assert.equal(M.state(s), "external"); assert.deepEqual(acts(v), ["open"])

// never set up: the two recipes, each a Set up
s = base(); s.installed = null; Object.assign(s.service, { active: "inactive", health: false }); v = M.build(s, {})
assert.deepEqual(recipes(s).rows.filter(r => r.type === "recipe").map(r => r.action), ["setup|vram|b580", "setup|offload|b580"])

// offload on a machine with too little RAM is not offered
s = base(); s.ramGb = 16; v = recipes(s)
assert.equal(v.rows.find(r => r.type === "recipe" && r.name === "Offload").action, "")

// no checkout: one Set up button that clones
s = base(); s.repo = ""; s.cards = []; s.installed = null; s.detected = ""; v = M.build(s, {})
assert.deepEqual(models(v).map(r => r.action), ["model|inkling", "model|qwen4"])
assert.deepEqual(acts(recipes(s)), ["setup|vram|"])
assert.deepEqual(acts(recipes(s, "qwen4")), ["setup|q2|"])

// markup in a folder name stays text: the panel draws every Label as PlainText, and the view keeps it verbatim
s = base(); v = M.build(s, { view: "folder", browse: { path: "/home/u", parent: "/home", dirs: ["<img src=x>"] } })
assert.ok(v.rows.some(r => r.label === "<img src=x>"))

v = M.build(base(), { view: "agents" })
assert.deepEqual(v.rows.filter(r => r.type === "choice").map(r => r.action), ["set|agent|opencode", "", "", "", ""])
// two-card recipe: hidden with one card, offered with two, marked when installed (memory meter over both cards)
const b580d = Object.assign({}, b580, { recipes: b580.recipes.concat([{ setup: "dual", quant: "Q4_K_XL", kv: 4, ctx: 196608, status: "untested" }]) })
s = Object.assign(base(), { cards: [b580d], detectedCount: 1 }); v = recipes(s)
assert.ok(!v.rows.some(r => r.type === "recipe" && r.name === "Two cards"))
s = Object.assign(base(), { cards: [b580d], detectedCount: 2 }); v = recipes(s)
assert.equal(v.rows.find(r => r.type === "recipe" && r.name === "Two cards").action, "setup|dual|b580")
s = Object.assign(base(), { cards: [b580d], detectedCount: 2 })
s.installed = Object.assign({}, s.installed, { setup: "dual", model: "Inkling-2-Mini-UD-Q4_K_XL.gguf", ctx: 196608 })
s.gpu = Object.assign({}, s.gpu, { vramUsedGb: 21.4 }); v = M.build(s, {})
assert.ok(recipe(recipes(s), "Two cards").on)
assert.equal(v.rows.find(r => r.type === "meter" && r.label === "memory, both cards").value, "21.4 GB / 24 GB")
assert.ok(JSON.stringify(v).includes("2 × Arc B580"))
// speculative decoding shows in every setup (offload too)
s = base(); s.installed = Object.assign({}, s.installed, { setup: "offload" }); v = M.build(s, {})
assert.ok(JSON.stringify(v).includes("DFlash2 + copy"))
// models: Qwen4 recipes from cards-qwen4.tsv; switching between models set up before
const q4b580 = { id: "b580", recipes: [{ setup: "q2", quant: "UD-Q2_K_XL", ctx: 98304, kv: 8, status: "tested" },
  { setup: "q4", quant: "UD-Q4_K_XL", ctx: 98304, kv: 4, status: "tested" }] }
// Inkling running, Qwen4 never set up: Set up › opens its recipes
s = Object.assign(base(), { q4cards: [q4b580], q4dual: false, saved: { inkling: { model: "Inkling-2-Mini-UD-Q2_K_XL.gguf", present: true, ctx: 98304, kv: 4 } } })
v = M.build(s, {})
assert.ok(model(v, "Inkling 2 Mini").on); assert.equal(model(v, "Qwen4-35B-A3B").action, "model|qwen4")
v = M.build(s, { view: "model", family: "qwen4" })
assert.deepEqual(v.rows.filter(r => r.type === "recipe").map(r => r.action), ["setup|q2|b580", "setup|q4|b580"])
assert.deepEqual(v.rows.filter(r => r.type === "recipe").map(r => r.label), ["Set up", "Set up"])
// Qwen4 set up before: Switch, at once
s.saved.qwen4 = { model: "Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf", present: true, setup: "q4", ctx: 98304, kv: 4 }
v = M.build(s, {})
assert.equal(model(v, "Qwen4-35B-A3B").action, "switch|qwen4")
assert.equal(model(v, "Qwen4-35B-A3B").note, "Ready to switch")
assert.ok(models(M.build(s, { switching: "qwen4" })).every(r => !r.action))
// ...unless its file is gone
s.saved.qwen4.present = false; v = M.build(s, {})
assert.equal(model(v, "Qwen4-35B-A3B").action, "model|qwen4")
// Qwen4 running: its name, its recipes in Setup (the other quant a Switch), Inkling a Switch back
s = Object.assign(base(), { q4cards: [q4b580], q4dual: true, detectedCount: 1, saved: { inkling: { model: "Inkling-2-Mini-UD-Q2_K_XL.gguf", present: true } } })
s.installed = { card: "b580", setup: "q4", family: "qwen4", tp: false, route: "", model: "Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf", ctx: 98304, kv: 4, spec: "copy" }
v = M.build(s, {})
assert.equal(v.hero.name, "Qwen4-35B-A3B"); assert.ok(JSON.stringify(v.hero).includes("UD-Q4_K_XL\""))
assert.ok(JSON.stringify(v.hero).includes("MTP + copy drafting"))
assert.equal(model(v, "Inkling 2 Mini").action, "switch|inkling")
v = recipes(s, "qwen4")
assert.ok(recipe(v, "Q4").on); assert.equal(recipe(v, "Q2").action, "setup|q2|b580"); assert.equal(recipe(v, "Q2").label, "Switch")
assert.ok(!recipe(v, "Q2, two cards"))  // one card
// two cards: the two-card Qwen4 recipes, and the installed one marked
s.detectedCount = 2; s.installed.tp = true; v = recipes(s, "qwen4", true)
assert.ok(recipe(v, "Q4, two cards").on); assert.ok(!recipe(v, "Q4").on); assert.equal(recipe(v, "Q2, two cards").action, "setup-custom|q2-dual|b580")
assert.equal(recipe(recipes(s, "qwen4"), "Q2, two cards").action, "")
// Qwen4 on two cards (tp): the memory meter counts both cards, as with Inkling's dual setup
s.gpu = Object.assign({}, s.gpu, { vramUsedGb: 21.9 }); v = M.build(s, {})
assert.equal(v.rows.find(r => r.type === "meter" && r.label === "memory, both cards").value, "21.9 GB / 24 GB")
s.installed.tp = false; v = M.build(s, {})
assert.equal(v.rows.find(r => r.type === "meter" && r.label === "card memory").value, "21.9 GB / 12 GB")
// too little RAM for Q4
s = Object.assign(base(), { q4cards: [q4b580], ramGb: 24 }); v = M.build(s, { view: "model", family: "qwen4" })
assert.equal(recipe(v, "Q4").action, ""); assert.equal(recipe(v, "Q2").action, "setup|q2|b580")
// Saved models stay visible even when detection or checkout metadata is missing.
s = base()
s.cards = []
s.q4cards = []
s.saved = { qwen4: { present: true } }
v = M.build(s, {})
assert.equal(model(v, "Qwen4-35B-A3B").action, "switch|qwen4")

// Docker with a service-managed Compose project swaps saved recipes and uses an explicit setup path.
s = Object.assign(base(), { q4cards: [q4b580], dockerManaged: true, saved: { inkling: { present: true } } })
s.installed = Object.assign({}, s.installed, { route: "docker", family: "qwen4", setup: "q4" })
v = M.build(s, {})
assert.ok(model(v, "Qwen4-35B-A3B").on)
assert.equal(model(v, "Inkling 2 Mini").action, "switch|inkling")
assert.equal(recipe(recipes(s, "qwen4"), "Q2").action, "setup-custom|q2|b580")
s.service.active = "inactive"
assert.ok(models(M.build(s, {})).every(r => !r.action))
s.dockerManaged = false
assert.equal(models(M.build(s, {})).length, 0)
console.log("model-test: ok")
