# blockforge

**Say what you want. Watch the 3D scene build itself, object by object. Then keep talking until it's right, and share the scene as a URL.**

`blockforge` is an agent that mutates a live scene graph in the browser with validated tool calls. There is no "regenerate the whole scene" step. Every object arrives as one small, logged operation, and every edit animates the existing object in place.

![Lighthouse built by the agent](docs/lighthouse.jpg)

**21-second iterative-edit recording:** [`artifacts/iterative-edit.webm`](artifacts/iterative-edit.webm) — remix a shared scene, make the tower taller, add fog and warmer light, then flip to top-down and wireframe.

---

## Why this is different

Most prompt-to-3D demos are a single round trip: prompt in, mesh out, flicker, repeat. `blockforge` keeps a tiny JSON scene graph as the **single source of truth**. The agent only mutates it through eight zod-validated tools, and each mutation streams to the browser and is applied in place.

Two things make it forkable:

1. **The scene is a small JSON document** (`shared/scene.ts`).
2. **The document fits in a URL** — LZ-string, base64url, `#s=<payload>`. Open the link and the identical scene renders with **zero model calls**. Hit Remix and a fresh agent attaches to that scene.

```text
prompt ──► Strands agent ──► validated tool ──► scene graph ──► SSE op ──► React Three Fiber
                                                     │                        │
                                                     ├── runs/<id>.jsonl      ├── op rail
                                                     └── share URL (#s=…)     └── GLB export
```

---

## Quick start

```bash
npm install
npm run dev
```

- Client: <http://localhost:5173>
- Server: <http://localhost:8788>
- Vite proxies `/api` to the server. If port 5173 is already taken, Vite picks the next port; the app still works.

Open **Settings** (gear icon), pick a preset or paste any OpenAI-compatible base URL, add a key, and hit **Test connection**. The test makes one real `/chat/completions` call and prints the real response or the real error — e.g. `failed · HTTP 401 · 432ms · Missing or invalid bearer credential`.

### Defaults

| Setting | Default |
| --- | --- |
| Base URL | `https://api.particle.ai/v1` |
| Model | `deepseek-v4.1-flash` |
| Temperature | `0.3` (slider, 0–1.5) |
| Presets | Particle, LM Studio (`localhost:1234/v1`), Ollama (`localhost:11434/v1`), Gemini OpenAI-compatible |

![Settings panel](docs/settings.jpg)

Settings persist to `localStorage` under `blockforge.llm.v1`. The API key is **never** written to disk and never committed. It is base64-encoded into the `x-llm-config` header of each `/api/sessions/:id/message` and `/api/test-connection` request. Local runtimes can leave it empty.

---

## Stack

- Node 20+, TypeScript, Vite + React + `@react-three/fiber` + `@react-three/drei` + `three`.
- Hono server on `:8788`, SSE for the op stream.
- `zod` schemas shared with the client.
- `lz-string` for the share URL.

### A note on the Strands package

The brief named **Strands Agents TypeScript 1.70**. There is no such package on npm: the TypeScript SDK is published as **`@strands-agents/sdk`**, and the current version is **1.30.0**. (`strands-agents` on npm is an unrelated 0.0.1 placeholder.) I followed the current docs and used the current API:

```ts
import { Agent, tool } from '@strands-agents/sdk'
import { OpenAIModel } from '@strands-agents/sdk/models/openai'

const model = new OpenAIModel({
  api: 'chat',
  modelId: config.model,
  temperature: config.temperature,
  apiKey: config.apiKey,
  clientConfig: { baseURL: config.baseUrl },
})

const agent = new Agent({
  model,
  systemPrompt,
  tools,
  messages: session.messages,
  toolExecutor: 'sequential',
})
```

Tools are created with `tool({ name, description, inputSchema, callback })`. Each call is logged with full arguments to `runs/<runId>.jsonl`.

---

## The scene graph contract

`shared/scene.ts` defines one zod schema used by the agent tools, the server store, and the renderer. Nothing reaches the renderer without passing it.

