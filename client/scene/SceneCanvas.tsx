import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { Scene, SceneObject, SceneLight } from '@shared/scene'
import { ENV_PRESETS } from '@shared/scene'

type ControlsLike = { target: THREE.Vector3; update: () => void } | null

function geometryFor(primitive: SceneObject['primitive']) {
  switch (primitive) {
    case 'box':
      return <boxGeometry args={[1, 1, 1]} />
    case 'sphere':
      return <sphereGeometry args={[0.5, 14, 10]} />
    case 'cylinder':
      return <cylinderGeometry args={[0.5, 0.5, 1, 12, 1]} />
    case 'cone':
      return <coneGeometry args={[0.5, 1, 12, 1]} />
    case 'torus':
      return <torusGeometry args={[0.34, 0.13, 8, 16]} />
    case 'plane':
      return <planeGeometry args={[2, 2]} />
    case 'capsule':
      return <capsuleGeometry args={[0.3, 0.5, 4, 10]} />
  }
}

function AnimatedObject({
  obj,
  wireframe,
  children,
}: {
  obj: SceneObject
  wireframe: boolean
  children?: React.ReactNode
}) {
  const group = useRef<THREE.Group>(null)
  const material = useRef<THREE.MeshStandardMaterial>(null)
  const mountedAt = useRef(performance.now())

  const targetPosition = useMemo(() => new THREE.Vector3(...obj.position), [obj.position])
  const targetRotation = useMemo(() => {
    const offset = obj.primitive === 'plane' ? -Math.PI / 2 : 0
    return new THREE.Vector3(obj.rotation[0] + offset, obj.rotation[1], obj.rotation[2])
  }, [obj.primitive, obj.rotation])
  const targetScale = useMemo(() => new THREE.Vector3(...obj.scale), [obj.scale])
  const targetColor = useMemo(() => new THREE.Color(obj.material.color), [obj.material.color])
  const targetEmissive = useMemo(
    () => new THREE.Color(obj.material.emissive ?? '#000000'),
    [obj.material.emissive],
  )
  const targetOpacity = obj.material.opacity ?? 1

  useEffect(() => {
    // A new id is a new component; guard against a stale mount time on HMR.
    mountedAt.current = performance.now()
  }, [obj.id])

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)
    const g = group.current
    const m = material.current
    if (!g || !m) return
    const fade = Math.min(1, (performance.now() - mountedAt.current) / 120)
    const ease = 1 - Math.exp(-12 * delta)

    g.position.lerp(targetPosition, ease)
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, targetRotation.x, 12, delta)
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, targetRotation.y, 12, delta)
    g.rotation.z = THREE.MathUtils.damp(g.rotation.z, targetRotation.z, 12, delta)
    const pop = 0.88 + 0.12 * fade
    g.scale.set(
      THREE.MathUtils.damp(g.scale.x, targetScale.x * pop, 12, delta),
      THREE.MathUtils.damp(g.scale.y, targetScale.y * pop, 12, delta),
      THREE.MathUtils.damp(g.scale.z, targetScale.z * pop, 12, delta),
    )

    m.color.lerp(targetColor, ease)
    m.emissive.lerp(targetEmissive, ease)
    m.emissiveIntensity = obj.material.emissive ? 0.85 : 0
    m.roughness = THREE.MathUtils.damp(m.roughness, obj.material.roughness, 10, delta)
    m.metalness = THREE.MathUtils.damp(m.metalness, obj.material.metalness, 10, delta)
    const opacity = targetOpacity * fade
    m.opacity = opacity
    m.transparent = opacity < 0.999
    m.depthWrite = opacity > 0.98
  })

  return (
    <group ref={group} name={obj.name} userData={{ objectId: obj.id }}>
      <mesh castShadow receiveShadow name={`${obj.name}_mesh`}>
        {geometryFor(obj.primitive)}
        <meshStandardMaterial
          ref={material}
          flatShading
          wireframe={wireframe}
          metalness={0}
          roughness={0.75}
          transparent={targetOpacity < 1}
          opacity={0}
        />
      </mesh>
      {children}
    </group>
  )
}

