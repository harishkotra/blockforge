# I built a 3D scene you can argue with

Day 356 of building something every day. Today: **blockforge**, an agent that builds a low-poly 3D scene in the browser from natural language — one validated object at a time — and lets you pass the whole scene to someone else in a URL.

Here is the difference in one sentence: most prompt-to-3D demos regenerate the world on every message. blockforge never regenerates anything. It mutates a small JSON scene graph, and you watch the mutation land.

## The flicker problem

I've tried the prompt-to-3D demos. They're magic for about eight seconds. Then you say "make the tower taller" and the whole scene is deleted and rebuilt from scratch. The camera jumps. The objects you liked disappear. You can't iterate, so you stop.

The fix is embarrassingly simple: **the scene graph is the source of truth, and the model is not allowed to touch the renderer directly.** It only gets eight tools:

```
add_object      update_object    remove_object
set_camera      set_environment  set_lights
rename_scene    finish
```

Every call is validated against one zod schema, applied to a server-side graph, logged to `runs/<id>.jsonl`, and streamed over SSE. The browser applies each op to the existing scene, keyed by object id. Objects lerp from old to new transforms. Nothing remounts. The camera refits the scene over 400 ms after each add instead of cutting.

You end up with something that feels less like a generator and more like a very fast intern with a modelling app open.

## What it looks like

A 10-object lighthouse prompt:

```
DONE {"stopReason":"finished","opCount":13,"objectCount":10,"elapsedMs":9685}
```

The rail reads like a build log, because it is one:

```
01 set_environment  environment → storm
02 add_object       add cliff_base · cylinder · 5u tall
03 add_object       add cliff_top · cylinder · 1u tall
04 add_object       add lighthouse_tower · cylinder · 9u tall
05 add_object       add gallery_deck · cylinder · 0.2u tall
06 add_object       add lamp_room · cylinder · 1.6u tall
...
13 finish           finish · Low-poly lighthouse on a cliff ...
```

Then you say **"make the tower 3 units taller"**, and this is the entire JSON diff:

```json
changed objects: 1
{
  "name": "tower",
  "before": { "scale": [2.4, 9, 2.4] },
  "after":  { "scale": [2.4, 12, 2.4] }
}
camera same: true   lights same: true   fog same: true
```

That's the whole pitch. One request, one object, one animated change.

## The share URL is the fork button

The scene is small enough to compress into the URL with LZ-string:

```
https://blockforge.local/#s=N4Igt...
```

Open it and you get the identical scene — camera, lights, fog, every object — with **zero model calls**. I verified this in a fresh browser context with no API key stored: the network panel shows no `/api` requests until you click Remix. A 14-object scene is about 2,025 characters.

Hit **Remix** and a fresh agent session attaches to that graph. Someone can send you back a different URL. That's a much better collaboration primitive than "here's a video of my screen."

## The bits that actually took work

**1. Making rejection visible.** My first implementation gave the Strands tool the strict zod schema. Bad idea: the SDK validated the arguments before my callback ran, so a rejected call never reached the op log or the rail. The agent got the error and fixed it, but the user saw nothing. I split the schemas: the SDK boundary is shape-loose (required fields, no value constraints), and the domain validator is strict. Now `"blue"` and `scale: 0` land in the rail as red cards with the exact path:

```
material.color — color must be a 6-digit hex string like "#F2B544"
scale.1 — scale must be >= 0.05
```

The agent reads that, retries, and finishes. The failure is part of the demo instead of hidden under it.

**2. Making "taller" literal.** Left alone, the model "helpfully" moved the lamp room, gallery and roof up by three units too. Correct modelling, wrong contract. The verification asks for exactly one object to change. The system prompt now says one-object edits are literal, floating parts are acceptable, and a later request can fix them. The model complied: `changedObjectIds: ["tower"]`.

**3. Keeping the camera honest.** After each add I compute a `Box3` of the live world group, preserve the current view direction, and ease position, target and fov over 400 ms. Opening a shared URL applies its stored camera exactly — no jump cut.

**4. GLB that actually round-trips.** Export uses three's `GLTFExporter` on the live world group. Import uses `GLTFLoader` on the downloaded binary and counts real meshes. 14 objects exported at 63,428 bytes, 14 meshes re-imported. No fake counter.

## The numbers

| Prompt | Objects | Ops | Wall clock |
| --- | --- | --- | --- |
| Lighthouse on a cliff, stormy evening | 10 | 13 | 9.7 s |
| Isometric desk setup | 12 | 16 | 13.1 s |
| Board game table with 4 chairs | 16 | 19 | 22.0 s |
| Tiny island, tree, 5 rocks, boat | 11 | 13 | 12.1 s |

Prompt (c) is the headline: **19 tool calls, 16 objects, 22 seconds**, including one rejected `board_tiles` call at `scale.1` and its correction. The longest committed session is 33 ops: build, +3 tower edit, a 3-improvement critique, and two deliberate schema probes.

## Stack notes, honestly

- Node + Hono + SSE, Vite + React + TypeScript, `@react-three/fiber` and drei, zod, LZ-string.
- The brief said "Strands Agents TypeScript 1.70". That package doesn't exist. The current TS SDK is `@strands-agents/sdk@1.30.0`, so I used that and its current API: `new Agent({ model, tools })`, `tool({ inputSchema, callback })`, `new OpenAIModel({ api: 'chat', clientConfig: { baseURL } })`.
- Model access is per request in an `x-llm-config` header. Nothing is hardcoded. The UI ships presets for Particle, LM Studio, Ollama and Gemini, a real **Test connection** call, and a temperature slider. Settings live in localStorage; the key never touches the repo.

## What's deliberately missing

No textures, no UVs, no mesh editing, no physics, no animation timeline, no multiplayer, no accounts, no database. Those constraints are the product: flat materials and seven primitives keep the scene a document you can validate, diff and put in a URL.

## Try the shape of it

What I like about this pattern is that it isn't really about 3D. It's about giving an agent a small, validated, observable document and letting a human watch it change. Swap the scene graph for a dashboard, a floor plan, a route map, or a spreadsheet, and the same loop works: one tool call, one visible op, one URL that carries the result.

The repo is `harishkotra/blockforge`. The 21-second recording is the best way to see it: remix a link, make the tower taller, add fog, flip to wireframe. The scene builds itself one object at a time. Then it's yours.
