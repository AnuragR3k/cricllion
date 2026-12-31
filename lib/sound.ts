/**
 * Small synthesized sound effects. No audio files and no network: an
 * oscillator plus a short volume envelope is enough for arcade-style beeps.
 */
let ctx: AudioContext | null = null
let muted = false

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function blip(from: number, to: number, duration: number, type: OscillatorType, volume: number, delay = 0): void {
  if (muted) return
  const ac = audio()
  if (!ac) return
  const t = ac.currentTime + delay
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(from, t)
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + duration)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(gain).connect(ac.destination)
  osc.start(t)
  osc.stop(t + duration + 0.02)
}

/** Rejected answer: a short descending buzz. */
export function playWrong(): void {
  blip(200, 90, 0.22, 'square', 0.045)
}

/** An autocorrect is waiting for confirmation. */
export function playConfirm(): void {
  blip(620, 760, 0.09, 'sine', 0.03)
}

/** Bat on ball, pad on ball, or ball on stumps. */
export function playStrike(tier: string): void {
  if (tier === 'duck') {
    blip(900, 120, 0.09, 'square', 0.05)
    blip(700, 200, 0.12, 'triangle', 0.06, 0.05)
  } else if (tier === 'legbye') {
    blip(170, 60, 0.12, 'triangle', 0.08)
  } else {
    blip(1500, 160, 0.06, 'square', 0.05)
    // A big hit whistles away before it lands.
    if (tier === 'six') blip(260, 1500, 1.4, 'sine', 0.025, 0.4)
    if (tier === 'four') blip(700, 240, 1.1, 'sine', 0.02, 0.3)
  }
}

/** The moment a ball lands, timed to the picture. */
export function playResult(tier: string): void {
  if (tier === 'six') {
    blip(90, 40, 0.4, 'sawtooth', 0.05)
    notes([523, 659, 784, 1047, 1319], 0.09, 'square', 0.035)
  } else if (tier === 'four') {
    notes([523, 659, 784], 0.1, 'square', 0.035)
  } else if (tier === 'duck') {
    // two quacks and a sigh
    blip(420, 260, 0.13, 'sawtooth', 0.045)
    blip(400, 240, 0.15, 'sawtooth', 0.045, 0.2)
    blip(240, 110, 0.5, 'triangle', 0.05, 0.45)
  } else {
    blip(520, 728, 0.16, 'triangle', 0.05)
  }
}

function notes(pitches: number[], gap: number, type: OscillatorType, volume: number): void {
  pitches.forEach((pitch, i) => blip(pitch, pitch, gap * 1.6, type, volume, i * gap))
}

export function setMuted(value: boolean): void {
  muted = value
}