```jsonc
{
  "meta":   { "title": "…", "palette": ["#rrggbb"], "environment": "beach|storm|night|studio" },
  "camera": { "position": [x, y, z], "target": [x, y, z], "fov": 42 },
  "lights": [{ "id": "…", "type": "directional|ambient|point", "intensity": 2.1, "color": "#…", "position": [x, y, z] }],
  "objects": [{
    "id": "o_…", "name": "tower", "parent": null,
    "primitive": "box|sphere|cylinder|cone|torus|plane|capsule",
    "position": [x, y, z], "rotation": [x, y, z], "scale": [x, y, z],
    "material": { "color": "#rrggbb", "roughness": 0.75, "metalness": 0, "emissive": "#…", "opacity": 1 }
  }],
  "fog": { "color": "#…", "near": 10, "far": 62 } // or null
}
```

Enforced limits:

- max **120** objects, max parent depth **3**, max **4** lights
- coordinates `[-40, 40]`, scale `[0.05, 20]`
- colour must be a 6-digit hex string
- every parent id must exist; cycles are rejected
- duplicate object ids are rejected

A rejected call returns the real zod path and message to the agent verbatim:

```json
{ "ok": false, "error": "scale must be >= 0.05", "path": "scale.1" }
```

### Tools

| Tool | What it does |
| --- | --- |
| `add_object` | Adds one object with name, primitive, optional parent, position, rotation, scale, material. Returns the new id. |
| `update_object` | Partial patch of position / rotation / scale / material (including partial material patches). |
| `remove_object` | Removes the object and its whole subtree. |
| `set_camera` | Orbit camera position, target and optional fov. |
| `set_environment` | Sets palette, fog and light rig from the `beach / storm / night / studio` preset table. |
| `set_lights` | Replaces the light list (max 4). |
| `rename_scene` | Sets the title. |
| `finish` | Ends the turn with a short reason. |

Successful calls return `{ ok: true, id?, objectCount }`. Failures return `{ ok: false, error, path }`.

**Why the tool schemas are loose, then strict:** the Strands tool schema is deliberately shape-loose (required fields, but no hex/min/max constraints) so malformed *values* reach the domain validator. That lets `blockforge` log the rejection, stream it to the op rail, and return the real zod message to the agent. If the SDK validated everything first, rejected calls would disappear before they could be shown or logged.

### Agent rules

The system prompt enforces incremental building: narrate one short clause per step, reuse ids, keep scenes under 60 objects, use hex colours, and make one-object edits literal — "make the tower 3 units taller" changes only the tower's `scale.y`, even if that leaves attached parts floating. Temperature is `0.3`. There is a hard ceiling of **70 tool calls per session** (rejected calls included); past it, non-`finish` tools are refused and the run is closed.

Second mode, **Critique**, sends the current scene JSON plus a render description derived from the live scene (composition, palette, lighting, occupied volume, object list) and asks for exactly 3 concrete improvements. The agent applies them as `update_object` / `add_object` / `remove_object` edits — no rebuild.

---

## Verification (real output)

All evidence lives in [`runs/`](runs/), [`artifacts/verify-report.json`](artifacts/verify-report.json), [`docs/`](docs/) and [`artifacts/lighthouse.glb`](artifacts/lighthouse.glb). The API key was supplied through the environment at run time and is not in any committed file.

### 1. Prompt (a): 10 objects, 13 ops, 9.7 s

```text
$ node /tmp/bf_run.mjs "A low-poly lighthouse on a cliff, stormy evening"
DONE {"stopReason":"finished","opCount":13,"objectCount":10,"elapsedMs":9685}
NAMES cliff_base[cylinder], cliff_top[cylinder], lighthouse_tower[cylinder],
      gallery_deck[cylinder], lamp_room[cylinder], roof[cone], keeper_hut[box],
      rock_1[sphere], rock_2[sphere], sea[plane]
```

The op log ([`runs/…s_5fe94746.jsonl`](runs/2026-12-25T18-54-20-937Z-s_5fe94746.jsonl)) is the real sequence: `set_environment` → cliff → tower → gallery → lamp room → roof → hut → rocks → sea → finish. One rejected sea call (`scale must be <= 20`) was corrected to scale 20 in the next call.

The UI run of the same prompt produced **13 objects / 16 ops**, including a 13-object version with a gallery, beam and hut window ([`runs/…s_07993015.jsonl`](runs/2026-12-25T18-54-38-963Z-s_07993015.jsonl)). `hasTower`, `hasLampRoom` and `hasBase` were all true; the full rail is in [`docs/lighthouse.jpg`](docs/lighthouse.jpg).

### 2. “Make the tower 3 units taller” — exactly one object changes

