'use client'

import { useEffect, useRef } from 'react'
import type { ResultItem } from '@/lib/client-types'
import { drawWagonWheel } from '@/lib/stadium'
import { TIERS } from '@/lib/tiers'

const W = 118
const H = 84

/** One line per ball, from the bat to where the shot went. */
export default function WagonWheel({ results }: { results: ResultItem[] }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const g = canvasRef.current?.getContext('2d')
    if (!g) return
    const shots = results.map(({ tier }) => ({ tier, reach: tier ? TIERS[tier].depth : 0.08 }))
    drawWagonWheel(g, W, H, shots)
  }, [results])

  return (
    <figure className="wagon">
      <canvas ref={canvasRef} width={W} height={H} role="img" aria-label="Wagon wheel of your seven shots" />
      <figcaption>Longer shot, rarer answer</figcaption>
    </figure>
  )
}
