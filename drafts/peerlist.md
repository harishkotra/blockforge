**blockforge — build a 3D scene by talking to it, then share the scene as a URL**

Most prompt-to-3D tools are a slot machine: pull the lever, get a whole new world, lose the one you liked. I wanted the opposite — a scene you can iterate on out loud.

**blockforge** keeps a small JSON scene graph as the source of truth. An agent builds and edits it through eight validated tools. Every mutation streams to the browser and is applied in place, so you watch a lighthouse gain a tower, then a lamp room, then fog, then a rock base — one op at a time.

What's in it:

→ One action per op, visible in a 320px op rail with the exact tool, args and timing
→ 120ms materialise fade on add, lerped transforms on edit, 400ms camera refit — never a remount or a jump cut
→ Zod-validated scene contract, shared by agent, server and renderer. Bad calls return the real path + message to the model and show up as red cards in the rail
→ "Make the tower 3 units taller" changes exactly one object (`scale.y 9 → 12`), verified with a JSON diff
→ Critique mode: send the current scene + a render description, get 3 concrete improvements applied as edits
→ Export a real GLB and re-import it: 14 objects out, 14 meshes back
→ Share the whole scene compressed into the URL. Opening it renders camera, lights, fog and objects identically with **zero model calls**. Remix attaches a fresh agent
→ Orbit / top-down / wireframe, and a settings panel with LM Studio, Ollama, Gemini and custom OpenAI-compatible endpoints, a real Test Connection call and a temperature slider. Config is per-request; keys never touch the repo

Real numbers from the committed run logs:

• Lighthouse: 10 objects, 13 ops, 9.7s
• Desk setup: 12 objects, 16 ops, 13.1s
• Board game table: 16 objects, 19 ops, 22.0s
• Island: 11 objects, 13 ops, 12.1s
• GLB round trip: 14 → 14 meshes, 63,428 bytes

Built with Node + Hono + SSE, Vite + React + three + @react-three/fiber, zod and LZ-string. The model is Strands Agents' TypeScript SDK (`@strands-agents/sdk` 1.30.0 — the "1.70" package doesn't exist) with any OpenAI-compatible `/chat/completions` endpoint.

The thing I keep coming back to: this pattern isn't really about 3D. Give an agent a small, validated, observable document — a scene, a dashboard, a floor plan — and let a human watch it change. That's the whole loop.

Repo + 21s recording: harishkotra/blockforge

Say it. Watch it build. Send me back a different link.