function ObjectTree({
  objects,
  wireframe,
}: {
  objects: SceneObject[]
  wireframe: boolean
}) {
  const { roots, childrenMap } = useMemo(() => {
    const ids = new Set(objects.map((o) => o.id))
    const childrenMap = new Map<string, SceneObject[]>()
    const roots: SceneObject[] = []
    for (const o of objects) {
      if (o.parent && ids.has(o.parent)) {
        const list = childrenMap.get(o.parent) ?? []
        list.push(o)
        childrenMap.set(o.parent, list)
      } else {
        roots.push(o)
      }
    }
    return { roots, childrenMap }
  }, [objects])

  const renderNode = (obj: SceneObject, depth: number): React.ReactNode => (
    <AnimatedObject key={obj.id} obj={obj} wireframe={wireframe}>
      {(childrenMap.get(obj.id) ?? []).map((child) => renderNode(child, depth + 1))}
    </AnimatedObject>
  )

  return <>{roots.map((o) => renderNode(o, 0))}</>
}

function SceneLights({ lights }: { lights: SceneLight[] }) {
  return (
    <>
      {lights.map((light, i) => {
        if (light.type === 'ambient') {
          return <ambientLight key={light.id} color={light.color} intensity={light.intensity} />
        }
        if (light.type === 'point') {
          return (
            <pointLight
              key={light.id}
              color={light.color}
              intensity={light.intensity}
              position={light.position ?? [0, 4, 0]}
              distance={80}
              decay={1.4}
            />
          )
        }
        return (
          <directionalLight
            key={light.id}
            color={light.color}
            intensity={light.intensity}
            position={light.position ?? [8, 12, 6]}
            castShadow={i === 0}
            shadow-mapSize-width={2048}
            shadow-mapSize-height={2048}
            shadow-camera-near={0.5}
            shadow-camera-far={160}
            shadow-camera-left={-45}
            shadow-camera-right={45}
            shadow-camera-top={45}
            shadow-camera-bottom={-45}
            shadow-bias={-0.0004}
            shadow-normalBias={0.02}
          />
        )
      })}
    </>
  )
}

function GridFloor({ ground }: { ground: string }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={0} receiveShadow>
        <planeGeometry args={[160, 160]} />
        <shadowMaterial transparent opacity={0.32} color="#000000" />
      </mesh>
      <gridHelper
        args={[80, 80, '#5A6675', '#39424D']}
        position-y={0.001}
        material-transparent
        material-opacity={0.08}
        material-depthWrite={false}
      />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.01}>
        <circleGeometry args={[0.8, 32]} />
        <meshBasicMaterial color={ground} transparent opacity={0.25} />
      </mesh>
    </group>
  )
}

type CamAnim = {
  fromPos: THREE.Vector3
  toPos: THREE.Vector3
  fromTarget: THREE.Vector3
  toTarget: THREE.Vector3
  fromFov: number
  toFov: number
  start: number
  duration: number
}

