**1/**
Every prompt-to-3D demo regenerates the whole scene on every message. It flickers, the camera jumps, and you can't iterate.

I built blockforge: an agent that mutates a live 3D scene one validated object at a time — then puts the whole scene in a URL.

**2/**
The model never touches the renderer. It gets 8 tools:

add / update / remove object
set camera / environment / lights
rename scene
finish

Every call is zod-validated, applied to a JSON scene graph, logged, and streamed to the browser as one op card.

**3/**
Watch it build:

```
01 set_environment  environment → storm
02 add_object       add cliff_base · cylinder · 5u tall
04 add_object       add lighthouse_tower · cylinder · 9u tall
06 add_object       add lamp_room · cylinder · 1.6u tall
13 finish
```

10 objects. 13 ops. 9.7 seconds.

**4/**
Then the edit that sold me on the architecture:

"make the tower 3 units taller"

```json
changed objects: 1
tower scale.y: 9 → 12
camera same: true
lights same: true
```

Nothing remounts. The tower lerps to its new height. No regeneration.

**5/**
Rejected tool calls are visible, not hidden.

`"blue"` → `material.color — must be a 6-digit hex string`
`scale 0` → `scale.1 — must be >= 0.05`

Red cards in the rail, exact zod path, agent retries and finishes.

**6/**
The scene is small enough to fit in the URL (LZ-string).

Open the link: identical scene, camera, fog. Zero model calls. 14 objects = ~2,025 chars.

Hit Remix: a fresh agent attaches to that graph. Send back a different URL. That's the fork button.

**7/**
GLB actually round-trips:

14 objects exported → 63,428 bytes → 14 meshes re-imported.

Real GLTFExporter, real GLTFLoader, real count in the top bar.

**8/**
Prompt (c): "A board game table with 4 chairs, warm room light"

19 tool calls, 16 objects, 22.0 seconds.

Prompt (d): tiny island, tree, 5 rocks, boat — 11 objects, 13 ops, 12.1s.

**9/**
Stack: Node + Hono + SSE, Vite + React + three + @react-three/fiber, zod, LZ-string.

The brief said Strands TS 1.70. That package doesn't exist — the current SDK is @strands-agents/sdk 1.30.0, so I used that and its current Agent/tool/OpenAIModel API.

**10/**
21-second recording: remix a shared link, make the tower taller, add fog, flip to top-down + wireframe.

Repo: harishkotra/blockforge

Say it. Watch it build. Share the link. 🔨