```json
// diff of the scene before/after
changed objects: 1
{
  "name": "tower",
  "before": { "scale": [2.4, 9, 2.4], "position": [0, 8.5, 0] },
  "after":  { "scale": [2.4, 12, 2.4], "position": [0, 8.5, 0] }
}
camera same: true   lights same: true   fog same: true
```

The only new ops were `update_object` and `finish`. The tower's height went from 9 to 12 units (+3), and the diff reports `changedObjectIds: ["tower"]`, `changedCount: 1`. See [`artifacts/verify-report.json`](artifacts/verify-report.json) → `checks.edit`.

### 3. Invalid calls rejected, logged, and corrected

The final session deliberately sent `"blue"` and a zero scale. The rail shows the rejected cards with the real zod path and message:

```text
OP 29 ERR add_object {"name":"color_probe", ..., "material":{"color":"blue"}}
  -> {"ok":false,"error":"color must be a 6-digit hex string like \"#F2B544\"","path":"material.color"}

OP 31 ERR add_object {"name":"scale_probe", ..., "scale":[1,0,1]}
  -> {"ok":false,"error":"scale must be >= 0.05","path":"scale.1"}
```

The agent then retried each with `#8896A0` and `[1,1,1]`, both `ok:true`, and finished. See [`runs/…s_07993015.jsonl`](runs/2026-12-25T18-54-38-963Z-s_07993015.jsonl) ops 29–33 and [`docs/rejection.jpg`](docs/rejection.jpg).

The UI drill counted **2 rejected cards in the rail** (`scale.0`, `scale.1`) and `recovered: true`; the committed final transcript adds the `material.color` probe, for **4 rejection cards** across the session.

### 4. GLB round trip: 14 objects → 14 meshes

```text
Export:   live scene = 14 objects   artifacts/lighthouse.glb = 63,428 bytes
Re-import: GLB meshes = 14          live objects = 14          match = true
```

The import is a real `GLTFLoader` parse of the downloaded binary; the rendered GLB mesh count is shown in the top bar and the import banner. See [`docs/glb-reimport.jpg`](docs/glb-reimport.jpg).

### 5. Share URL round trip: identical scene, zero model calls

```json
{
  "shared": true,
  "objects": 14,
  "ops": 0,
  "cameraEqual": true,
  "fogEqual": true,
  "lightsEqual": true,
  "objectsEqual": true,
  "apiRequestsAtSnapshot": [],
  "zeroModelCalls": true
}
```

The link was opened in a fresh browser context with **no API key in localStorage**. It rendered from the hash payload, showed `ops: 0`, and made **no `/api` requests at all** until Remix was clicked. The shared payload was 2,025 characters for 14 objects. See [`docs/shared.jpg`](docs/shared.jpg) and [`docs/share-panel.jpg`](docs/share-panel.jpg).

### 6. Prompt (c) — real op count and wall clock

```text
$ node /tmp/bf_run.mjs "A board game table with 4 chairs, warm room light"
DONE {"stopReason":"finished","opCount":19,"objectCount":16,"elapsedMs":21965}
NAMES table_top, table_pedestal, board_game, board_tiles, chair_n_seat,
      chair_n_back, chair_s_seat, chair_s_back, chair_e_seat, chair_e_back,
      chair_w_seat, chair_w_back, pendant_lamp, lamp_cord, piece_1, piece_2
```

**19 op calls · 16 objects · 22.0 s.** One rejected call: `board_tiles` had `scale.y = 0.04`, rejected at `scale.1` (`scale must be >= 0.05`), then corrected. Log: [`runs/…s_6172a433.jsonl`](runs/2026-12-25T18-56-45-147Z-s_6172a433.jsonl).

### Prompt runs, all four

| Prompt | Objects | Ops | Wall clock | Log |
| --- | --- | --- | --- | --- |
| (a) A low-poly lighthouse on a cliff, stormy evening | 10 | 13 | 9.7 s | [`…s_5fe94746`](runs/2026-12-25T18-54-20-937Z-s_5fe94746.jsonl) |
| (b) An isometric desk setup: monitor, keyboard, mug, plant | 12 | 16 | 13.1 s | [`…s_b8ee4114`](runs/2026-12-25T18-56-31-927Z-s_b8ee4114.jsonl) |
| (c) A board game table with 4 chairs, warm room light | 16 | 19 | 22.0 s | [`…s_6172a433`](runs/2026-12-25T18-56-45-147Z-s_6172a433.jsonl) |
| (d) A tiny island with a tree, 5 rocks and a boat | 11 | 13 | 12.1 s | [`…s_8f3b963b`](runs/2026-12-25T18-57-07-205Z-s_8f3b963b.jsonl) |

