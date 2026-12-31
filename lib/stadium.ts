import type { TierId } from './tiers'

/**
 * The floodlit ground, drawn pixel by pixel on a small canvas. Every frame is a
 * pure function of time, so a scene can be replayed, resized mid-shot or frozen
 * on its best frame for people who prefer reduced motion.
 */

type G = CanvasRenderingContext2D
type Point = [number, number]

export type SceneId = 'idle' | TierId

/** Seconds: when the result lands, when the loop stops, and the still frame. */
export const SCENE_TIMING: Record<SceneId, { impact: number; end: number; still: number }> = {
  idle: { impact: 0, end: Infinity, still: 0 },
  duck: { impact: 2, end: 9.4, still: 4.3 },
  single: { impact: 1.15, end: 2.6, still: 1.3 },
  legbye: { impact: 1.1, end: 2.6, still: 1.2 },
  slog: { impact: 1.7, end: 3.2, still: 1.8 },
  two: { impact: 1.35, end: 2.8, still: 1.45 },
  four: { impact: 1.5, end: 7, still: 2.3 },
  six: { impact: 2, end: 8, still: 3 },
}

export const TIER_HEX: Record<TierId, string> = {
  duck: '#a9b7cc',
  single: '#57e08d',
  legbye: '#d8c27a',
  slog: '#ff9f43',
  two: '#58d9ff',
  four: '#ff6b6b',
  six: '#b78cff',
}

const NIGHT = ['#070b1e', '#0b1230', '#111b45', '#1a2a62', '#28407f']
const VIOLET = ['#120a2e', '#1f1148', '#321a6b', '#4a2890', '#6a3db8']
const CORAL = ['#160b24', '#2c1236', '#52193f', '#852a48', '#bb4549']
const GREY = ['#0a0d14', '#111621', '#1a2130', '#263044', '#36425a']
const FANS = ['#ff4d5e', '#ffc857', '#e8f2f5', '#58a6ff', '#ff9f43', '#6d86c9', '#d8a27a', '#8a5a44']
const VIOLET_FANS = ['#b78cff', '#ffffff', '#ffc857', '#ff4d5e', '#e6d9ff', '#d8a27a']
const BOARDS = ['#ff4d5e', '#eef6fb', '#ffc857', '#2f7bd9']

const HEAD = [
  '......HHHH......',
  '....HHHHHHH.....',
  '...HHHHHHHHH....',
  '...hhhhhhhKKK...',
  '...hhSSSSS.K....',
  '....sSSSSKKK....',
  '....sSSSSS......',
  '.....sSS........',
]
const HEAD_COLORS: Record<string, string> = {
  H: '#2f7bd9',
  h: '#1c4f9c',
  S: '#c98a5e',
  s: '#96603d',
  K: '#d9e4ee',
}

const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v))

function random(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function rect(g: G, x: number, y: number, w: number, h: number, fill: string): void {
  g.fillStyle = fill
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
}

function oval(g: G, cx: number, cy: number, rx: number, ry: number, fill: string): void {
  for (let y = -ry; y <= ry; y++) {
    const d = Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))) * rx
    rect(g, cx - d, cy + y, d * 2, 1, fill)
  }
}

function line(g: G, x0: number, y0: number, x1: number, y1: number, fill: string, size = 1): void {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
  for (let i = 0; i <= n; i++) {
    rect(g, x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, size, size, fill)
  }
}

/** A point on the curve from a to b, pulled towards c. */
function curve(a: Point, c: Point, b: Point, t: number): Point {
  const u = 1 - t
  return [
    u * u * a[0] + 2 * t * u * c[0] + t * t * b[0],
    u * u * a[1] + 2 * t * u * c[1] + t * t * b[1],
  ]
}

function drawBall(g: G, x: number, y: number, size = 3): void {
  const q = Math.round(size)
  rect(g, x - q + 1, y - q, q * 2 - 1, q * 2 + 1, '#ff4d5e')
  rect(g, x - q, y - q + 1, q * 2 + 1, q * 2 - 1, '#ff4d5e')
  rect(g, x - 1, y - q, 1, q * 2 + 1, '#ffd2d8')
  rect(g, x - q + 1, y + q - 1, q * 2 - 1, 1, '#7f1422')
}

function drawTrail(g: G, a: Point, c: Point, b: Point, reach: number, fill: string, fade = 1): void {
  const n = 44
  for (let i = 0; i < n * reach; i++) {
    const [x, y] = curve(a, c, b, i / n)
    g.globalAlpha = clamp((0.25 + (0.75 * i) / n) * fade)
    const size = 1 + Math.floor((i / n) * 3)
    rect(g, x, y, size, size, fill)
  }
  g.globalAlpha = 1
}

