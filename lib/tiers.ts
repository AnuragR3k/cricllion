export type TierId = 'duck' | 'single' | 'legbye' | 'slog' | 'two' | 'four' | 'six'

export type Tier = {
  id: TierId
  name: string
  score: number
  mark: string
  blurb: string
  depth: number
  color: string
}

export const TIERS: Record<TierId, Tier> = {
  duck: {
    id: 'duck',
    name: 'Duck',
    score: 0,
    mark: 'D',
    blurb: 'Out for nothing — no answer in time.',
    depth: 0.06,
    color: 'var(--tier-duck)',
  },
  single: {
    id: 'single',
    name: 'Single',
    score: 1,
    mark: '1',
    blurb: 'The plain answer everyone gives.',
    depth: 0.13,
    color: 'var(--tier-single)',
  },
  legbye: {
    id: 'legbye',
    name: 'Leg Bye',
    score: 3,
    mark: 'L',
    blurb: 'A run nobody meant to score.',
    depth: 0.18,
    color: 'var(--tier-legbye)',
  },
  slog: {
    id: 'slog',
    name: 'Slog',
    score: 8,
    mark: 'S',
    blurb: 'A clever pick that everyone swings at.',
    depth: 0.36,
    color: 'var(--tier-slog)',
  },
  two: {
    id: 'two',
    name: 'Two',
    score: 15,
    mark: '2',
    blurb: 'Solid, and it keeps the innings moving.',
    depth: 0.6,
    color: 'var(--tier-two)',
  },
  four: {
    id: 'four',
    name: 'Four',
    score: 30,
    mark: '4',
    blurb: 'Uncommon, and threaded through the infield.',
    depth: 0.8,
    color: 'var(--tier-four)',
  },
  six: {
    id: 'six',
    name: 'Six',
    score: 70,
    mark: '6',
    blurb: 'The rare gem, one in a million.',
    depth: 0.97,
    color: 'var(--tier-six)',
  },
}

export const TIER_IDS = Object.keys(TIERS) as TierId[]
export const TIERS_BY_DEPTH = [...TIER_IDS]
  .map((id) => TIERS[id])
  .sort((a, b) => b.score - a.score)

export const ROUNDS_PER_DAY = 7
/** Seven Sixes make 490; a perfect innings is topped up to a round 500. */
export const PERFECT_SCORE = 490
export const PERFECT_BONUS = 10
export const MAX_DAY_SCORE = PERFECT_SCORE + PERFECT_BONUS
export function perfectBonus(score: number): number {
  return score === PERFECT_SCORE ? PERFECT_BONUS : 0
}
export const ANSWER_MS = 20_000
export const MISS_MARK = '×'

export type Band = {
  min: number
  tier: TierId
  range: string
  verdict: string
}

export const SCORE_BANDS: Band[] = [
  { min: 0, tier: 'duck', range: '0–100', verdict: 'Back in the pavilion.' },
  { min: 101, tier: 'slog', range: '101–200', verdict: 'Finding the range.' },
  { min: 201, tier: 'four', range: '201–300', verdict: 'Threaded the infield. Nice.' },
  { min: 301, tier: 'six', range: '301–500', verdict: 'Into the stands. Absurd.' },
]

export function bandFor(score: number): Band {
  return [...SCORE_BANDS].reverse().find((b) => score >= b.min) ?? SCORE_BANDS[0]
}

export function tierScore(tier: TierId): number {
  return TIERS[tier].score
}

export function isTierId(value: unknown): value is TierId {
  return typeof value === 'string' && value in TIERS
}