The iteration session ([`…s_07993015`](runs/2026-12-25T18-54-38-963Z-s_07993015.jsonl)) is the longest committed transcript: build, +3 tower edit, 3-improvement critique, and the deliberate rejection probes — **33 ops, 4 rejected calls, 17 objects at the end** (14 objects at export time, before the two probe objects).

### Iteration proof

- **Edit:** +3 units on the tower changed exactly the tower.
- **Critique:** 7 ops, 5 updates + 1 new object ("surf ring at the cliff base"), no rebuild.
- **Animation:** transforms lerp in `useFrame`; a 120 ms materialise fade on add; camera refit eased over 400 ms; object ids are stable, so the scene never remounts.

---

## Design notes

- **Rail:** 320 px dark `#12161B`, monospace 12 px op cards, 2 px left accent — green `#6FE3A8` adds, amber `#F2B544` edits, red `#FF6B6B` rejected calls.
- **Stage:** slate gradient sky per environment, a finite 1-unit grid at 0.08 opacity (no infinite haze), flat-shaded materials at roughness 0.75, soft key + rim light, 2048² shadow map.
- **Camera:** after every add/remove, a `Box3` of the live world group is refit with `dir` preserved and a 400 ms cubic ease. `set_camera` and shared scenes apply their stored camera exactly (no jump cut on open).
- **Top bar:** object count, op count and elapsed seconds are all computed from live state; imported GLB mesh counts replace the object count while in import view.
- **States:** empty, building, editing, exporting, error (real message), rejected call (visible in the rail with the zod path).

| | |
| --- | --- |
| ![Top-down](docs/topdown.jpg) | ![Wireframe](docs/wireframe.jpg) |
| ![Critique](docs/critique.jpg) | ![Rejection rail](docs/rejection.jpg) |

---

## Repo layout

```text
shared/scene.ts          zod scene graph, limits, environment presets
shared/protocol.ts       LLM config, stream events, examples, provider presets
server/index.ts          Hono, SSE, test-connection, session endpoints
server/agent.ts          Strands agent, 8 tools, system prompt, narration
server/mutations.ts      strict tool inputs + whole-scene validation
server/store.ts          in-memory sessions, 70-call ceiling
server/runs.ts           runs/<runId>.jsonl logging
client/App.tsx           state machine, SSE client, export/share/remix
client/scene/            R3F renderer, animated objects, camera refit, lights
client/components/       top bar, op rail, composer, settings, share
scripts/verify-ui.mjs    Playwright end-to-end verification (real output)
scripts/record-iteration.mjs  21 s recording
runs/*.jsonl             committed agent transcripts (full tool args)
artifacts/lighthouse.glb exported binary GLB (14 objects)
artifacts/iterative-edit.webm  21.3 s iterative edit recording
```

### Reproduce the verification

```bash
npm run dev
BF_API_KEY=... node scripts/verify-ui.mjs       # writes artifacts/verify-report.json + docs screenshots
BF_API_KEY=... node scripts/record-iteration.mjs
```

The scripts read the key from the environment only.

---

## Known limitations / non-goals

- No textures, UVs, mesh editing, physics, animation timeline, multiplayer, accounts, database or deployment. Flat materials and primitives only.
- Critique uses a **text render description** derived from the live scene, not a vision model call. That keeps it working with text-only OpenAI-compatible endpoints.
- GLB import is a viewer, not a re-editable conversion: it reports and renders the real mesh count, and **Back to live scene** returns to the JSON graph.
- The 70-call ceiling and a 40-add per-user-turn safety cap protect the session; the system prompt asks for smaller batches.
- `deepseek-v4.1-flash` occasionally emits a tool call with missing fields; those are rejected, surfaced in the rail, and corrected on the next call. The final prompt runs have only real value rejections.
- If port 5173 is occupied, Vite serves on 5174. The config still targets 5173.

## License

MITNC-1.1: MIT-style terms plus a No Capture clause.

Use, copy, modify, merge, publish, distribute and sell this freely, commercial use included.

It is not OSI open source. A lab that trains on public knowledge and then restricts public
research, or VIP-gates frontier models to a hand-picked few, is excluded from the license
until that conduct has been cured publicly for 30 consecutive days.

See [LICENSE](LICENSE) for the full text.
