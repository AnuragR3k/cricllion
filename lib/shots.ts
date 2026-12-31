import type { SceneId } from '@/lib/stadium'

/**
 * Seconds into each shot: when bat or stumps are hit, when the result appears,
 * when the picture stops, and the frame shown to people who prefer no motion.
 */
export const SHOT_TIMING: Record<SceneId, { strike: number; impact: number; end: number; still: number }> = {
  idle: { strike: 0, impact: 0, end: Infinity, still: 0 },
  single: { strike: 1.1, impact: 1.9, end: 4, still: 2 },
  legbye: { strike: 1.1, impact: 1.7, end: 4, still: 2 },
  slog: { strike: 1.1, impact: 2.9, end: 4.8, still: 3 },
  two: { strike: 1.1, impact: 2.5, end: 4.4, still: 2.4 },
  duck: { strike: 1.35, impact: 2.75, end: 11, still: 6 },
  four: { strike: 1.3, impact: 3.05, end: 9, still: 4.2 },
  six: { strike: 1.55, impact: 3.45, end: 11, still: 4.1 },
}
