'use client'

import { useEffect, useRef } from 'react'
import type { Arena } from '@/lib/arena'
import { SCENE_TIMING, createStadium } from '@/lib/stadium'
import type { SceneId } from '@/lib/stadium'
import { SHOT_TIMING } from '@/lib/shots'

const IDLE_FRAME_MS = 1000 / 30

type View = 'home' | 'play'
type Frame = { scene: SceneId; t: number; view: View; sixes: number }
type Painter = { paint: (frame: Frame) => void; fit: () => void; dispose: () => void }

function addCanvas(host: HTMLElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.className = 'stadium'
  host.replaceChildren(canvas)
  return canvas
}

function stretch(canvas: HTMLCanvasElement, pixel: number): [number, number] {
  const w = Math.ceil(window.innerWidth / pixel)
  const h = Math.ceil(window.innerHeight / pixel)
  canvas.style.width = `${w * pixel}px`
  canvas.style.height = `${h * pixel}px`
  return [w, h]
}

/** The 3D ground. Throws when the browser has no WebGL. */
async function arenaPainter(host: HTMLElement): Promise<Painter> {
  const { createArena } = await import('@/lib/arena')
  const canvas = addCanvas(host)
  const arena: Arena = createArena(canvas)
  const fit = () => {
    const [w, h] = stretch(canvas, window.innerWidth >= 900 ? 3 : 2)
    arena.resize(w, h)
  }
  fit()
  // Draw the busiest shots once now, so nothing stutters mid-innings.
  arena.render('six', 3.6, 'play', 0)
  arena.render('four', 3.4, 'play', 0)
  arena.render('duck', 5, 'play', 0)
  return { paint: ({ scene, t, view, sixes }) => arena.render(scene, t, view, sixes), fit, dispose: () => arena.dispose() }
}

/** The flat ground, for browsers without WebGL. */
function flatPainter(host: HTMLElement): Painter {
  const canvas = addCanvas(host)
  const g = canvas.getContext('2d')
  let stadium = createStadium(1, 1, 1)
  let fitted: View | null = null
  return {
    paint: ({ scene, t, view }) => {
      if (!g) return
      if (fitted !== view) {
        fitted = view
        const wide = window.innerWidth >= 900
        const pixel = view === 'play' && wide ? 4 : 3
        // On short screens the ground drops, to keep clear sky behind the title.
        const lift =
          view === 'play'
            ? wide ? 250 : 262
            : Math.min(wide ? 240 : 316, Math.max(100, window.innerHeight - (wide ? 530 : 470)))
        const [w, h] = stretch(canvas, pixel)
        canvas.width = w
        canvas.height = h
        stadium = createStadium(w, h, h - Math.round(lift / pixel))
      }
      // Its shots run to their own clock; line the result up with the 3D one.
      const own = SCENE_TIMING[scene]
      const { impact } = SHOT_TIMING[scene]
      const local = t < impact ? (t * own.impact) / impact : own.impact + t - impact
      stadium.draw(g, scene, Math.min(local, own.end))
    },
    fit: () => {
      fitted = null
    },
    dispose: () => {},
  }
}

/**
 * The full-screen backdrop. Change `scene` or `take` to play a scene from the
 * top. `onStrike` fires as bat or stumps are hit, `onImpact` when the result
 * should appear. Both run on the clock, whether or not a picture is ready.
 */
export default function StadiumScene({
  view,
  scene,
  take,
  sixes = 0,
  onStrike,
  onImpact,
}: {
  view: View
  scene: SceneId
  take: number
  sixes?: number
  onStrike?: () => void
  onImpact?: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const painterRef = useRef<Painter | null>(null)
  const frameRef = useRef<Frame>({ scene, t: 0, view, sixes })
  const callbacks = useRef({ onStrike, onImpact })
  callbacks.current = { onStrike, onImpact }

  // One ground per visit: building it is the expensive part.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let gone = false
    const ready = (painter: Painter) => {
      if (gone) return painter.dispose()
      painterRef.current = painter
      painter.paint(frameRef.current)
    }
    arenaPainter(host)
      .then(ready)
      .catch(() => {
        if (!gone) ready(flatPainter(host))
      })
    const fit = () => {
      painterRef.current?.fit()
      painterRef.current?.paint(frameRef.current)
    }
    window.addEventListener('resize', fit)
    return () => {
      gone = true
      window.removeEventListener('resize', fit)
      painterRef.current?.dispose()
      painterRef.current = null
    }
  }, [])

  useEffect(() => {
    const { strike, impact, end, still } = SHOT_TIMING[scene]
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let request = 0
    let start = 0
    let last = -Infinity
    let struck = scene === 'idle'
    let landed = scene === 'idle'

    const paint = (t: number) => {
      frameRef.current = { scene, t, view, sixes }
      painterRef.current?.paint(frameRef.current)
    }
    const land = () => {
      if (landed) return
      landed = true
      callbacks.current.onImpact?.()
    }
    const tick = (now: number) => {
      start ||= now
      const time = (now - start) / 1000
      if (scene !== 'idle' || now - last >= IDLE_FRAME_MS - 4) {
        last = now
        paint(Math.min(time, end))
      }
      if (!struck && time >= strike) {
        struck = true
        callbacks.current.onStrike?.()
      }
      if (time >= impact) land()
      if (time < end) request = requestAnimationFrame(tick)
    }
    const run = () => {
      cancelAnimationFrame(request)
      if (reduced.matches) {
        paint(still)
        land()
      } else {
        request = requestAnimationFrame(tick)
      }
    }
    run()
    reduced.addEventListener('change', run)
    return () => {
      cancelAnimationFrame(request)
      reduced.removeEventListener('change', run)
    }
  }, [view, scene, take, sixes])

  return <div ref={hostRef} aria-hidden="true" />
}
