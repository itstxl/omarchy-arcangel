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

let s = base(), v = M.build(s, {})
assert.equal(v.mark, "ready"); assert.deepEqual(acts(v), ["open", "stop"])
assert.ok(v.rows.some(r => r.type === "kv" && r.value === "89 tok/s"))
assert.equal(v.rows.filter(r => r.type === "recipe" && r.on).length, 1)
assert.equal(v.rows.find(r => r.type === "recipe" && !r.on).action, "setup|offload|b580")

s = base(); s.service.health = false; s.stats = null; v = M.build(s, {})
assert.equal(v.mark, "busy"); assert.deepEqual(acts(v), ["stop"])

s = base(); Object.assign(s.service, { active: "inactive", health: false }); s.stats = null; v = M.build(s, {})
assert.equal(v.mark, ""); assert.deepEqual(acts(v), ["start"]); assert.ok(!types(v).includes("meter"))

s = base(); Object.assign(s.service, { active: "failed", health: false }); v = M.build(s, {})
assert.equal(v.mark, "failed"); assert.deepEqual(acts(v), ["start", "log"])

// a server the service does not run (Docker): Open, but no Start or Stop
s = base(); s.service.active = "inactive"; v = M.build(s, {})
assert.equal(M.state(s), "external"); assert.deepEqual(acts(v), ["open"])

// never set up: the two recipes, each a Set up
s = base(); s.installed = null; Object.assign(s.service, { active: "inactive", health: false }); v = M.build(s, {})
assert.deepEqual(v.rows.filter(r => r.type === "recipe").map(r => r.action), ["setup|vram|b580", "setup|offload|b580"])

// offload on a machine with too little RAM is not offered
s = base(); s.ramGb = 16; v = M.build(s, {})
assert.equal(v.rows.find(r => r.type === "recipe" && r.name === "Offload").action, "")

// no checkout: one Set up button that clones
s = base(); s.repo = ""; s.cards = []; s.installed = null; s.detected = ""; v = M.build(s, {})
assert.deepEqual(acts(v), ["setup|vram|"])

// markup in a folder name stays text: the panel draws every Label as PlainText, and the view keeps it verbatim
s = base(); v = M.build(s, { view: "folder", browse: { path: "/home/u", parent: "/home", dirs: ["<img src=x>"] } })
assert.ok(v.rows.some(r => r.label === "<img src=x>"))

v = M.build(base(), { view: "agents" })
assert.deepEqual(v.rows.filter(r => r.type === "choice").map(r => r.action), ["set|agent|opencode", "", "", "", ""])
// two-card recipe: hidden with one card, offered with two, marked when installed (memory meter over both cards)
const b580d = Object.assign({}, b580, { recipes: b580.recipes.concat([{ setup: "dual", quant: "Q4_K_XL", kv: 4, ctx: 196608, status: "untested" }]) })
s = Object.assign(base(), { cards: [b580d], detectedCount: 1 }); v = M.build(s, {})
assert.ok(!v.rows.some(r => r.type === "recipe" && r.name === "Two cards"))
s = Object.assign(base(), { cards: [b580d], detectedCount: 2 }); v = M.build(s, {})
assert.equal(v.rows.find(r => r.type === "recipe" && r.name === "Two cards").action, "setup|dual|b580")
s = Object.assign(base(), { cards: [b580d], detectedCount: 2 })
s.installed = Object.assign({}, s.installed, { setup: "dual", model: "Inkling-2-Mini-UD-Q4_K_XL.gguf", ctx: 196608 })
s.gpu = Object.assign({}, s.gpu, { vramUsedGb: 21.4 }); v = M.build(s, {})
assert.ok(v.rows.find(r => r.type === "recipe" && r.name === "Two cards").on)
assert.equal(v.rows.find(r => r.type === "meter" && r.label === "memory, both cards").value, "21.4 GB / 24 GB")
assert.ok(JSON.stringify(v).includes("2 × Arc B580"))
// speculative decoding shows in every setup (offload too)
s = base(); s.installed = Object.assign({}, s.installed, { setup: "offload" }); v = M.build(s, {})
assert.ok(JSON.stringify(v).includes("DFlash2 + copy"))
console.log("model-test: ok")