function CameraRig({
  scene,
  worldRef,
  lastTool,
  topDown,
  frameNonce,
  importedVersion,
}: {
  scene: Scene
  worldRef: React.RefObject<THREE.Group | null>
  lastTool?: string
  topDown: boolean
  frameNonce: number
  importedVersion: number
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controlsRaw = useThree((s) => s.controls) as unknown as ControlsLike
  const anim = useRef<CamAnim | null>(null)
  const initialised = useRef(false)
  const lastKey = useRef('')
  const lastNonce = useRef(0)

  const objectsKey = useMemo(
    () =>
      scene.objects
        .map((o) => `${o.id}:${o.primitive}:${o.position.join(',')}:${o.scale.join(',')}:${o.parent ?? ''}`)
        .join('|'),
    [scene.objects],
  )
  const cameraKey = `${scene.camera.position.join(',')}|${scene.camera.target.join(',')}|${scene.camera.fov}`
  const key = `${objectsKey}|im${importedVersion}|${topDown ? 'top' : 'orbit'}`

  useLayoutEffect(() => {
    const isCameraOp = lastTool === 'set_camera'
    const nonceChanged = frameNonce !== lastNonce.current
    if (initialised.current && !isCameraOp && key === lastKey.current && !nonceChanged) return
    lastNonce.current = frameNonce

    let toPos: THREE.Vector3
    let toTarget: THREE.Vector3
    let toFov = scene.camera.fov
    let duration = initialised.current ? 400 : 0

    if (!initialised.current) {
      // Opening a scene (including a shared URL) must show its exact camera.
      toPos = new THREE.Vector3(...scene.camera.position)
      toTarget = new THREE.Vector3(...scene.camera.target)
      toFov = scene.camera.fov
    } else if (isCameraOp) {
      toPos = new THREE.Vector3(...scene.camera.position)
      toTarget = new THREE.Vector3(...scene.camera.target)
    } else {
      const box = new THREE.Box3()
      if (worldRef.current) box.setFromObject(worldRef.current, true)
      if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1))
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const radius = Math.max(size.x, size.y, size.z, 2) * 0.62
      toTarget = center.clone()
      toFov = scene.camera.fov
      if (topDown) {
        toPos = center.clone().add(new THREE.Vector3(0.001, Math.max(radius * 2.5, 6), 0.002))
      } else {
        const currentTarget = controlsRaw?.target ?? new THREE.Vector3(0, 0, 0)
        const dir = camera.position.clone().sub(currentTarget)
        if (dir.lengthSq() < 0.001) dir.set(1, 0.7, 1)
        dir.normalize()
        dir.y = Math.max(dir.y, 0.3)
        dir.normalize()
        const fit = radius / Math.sin(THREE.MathUtils.degToRad(toFov / 2)) * 1.18
        toPos = center.clone().add(dir.multiplyScalar(Math.max(fit, 5)))
      }
    }

    lastKey.current = key
    initialised.current = true
    anim.current = {
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: controlsRaw?.target?.clone() ?? new THREE.Vector3(),
      toTarget,
      fromFov: camera.fov,
      toFov,
      start: performance.now(),
      duration,
    }
    // apply fov immediately for the zero-duration case; useFrame handles the rest
  }, [key, cameraKey, lastTool, frameNonce, topDown])

  useFrame(() => {
    const a = anim.current
    if (!a) return
    const t = a.duration === 0 ? 1 : Math.min(1, (performance.now() - a.start) / a.duration)
    const e = 1 - Math.pow(1 - t, 3)
    camera.position.lerpVectors(a.fromPos, a.toPos, e)
    if (controlsRaw) {
      controlsRaw.target.lerpVectors(a.fromTarget, a.toTarget, e)
      controlsRaw.update()
    }
    camera.fov = THREE.MathUtils.lerp(a.fromFov, a.toFov, e)
    camera.updateProjectionMatrix()
    if (t >= 1) anim.current = null
  })

  return null
}

export function SceneCanvas({
  scene,
  worldRef,
  wireframe,
  topDown,
  lastTool,
  frameNonce,
  importedGroup,
  importedVersion,
}: {
  scene: Scene
  worldRef: React.RefObject<THREE.Group | null>
  wireframe: boolean
  topDown: boolean
  lastTool?: string
  frameNonce: number
  importedGroup: THREE.Group | null
  importedVersion: number
}) {
  const preset = ENV_PRESETS[scene.meta.environment] ?? ENV_PRESETS.studio
  const fog = scene.fog ?? { color: preset.sky[2], near: 100, far: 400 }

  return (
    <Canvas
      shadows="soft"
      flat
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
      camera={{ position: scene.camera.position, fov: scene.camera.fov, near: 0.1, far: 500 }}
    >
      <fog attach="fog" args={[fog.color, fog.near, fog.far]} />
      <SceneLights lights={scene.lights} />
      <GridFloor ground={preset.ground} />
      <group ref={worldRef}>
        {importedGroup ? <primitive object={importedGroup} /> : <ObjectTree objects={scene.objects} wireframe={wireframe} />}
      </group>
      <CameraRig
        scene={scene}
        worldRef={worldRef}
        lastTool={lastTool}
        topDown={topDown}
        frameNonce={frameNonce}
        importedVersion={importedVersion}
      />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={2}
        maxDistance={140}
        maxPolarAngle={Math.PI / 2 - 0.02}
      />
    </Canvas>
  )
}