function drawBurst(
  g: G,
  x: number,
  y: number,
  age: number,
  colors: string[],
  count: number,
  speed: number,
  seed: number,
  gravity: number,
): void {
  if (age < 0 || age > 1.7) return
  const next = random(seed)
  for (let i = 0; i < count; i++) {
    const angle = next() * Math.PI * 2
    const v = speed * (0.35 + next() * 0.65)
    const color = colors[Math.floor(next() * colors.length)]
    const life = 0.7 + next()
    if (age > life) continue
    const eased = 1 - Math.exp(-2.4 * age)
    g.globalAlpha = clamp(1.4 * (1 - age / life))
    const size = age < 0.35 ? 2 : 1
    rect(g, x + Math.cos(angle) * v * eased, y + Math.sin(angle) * v * eased + gravity * age * age, size, size, color)
  }
  g.globalAlpha = 1
}

type GroundOptions = {
  t?: number
  sky?: string[]
  fans?: string[]
  density?: number
  hop?: number
  /** A Mexican wave passing along the stands, as an x position. */
  wave?: number
  broken?: boolean
  board?: (x: number) => { up: number; fill: string } | null
}

export type Stadium = { draw: (g: G, scene: SceneId, t: number) => void }

/** Lay the ground out for a canvas of w x h pixels, with the pitch at row py. */
export function createStadium(w: number, h: number, py: number): Stadium {
  const horizon = py - 30
  const standTop = horizon - 52
  // The action always happens inside a phone-width window in the middle.
  const ox = Math.max(0, Math.round((w - 130) / 2))
  const bx = ox + 16
  const lampX = ox + 112
  const lampY = standTop - 30
  const contact: Point = [bx + 26, py - 17]
  const HIT = 0.55
  const GO = 0.68

  function ground(g: G, o: GroundOptions = {}): void {
    const next = random(7)
    const sky = o.sky ?? NIGHT
    const t = o.t ?? 0
    const band = Math.max(1, standTop) / 5
    sky.forEach((fill, i) => rect(g, 0, Math.floor(band * i), w, band + 2, fill))
    sky.slice(1).forEach((fill, i) => {
      const y = Math.round(band * (i + 1))
      for (let k = 1; k < 4; k++) for (let x = 0; x < w; x += k * 2) rect(g, x, y - k * 2, 1, 1, fill)
    })
    for (let i = 0; i < (w * standTop) / 430; i++) {
      rect(g, next() * w, next() * standTop * 0.8, 1, 1, ['#5b74b8', '#a9c7e8', '#ffffff'][Math.floor(next() * 3)])
    }

    const lamps: [number, number, boolean][] = [
      [ox + 16, standTop - 40, true],
      [lampX, lampY, !o.broken],
    ]
    if (w > 240) lamps.push([w * 0.1, standTop - 62, true], [w * 0.9, standTop - 62, true])
    for (const [x, y, on] of lamps) {
      rect(g, x - 1, y, 3, standTop - y, '#33466f')
      rect(g, x, y, 1, standTop - y, '#5a73a5')
      if (on) {
        g.globalAlpha = 0.05
        for (let k = 26; k > 0; k -= 5) oval(g, x, y + 3, k * 1.3, k, '#dff0ff')
        g.globalAlpha = 1
      }
      rect(g, x - 9, y - 3, 19, 11, '#24345a')
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 3; b++) {
          if (on || (a + b) % 3) rect(g, x - 7 + a * 4, y - 2 + b * 3, 2, 2, on ? '#fffbe0' : '#46547d')
        }
      }
    }

    rect(g, 0, standTop, w, 52, '#182149')
    rect(g, 0, standTop, w, 4, '#c8463f')
    rect(g, 0, standTop, w, 1, '#ff8a78')
    rect(g, 0, standTop + 4, w, 1, '#5e1f2c')
    const fans = o.fans ?? FANS
    const tiers: [number, number, number][] = [
      [standTop + 6, 20, 0.6],
      [standTop + 30, 15, 0.9],
    ]
    tiers.forEach(([y, height, alpha], tier) => {
      rect(g, 0, y, w, height, tier ? '#182149' : '#111838')
      g.globalAlpha = alpha
      for (let yy = y + 3; yy < y + height - 1; yy += 3) {
        for (let x = 1; x < w; x += 2) {
          const seat = next()
          const color = fans[Math.floor(next() * fans.length)]
          const phase = next() * 6.28
          if ((x + 3) % 34 < 2 || seat > (o.density ?? 0.74)) continue
          let jump = o.hop ? Math.max(0, Math.sin(t * 11 + phase + x * 0.06)) * o.hop : 0
          if (o.wave !== undefined) jump = Math.max(jump, 3 * (1 - Math.abs(x - o.wave) / 14))
          rect(g, x, yy - Math.round(jump), 1, 2, color)
        }
      }
      g.globalAlpha = 1
      for (let x = 0; x < w; x += 34) rect(g, x - 3, y + 2, 2, height - 2, '#2a3770')
    })
    rect(g, 0, standTop + 25, w, 4, '#27356b')
    rect(g, 0, standTop + 25, w, 1, '#4a5fa8')

    rect(g, 0, horizon - 7, w, 7, '#0c1230')
    for (let x = 0, i = 0; x < w; x += 22, i++) {
      const lit = o.board?.(x + 11)
      const y = horizon - 6 - (lit?.up ?? 0)
      rect(g, x + 1, y, 20, 5, lit?.fill ?? BOARDS[i % 4])
      if (lit) {
        rect(g, x + 9, y, 1, 3, '#fff')
        rect(g, x + 9, y + 2, 4, 1, '#fff')
        rect(g, x + 11, y + 1, 1, 4, '#fff')
      }
    }

    rect(g, 0, horizon, w, h - horizon, '#1f7a43')
    for (let y = horizon, i = 0, k = 6; y < h; y += k, i++, k += 3) {
      if (i % 2) rect(g, 0, y, w, k, '#1a6b3a')
    }
    rect(g, 0, horizon, w, 2, '#114a29')
    rect(g, 0, horizon + 5, w, 1, '#eef6fb')
    for (let x = 0; x < w; x += 6) rect(g, x, horizon + 5, 3, 1, '#ffc857')
    for (let i = 0; i < (w * (h - horizon)) / 115; i++) {
      rect(g, next() * w, horizon + 8 + next() * (h - horizon), 1, 2, next() < 0.5 ? '#2a9152' : '#155a30')
    }
    rect(g, 0, py - 5, w, 10, '#c9a86a')
    rect(g, 0, py - 5, w, 1, '#e3c88f')
    rect(g, 0, py + 4, w, 1, '#97773f')
    for (let i = 0; i < w / 2; i++) rect(g, next() * w, py - 4 + next() * 8, 2, 1, '#b8955a')
    rect(g, bx + 17, py - 5, 1, 10, '#fff')
  }

  function stumps(g: G): void {
    const x = bx - 9
    for (const d of [0, 3, 6]) {
      rect(g, x + d, py - 21, 2, 21, '#ffe0a0')
      rect(g, x + d + 1, py - 21, 1, 21, '#c98d3e')
    }
    rect(g, x, py - 22, 8, 1, '#fff')
  }

  function batter(g: G, pose: 'ready' | 'hit' | 'up' | 'sad'): void {
    const x = bx
    const y = py - 41
    g.globalAlpha = 0.3
    oval(g, x + 10, py + 1, 14, 2, '#000')
    g.globalAlpha = 1
    rect(g, x + 3, y + 24, 5, 8, '#2f7bd9')
    rect(g, x + 9, y + 24, 5, 8, '#1c4f9c')
    for (const d of [2, 10]) {
      rect(g, x + d, y + 30, 6, 10, '#eef6fb')
      rect(g, x + d, y + 30, 1, 10, '#a9bccb')
      rect(g, x + d + 1, y + 33, 5, 1, '#a9bccb')
      rect(g, x + d + 1, y + 36, 5, 1, '#a9bccb')
      rect(g, x + d, y + 40, 8, 2, '#d9e4ee')
    }
    rect(g, x + 3, y + 10, 11, 14, '#2f7bd9')
    rect(g, x + 3, y + 10, 3, 14, '#1c4f9c')
    rect(g, x + 4, y + 9, 8, 1, '#2f7bd9')
    rect(g, x + 7, y + 14, 4, 5, '#ffc857')
    rect(g, x + 3, y + 23, 11, 1, '#12366e')
    const nod = pose === 'sad' ? 1 : 0
    HEAD.forEach((row, j) =>
      [...row].forEach((key, i) => {
        if (HEAD_COLORS[key]) rect(g, x + i - 1, y + j + 1 + nod, 1, 1, HEAD_COLORS[key])
      }),
    )
    if (pose === 'up') {
      line(g, x + 11, y + 12, x + 17, y + 7, '#2f7bd9', 3)
      line(g, x + 16, y + 7, x + 18, y + 3, '#c98a5e', 3)
      rect(g, x + 16, y, 5, 4, '#eef6fb')
      line(g, x + 18, y - 1, x + 15, y - 5, '#4a2b18', 2)
      line(g, x + 14, y - 6, x + 2, y - 17, '#e3b86b', 4)
      line(g, x + 14, y - 3, x + 2, y - 14, '#a87732', 1)
    } else if (pose === 'hit') {
      line(g, x + 12, y + 12, x + 17, y + 16, '#2f7bd9', 3)
      rect(g, x + 17, y + 15, 5, 4, '#eef6fb')
      line(g, x + 22, y + 17, x + 25, y + 18, '#4a2b18', 2)
      line(g, x + 26, y + 17, x + 39, y + 21, '#e3b86b', 4)
      g.globalAlpha = 0.5
      line(g, x + 22, y + 32, x + 36, y + 27, '#fff')
      line(g, x + 24, y + 35, x + 38, y + 30, '#fff')
      g.globalAlpha = 1
    } else {
      line(g, x + 12, y + 12, x + 16, y + 17, '#2f7bd9', 3)
      line(g, x + 15, y + 17, x + 17, y + 20, '#c98a5e', 3)
      rect(g, x + 15, y + 20, 5, 4, '#eef6fb')
      rect(g, x + 15, y + 22, 5, 1, '#a9bccb')
      line(g, x + 18, y + 23, x + 19, y + 27, '#4a2b18', 2)
      line(g, x + 18, y + 27, x + 22, y + 39, '#e3b86b', 4)
      line(g, x + 18, y + 27, x + 22, y + 39, '#a87732', 1)
    }
  }

  function umpire(g: G, x: number, y: number, signal: 'none' | 'four' | 'six', t: number): void {
    g.globalAlpha = 0.3
    oval(g, x + 5, y + 1, 9, 2, '#000')
    g.globalAlpha = 1
    rect(g, x + 1, y - 13, 3, 13, '#1b2238')
    rect(g, x + 6, y - 13, 3, 13, '#1b2238')
    rect(g, x, y - 28, 10, 16, '#f4f7fa')
    rect(g, x, y - 28, 2, 16, '#b9c6d3')
    rect(g, x + 5, y - 27, 1, 15, '#b9c6d3')
    rect(g, x + 2, y - 35, 6, 7, '#c98a5e')
    rect(g, x + 1, y - 37, 8, 2, '#f4f7fa')
    rect(g, x - 1, y - 35, 12, 1, '#d5dee6')
    rect(g, x + 3, y - 32, 1, 1, '#222')
    rect(g, x + 6, y - 32, 1, 1, '#222')
    if (signal === 'six') {
      line(g, x - 1, y - 27, x - 4, y - 42, '#f4f7fa', 3)
      line(g, x + 9, y - 27, x + 12, y - 42, '#f4f7fa', 3)
      rect(g, x - 4, y - 45, 3, 4, '#c98a5e')
      rect(g, x + 12, y - 45, 3, 4, '#c98a5e')
    } else if (signal === 'four') {
      const sweep = Math.sin(t * 9) * 12
      line(g, x + 8, y - 26, x + 6 + sweep, y - 20, '#f4f7fa', 3)
      rect(g, x + 5 + sweep, y - 21, 4, 4, '#c98a5e')
      rect(g, x - 2, y - 27, 3, 12, '#dfe7ee')
    } else {
      rect(g, x - 2, y - 27, 3, 13, '#dfe7ee')
      rect(g, x + 9, y - 27, 3, 13, '#dfe7ee')
    }
  }

  /** Runs in, then throws himself at the ball and misses. */
  function fielder(g: G, t: number): void {
    const dive = clamp((t - 0.98) / 0.3)
    const x = ox + 76 + clamp((t - 0.6) / 0.38) * 8 + dive * 10
    const y = py - 12 - Math.sin(dive * Math.PI) * 4 + (dive ? 2 : 0)
    if (!dive) {
      const stride = Math.sin(t * 26) * 3
      line(g, x, y, x - stride, y + 9, '#eef6fb', 2)
      line(g, x + 2, y, x + 2 + stride, y + 9, '#a9bccb', 2)
      rect(g, x - 1, y - 9, 6, 10, '#ffc857')
      rect(g, x, y - 14, 5, 5, '#96603d')
      rect(g, x - 1, y - 15, 7, 2, '#1c7a3f')
      return
    }
    rect(g, x - 9, y + 5, 9, 2, '#eef6fb')
    rect(g, x - 8, y + 8, 8, 2, '#a9bccb')
    rect(g, x, y + 4, 10, 6, '#ffc857')
    rect(g, x + 10, y + 3, 5, 5, '#96603d')
    rect(g, x + 9, y + 2, 6, 2, '#1c7a3f')
    line(g, x + 12, y + 9, x + 20, y + 7, '#96603d', 2)
    g.globalAlpha = 0.5
    for (let i = 0; i < 9; i++) rect(g, x - 14 + i * 2.6, y + 11 - ((i * 7) % 4), 2, 1, '#7fce98')
    g.globalAlpha = 1
  }

  function incoming(g: G, t: number): void {
    const k = clamp(t / HIT)
    drawBall(g, w + 4 + (bx + 25 - w - 4) * k, py - 17 + Math.sin(k * Math.PI) * 9)
  }

  function contactSpark(g: G, t: number): void {
    if (t >= HIT && t < GO) drawBurst(g, contact[0], contact[1], t - HIT + 0.08, ['#fff', '#ffc857'], 16, 16, 3, 0)
  }

  function idle(g: G, t: number): void {
    // Every few seconds a Mexican wave goes round the stands.
    const lap = t % 9
    ground(g, { wave: lap > 5 ? ((lap - 5) / 4) * (w + 60) - 30 : undefined })
    stumps(g)
    batter(g, 'ready')
  }

  /** The everyday shots: how far the ball gets is how rare the answer was. */
  function shot(g: G, tier: 'single' | 'legbye' | 'slog' | 'two', t: number): void {
    const land = SCENE_TIMING[tier].impact
    const paths: Record<typeof tier, [Point, Point, Point]> = {
      single: [[bx + 24, py - 3], [ox + 56, py + 2], [ox + 70, py + 9]],
      legbye: [[bx + 17, py - 9], [ox + 48, py - 26], [ox + 56, py + 12]],
      slog: [contact, [ox + 66, standTop - 96], [ox + 96, horizon + 14]],
      two: [[bx + 25, py - 4], [ox + 92, py + 20], [ox + 104, horizon + 13]],
    }
    const [a, c, b] = paths[tier]
    const k = clamp((t - GO) / (land - GO))
    const eased = tier === 'slog' ? k : 1 - (1 - k) ** 1.7
    ground(g, { t, hop: t > land && (tier === 'slog' || tier === 'two') ? 1 : 0 })
    umpire(g, ox + 112, py - 1, 'none', t)
    stumps(g)
    const padded = tier === 'legbye'
    batter(g, t < HIT || padded ? 'ready' : t < GO + 0.2 || tier === 'single' ? 'hit' : 'up')
    if (t < HIT) return incoming(g, t)
    if (padded && t < GO + 0.1) drawBurst(g, a[0], a[1], t - HIT + 0.08, ['#fff', TIER_HEX.legbye], 14, 13, 9, 0)
    else if (!padded) contactSpark(g, t)
    if (t > GO) drawTrail(g, a, c, b, eased, TIER_HEX[tier], clamp(1.6 - (t - land)))
    const [x, y] = curve(a, c, b, eased)
    drawBall(g, x, y, tier === 'slog' ? 3 + Math.sin(k * Math.PI) * 2 : 3)
    drawBurst(g, b[0], b[1], t - land, ['#9fe0b4', TIER_HEX[tier], '#fff'], tier === 'slog' ? 34 : 14, tier === 'slog' ? 24 : 12, 15, 14)
  }

  /** The ball smashes a floodlight; the ground goes dark, then erupts. */
  function six(g: G, t: number): void {
    const smash = 1.55
    const party = t > 2
    const a = contact
    const c: Point = [ox + 60, lampY - 94]
    const b: Point = [lampX, lampY + 2]
    const k = clamp((t - GO) / (smash - GO))
    ground(g, {
      t,
      sky: party ? VIOLET : NIGHT,
      fans: party ? VIOLET_FANS : FANS,
      density: party ? 0.96 : 0.74,
      hop: party ? 3 : t > 1 ? 1 : 0,
      broken: t > smash,
    })
    if (t > smash && !party) rect(g, -4, -4, w + 8, h + 8, 'rgba(3,3,14,.72)')
    umpire(g, ox + 96, py + 2, t > 2.1 ? 'six' : 'none', t)
    stumps(g)
    batter(g, t < HIT ? 'ready' : t < GO + 0.05 ? 'hit' : 'up')
    if (t < HIT) incoming(g, t)
    else if (t < smash) {
      drawTrail(g, a, c, b, k, '#d9c2ff')
      const [x, y] = curve(a, c, b, k)
      drawBall(g, x, y, 3 + Math.sin(k * Math.PI) * 4)
    } else if (t < smash + 1.2) drawTrail(g, a, c, b, 1, '#d9c2ff', 1 - (t - smash) / 1.2)
    contactSpark(g, t)
    drawBurst(g, lampX, lampY, t - smash, ['#fff', '#fffbe0', '#ffc857', '#ff9f43'], 110, 62, 5, 60)
    drawBurst(g, lampX, lampY, t - smash - 0.22, ['#fff', '#ffe9a0'], 50, 34, 9, 70)
    // Fireworks: [x across the ground, y down the sky, start]
    const shells = [
      [0.23, 0.5, 2.1], [0.57, 0.3, 2.45], [0.8, 0.56, 2.9], [0.38, 0.75, 3.3], [0.68, 0.42, 3.8],
      [0.18, 0.33, 4.3], [0.51, 0.61, 4.8], [0.82, 0.26, 5.3], [0.34, 0.38, 5.9], [0.65, 0.68, 6.4],
    ]
    const palettes = [['#d9c2ff', '#fff'], ['#ffc857', '#fff'], ['#ff7a86', '#fff']]
    shells.forEach(([x, y, start], i) => {
      drawBurst(g, x * w, y * standTop, t - start, palettes[i % 3], 64, 34, 20 + i, 12)
    })
    if (party) {
      const next = random(77)
      for (let i = 0; i < (70 * w) / 130; i++) {
        const x = next() * w
        const speed = 20 + next() * 26
        const offset = next() * h
        const color = VIOLET_FANS[Math.floor(next() * VIOLET_FANS.length)]
        const y = offset + (t - 2) * speed - h * clamp(1 - (t - 2) / 1.2)
        if (y > 0) rect(g, x + Math.sin(t * 3 + i) * 3, y % h, 1 + (i % 2), 2, color)
      }
    }
    if (t > smash && t < smash + 0.09) rect(g, -4, -4, w + 8, h + 8, 'rgba(255,246,214,.45)')
  }

  /** The ball beats the dive and sets the boundary boards off in a wave. */
  function four(g: G, t: number): void {
    const hit = 1.4
    const since = t - hit
    const a: Point = [contact[0], py - 4]
    const c: Point = [ox + 112, py + 30]
    const b: Point = [ox + 108, horizon - 2]
    const k = clamp((t - GO) / (hit - GO))
    const eased = 1 - (1 - k) ** 1.6
    const spread = Math.max(150, w * 0.6)
    ground(g, {
      t,
      sky: t > hit + 0.1 ? CORAL : NIGHT,
      density: t > hit + 0.1 ? 0.9 : 0.74,
      hop: t > hit + 0.1 ? 2 : 0,
      board: (x) => {
        const age = since - Math.abs(x - b[0]) / spread
        if (age < 0) return null
        const up = age < 0.35 ? Math.sin((age / 0.35) * Math.PI) * 8 : Math.max(0, Math.sin(t * 7 - x * 0.07)) * 2
        return { up: Math.round(up), fill: Math.floor(age * 2.5) % 2 ? '#e2505c' : '#c92f45' }
      },
    })
    if (t > GO) {
      if (since < 2.6) drawTrail(g, a, c, b, eased, '#ffb0a8', clamp(1.3 - since / 2))
      const next = random(4)
      for (let i = 0; i / 16 <= eased && i < 16; i++) {
        const [x, y] = curve(a, c, b, i / 16)
        const age = t - GO - (i / 16) * 0.7
        const jitter = next() * 4 - 2
        if (age <= 0 || age >= 0.8) continue
        g.globalAlpha = 0.8 - age
        rect(g, x + jitter, y - age * 10, 2 + age * 3, 2 + age * 2, '#9fe0b4')
      }
      g.globalAlpha = 1
    }
    umpire(g, ox + 54, py - 3, t > 1.7 ? 'four' : 'none', t)
    if (t > 0.3) fielder(g, Math.min(t, 1.3))
    stumps(g)
    batter(g, t < HIT ? 'ready' : t < GO + 0.2 ? 'hit' : 'up')
    if (t < HIT) incoming(g, t)
    else if (t < hit) {
      const [x, y] = curve(a, c, b, eased)
      drawBall(g, x, y - Math.abs(Math.sin(eased * 16)) * 2)
    } else {
      const roll = clamp(since / 0.7)
      drawBall(g, b[0] - roll * 16, horizon + 3 - Math.abs(Math.sin(roll * 9)) * 8 * (1 - roll), 2)
    }
    contactSpark(g, t)
    drawBurst(g, b[0], horizon - 4, since, ['#fff', '#ff6b6b', '#ffc857'], 70, 44, 6, 50)
    for (let x = 11, i = 0; x < w; x += 22, i++) {
      const start = 0.35 + Math.abs(x - b[0]) / spread + (t > 3.6 ? 2.4 : 0)
      drawBurst(g, x, horizon - 9, since - start, ['#ff8a8a', '#fff', '#ffc857'], 26, 30, 40 + i, 30)
    }
  }

  /** Out of time: bowled, and the batter trudges off as a duck. */
  function duck(g: G, t: number): void {
    const bowled = 0.62
    const poof = 1.65
    const since = t - bowled
    ground(g, { t, sky: t > bowled + 0.2 ? GREY : NIGHT, density: 0.6 })
    if (since > 0) rect(g, -4, -4, w + 8, py - 2, 'rgba(10,14,24,.28)')
    if (since < 0) {
      stumps(g)
      const k = t / bowled
      drawBall(g, w + 4 + (bx - 5 - w - 4) * k, py - 10 + Math.sin(k * 9.4) * -3)
    } else {
      const flights = [[0, 4, -62, 9], [3, 20, -84, -12], [6, 38, -66, 14]]
      flights.forEach(([d, vx, vy, spin], i) => {
        const land = 1.15 + i * 0.13
        const q = Math.min(since, land)
        const cx = bx - 9 + d + vx * q * 1.1
        const cy = Math.min(py - 2, py - 11 + vy * q + 58 * q * q * 1.15)
        const angle = since < land ? Math.PI / 2 + spin * q : [0.2, -0.12, 0.1][i]
        const dx = Math.cos(angle) * 10
        const dy = Math.sin(angle) * 10
        line(g, cx - dx, cy - dy, cx + dx, cy + dy, '#ffe0a0', 2)
      })
      for (const [vx, vy] of [[-20, -70], [16, -88]]) {
        const q = Math.min(since, 1.5)
        const flash = since < 1.5 && Math.floor(since * 14) % 2
        rect(g, bx - 5 + vx * q, Math.min(py, py - 22 + vy * q + 66 * q * q), 3, 1, flash ? '#ff4d5e' : '#fff')
      }
      if (t < 1.6) drawBall(g, bx - 7 - since * 22, Math.min(py - 2, py - 10 - since * 18 + 50 * since * since), 2)
    }
    if (t < poof) batter(g, t < bowled - 0.1 ? 'ready' : t < bowled + 0.25 ? 'up' : 'sad')
    drawBurst(g, bx - 5, py - 14, since, ['#fff', '#ffc857', '#ff4d5e'], 40, 30, 8, 40)
    if (t > poof) {
      const walk = Math.max(0, t - 2.7)
      // Wide screens have further to walk, so he covers more ground.
      const x = bx + 8 + walk * Math.max(20, (w - bx) / 5.7)
      duckling(g, x, py - 2, t, walk > 0 ? Math.sin(t * 9) : 0, walk > 0)
    }
    if (t > poof - 0.1 && t < poof + 0.75) {
      const q = (t - poof + 0.1) / 0.85
      const next = random(12)
      g.globalAlpha = clamp(1.6 * (1 - q))
      for (let i = 0; i < 20; i++) {
        const angle = next() * 6.28
        const d = (6 + next() * 18) * Math.sqrt(q)
        const size = Math.max(1, Math.floor((4 + next() * 4) * (1.1 - q * 0.6)))
        oval(g, bx + 8 + Math.cos(angle) * d, py - 20 + Math.sin(angle) * d * 1.1 - q * 6, size, size, i % 3 ? '#dfe7f0' : '#aab8c9')
      }
      g.globalAlpha = 1
    }
  }

  function duckling(g: G, x: number, floor: number, t: number, step: number, walking: boolean): void {
    const y = floor - (walking ? Math.abs(step) * 2 : 0)
    g.globalAlpha = 0.3
    oval(g, x, py + 1, 12, 2, '#000')
    g.globalAlpha = 1
    // the bat, dragged behind
    line(g, x - 9, y - 11, x - 14, y - 8, '#4a2b18', 2)
    line(g, x - 15, y - 8, x - 27, py - 2, '#e3b86b', 4)
    line(g, x - 15, y - 6, x - 27, py, '#a87732', 1)
    const left = step > 0 ? 2 : 0
    const right = step < 0 ? 2 : 0
    rect(g, x - 4 + step * 3, py - 3 - left, 2, 4, '#ff9f43')
    rect(g, x - 4 + step * 3, py - left, 5, 2, '#ff9f43')
    rect(g, x + 2 - step * 3, py - 3 - right, 2, 4, '#ff9f43')
    rect(g, x + 2 - step * 3, py - right, 5, 2, '#ff9f43')
    oval(g, x - 1, y - 10, 11, 8, '#ffd84a')
    oval(g, x - 2, y - 7, 9, 5, '#f2b92e')
    line(g, x - 13, y - 15, x - 9, y - 12, '#ffd84a', 3)
    oval(g, x - 3, y - 11, 6, 4, '#e5a521')
    rect(g, x - 8, y - 12, 3, 2, '#ffd84a')
    const head = y - 23 + (walking ? 1 : 0)
    rect(g, x + 4, head + 3, 8, 9, '#ffd84a')
    oval(g, x + 7, head, 7, 7, '#ffd84a')
    rect(g, x + 13, head + 1, 8, 3, '#ff9f43')
    rect(g, x + 13, head + 4, 6, 2, '#d9762a')
    rect(g, x + 9, head - 2, 3, 4, '#fff')
    rect(g, x + 10, head, 2, 2, '#141a2c')
    rect(g, x + 8, head - 3, 5, 1, '#8a5a14')
    oval(g, x + 6, head - 5, 8, 4, '#2f7bd9')
    rect(g, x - 1, head - 4, 15, 3, '#1c4f9c')
    rect(g, x + 12, head - 3, 5, 1, '#1c4f9c')
    if (t > 2.2) rect(g, x + 11, head + 3 + ((t * 1.3) % 1) * 16, 2, 3, '#7fd4ff')
  }

  function shake(scene: SceneId, t: number): number {
    if (scene === 'six' && t > 1.55 && t < 1.95) return (3 * (1.95 - t)) / 0.4
    if (scene === 'four' && t > 1.4 && t < 1.65) return 2
    if (scene === 'duck') return t > 0.62 && t < 0.85 ? 3 : 0
    return scene !== 'idle' && scene !== 'legbye' && t > HIT && t < GO ? 1 : 0
  }

  return {
    draw(g, scene, t) {
      const amount = shake(scene, t)
      g.setTransform(1, 0, 0, 1, Math.round(Math.sin(t * 90) * amount), Math.round(Math.cos(t * 77) * amount))
      if (scene === 'idle') idle(g, t)
      else if (scene === 'six') six(g, t)
      else if (scene === 'four') four(g, t)
      else if (scene === 'duck') duck(g, t)
      else shot(g, scene, t)
    },
  }
}

