import * as THREE from 'three'
import type { SceneId } from './stadium'

/**
 * The ground in 3D: boxes under floodlights, rendered small and scaled up so it
 * reads as pixels. Each shot is filmed with cuts, slow motion and chase cameras.
 *
 * Nothing here keeps simulation state. `render(scene, t)` poses the whole world
 * from the clock alone, so any moment can be replayed, resized or frozen.
 */

type Vec = [number, number, number]
type View = 'home' | 'play'

const ROPE = 46
const MOON: Vec = [16, 84, 170]
const MOON_CELL = 3.4
const CONTACT: Vec = [0.25, 0.75, 0.55]
const FOUR_DIR: Vec = [0.62, 0, 0.785]

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const ease = (k: number) => k * k * (3 - 2 * k)
/** 0 to 1 as t goes from a to b. */
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const mixVec = (a: Vec, b: Vec, k: number): Vec => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]

function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const palette = new Map<string, THREE.Color>()
function color(hex: string): THREE.Color {
  let c = palette.get(hex)
  if (!c) palette.set(hex, (c = new THREE.Color(hex)))
  return c
}

/* ---------------------------------------------------------------- people */

type Rig = {
  root: THREE.Group
  hips: THREE.Group
  torso: THREE.Group
  head: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  kneeL: THREE.Group
  kneeR: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  /** Both arms and the bat, turned as one from the chest. Batters only. */
  swing: THREE.Group
}

type Joint = Exclude<keyof Rig, 'root'>
type Pose = Partial<Record<Joint, Vec>>

const JOINTS: Joint[] = ['hips', 'torso', 'head', 'legL', 'legR', 'kneeL', 'kneeR', 'armL', 'armR', 'swing']
const ZERO: Vec = [0, 0, 0]
const HIP = 0.84

type Kit = { shirt: string; shade: string; trousers: string; hat: string; skin: string; coat?: boolean; bat?: boolean }

const INDIA: Kit = { shirt: '#2f7bd9', shade: '#1c4f9c', trousers: '#2f7bd9', hat: '#1c4f9c', skin: '#c98a5e', bat: true }
const RIVAL: Kit = { shirt: '#ffc857', shade: '#d99a24', trousers: '#1c7a3f', hat: '#1c7a3f', skin: '#96603d' }
const UMPIRE: Kit = { shirt: '#f4f7fa', shade: '#c4d0dc', trousers: '#1b2238', hat: '#f4f7fa', skin: '#c98a5e', coat: true }

const READY: Pose = {
  torso: [0.38, -0.2, 0], head: [-0.15, -1.25, 0], legL: [-0.42, 0, -0.16], legR: [-0.42, 0, 0.16],
  kneeL: [0.6, 0, 0], kneeR: [0.6, 0, 0], swing: [-0.35, 0, 0.25],
}
const BACKLIFT: Pose = {
  torso: [0.3, 0.45, 0.12], head: [-0.1, -1.6, 0], legL: [-0.75, 0, -0.35], legR: [-0.2, 0, 0.3],
  kneeL: [0.75, 0, 0], kneeR: [0.45, 0, 0], swing: [-0.5, 0, 2.5],
}
const STRIKE: Pose = {
  torso: [0.4, -0.55, -0.1], head: [0.1, -0.85, 0], legL: [-0.6, 0, -0.6], legR: [0.05, 0, 0.42],
  kneeL: [0.75, 0, 0], kneeR: [0.2, 0, 0], swing: [-0.55, 0, -0.35],
}
const FOLLOW: Pose = {
  torso: [-0.12, -1.15, 0.05], head: [-0.5, -0.5, 0], legL: [-0.25, 0, -0.5], legR: [0.2, 0, 0.35],
  kneeL: [0.3, 0, 0], kneeR: [0.45, 0, 0], swing: [-0.7, 0, -2.75],
}
const DRIVE: Pose = {
  torso: [0.55, -0.75, -0.1], head: [-0.05, -0.7, 0], legL: [-0.95, 0, -0.65], legR: [0.35, 0, 0.4],
  kneeL: [1.15, 0, 0], kneeR: [0.5, 0, 0], swing: [-0.8, 0, -1.7],
}
const ALOFT: Pose = {
  torso: [-0.12, 0, 0], head: [-0.35, 0, 0], legL: [0, 0, -0.12], legR: [0, 0, 0.12], swing: [-2.95, 0, 0.12],
}
const SLUMP: Pose = {
  torso: [0.42, 0, 0], head: [0.75, 0, 0], legL: [0, 0, -0.08], legR: [0, 0, 0.08], swing: [-0.1, 0, 0],
}

function blend(a: Pose, b: Pose, k: number): Pose {
  const out: Pose = {}
  for (const joint of JOINTS) out[joint] = mixVec(a[joint] ?? ZERO, b[joint] ?? ZERO, k)
  return out
}

/** Legs and arms for someone running flat out. */
function running(phase: number, bowling = 0): Pose {
  const s = Math.sin(phase)
  return {
    torso: [0.3, s * 0.15, 0], head: [-0.2, 0, 0],
    legL: [s * 1.05, 0, 0], legR: [-s * 1.05, 0, 0],
    kneeL: [clamp(-Math.cos(phase)) * 1.4 + 0.15, 0, 0], kneeR: [clamp(Math.cos(phase)) * 1.4 + 0.15, 0, 0],
    armL: [-s * 1.1, 0, -0.1], armR: [bowling || s * 1.1, 0, 0.1],
    swing: [-0.9 + s * 0.2, 0, 0.9],
  }
}

/* ----------------------------------------------------------------- arena */

export type Arena = {
  resize: (width: number, height: number) => void
  /** `sixes` is how many bites have already been knocked out of the moon. */
  render: (scene: SceneId, t: number, view: View, sixes: number) => void
  dispose: () => void
}

/** Throws if the browser has no WebGL. */
export function createArena(canvas: HTMLCanvasElement): Arena {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(1)
  const world = new THREE.Scene()
  world.fog = new THREE.Fog('#16245a', 60, 260)
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 700)
  let aspect = 1

  const cube = new THREE.BoxGeometry(1, 1, 1)
  const materials = new Map<string, THREE.Material>()
  const lit = (hex: string) => {
    let m = materials.get(hex)
    if (!m) materials.set(hex, (m = new THREE.MeshLambertMaterial({ color: hex })))
    return m
  }
  const flat = (hex: string) => {
    let m = materials.get(`flat${hex}`)
    if (!m) materials.set(`flat${hex}`, (m = new THREE.MeshBasicMaterial({ color: hex })))
    return m
  }
  const box = (parent: THREE.Object3D, size: Vec, at: Vec, hex: string, glow = false) => {
    const mesh = new THREE.Mesh(cube, glow ? flat(hex) : lit(hex))
    mesh.scale.set(...size)
    mesh.position.set(...at)
    parent.add(mesh)
    return mesh
  }
  const pivot = (parent: THREE.Object3D, at: Vec = ZERO) => {
    const group = new THREE.Group()
    group.position.set(...at)
    parent.add(group)
    return group
  }

  /* light */
  const ambient = new THREE.HemisphereLight('#c9d8ff', '#4a6a78', 2)
  const key = new THREE.DirectionalLight('#fff4dc', 2.2)
  key.position.set(32, 46, -22)
  const rim = new THREE.DirectionalLight('#7fa8ff', 1.3)
  rim.position.set(25, 30, 60)
  world.add(ambient, key, rim)

  /* sky */
  const skyUniforms = {
    top: { value: new THREE.Color() },
    middle: { value: new THREE.Color() },
    low: { value: new THREE.Color() },
  }
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader:
        'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // Hard bands with a checker dither between them, like an old console sky.
      fragmentShader: `uniform vec3 top; uniform vec3 middle; uniform vec3 low; varying vec3 p;
        void main(){
          float h = clamp(p.y * 1.25, 0.0, 1.0) * 11.0;
          float check = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
          float band = (floor(h) + (fract(h) > 0.72 ? check : 0.0)) / 11.0;
          vec3 c = band < 0.4 ? mix(low, middle, band / 0.4) : mix(middle, top, (band - 0.4) / 0.6);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  )
  sky.renderOrder = -10
  world.add(sky)

  const stars = (() => {
    const next = random(5)
    const points: number[] = []
    for (let i = 0; i < 520; i++) {
      const a = next() * Math.PI * 2
      const up = 0.12 + next() * 0.88
      const r = Math.sqrt(1 - up * up)
      points.push(Math.cos(a) * r * 420, up * 420, Math.sin(a) * r * 420)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    const mesh = new THREE.Points(g, new THREE.PointsMaterial({ color: '#cfe0ff', size: 1, sizeAttenuation: false, fog: false }))
    world.add(mesh)
    return mesh
  })()

  /* turf */
  const turf = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 512
    const g = c.getContext('2d')!
    const next = random(9)
    for (let y = 0; y < 512; y += 2) {
      for (let x = 0; x < 512; x += 2) {
        const stripe = (Math.floor(x / 32) + Math.floor(y / 32)) % 2
        const n = next()
        g.fillStyle = stripe ? (n < 0.2 ? '#2a9352' : '#238a4b') : n < 0.2 ? '#1f7f45' : '#1a713c'
        g.fillRect(x, y, 2, 2)
      }
    }
    g.strokeStyle = '#8fd0a5'
    g.lineWidth = 2
    g.setLineDash([6, 6])
    g.beginPath()
    g.arc(256, 256, 138, 0, Math.PI * 2)
    g.stroke()
    const texture = new THREE.CanvasTexture(c)
    texture.magFilter = THREE.NearestFilter
    texture.colorSpace = THREE.SRGBColorSpace
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(50, 48), new THREE.MeshLambertMaterial({ map: texture }))
    mesh.rotation.x = -Math.PI / 2
    mesh.position.z = 9
    world.add(mesh)
    return { mesh, texture }
  })()
  // Everything round the ground is centred on the middle of the pitch.
  const bowl = pivot(world, [0, 0, 9])
  box(world, [3, 0.04, 23], [0, 0.01, 9], '#c9a86a')
  for (const z of [0.9, 17.1]) box(world, [2.7, 0.02, 0.07], [0, 0.04, z], '#ffffff', true)

  const matrix = new THREE.Matrix4()
  const position = new THREE.Vector3()
  const rotation = new THREE.Quaternion()
  const euler = new THREE.Euler()
  const scale = new THREE.Vector3()

  {
    const next = random(31)
    const blades = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial(), 2600)
    for (let i = 0; i < 2600; i++) {
      const a = next() * Math.PI * 2
      const r = Math.sqrt(next()) * 45
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      const h = Math.abs(x) < 1.8 && Math.abs(z) < 12 ? 0 : 0.05 + next() * 0.08
      matrix.makeScale(0.05, h, 0.05).setPosition(x, h / 2, z)
      blades.setMatrixAt(i, matrix)
      blades.setColorAt(i, color(next() < 0.5 ? '#35a862' : '#1f8248'))
    }
    bowl.add(blades)
    const rope = new THREE.Mesh(new THREE.TorusGeometry(ROPE, 0.13, 4, 90), flat('#f4f7fa'))
    rope.rotation.x = Math.PI / 2
    rope.position.y = 0.12
    bowl.add(rope)
  }

  /* stands */
  const ring = (profile: [number, number][], hex: string) => {
    const mesh = new THREE.Mesh(
      new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 56),
      new THREE.MeshLambertMaterial({ color: hex, side: THREE.DoubleSide, flatShading: true }),
    )
    bowl.add(mesh)
  }
  const seats: { r: number; y: number }[] = []
  const lower: [number, number][] = [[50, 0], [50, 1.6]]
  for (let i = 0; i < 8; i++) {
    const r = 51 + i * 1.15
    const y = 1.6 + i * 0.75
    lower.push([r, y], [r + 1.15, y], [r + 1.15, y + 0.75])
    seats.push({ r: r + 0.5, y })
  }
  const upper: [number, number][] = [[58, 9], [58, 10.4]]
  for (let i = 0; i < 9; i++) {
    const r = 58.4 + i * 1.1
    const y = 10.4 + i * 0.85
    upper.push([r, y], [r + 1.1, y], [r + 1.1, y + 0.85])
    seats.push({ r: r + 0.5, y })
  }
  ring(lower, '#22306b')
  ring(upper, '#1c2859')
  ring([[58, 9], [70, 9], [70, 22]], '#121a40')
  ring([[57.7, 8.9], [57.7, 10.5]], '#ffc857')
  ring([[60, 21.6], [72, 23.4], [72, 24], [60, 22.4], [60, 21.6]], '#d5483f')

  const crowdUniforms = {
    uTime: { value: 0 },
    uHop: { value: 0 },
    uWave: { value: -9 },
    uGain: { value: 1 },
    uTint: { value: new THREE.Color() },
    uMix: { value: 0 },
  }
  {
    const next = random(77)
    const shirts = ['#ff4d5e', '#ffc857', '#e8f2f5', '#58a6ff', '#ff9f43', '#6d86c9', '#2f7bd9', '#2f7bd9', '#d8a27a']
    const spots: [number, number, number][] = []
    for (const { r, y } of seats) {
      const n = Math.floor((Math.PI * 2 * r) / 1.15)
      for (let i = 0; i < n; i++) {
        // Leave aisles.
        if ((i / n) * 28 - Math.floor((i / n) * 28) < 0.09 || next() < 0.1) continue
        spots.push([(i / n) * Math.PI * 2, r, y])
      }
    }
    const material = new THREE.MeshBasicMaterial()
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, crowdUniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uHop; uniform float uWave; varying float vSeed;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.5);
          float angle = atan(instanceMatrix[3].z, instanceMatrix[3].x);
          float wave = max(0.0, 1.0 - abs(angle - uWave) * 4.0);
          transformed.y += max(max(0.0, sin(uTime * (7.0 + vSeed * 4.0) + vSeed * 6.28)) * uHop, wave * 0.9);`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uGain; uniform vec3 uTint; uniform float uMix; varying float vSeed;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, uTint, uMix * step(0.45, vSeed)) * uGain;
          // Phone torches and camera flashes.
          float flash = step(0.985, fract(vSeed * 91.7 + floor(uTime * 9.0) * 0.137));
          diffuseColor.rgb += flash * (0.25 + uMix) * min(uGain, 1.0);`,
        )
    }
    const crowd = new THREE.InstancedMesh(cube, material, spots.length)
    spots.forEach(([a, r, y], i) => {
      position.set(Math.cos(a) * r, y + 0.5, Math.sin(a) * r)
      rotation.setFromEuler(euler.set(0, -a, 0))
      matrix.compose(position, rotation, scale.set(0.5, 0.95, 0.62))
      crowd.setMatrixAt(i, matrix)
      crowd.setColorAt(i, color(shirts[Math.floor(next() * shirts.length)]).clone().multiplyScalar(0.55 + next() * 0.45))
    })
    crowd.frustumCulled = false
    bowl.add(crowd)
  }

  const BOARDS = 72
  const boards = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial(), BOARDS)
  boards.frustumCulled = false
  bowl.add(boards)
  const setBoards = (at: (angle: number, i: number) => { up: number; turn: number; hex: string } | null) => {
    const hexes = ['#ff4d5e', '#eef6fb', '#ffc857', '#2f7bd9']
    for (let i = 0; i < BOARDS; i++) {
      const a = (i / BOARDS) * Math.PI * 2
      const move = at(a, i)
      position.set(Math.cos(a) * 48.4, 0.65 + (move?.up ?? 0), Math.sin(a) * 48.4)
      rotation.setFromEuler(euler.set(0, -a, move?.turn ?? 0, 'YXZ'))
      matrix.compose(position, rotation, scale.set(0.2, 1.2, 4))
      boards.setMatrixAt(i, matrix)
      boards.setColorAt(i, color(move?.hex ?? hexes[i % 4]))
    }
    boards.instanceMatrix.needsUpdate = true
    if (boards.instanceColor) boards.instanceColor.needsUpdate = true
  }

  const glowTexture = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 32
    const g = c.getContext('2d')!
    for (let r = 16; r > 0; r -= 2) {
      g.fillStyle = `rgba(255,255,255,${0.05 + ((16 - r) / 16) ** 2 * 0.4})`
      g.beginPath()
      g.arc(16, 16, r, 0, Math.PI * 2)
      g.fill()
    }
    const texture = new THREE.CanvasTexture(c)
    texture.magFilter = THREE.NearestFilter
    return texture
  })()
  const glow = (parent: THREE.Object3D, hex: string, size: number, at: Vec = ZERO, opacity = 1) => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture, color: hex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity, fog: false }),
    )
    sprite.scale.setScalar(size)
    sprite.position.set(...at)
    parent.add(sprite)
    return sprite
  }

  const lampMaterial = new THREE.MeshBasicMaterial({ color: '#fffbe0', fog: false })
  const lampGlows: THREE.Sprite[] = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.28
    const tower = pivot(bowl, [Math.cos(a) * 77, 0, Math.sin(a) * 77])
    tower.rotation.y = -a - Math.PI / 2
    box(tower, [1.1, 36, 1.1], [0, 18, 0], '#4a5f94')
    box(tower, [11, 6.6, 0.8], [0, 38, 0], '#24345a')
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 3; y++) {
        const lamp = new THREE.Mesh(cube, lampMaterial)
        lamp.scale.set(1.4, 1.3, 1.2)
        lamp.position.set(-4.2 + x * 2.1, 36 + y * 2, 0)
        tower.add(lamp)
      }
    }
    lampGlows.push(glow(tower, '#bcd6ff', 34, [0, 38, -1], 0.75))
  }

  /* moon: a ball of cubes that loses a bite with every Six */
  const moon = (() => {
    const cells: Vec[] = []
    const R = 5
    for (let x = -R; x <= R; x++)
      for (let y = -R; y <= R; y++)
        for (let z = -R; z <= R; z++) {
          const d = Math.hypot(x, y, z)
          if (d <= R + 0.2 && d > R - 2.4) cells.push([x, y, z])
        }
    const mesh = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial({ fog: false }), cells.length)
    const next = random(3)
    const craters: Vec[] = [[-2, 3, -4], [3, 0, -4], [-3, -2, -4], [1, -4, -3], [0.5, 1, -5]]
    cells.forEach((cell, i) => {
      const crater = craters.some((c) => Math.hypot(c[0] - cell[0], c[1] - cell[1], c[2] - cell[2]) < 1.5)
      const shade = clamp(0.9 - cell[0] * 0.05 + cell[1] * 0.03 + next() * 0.08, 0.45, 1)
      mesh.setColorAt(i, color(crater ? '#b9b4a0' : '#fff3cf').clone().multiplyScalar(shade))
    })
    mesh.frustumCulled = false
    const group = pivot(world, MOON)
    group.add(mesh)
    const halo = glow(group, '#ffe9b0', 66, [0, 0, 8], 0.55)
    const bites: Vec[] = [[1, 0.5, -5], [-3.5, 2.5, -3], [3.5, -2.5, -3], [-2.5, -3.5, -3], [3, 4, -2], [-5, -0.5, 0], [0, 5, 0]]
    let shown = -1
    return {
      group,
      halo,
      bites,
      bite(count: number) {
        if (shown === count) return
        shown = count
        cells.forEach((cell, i) => {
          const gone = bites.slice(0, count).some((b) => Math.hypot(b[0] - cell[0], b[1] - cell[1], b[2] - cell[2]) < 3.1)
          matrix.makeScale(gone ? 0 : MOON_CELL, gone ? 0 : MOON_CELL, gone ? 0 : MOON_CELL)
          matrix.setPosition(cell[0] * MOON_CELL, cell[1] * MOON_CELL, cell[2] * MOON_CELL)
          mesh.setMatrixAt(i, matrix)
        })
        mesh.instanceMatrix.needsUpdate = true
      },
    }
  })()

  /* clouds, only met on the way to the moon */
  const clouds = pivot(world)
  {
    const next = random(21)
    for (let i = 0; i < 26; i++) {
      const k = 0.36 + next() * 0.5
      const side = (next() < 0.5 ? -1 : 1) * (5 + next() * 24)
      const at: Vec = [MOON[0] * k + side, MOON[1] * k * 1.12 + (next() - 0.5) * 18, MOON[2] * k]
      for (let j = 0; j < 4; j++) {
        box(clouds, [4 + next() * 6, 1.4 + next() * 1.8, 3 + next() * 3], [at[0] + j * 2.6 - 4, at[1] + next() * 1.6, at[2]], j % 2 ? '#8f9fd8' : '#6f80c2')
      }
    }
  }

  /* immediate-mode boxes: sparks, trails, flames, rain, confetti */
  const FX = 3200
  const fxMesh = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial({ fog: false }), FX)
  fxMesh.frustumCulled = false
  world.add(fxMesh)
  fxMesh.setColorAt(0, color('#ffffff'))
  let fxCount = 0
  const fx = (x: number, y: number, z: number, size: number | Vec, hex: string, spin = 0) => {
    if (fxCount >= FX) return
    position.set(x, y, z)
    rotation.setFromEuler(euler.set(spin, spin * 1.3, spin * 0.7, 'XYZ'))
    if (typeof size === 'number') scale.setScalar(Math.max(0, size))
    else scale.set(...size)
    fxMesh.setMatrixAt(fxCount, matrix.compose(position, rotation, scale))
    fxMesh.setColorAt(fxCount++, color(hex))
  }
  const burst = (
    at: Vec,
    age: number,
    o: { n: number; speed: number; colors: string[]; size: number; life: number; gravity?: number; seed?: number; up?: number },
  ) => {
    if (age < 0 || age > o.life) return
    const next = random(o.seed ?? 1)
    for (let i = 0; i < o.n; i++) {
      const a = next() * Math.PI * 2
      const up = next() * 2 - 1
      const flatness = Math.sqrt(1 - up * up)
      const v = o.speed * (0.4 + next() * 0.6)
      const life = o.life * (0.55 + next() * 0.45)
      const hex = o.colors[Math.floor(next() * o.colors.length)]
      if (age > life) continue
      const reach = (v * (1 - Math.exp(-2.6 * age))) / 2.6
      fx(
        at[0] + Math.cos(a) * flatness * reach,
        Math.max(0.05, at[1] + (up + (o.up ?? 0)) * reach - 0.5 * (o.gravity ?? 6) * age * age),
        at[2] + Math.sin(a) * flatness * reach,
        o.size * (1 - (age / life) ** 2),
        hex,
        age * 6 + i,
      )
    }
  }

  /* cast */
  const person = (kit: Kit): Rig => {
    const root = pivot(world)
    const hips = pivot(root, [0, HIP, 0])
    const torso = pivot(hips)
    box(torso, [0.52, 0.64, 0.3], [0, 0.32, 0], kit.shirt)
    box(torso, [0.54, 0.12, 0.32], [0, 0.04, 0], kit.shade)
    if (kit.coat) box(torso, [0.56, 0.5, 0.34], [0, -0.16, 0], kit.shirt)
    if (kit.bat) {
      // a big 6 on the back
      const n = (w: number, h: number, x: number, y: number) => box(torso, [w, h, 0.02], [x, y, -0.16], '#ffc857', true)
      n(0.22, 0.06, 0, 0.52); n(0.22, 0.06, 0, 0.36); n(0.22, 0.06, 0, 0.2); n(0.06, 0.38, 0.08, 0.36); n(0.06, 0.2, -0.08, 0.28)
    }
    const head = pivot(torso, [0, 0.66, 0])
    box(head, [0.34, 0.34, 0.34], [0, 0.18, 0], kit.skin)
    box(head, [0.4, 0.17, 0.42], [0, 0.34, 0], kit.hat)
    box(head, [0.36, 0.05, 0.2], [0, 0.27, 0.26], kit.hat)
    for (const x of [-0.08, 0.08]) box(head, [0.05, 0.07, 0.02], [x, 0.19, 0.175], '#141a2c', true)
    if (kit.bat) {
      box(head, [0.42, 0.24, 0.24], [0, 0.24, -0.1], kit.hat)
      for (const y of [0.06, 0.14]) box(head, [0.34, 0.025, 0.04], [0, y, 0.23], '#d9e4ee')
    }
    const leg = (x: number) => {
      const top = pivot(hips, [x, 0, 0])
      box(top, [0.21, 0.44, 0.23], [0, -0.2, 0], kit.trousers)
      const knee = pivot(top, [0, -0.41, 0])
      box(knee, [0.19, 0.4, 0.2], [0, -0.19, 0], kit.trousers)
      box(knee, [0.2, 0.1, 0.34], [0, -0.38, 0.06], '#f4f7fa')
      if (kit.bat) {
        box(knee, [0.25, 0.52, 0.12], [0, -0.1, 0.13], '#f4f7fa')
        box(knee, [0.26, 0.04, 0.13], [0, -0.02, 0.135], '#a9bccb')
        box(knee, [0.26, 0.04, 0.13], [0, -0.2, 0.135], '#a9bccb')
      }
      return { top, knee }
    }
    const left = leg(-0.14)
    const right = leg(0.14)
    const arm = (x: number) => {
      const top = pivot(torso, [x, 0.56, 0])
      box(top, [0.15, 0.32, 0.17], [0, -0.13, 0], kit.shirt)
      box(top, [0.12, 0.32, 0.13], [0, -0.42, 0], kit.coat ? kit.shirt : kit.skin)
      box(top, [0.14, 0.12, 0.14], [0, -0.6, 0], kit.skin)
      top.visible = !kit.bat
      return top
    }
    const armL = arm(-0.33)
    const armR = arm(0.33)
    const swing = pivot(torso, [0, 0.52, 0.05])
    if (kit.bat) {
      const limb = (from: Vec, to: Vec, size: number, hex: string) => {
        const a = new THREE.Vector3(...from)
        const b = new THREE.Vector3(...to)
        const mesh = box(swing, [size, a.distanceTo(b), size], ZERO, hex)
        mesh.position.copy(a).lerp(b, 0.5)
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize())
      }
      for (const side of [-1, 1]) {
        limb([side * 0.3, 0.02, 0], [side * 0.2, -0.27, 0.13], 0.16, kit.shirt)
        limb([side * 0.2, -0.27, 0.13], [side * 0.04, -0.5, 0.26], 0.13, kit.skin)
      }
      box(swing, [0.17, 0.24, 0.17], [0, -0.54, 0.27], '#f4f7fa')
      box(swing, [0.05, 0.2, 0.05], [0, -0.72, 0.27], '#4a2b18')
      box(swing, [0.17, 0.66, 0.09], [0, -1.12, 0.27], '#efc77c')
      box(swing, [0.18, 0.12, 0.1], [0, -0.92, 0.27], '#ff4d5e')
      box(swing, [0.06, 0.6, 0.06], [0, -1.12, 0.21], '#b9853d')
    }
    return { root, hips, torso, head, legL: left.top, legR: right.top, kneeL: left.knee, kneeR: right.knee, armL, armR, swing }
  }
  const pose = (rig: Rig, p: Pose, sink = 0) => {
    for (const joint of JOINTS) rig[joint].rotation.set(...(p[joint] ?? ZERO))
    rig.hips.position.y = HIP - sink
  }
  const place = (rig: Rig, x: number, z: number, facing: number, y = 0) => {
    rig.root.visible = true
    rig.root.position.set(x, y, z)
    rig.root.rotation.set(0, facing, 0)
  }

  const batter = person(INDIA)
  const partner = person(INDIA)
  const bowler = person(RIVAL)
  const fielders = [person(RIVAL), person(RIVAL), person(RIVAL)]
  const umpire = person(UMPIRE)
  const everyone = [batter, partner, bowler, umpire, ...fielders]

  const shadowMaterial = new THREE.MeshBasicMaterial({ color: '#04120a', transparent: true, opacity: 0.4, depthWrite: false })
  const shadowDisc = new THREE.CircleGeometry(0.5, 10)
  const shadows = everyone.map((rig) => {
    const mesh = new THREE.Mesh(shadowDisc, shadowMaterial)
    mesh.rotation.x = -Math.PI / 2
    world.add(mesh)
    return { rig, mesh }
  })

  /* ball */
  const ball = pivot(world)
  box(ball, [0.2, 0.2, 0.2], ZERO, '#ff4d5e', true)
  box(ball, [0.24, 0.12, 0.12], ZERO, '#ff4d5e', true)
  box(ball, [0.12, 0.24, 0.12], ZERO, '#ff4d5e', true)
  box(ball, [0.12, 0.12, 0.24], ZERO, '#d9303f', true)
  box(ball, [0.05, 0.25, 0.14], ZERO, '#ffe6e9', true)
  const ballGlow = glow(ball, '#ff8a5e', 1.4)
  const flare = glow(world, '#ffffff', 1)

  /* stumps: [upright, spin, throw] */
  const stumps = [-0.13, 0, 0.13].map((x) => {
    const group = pivot(world, [x, 0.38, -1.15])
    box(group, [0.055, 0.76, 0.055], ZERO, '#ffe0a0')
    box(group, [0.06, 0.1, 0.06], [0, 0.22, 0], '#ff4d5e')
    return group
  })
  const bails = [-0.07, 0.07].map((x) => box(world, [0.13, 0.04, 0.05], [x, 0.79, -1.15], '#ffffff', true))
  for (const x of [-0.13, 0, 0.13]) box(world, [0.055, 0.76, 0.055], [x, 0.38, 19.15], '#ffe0a0')

  /* ducks */
  const makeDuck = (helmet: boolean) => {
    const root = pivot(world)
    const body = pivot(root, [0, 0.55, 0])
    box(body, [0.62, 0.46, 0.86], [0, 0, 0], '#ffd84a')
    box(body, [0.5, 0.2, 0.7], [0, -0.26, 0], '#f2b92e')
    box(body, [0.36, 0.2, 0.26], [0, 0.18, -0.5], '#ffd84a')
    const wings = [-1, 1].map((side) => {
      const wing = pivot(body, [side * 0.33, 0.12, 0.1])
      box(wing, [0.08, 0.3, 0.5], [0, -0.12, -0.1], '#e5a521')
      return wing
    })
    const head = pivot(body, [0, 0.24, 0.36])
    box(head, [0.26, 0.4, 0.26], [0, 0.12, 0], '#ffd84a')
    box(head, [0.46, 0.42, 0.44], [0, 0.46, 0.04], '#ffd84a')
    box(head, [0.34, 0.1, 0.32], [0, 0.42, 0.38], '#ff9f43')
    box(head, [0.28, 0.06, 0.24], [0, 0.34, 0.34], '#d9762a')
    for (const side of [-1, 1]) {
      box(head, [0.02, 0.16, 0.14], [side * 0.235, 0.54, 0.12], '#ffffff', true)
      box(head, [0.03, 0.09, 0.07], [side * 0.24, 0.51, 0.15], '#141a2c', true)
      // sad eyebrows
      const brow = box(head, [0.03, 0.05, 0.2], [side * 0.245, 0.65, 0.12], '#8a5a14', true)
      brow.rotation.x = 0.45
    }
    if (helmet) {
      box(head, [0.54, 0.2, 0.52], [0, 0.72, 0.02], '#2f7bd9')
      box(head, [0.4, 0.1, 0.4], [0, 0.86, 0.02], '#2f7bd9')
      box(head, [0.5, 0.05, 0.22], [0, 0.65, 0.36], '#1c4f9c')
    }
    const feet = [-0.17, 0.17].map((x) => {
      const foot = pivot(root, [x, 0.32, 0])
      box(foot, [0.08, 0.3, 0.08], [0, -0.14, 0], '#ff9f43')
      box(foot, [0.24, 0.05, 0.3], [0, -0.29, 0.08], '#ff9f43')
      return foot
    })
    const shade = new THREE.Mesh(shadowDisc, shadowMaterial)
    shade.rotation.x = -Math.PI / 2
    shade.position.y = 0.05
    root.add(shade)
    return { root, body, head, wings, feet }
  }
  const duck = makeDuck(true)
  const draggedBat = pivot(duck.root, [-0.42, 0.55, -0.1])
  box(draggedBat, [0.06, 0.06, 0.3], [0, 0, -0.1], '#4a2b18')
  box(draggedBat, [0.18, 0.09, 0.8], [0, 0, -0.62], '#efc77c')
  draggedBat.rotation.x = -0.45
  const ducklings = [0, 1, 2, 3, 4].map(() => makeDuck(false))
  const waddle = (d: ReturnType<typeof makeDuck>, at: Vec, facing: number, phase: number, size: number, gloom: number) => {
    const s = Math.sin(phase)
    d.root.visible = true
    d.root.position.set(...at)
    d.root.rotation.set(0, facing, 0)
    d.root.scale.setScalar(size)
    d.body.rotation.set(0, 0, s * 0.13)
    d.body.position.y = 0.55 + Math.abs(s) * 0.05
    d.head.rotation.set(gloom, s * 0.08, 0)
    d.feet[0].rotation.x = s * 0.7
    d.feet[1].rotation.x = -s * 0.7
    d.wings.forEach((wing, i) => (wing.rotation.z = (i ? 1 : -1) * 0.08))
  }

  const spot = pivot(world)
  const spotDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.6, 24),
    new THREE.MeshBasicMaterial({ color: '#ffeeb0', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }),
  )
  spotDisc.rotation.x = -Math.PI / 2
  spotDisc.position.y = 0.06
  const spotCone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 1.6, 30, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ffeeb0', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
  )
  spotCone.position.y = 15
  const spotLight = new THREE.PointLight('#fff0c4', 30, 16)
  spotLight.position.set(1.2, 3.4, 3.4)
  spot.add(spotDisc, spotCone, spotLight)

  /* ------------------------------------------------------------- direction */

  const shoot = (from: Vec, to: Vec, fov: number, roll = 0) => {
    camera.position.set(...from)
    camera.up.set(0, 1, 0)
    camera.lookAt(...to)
    camera.rotateZ(roll)
    // Portrait screens need a taller lens to keep the same width in view.
    camera.fov = aspect < 0.8 ? Math.min(100, fov * 1.28) : fov
    camera.updateProjectionMatrix()
  }
  const jolt = (age: number, power: number, length = 0.4) => {
    if (age < 0 || age > length) return
    const k = power * (1 - age / length)
    camera.position.x += Math.sin(age * 97) * k
    camera.position.y += Math.cos(age * 83) * k
    camera.rotateZ(Math.sin(age * 71) * k * 0.25)
  }

  type Mood = { top: string; middle: string; low: string; light: number; crowd: number; tint: string; mix: number; hop: number }
  const NIGHT: Mood = { top: '#060a1c', middle: '#142052', low: '#2f4a96', light: 1, crowd: 0.95, tint: '#ffffff', mix: 0, hop: 0.12 }
  const VIOLET: Mood = { top: '#150a36', middle: '#4a2396', low: '#a05cf0', light: 1.05, crowd: 1.15, tint: '#d9b8ff', mix: 0.8, hop: 1 }
  const FIRE: Mood = { top: '#1a0a20', middle: '#7a1f3c', low: '#ff7a4a', light: 1.1, crowd: 1.1, tint: '#ff8a5e', mix: 0.6, hop: 0.9 }
  const GLOOM: Mood = { top: '#02040c', middle: '#060b20', low: '#0e1a40', light: 0.13, crowd: 0.05, tint: '#46547d', mix: 0.3, hop: 0 }
  const lampOff = new THREE.Color('#2a3558')
  const lampOn = new THREE.Color('#fffbe0')
  const mood = (a: Mood, b: Mood, k: number) => {
    skyUniforms.top.value.copy(color(a.top)).lerp(color(b.top), k)
    skyUniforms.middle.value.copy(color(a.middle)).lerp(color(b.middle), k)
    skyUniforms.low.value.copy(color(a.low)).lerp(color(b.low), k)
    ;(world.fog as THREE.Fog).color.copy(skyUniforms.middle.value)
    const light = mix(a.light, b.light, k)
    ambient.intensity = 2 * light
    key.intensity = 2.2 * light
    rim.intensity = 1.3 * light
    crowdUniforms.uGain.value = mix(a.crowd, b.crowd, k)
    ;(boards.material as THREE.MeshBasicMaterial).color.setScalar(clamp(light, 0.05))
    crowdUniforms.uTint.value.copy(color(k > 0.5 ? b.tint : a.tint))
    crowdUniforms.uMix.value = mix(a.mix, b.mix, k)
    crowdUniforms.uHop.value = mix(a.hop, b.hop, k)
    const on = clamp((light - 0.2) / 0.6)
    lampMaterial.color.copy(lampOff).lerp(lampOn, on)
    for (const sprite of lampGlows) sprite.material.opacity = 0.75 * on
  }

  const standReady = (t: number) => {
    place(batter, -0.42, 0.1, Math.PI / 2)
    const tap = Math.max(0, Math.sin(t * 4.2)) * (Math.sin(t * 0.9) > -0.2 ? 0.16 : 0)
    pose(batter, blend(READY, { ...READY, swing: [-0.35, 0, 1] }, tap), 0.09)
  }
  const setBall = (at: Vec, spin = 0, glowSize = 1.4) => {
    ball.visible = true
    ball.position.set(...at)
    ball.rotation.set(spin, spin * 0.6, 0)
    ballGlow.scale.setScalar(glowSize)
  }
  /** Run-up and release. k: 0 at the top of the run, 1 when the ball arrives. */
  const RELEASE = 0.5
  const deliver = (k: number, target: Vec = CONTACT) => {
    const run = clamp(k / RELEASE)
    const z = mix(27, 18.4, run) - clamp((k - RELEASE) * 3) * 1.6
    const arm = k < RELEASE ? -1.2 - ease(span(run, 0.6, 1)) * 2.2 : -3.4 - ease(span(k, RELEASE, 0.7)) * 2.4
    place(bowler, -0.9, z, Math.PI, run < 0.95 ? Math.abs(Math.sin(run * 11)) * 0.14 : 0)
    pose(bowler, k < 0.72 ? running(run * 22, arm) : { torso: [0.6, 0, 0], legL: [-0.4, 0, 0], legR: [0.5, 0, 0], armR: [0.6, 0, 0], armL: [0.8, 0, 0] })
    if (k < RELEASE) return setBall([-0.55, 1.6 + Math.sin(run * 11) * 0.1, z - 0.2], 0, 0.6)
    const fly = span(k, RELEASE, 1)
    const release: Vec = [-0.5, 2.15, 17.6]
    const pitched: Vec = [0.05, 0.12, 5.2]
    const at = fly < 0.72 ? mixVec(release, pitched, fly / 0.72) : mixVec(pitched, target, (fly - 0.72) / 0.28)
    if (fly < 0.72) at[1] += Math.sin((fly / 0.72) * Math.PI) * 0.25
    setBall(at, fly * 30)
    for (let i = 1; i < 9; i++) fx(at[0], at[1], at[2] + i * 0.35, 0.13 * (1 - i / 9), i < 3 ? '#ffb27a' : '#ff6b5e')
    if (fly > 0.72) burst(pitched, (fly - 0.72) * 1.2, { n: 14, speed: 3, colors: ['#e3c88f', '#b8955a'], size: 0.12, life: 0.35, up: 0.7 })
  }
  const crack = (at: Vec, age: number, tint: string) => {
    if (age < 0) return
    burst(at, age, { n: 80, speed: 9, colors: ['#ffffff', '#ffe9a0', tint], size: 0.07, life: 0.7, gravity: 5, seed: 8 })
    // a shockwave of cubes
    if (age < 0.45) {
      const r = 0.3 + age * 9
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2
        fx(at[0], at[1] + Math.sin(a) * r, at[2] + Math.cos(a) * r, 0.09 * (1 - age / 0.45), i % 2 ? '#ffffff' : tint)
      }
    }
    if (age < 0.16) {
      flare.visible = true
      flare.position.set(...at)
      flare.scale.setScalar(5 * (1 - age / 0.2))
    }
  }
  /** Streaks that rush past the lens: pure speed. */
  const streaks = (t: number, from: Vec, dir: Vec, hex: string, n: number, spread: number) => {
    const next = random(14)
    for (let i = 0; i < n; i++) {
      const a = next() * Math.PI * 2
      const r = spread * (0.5 + next())
      const along = 26 - ((next() * 26 + t * 60) % 30)
      const side: Vec = [Math.cos(a) * r, Math.sin(a) * r, 0]
      position.set(from[0] + dir[0] * along + side[0], from[1] + dir[1] * along + side[1], from[2] + dir[2] * along)
      if (position.y < 0.1) continue
      rotation.setFromUnitVectors(scale.set(0, 0, 1), euler3.set(...dir))
      if (fxCount >= FX) return
      fxMesh.setMatrixAt(fxCount, matrix.compose(position, rotation, scale.set(0.035, 0.035, 2.2)))
      fxMesh.setColorAt(fxCount++, color(hex))
    }
  }
  const euler3 = new THREE.Vector3()

  const idleShot = (t: number, view: View, push = 0) => {
    const sway = Math.sin(t * 0.35) * 0.35
    const tall = aspect < 0.8
    if (view === 'home') {
      // On a phone the title fills the sky, so the moon waits out of shot.
      if (tall) shoot([1.35 + sway, 1.25, -6.6], [-2.4, 1.05, 6], 52)
      else shoot([0.9 + sway, 1.3, -6.4], [-1.3, 1.9, 8], 46)
    } else if (tall) shoot([0.75 + sway * 0.6 - push * 0.4, 1.3, -6 + push * 1.4], [0.25 - push * 0.5, 1 + push * 0.2, 6], 50)
    else shoot([0.9 + sway * 0.6 - push * 0.4, 1.35, -6.2 + push * 1.6], [-0.6, 1.55, 8], 44)
  }

  function idle(t: number, view: View): void {
    mood(NIGHT, NIGHT, 0)
    crowdUniforms.uWave.value = ((t % 10) / 3) * Math.PI * 2 - Math.PI
    standReady(t)
    place(bowler, -0.9, 21, Math.PI)
    const toss = (t * 0.8) % 1
    pose(bowler, { torso: [0.05, 0, 0], armR: [-1.1 - Math.sin(toss * Math.PI) * 0.3, 0, 0], armL: [0.1, 0, -0.1], legL: [0, 0, -0.1], legR: [0, 0, 0.1] })
    setBall([-1.2, 1.25 + Math.sin(toss * Math.PI) * 0.9, 20.5], t * 6, 0.7)
    place(umpire, 1.3, 20.6, Math.PI)
    pose(umpire, {})
    place(fielders[0], 13, 24, Math.PI + 0.5)
    pose(fielders[0], { torso: [0.4, 0, 0], armL: [-0.7, 0, 0], armR: [-0.7, 0, 0], legL: [-0.3, 0, -0.2], legR: [-0.3, 0, 0.2], kneeL: [0.5, 0, 0], kneeR: [0.5, 0, 0] }, 0.06)
    place(fielders[1], -15, 28, Math.PI - 0.5)
    pose(fielders[1], { torso: [0.4, 0, 0], armL: [-0.7, 0, 0], armR: [-0.7, 0, 0] })
    idleShot(t, view)
  }

  function six(t: number, view: View, sixes: number): void {
    const HIT = 1.55
    const LAUNCH = 1.95
    const BOOM = 3.4
    const bite = moon.bites[Math.min(sixes, moon.bites.length - 1)]
    const target: Vec = [MOON[0] + bite[0] * MOON_CELL, MOON[1] + bite[1] * MOON_CELL, MOON[2] + bite[2] * MOON_CELL]
    moon.bite(sixes + (t > BOOM ? 1 : 0))
    mood(NIGHT, VIOLET, span(t, BOOM, BOOM + 0.25))
    place(batter, -0.42, 0.1, Math.PI / 2)
    place(umpire, 1.3, 20.6, Math.PI)
    pose(umpire, {})

    if (t < 0.85) {
      pose(batter, blend(READY, BACKLIFT, ease(span(t, 0.5, 0.85))), 0.09)
      deliver(span(t, 0, 0.98))
      idleShot(0, view, ease(t / 0.85))
      return
    }
    if (t < LAUNCH) {
      // Slow motion. The ball hangs, the bat comes through, everything stops.
      const slow = span(t, 0.85, HIT)
      const swing = ease(span(t, 1.2, HIT))
      const after = ease(span(t, HIT + 0.14, LAUNCH + 0.1))
      pose(batter, after > 0 ? blend(STRIKE, FOLLOW, after) : blend(BACKLIFT, STRIKE, swing), 0.1)
      if (t < HIT) {
        const at = mixVec([0.12, 0.35, 4.6], CONTACT, slow)
        setBall(at, t * 9, 1.1)
        for (let i = 1; i < 12; i++) fx(at[0], at[1] - i * 0.018, at[2] + i * 0.16, 0.14 * (1 - i / 12), i < 4 ? '#ffd9a0' : '#ff6b5e')
      } else {
        const go = span(t, HIT + 0.14, LAUNCH)
        setBall([CONTACT[0], CONTACT[1] + go * go * 3, CONTACT[2] + go * go * 5], t * 40, 2.2)
      }
      crack(CONTACT, t < HIT + 0.14 ? (t - HIT) * 0.35 : t - HIT - 0.09, '#c9a8ff')
      const orbit = mix(-0.5, 0.35, span(t, 0.85, LAUNCH))
      const near = aspect < 0.8 ? 3.4 : 2.9
      shoot([Math.cos(orbit) * near, 0.55, 0.5 + Math.sin(orbit) * near], [-0.1, 0.95, 0.5], 50, -0.1)
      jolt(t - HIT, 0.16, 0.4)
      return
    }
    if (t < BOOM) {
      // Riding behind the ball, out of the stadium and into the sky.
      pose(batter, FOLLOW)
      const k = span(t, LAUNCH, BOOM)
      const travel = k ** 1.75
      const path = (u: number): Vec => {
        const p = mixVec(CONTACT, target, u)
        p[1] += Math.sin(u * Math.PI) * 9
        return p
      }
      const at = path(travel)
      const next = path(Math.min(1, travel + 0.02))
      const dir = euler3.set(next[0] - at[0], next[1] - at[1], next[2] - at[2]).normalize().toArray() as Vec
      setBall(at, t * 30, 3.6)
      const twist = k * 2.4
      const back = mix(2.2, 3.4, k)
      const from: Vec = [at[0] - dir[0] * back + Math.cos(twist) * 0.35, at[1] - dir[1] * back + 0.55, at[2] - dir[2] * back]
      shoot(from, [at[0] + dir[0] * 7, at[1] + dir[1] * 7, at[2] + dir[2] * 7], mix(78, 60, k), Math.sin(k * 5) * 0.25)
      // A comet's tail, streaming back past the lens.
      const wild = random(6)
      for (let i = 0; i < 90; i++) {
        const back = wild() * 1.7
        const r = 0.05 + back * 0.13
        const a = wild() * 6.28 + t * 9
        fx(at[0] - dir[0] * back + Math.cos(a) * r, at[1] - dir[1] * back + Math.sin(a) * r, at[2] - dir[2] * back, 0.085 * (1 - back / 1.8), ['#ffffff', '#e6d9ff', '#b78cff', '#ff9f6b'][i % 4], a)
      }
      streaks(t, at, dir, k > 0.3 ? '#d9c2ff' : '#ffffff', 60, 3.2)
      jolt(t - LAUNCH, 0.12, 0.5)
      return
    }

    // The moon goes bang.
    const age = t - BOOM
    pose(batter, blend(FOLLOW, ALOFT, ease(span(age, 0.7, 1.3))))
    batter.root.rotation.y = mix(Math.PI / 2, 0, ease(span(age, 0.7, 1.3)))
    batter.root.position.y = age > 1.4 ? Math.max(0, Math.sin((age - 1.4) * 6)) * 0.3 : 0
    pose(umpire, { armL: [0, 0, -2.95], armR: [0, 0, 2.95] })
    place(partner, 1.3, 9, Math.PI)
    pose(partner, { ...ALOFT, swing: [-2.9, 0, Math.sin(t * 9) * 0.3] })
    partner.root.position.y = Math.abs(Math.sin(t * 7)) * 0.35

    burst(target, age, { n: 420, speed: 150, colors: ['#fff3cf', '#ffe08a', '#d9c2ff', '#b78cff', '#ffffff'], size: 4.2, life: 2.6, gravity: 5, seed: 4 })
    burst(target, age - 0.08, { n: 160, speed: 260, colors: ['#ffffff', '#c9a8ff'], size: 2, life: 1.8, gravity: 2, seed: 41 })
    if (age < 1.1) {
      const r = age * 120
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * Math.PI * 2
        fx(target[0] + Math.cos(a) * r, target[1] + Math.sin(a) * r * 0.45, target[2] - 6, 2.6 * (1 - age / 1.1), i % 2 ? '#ffffff' : '#c9a8ff')
      }
    }
    if (age < 0.5) {
      flare.visible = true
      flare.position.set(...target)
      flare.scale.setScalar(300 * (1 - age / 0.5))
    }
    // Pieces of moon streak down and burst over the stands.
    const next = random(52)
    const inks = [['#ffffff', '#d9c2ff', '#b78cff'], ['#ffe08a', '#ffc857', '#ffffff'], ['#ff9ab0', '#ff4d5e', '#ffffff'], ['#9be8ff', '#58d9ff', '#ffffff']]
    for (let i = 0; i < 16; i++) {
      const start = 0.35 + i * 0.36 + next() * 0.15
      const over: Vec = [(next() - 0.5) * 84, 28 + next() * 22, 34 + next() * 40]
      const fall = span(age, start, start + 0.6)
      if (age > start && fall < 1) {
        for (let j = 0; j < 12; j++) {
          const at = mixVec(target, over, clamp(fall - j * 0.018))
          fx(at[0], at[1], at[2], 1.3 * (1 - j / 12), j < 3 ? '#ffffff' : inks[i % 4][1], t * 8)
        }
      }
      burst(over, age - start - 0.6, { n: 64, speed: 38, colors: inks[i % 4], size: 0.95, life: 1.7, gravity: 6, seed: 100 + i })
    }
    // Confetti near the camera.
    const paper = random(8)
    for (let i = 0; i < 150; i++) {
      const x = (paper() - 0.5) * 14
      const z = -3 + paper() * 15
      const drop = (paper() * 9 + age * (1.1 + paper())) % 9
      if (age * 5 < drop - 1) continue
      fx(x + Math.sin(t * 2 + i) * 0.3, 8 - drop, z, [0.1, 0.02, 0.07], ['#d9c2ff', '#ffc857', '#ffffff', '#ff4d5e'][i % 4], t * 4 + i)
    }
    const around = ease(span(age, 0.8, 6)) * 0.9
    const tall = aspect < 0.8
    shoot([0.5 - around * 2, 0.7, tall ? -6.6 : -5.4], [-0.9 + around * 0.7, tall ? 1.7 : 2.3, 6], mix(58, 52, span(age, 0, 1)))
    jolt(age, 0.5, 0.8)
  }

  function four(t: number, view: View): void {
    const HIT = 1.3
    const RUN = 1.6
    const BANG = 3
    const wall = 47.4
    // Where the ball meets the boards, measured from the middle of the ground.
    const end: Vec = [FOUR_DIR[0] * wall, 0.5, FOUR_DIR[2] * wall + 9 - 7]
    const start: Vec = [CONTACT[0], 0.16, CONTACT[2]]
    const along = euler3.set(end[0] - start[0], 0, end[2] - start[2]).normalize().toArray() as Vec
    const side: Vec = [along[2], 0, -along[0]]
    const facing = Math.atan2(-along[0], -along[2])
    mood(NIGHT, FIRE, span(t, BANG, BANG + 0.3))
    place(batter, -0.42, 0.1, Math.PI / 2)

    const at = (u: number, off = 0): Vec => [mix(start[0], end[0], u) + side[0] * off, 0, mix(start[2], end[2], u) + side[2] * off]

    if (t < 0.75) {
      // From behind the bowler's arm.
      pose(batter, blend(READY, BACKLIFT, ease(span(t, 0.45, 0.75))), 0.09)
      deliver(span(t, -0.1, 0.95))
      shoot([1.5 - t * 0.5, 2.3 - t * 0.6, 25 - t * 9], [-0.2, 1, 0], 40, 0.04)
      return
    }
    if (t < RUN) {
      const swing = ease(span(t, 0.95, HIT))
      const after = ease(span(t, HIT + 0.1, RUN))
      pose(batter, after > 0 ? blend(STRIKE, DRIVE, after) : blend(BACKLIFT, STRIKE, swing), mix(0.1, 0.24, after))
      if (t < HIT) setBall(mixVec([0.1, 0.3, 4.4], CONTACT, span(t, 0.75, HIT)), t * 12)
      else {
        const go = span(t, HIT + 0.1, RUN)
        setBall([mix(CONTACT[0], start[0] + along[0] * 4, go), mix(CONTACT[1], 0.2, go), mix(CONTACT[2], start[2] + along[2] * 4, go)], t * 30, 2)
      }
      crack(CONTACT, t < HIT + 0.1 ? (t - HIT) * 0.4 : t - HIT - 0.06, '#ff6b6b')
      const slide = span(t, 0.75, RUN)
      shoot([mix(2.6, 1.7, slide), 0.3, mix(3.2, 3.9, slide)], [-0.15, 0.85, 0.2], 52, 0.13)
      jolt(t - HIT, 0.13)
      return
    }

    const u = 1 - (1 - span(t, RUN, BANG)) ** 1.25
    // One is nutmegged, one dives, one slides at the rope. All miss.
    const nutmeg = at(0.3)
    place(fielders[0], nutmeg[0], nutmeg[2], facing)
    const peek = ease(span(u, 0.3, 0.42))
    pose(fielders[0], { torso: [mix(0.95, 1.7, peek), 0, 0], head: [mix(-0.4, 0.8, peek), 0, 0], legL: [-0.1, 0, -0.52], legR: [-0.1, 0, 0.52], armL: [-1.1, 0, 0.3], armR: [-1.1, 0, -0.3] }, 0.12)
    const leap = span(u, 0.34, 0.6)
    const dive = at(0.58, mix(4.4, 0.75, ease(leap)))
    place(fielders[1], dive[0], dive[2], facing - Math.PI / 2, Math.sin(leap * Math.PI) * 0.75 - 0.5 * ease(leap))
    pose(fielders[1], { hips: [ease(clamp(leap * 2.2)) * 1.45, 0, 0], armL: [-2.9, 0, 0], armR: [-2.9, 0, 0], legL: [0.25, 0, -0.1], legR: [-0.1, 0, 0.1], head: [-0.7, 0, 0] })
    if (leap > 0.85) burst([dive[0], 0.1, dive[2]], (leap - 0.85) * 2, { n: 30, speed: 5, colors: ['#38b066', '#c9a86a'], size: 0.16, life: 0.5, up: 0.8 })
    const skid = ease(span(u, 0.62, 0.9))
    const rope = at(0.87, mix(-6, -0.9, skid))
    place(fielders[2], rope[0], rope[2], facing + Math.PI / 2, -0.45 * skid)
    pose(fielders[2], skid > 0.35 ? { torso: [-0.75, 0, 0], legL: [-1.5, 0, 0], legR: [-1.2, 0, 0], kneeR: [0.9, 0, 0], armL: [-1.4, 0, 0], armR: [-1.2, 0, 0] } : running(t * 22))

    // Scorched grass behind the ball.
    for (let i = 0; i < 90; i++) {
      const p = i / 90
      if (p > u) break
      const age = (u - p) * 1.5 + Math.max(0, t - BANG) * 0.5
      if (age > 1.3) continue
      // Keep the fire out of the lens while the camera is riding behind the ball.
      const chasing = t < BANG
      if (chasing && (u - p) * 48 > 1.3) continue
      const spot = at(p, Math.sin(i * 7) * 0.08)
      const lick = (chasing ? 0.2 : 1) * (1 - age / 1.3) * (0.5 + 0.5 * Math.abs(Math.sin(t * 17 + i * 2.3)))
      fx(spot[0], lick * 0.3, spot[2], [chasing ? 0.05 : 0.12, lick * 0.75, chasing ? 0.05 : 0.12], !chasing && age < 0.15 ? '#fff0b0' : age < 0.5 ? '#ffb347' : '#ff5a4a')
    }

    const bang = t - BANG
    setBoards((angle, i) => {
      const home = Math.atan2(end[2] - 9, end[0])
      let gap = Math.abs(angle - home)
      gap = Math.min(gap, Math.PI * 2 - gap)
      const age = bang - gap * 0.42
      if (age < 0) return null
      const kick = age < 0.45 ? Math.sin((age / 0.45) * Math.PI) : 0
      return { up: kick * 2.6, turn: age < 0.45 ? (age / 0.45) * Math.PI * 2 : 0, hex: (Math.floor(age * 6) + i) % 2 ? '#ff4d5e' : '#ffc857' }
    })

    if (t < BANG) {
      const p = at(u)
      const y = 0.16 + Math.abs(Math.sin(u * 22)) * 0.16 * (1 - u * 0.5)
      setBall([p[0], y, p[2]], t * 40, 1.8)
      const back = aspect < 0.8 ? 2 : 1.7
      const from: Vec = [p[0] - along[0] * back, 0.5 + Math.sin(u * Math.PI) * 0.1, p[2] - along[2] * back]
      shoot(from, [p[0] + along[0] * 7, 0.75, p[2] + along[2] * 7], 74, Math.sin(u * 9) * 0.07)
      streaks(t, [p[0], 0.8, p[2]], along, '#c9f5d6', 34, 2.4)
      jolt((t * 3) % 0.4, 0.012)
      return
    }

    // The whole boundary goes up, both ways round from where it hit.
    const p = mixVec(end, [end[0] - along[0] * 4, 0.2, end[2] - along[2] * 4], span(bang, 0, 0.5))
    setBall([p[0], 0.2 + Math.abs(Math.sin(bang * 8)) * Math.max(0, 1 - bang), p[2]], bang * 10)
    burst(end, bang, { n: 180, speed: 26, colors: ['#ffffff', '#ffe08a', '#ff9f43', '#ff4d5e'], size: 0.6, life: 1.5, gravity: 14, up: 0.8, seed: 3 })
    const home = Math.atan2(end[2] - 9, end[0])
    const wild = random(19)
    for (let i = 0; i < 44; i++) {
      const offset = (i / 44) * Math.PI * 2 - Math.PI
      const age = bang - Math.abs(offset) * 0.42
      if (age < 0) {
        wild()
        continue
      }
      const pulse = age < 0.9 ? 1 : 0.35 + 0.65 * Math.max(0, Math.sin(age * 3.4 - Math.abs(offset) * 3))
      const height = 17 * Math.min(1, age * 7) * pulse * (0.75 + wild() * 0.4)
      const x = Math.cos(home + offset) * 49
      const z = Math.sin(home + offset) * 49 + 9
      for (let j = 0; j < 11; j++) {
        const k = ((j / 11 + age * 2.1) % 1)
        const flicker = Math.sin(t * 21 + i * 5 + j * 3)
        fx(x + flicker * 0.7 * k, k * height, z + Math.cos(t * 19 + j) * 0.7 * k, 2.3 * (1 - k * 0.8) * Math.min(1, pulse + 0.2), k < 0.22 ? '#fff6cf' : k < 0.5 ? '#ffc857' : k < 0.78 ? '#ff8a3d' : '#e5384a', t * 5 + j)
      }
    }
    pose(batter, blend(DRIVE, ALOFT, ease(span(bang, 0.6, 1.1))))
    batter.root.rotation.y = mix(Math.PI / 2, 0.5, ease(span(bang, 0.6, 1.1)))
    place(umpire, 1.6, 20.6, Math.PI)
    pose(umpire, { armR: [-1.5, Math.sin(t * 8) * 0.9, 0] })
    const tall = aspect < 0.8
    if (bang < 2.3) {
      // Whip round the ground, chasing the fire.
      const turn = home + 0.12 + ease(span(bang, 0.15, 2.5)) * 2.7
      const lift = ease(span(bang, 0, 2))
      shoot(
        [Math.cos(turn) * -14, mix(2.2, 6, lift), 9 + Math.sin(turn) * -14],
        [Math.cos(turn) * 40, mix(5.5, tall ? 6 : 8, lift), 9 + Math.sin(turn) * 40],
        60,
        -0.09 * Math.sin(span(bang, 0.15, 2.5) * Math.PI),
      )
      jolt(bang, 0.8, 0.7)
    } else {
      const k = span(bang, 2.3, 6)
      shoot([mix(1.6, 0.2, k), 0.6, mix(-4.6, -5.6, k)], [-0.4, tall ? 1.4 : 2, 4], 54)
    }
  }

  function walkOfShame(t: number): void {
    const HIT = 1.35
    const POOF = 2.45
    const WALK = 3.3
    const dark = ease(span(t, HIT + 0.1, 3.2))
    mood(NIGHT, GLOOM, dark)
    place(batter, -0.42, 0.1, Math.PI / 2)

    const since = t - HIT
    if (since > 0) {
      // Slow motion while the wood is in the air.
      const s = since < 0.75 ? since * 0.55 : 0.41 + (since - 0.75) * 1.4
      const flights: [Vec, Vec][] = [[[-1.5, 3.6, -2.4], [9, 2, 3]], [[0.25, 4.6, -4.2], [-13, 1, 2]], [[1.7, 3.2, -2.9], [8, -3, -5]]]
      stumps.forEach((stump, i) => {
        const [v, spin] = flights[i]
        const x = [-0.13, 0, 0.13][i]
        const flight = Math.min(s, (v[1] + Math.sqrt(v[1] ** 2 + 6)) / 9.8)
        stump.position.set(x + v[0] * flight, Math.max(0.05, 0.38 + v[1] * flight - 4.9 * flight * flight), -1.15 + v[2] * flight)
        if (flight < s) stump.rotation.set(Math.PI / 2, 0, i)
        else stump.rotation.set(spin[0] * flight, spin[1] * flight, spin[2] * flight)
      })
      bails.forEach((bail, i) => {
        bail.position.set(-0.07 + i * 0.14 + (i ? 1.1 : -0.9) * s, Math.max(0.04, 0.79 + 4.4 * s - 4.9 * s * s), -1.15 - 1.7 * s)
        bail.rotation.set(s * 17, s * 9, 0)
        bail.material = flat(Math.floor(t * 16) % 2 ? '#ff2a3c' : '#ffffff')
      })
      burst([0, 0.6, -1.15], s, { n: 90, speed: 7, colors: ['#ffffff', '#ff2a3c', '#ffe0a0', '#ffc857'], size: 0.055, life: 0.9, gravity: 6, seed: 2 })
    }

    if (t < 0.7) {
      // He has nodded off.
      pose(batter, blend(READY, SLUMP, 0.75))
      batter.head.rotation.x = 0.55 + Math.sin(t * 6) * 0.1
      const drift = (t * 1.3) % 1
      for (const [i, size] of [0.09, 0.14, 0.2].entries()) {
        const x = -0.1 - i * 0.24 - drift * 0.1
        const y = 1.95 + i * 0.28 + drift * 0.1
        fx(x, y + size, 0.2, [size, size * 0.28, 0.04], '#ffffff')
        fx(x, y, 0.2, [size, size * 0.28, 0.04], '#ffffff')
        position.set(x, y + size / 2, 0.2)
        fxMesh.setMatrixAt(fxCount, matrix.compose(position, rotation.setFromEuler(euler.set(0, 0, -0.8)), scale.set(size * 1.2, size * 0.28, 0.04)))
        fxMesh.setColorAt(fxCount++, color('#ffffff'))
      }
      deliver(span(t, -0.1, 0.95), [0, 0.6, -1.1])
      shoot([2.2, 1.3, 3.6], [-0.35, 1.25, -0.2], 46)
      return
    }
    if (t < 2.05) {
      // Stump cam.
      const wake = ease(span(t, 1.05, 1.3))
      pose(batter, blend(blend(READY, SLUMP, 0.6), BACKLIFT, wake * 0.5))
      batter.root.position.x = -0.75
      if (t < HIT) {
        const p = mixVec([0.1, 0.5, 9], [0, 0.6, -1.1], span(t, 0.7, HIT))
        setBall(p, t * 14, 1.6)
        for (let i = 1; i < 14; i++) fx(p[0], p[1], p[2] + i * 0.2, 0.15 * (1 - i / 14), i < 4 ? '#ffd9a0' : '#ff5a4a')
      }
      const k = span(t, 0.7, 2.05)
      shoot([mix(0.3, 0.05, k), 0.28, aspect < 0.8 ? -3.1 : -2.8], [-0.12, 0.95, 1], 56, mix(-0.06, 0.1, k))
      jolt(since, 0.14, 0.45)
      return
    }

    const poof = t - POOF
    const path: Vec = [0.96, 0, 0.28]
    if (poof < 0) {
      pose(batter, blend(BACKLIFT, SLUMP, ease(span(t, 2.05, 2.3))))
      batter.root.rotation.y = 0.6
      const squash = span(t, 2.33, POOF)
      batter.root.scale.set(1 + squash * 0.35, 1 - squash * 0.5, 1 + squash * 0.35)
    } else batter.root.visible = false

    const walked = Math.max(0, t - WALK) * 1.15
    const at: Vec = [-0.42 + path[0] * walked, 0, 0.1 + path[2] * walked]
    const facing = Math.atan2(path[0], path[2])
    if (poof >= 0) {
      const pop = poof < 0.35 ? 1 + Math.sin((poof / 0.35) * Math.PI) * 0.35 : 1
      const turn = ease(span(t, WALK - 0.45, WALK))
      waddle(duck, at, mix(0.6, facing, turn), walked * 6.5, 1.15, mix(-0.1, 0.5, ease(span(poof, 0.35, 0.8))))
      duck.root.scale.set(1.15 * (2 - pop), 1.15 * pop, 1.15 * (2 - pop))
      draggedBat.visible = true
      const next = random(60)
      for (let i = 0; i < 34 && poof < 0.9; i++) {
        const a = next() * 6.28
        const r = (0.3 + next() * 1.3) * Math.sqrt(poof / 0.9)
        fx(-0.42 + Math.cos(a) * r, 0.8 + (next() - 0.4) * 1.4 + poof * 0.7, 0.1 + Math.sin(a) * r, (0.35 + next() * 0.3) * (1 - poof / 0.9), i % 3 ? '#eef3f8' : '#b7c4d6', i)
      }
      // Tears.
      for (let i = 0; i < 4; i++) {
        const k = (t * 1.5 + i / 4) % 1
        for (const s of [-1, 1]) {
          const reach = 0.3 + k * 0.42
          fx(at[0] + Math.cos(facing) * reach * s + path[0] * 0.7, Math.max(0.05, 1.45 + k * 0.7 - k * k * 2.1), at[2] - Math.sin(facing) * reach * s + path[2] * 0.7, 0.09, '#8fdcff')
        }
      }
    }
    // The ducklings fall in behind, one by one.
    ducklings.forEach((d, i) => {
      const appear = WALK + 0.5 + i * 0.4
      if (t < appear) return
      const gap = 1.75 + i * 0.85 + (1 - ease(span(t, appear, appear + 0.7))) * 3
      const hop = Math.abs(Math.sin(t * 9 + i * 1.3)) * 0.12
      waddle(d, [at[0] - path[0] * gap, hop, at[2] - path[2] * gap], facing, t * 13 + i, 0.44, 0.15)
    })
    // His own private weather.
    const grow = ease(span(t, WALK + 0.2, WALK + 1))
    if (grow > 0) {
      for (const [x, y, z, s] of [[0, 0, 0, 1], [0.7, -0.05, 0.1, 0.8], [-0.7, -0.05, 0, 0.8], [0.3, 0.32, 0, 0.75], [-0.3, 0.28, 0.1, 0.7], [0, -0.1, 0.45, 0.7]]) {
        fx(at[0] + x, 3.3 + y + Math.sin(t * 2) * 0.05, at[2] + z, [s * grow, s * 0.55 * grow, s * grow], y < 0 ? '#51608a' : '#6b7ba8')
      }
      const drops = random(33)
      for (let i = 0; i < 46; i++) {
        const x = (drops() - 0.5) * 1.9
        const z = (drops() - 0.5) * 1.2
        const y = 3 - ((drops() * 3 + t * 6) % 3)
        fx(at[0] + x, y, at[2] + z, [0.03, 0.26 * grow, 0.03], '#8fdcff')
      }
    }
    spot.visible = true
    spot.position.set(at[0], 0, at[2])
    spotDisc.material.opacity = 0.3 * dark
    spotCone.material.opacity = 0.08 * dark
    spotLight.intensity = 34 * dark

    const tall = aspect < 0.8
    if (t < WALK) {
      const k = span(t, 2.05, WALK)
      shoot([1.5, 1.2, mix(4.6, 4, k)], [-0.4, tall ? 1.15 : 1.3, 0], tall ? 46 : 42)
    } else {
      // Track alongside, drifting back as he gets smaller in a big dark ground.
      const k = ease(span(t, WALK, 10))
      const lead = at[0] - mix(0, tall ? 1 : 1.7, ease(span(t, WALK, WALK + 2)))
      const away = ease(span(t, WALK - 0.2, WALK + 2.2))
      shoot([lead + 0.8, mix(1.2, 1.9, k), at[2] + mix(4.4, tall ? 10.5 : 7.2, away)], [lead, tall ? 1.7 : 1.9, at[2]], tall ? 48 : 44)
    }
  }

  /** The four everyday shots share a delivery, then each gets its own joke. */
  function everyday(tier: 'single' | 'legbye' | 'slog' | 'two', t: number, view: View): void {
    const HIT = 1.1
    const age = t - HIT
    const tall = aspect < 0.8
    mood(NIGHT, { ...NIGHT, hop: 0.6 }, tier === 'single' || tier === 'legbye' ? 0 : span(age, 0.3, 1.2))
    place(batter, -0.42, 0.1, Math.PI / 2)
    place(umpire, 2.2, 20.6, Math.PI)
    pose(umpire, {})
    if (t < 0.6) {
      pose(batter, blend(READY, BACKLIFT, ease(span(t, 0.35, 0.6)) * (tier === 'legbye' ? 0.4 : 1)), 0.09)
      deliver(span(t, -0.25, 1.0))
      idleShot(0, view, ease(t / 0.6))
      return
    }
    const pad: Vec = [-0.1, 0.4, 0.4]
    if (t < HIT) {
      const k = ease(span(t, 0.8, HIT))
      pose(batter, tier === 'legbye' ? blend(BACKLIFT, STRIKE, k * 0.4) : blend(BACKLIFT, STRIKE, k), 0.1)
      setBall(mixVec([0.1, 0.4, 5], tier === 'legbye' ? pad : CONTACT, span(t, 0.6, HIT)), t * 14)
    } else crack(tier === 'legbye' ? pad : CONTACT, age, { single: '#57e08d', legbye: '#d8c27a', slog: '#ff9f43', two: '#58d9ff' }[tier])

    const dash = (rig: Rig, x: number, from: number, to: number, k: number) => {
      place(rig, x, mix(from, to, k), to > from ? 0 : Math.PI, Math.abs(Math.sin(t * 13)) * 0.08)
      pose(rig, k > 0 && k < 1 ? running(t * 13) : { swing: [-0.5, 0, 0] })
      if (k > 0 && k < 1) for (let i = 0; i < 5; i++) fx(x, 0.1 + i * 0.03, rig.root.position.z - Math.sign(to - from) * (0.4 + i * 0.25), 0.16 * (1 - i / 5), '#e3c88f', i)
    }

    if (tier === 'legbye') {
      if (age >= 0) {
        // Clang. He hops about holding his shin while the ball dribbles off.
        const hop = Math.abs(Math.sin(age * 8))
        place(batter, -0.42 + Math.sin(age * 2.5) * 0.35, 0.1, Math.PI / 2 - Math.min(age, 1) * 1.1, hop * 0.32)
        pose(batter, { torso: [0.55, 0, Math.sin(age * 8) * 0.1], head: [-0.5, 0, Math.sin(age * 16) * 0.12], legL: [-1.7, 0, 0], kneeL: [1.8, 0, 0], legR: [0, 0, 0], swing: [-0.9, 0, 0.1] })
        const k = 1 - Math.exp(-2.2 * age)
        setBall([mix(pad[0], 3.4, k), 0.14 + Math.abs(Math.sin(age * 6)) * 0.8 * Math.exp(-2 * age), mix(pad[2], 2.4, k)], age * 12, 1)
        for (let i = 0; i < 6; i++) {
          const a = age * 5 + (i / 6) * 6.28
          fx(batter.root.position.x + Math.cos(a) * 0.55, 2.35 + hop * 0.3 + Math.sin(a * 2) * 0.07, 0.1 + Math.sin(a) * 0.55, 0.13, i % 2 ? '#ffc857' : '#ffffff', a)
        }
      }
      shoot([3.2, 1.2, tall ? 4.4 : 3.6], [-0.2, 1.15, 0.1], 48, 0.03)
      jolt(age, 0.1)
      return
    }

    if (tier === 'slog') {
      const LAND = 1.75
      const land: Vec = [5.5, 0.15, 17]
      if (age >= 0) {
        pose(batter, blend(STRIKE, FOLLOW, ease(span(age, 0, 0.25))))
        const k = clamp(age / LAND)
        const at: Vec = [mix(CONTACT[0], land[0], k), Math.max(0.15, CONTACT[1] * (1 - k) + Math.sin(k * Math.PI) * 24), mix(CONTACT[2], land[2], k)]
        setBall(at, age * 20, 2)
        for (let i = 1; i < 16; i++) {
          const p = clamp(k - i * 0.016)
          if (k < 1) fx(mix(CONTACT[0], land[0], p), CONTACT[1] * (1 - p) + Math.sin(p * Math.PI) * 24, mix(CONTACT[2], land[2], p), 0.28 * (1 - i / 16), i < 5 ? '#ffe0a0' : '#ff9f43')
        }
        // "Mine!" "Mine!" They meet head-on and it drops between them.
        const close = clamp(age / (LAND - 0.12))
        const daze = Math.max(0, age - LAND + 0.12)
        for (const side of [-1, 1]) {
          const rig = fielders[side < 0 ? 0 : 1]
          const x = land[0] + side * mix(9, 0.42, close) + side * Math.min(daze * 2.4, 1.1)
          place(rig, x, land[2] + 0.5, side < 0 ? Math.PI / 2 : -Math.PI / 2, daze ? Math.max(-0.55, Math.sin(Math.min(daze * 5, 3.14)) * 0.5 - daze * 1.6) : 0)
          pose(rig, daze ? { hips: [-Math.min(daze * 4, 1.45), 0, 0], armL: [-1.8, 0, -0.6], armR: [-1.8, 0, 0.6], legL: [-0.4, 0, 0], legR: [-0.2, 0, 0] } : { ...running(t * 15), torso: [0, 0, 0], armL: [-2.7, 0, 0.2], armR: [-2.7, 0, -0.2], head: [-0.6, 0, 0] })
        }
        burst([land[0], 1.5, land[2] + 0.5], daze || -1, { n: 40, speed: 7, colors: ['#ffffff', '#ffc857', '#ff9f43'], size: 0.2, life: 0.8, seed: 12 })
        burst(land, age - LAND, { n: 40, speed: 5, colors: ['#38b066', '#c9a86a'], size: 0.18, life: 0.7, up: 0.9, seed: 13 })
        if (age < 0.95) {
          const follow = ease(span(age, 0.05, 0.6))
          shoot([3.2, 0.6, -3.4], mixVec([0, 1, 0.5], at, follow), mix(50, 62, follow))
        } else {
          const settle = ease(span(age, 0.95, LAND))
          shoot([land[0] + 1, tall ? 1.5 : 1.3, land[2] - (tall ? 6.6 : 5.4)], [land[0], mix(4.5, 1.2, settle), land[2]], 54)
        }
        jolt(age, 0.12)
        jolt(daze || -1, 0.14)
      } else shoot([3.2, 0.6, -3.4], [0, 1, 0.5], 50)
      return
    }

    // Running between the wickets.
    const far: Vec = tier === 'single' ? [9, 0.14, 11] : [24, 0.14, 26]
    if (age >= 0) {
      const roll = 1 - Math.exp(-(tier === 'single' ? 2 : 1.3) * age)
      setBall([mix(CONTACT[0], far[0], roll), 0.14 + Math.abs(Math.sin(age * 9)) * 0.35 * Math.exp(-3 * age), mix(CONTACT[2], far[2], roll)], age * 16)
      const chase = clamp(age / 1.6)
      place(fielders[0], mix(far[0] + 5, far[0] + 0.7, chase), mix(far[2] + 9, far[2] + 0.4, chase), Math.PI + 0.4)
      pose(fielders[0], chase < 1 ? running(t * 15) : { torso: [1.1, 0, 0], armL: [-0.6, 0, 0], armR: [-0.6, 0, 0] })
      if (tier === 'single') {
        const k = ease(span(age, 0.2, 1.7))
        if (age < 0.2) pose(batter, blend(STRIKE, DRIVE, age / 0.2 * 0.5), 0.12)
        else dash(batter, -1.1, 0.6, 17.2, k)
        dash(partner, 1.1, 17.2, 0.8, k)
      } else {
        const out = span(age, 0.15, 0.85)
        const back = span(age, 0.92, 1.62)
        dash(batter, -1.1, back > 0 ? 17.2 : 0.6, back > 0 ? 0.6 : 17.2, back > 0 ? back : out)
        dash(partner, 1.1, back > 0 ? 0.8 : 17.2, back > 0 ? 17.2 : 0.8, back > 0 ? back : out)
        if (back > 0.82) {
          // Full stretch to make his ground.
          const slide = span(back, 0.82, 1)
          batter.root.position.y = -0.55 * slide
          pose(batter, { hips: [1.35 * slide, 0, 0], swing: [-2.6, 0, 0], head: [-0.7, 0, 0], legL: [0.2, 0, 0] })
          burst([-1.1, 0.1, 0.4], age - 1.5, { n: 60, speed: 6, colors: ['#e3c88f', '#c9a86a', '#ffffff'], size: 0.17, life: 0.9, up: 0.8, seed: 17 })
        }
      }
    }
    const runner = age > 0.2 ? batter.root.position.z : 0.4
    if (tier === 'single') shoot([5.4, 1.5, runner - 2.4], [-0.4, 1, runner + 0.9], 54)
    else {
      const lag = age < 0.2 ? 0 : Math.sin(age * 4) * 0.6
      shoot([4.4, 0.9, runner - 1.6 + lag], [-0.6, 0.85, runner + 0.6], 58, Math.sin(age * 4) * 0.04)
    }
    jolt(age, 0.08)
  }

  return {
    resize(width, height) {
      renderer.setSize(width, height, false)
      aspect = width / height
      camera.aspect = aspect
    },
    render(scene, t, view, sixes) {
      // Back to an empty stage; the scene puts on it only what it needs.
      fxCount = 0
      for (const rig of everyone) {
        rig.root.visible = false
        rig.root.scale.setScalar(1)
      }
      duck.root.visible = false
      for (const d of ducklings) d.root.visible = false
      ball.visible = false
      flare.visible = false
      spot.visible = false
      clouds.visible = scene === 'six' && t > 1.9 && t < 3.4
      crowdUniforms.uTime.value = t
      crowdUniforms.uWave.value = -9
      stumps.forEach((stump, i) => {
        stump.position.set([-0.13, 0, 0.13][i], 0.38, -1.15)
        stump.rotation.set(0, 0, 0)
      })
      bails.forEach((bail, i) => {
        bail.position.set(i ? 0.07 : -0.07, 0.79, -1.15)
        bail.rotation.set(0, 0, 0)
        bail.material = flat('#ffffff')
      })
      moon.bite(sixes)
      setBoards(() => null)

      if (scene === 'idle') idle(t, view)
      else if (scene === 'six') six(t, view, sixes)
      else if (scene === 'four') four(t, view)
      else if (scene === 'duck') walkOfShame(t)
      else everyday(scene, t, view)

      for (const { rig, mesh } of shadows) {
        mesh.visible = rig.root.visible
        mesh.position.set(rig.root.position.x, 0.045, rig.root.position.z)
      }
      sky.position.copy(camera.position)
      stars.position.copy(camera.position)
      fxMesh.count = fxCount
      fxMesh.instanceMatrix.needsUpdate = true
      if (fxMesh.instanceColor) fxMesh.instanceColor.needsUpdate = true
      renderer.render(world, camera)
    },
    dispose() {
      world.traverse((object) => {
        const mesh = object as THREE.Mesh
        mesh.geometry?.dispose()
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m?.dispose()
        if (object instanceof THREE.InstancedMesh) object.dispose()
      })
      turf.texture.dispose()
      glowTexture.dispose()
      renderer.dispose()
    },
  }
}