/** Seen from above: one line per ball, longer for a rarer answer. */
export function drawWagonWheel(g: G, w: number, h: number, shots: { tier: TierId | null; reach: number }[]): void {
  const cx = w / 2
  const cy = h / 2
  g.clearRect(0, 0, w, h)
  oval(g, cx, cy, cx - 2, cy - 2, '#e8f2f5')
  oval(g, cx, cy, cx - 3, cy - 3, '#1d6b3c')
  g.globalCompositeOperation = 'source-atop'
  for (let x = 0; x < w; x += 12) rect(g, x, 0, 6, h, 'rgba(255,255,255,.05)')
  g.globalCompositeOperation = 'source-over'
  for (let a = 0; a < 360; a += 9) {
    const r = (a * Math.PI) / 180
    rect(g, cx + Math.cos(r) * w * 0.25, cy + Math.sin(r) * h * 0.27, 1, 1, '#8fd0a5')
  }
  rect(g, cx - 3, cy - 9, 6, 18, '#d9bd84')
  shots.forEach(({ tier, reach }, i) => {
    // Evenly spread, so no two shots hide each other.
    const angle = (i / Math.max(shots.length, 1)) * Math.PI * 2 - Math.PI / 2
    const color = tier ? TIER_HEX[tier] : TIER_HEX.duck
    const x = cx + Math.cos(angle) * reach * (cx - 4)
    const y = cy + Math.sin(angle) * reach * (cy - 4)
    line(g, cx, cy, x, y, color)
    rect(g, x - 1, y - 1, 3, 3, '#fff')
    rect(g, x, y, 1, 1, color)
  })
}
