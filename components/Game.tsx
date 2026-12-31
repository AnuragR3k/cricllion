'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ANSWER_MS, MAX_DAY_SCORE, MISS_MARK, PERFECT_BONUS, TIERS } from '@/lib/tiers'
import type { TierId } from '@/lib/tiers'
import { playConfirm, playResult, playStrike, playWrong, setMuted } from '@/lib/sound'
import StadiumScene from '@/components/StadiumScene'
import WagonWheel from '@/components/WagonWheel'
import type { SceneId } from '@/lib/stadium'
import PluckedText from '@/components/kokonutui/plucked-text'
import type {
  Prompt,
  ResultItem,
  Reveal,
  RevealedPrompt,
  Session,
  Summary,
} from '@/lib/client-types'

const PLAYER_KEY = 'dm-player-v1'
const COUNTDOWN_STEP_MS = 650

/** How long a result stays up before the next ball, by the scene it plays. */
const REVIEW_MS: Record<TierId, number> = {
  duck: 9500,
  single: 4000,
  legbye: 4000,
  slog: 4800,
  two: 4400,
  four: 7500,
  six: 9000,
}

type Phase = 'loading' | 'intro' | 'playing' | 'done'

type ReviewState = {
  tier: TierId | null
  score: number
  displayAnswer: string
  raw: string
  quip: string | null
  matchType: 'exact' | 'alias' | 'fuzzy' | 'miss'
  autocorrected: boolean
}

/** A small side-to-side nudge so a wrong answer feels wrong. */
function shakeAnswerBox(field: HTMLInputElement | null): void {
  if (!field || typeof field.animate !== 'function') return
  field.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-7px)' },
      { transform: 'translateX(6px)' },
      { transform: 'translateX(-5px)' },
      { transform: 'translateX(4px)' },
      { transform: 'translateX(-2px)' },
      { transform: 'translateX(0)' },
    ],
    { duration: 380, easing: 'ease-in-out' },
  )
}

function buildShareText(summary: Summary): string {
  const row = summary.results
    .map((result) => (result.tier ? TIERS[result.tier].mark : MISS_MARK))
    .join(' ')
  return `Cricllion 🏏\n${summary.score} / ${MAX_DAY_SCORE}\n\n${row}`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** A small coloured tile standing in for a tier icon. */
function TierTile({ tier, small = false }: { tier: TierId | null; small?: boolean }) {
  const info = tier ? TIERS[tier] : null
  return (
    <span
      className={`tier-tile${tier ? '' : ' miss'}${small ? ' small' : ''}`}
      style={{ '--tier': info?.color ?? 'var(--tier-miss)' } as CSSProperties}
      role="img"
      aria-label={info?.name ?? 'Miss'}
    >
      {info?.mark ?? MISS_MARK}
    </span>
  )
}

export default function Game() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [session, setSession] = useState<Session | null>(null)
  const [playerId, setPlayerId] = useState<string | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const [results, setResults] = useState<ResultItem[]>([])
  const [index, setIndex] = useState(0)
  const [review, setReview] = useState<ReviewState | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [howtoOpen, setHowtoOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [echo, setEcho] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ raw: string; correction: string } | null>(null)
  const [muted, setMutedState] = useState(false)
  const [booting, setBooting] = useState(true)
  const [completing, setCompleting] = useState(false)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [remaining, setRemaining] = useState(ANSWER_MS)
  const [countdown, setCountdown] = useState(0)
  const [copied, setCopied] = useState(false)
  /** The ball has landed, so the result can be shown. */
  const [landed, setLanded] = useState(false)
  const [take, setTake] = useState(0)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const deadlineRef = useRef(0)
  const autoFiredRef = useRef(false)
  const submittingRef = useRef(false)
  const advanceRef = useRef<number | null>(null)
  const reviewRef = useRef<ReviewState | null>(null)

  reviewRef.current = review

  const loadReveal = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/reveal?runId=${encodeURIComponent(id)}`)
      if (!res.ok) return
      const data = (await res.json()) as Reveal
      setReveal(data)
    } catch {
      /* the sheet can retry later */
    }
  }, [])

  const completeInnings = useCallback(
    async (id: string, player: string) => {
      setCompleting(true)
      setError(null)
      try {
        const res = await fetch('/api/session/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ playerId: player, runId: id }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error ?? 'Could not file the scorecard.')
        setSummary(data as Summary)
        setPhase('done')
        void loadReveal(id)
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Could not file the scorecard.')
      } finally {
        setCompleting(false)
      }
    },
    [loadReveal],
  )

  const advance = useCallback(
    (next: ResultItem[]) => {
      if (advanceRef.current) {
        window.clearTimeout(advanceRef.current)
        advanceRef.current = null
      }
      if (next.length >= 7) {
        if (runId && playerId) void completeInnings(runId, playerId)
        return
      }
      setReview(null)
      setIndex(next.length)
      setInput('')
      setEcho(null)
      setConfirm(null)
      setRemaining(ANSWER_MS)
      setCountdown(3)
    },
    [completeInnings, runId, playerId],
  )

  const boot = useCallback(async () => {
    setBooting(true)
    setError(null)
    try {
      let id = ''
      try {
        id = localStorage.getItem(PLAYER_KEY) ?? ''
        if (!id) {
          id = crypto.randomUUID()
          localStorage.setItem(PLAYER_KEY, id)
        }
      } catch {
        id = crypto.randomUUID()
      }
      setPlayerId(id)

      // Always show the home page first. A session is drawn only when they play.
      setPhase('intro')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong.')
      setPhase('intro')
    } finally {
      setBooting(false)
    }
  }, [])

  useEffect(() => {
    void boot()
  }, [boot])

  useEffect(
    () => () => {
      if (advanceRef.current) window.clearTimeout(advanceRef.current)
    },
    [],
  )

  const submitAnswer = useCallback(
    async (raw: string) => {
      if (!session || !playerId || !runId) return
      if (submittingRef.current || reviewRef.current) return
      const prompt = session.prompts[index]
      if (!prompt) return

      submittingRef.current = true
      setSending(true)
      setError(null)
      setEcho(null)
      try {
        const res = await fetch('/api/submit', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            promptId: prompt.id,
            answer: raw,
            playerId,
            runId,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          if (res.status === 410 || res.status === 404) {
            setRunId(null)
            setSession(null)
            setResults([])
            setIndex(0)
            setReview(null)
            setPhase('intro')
          }
          setError(data.error ?? 'Signal lost. Send it again.')
          submittingRef.current = false
          setSending(false)
          return
        }

        // Wrong answer: stay on the same ball and let them try again.
        if (data.retry) {
          setConfirm(null)
          setEcho(`“${raw.trim()}”: not in the book, try again`)
          setInput('')
          playWrong()
          shakeAnswerBox(inputRef.current)
          inputRef.current?.focus()
          return
        }

        // Close or alternate spelling: show the correction and ask them to
        // submit again (or edit) before it is recorded.
        if (data.confirm) {
          setEcho(null)
          setConfirm({ raw: data.raw ?? raw.trim(), correction: data.correction ?? raw })
          playConfirm()
          setInput(data.correction ?? raw)
          const field = inputRef.current
          field?.focus()
          field?.setSelectionRange(field.value.length, field.value.length)
          return
        }

        setConfirm(null)
        const item: ResultItem = {
          promptId: prompt.id,
          slot: data.slot,
          answer: data.displayAnswer ?? raw,
          tier: data.tier ?? null,
          score: data.score ?? 0,
          quip: data.quip ?? null,
          miss: !data.tier,
          matchType: data.matchType ?? 'miss',
          autocorrected: data.autocorrected ?? false,
        }
        const next = [...results, item]
        setResults(next)
        setLanded(false)
        setTake((value) => value + 1)
        setReview({
          tier: data.tier ?? null,
          score: data.score ?? 0,
          displayAnswer: data.displayAnswer ?? raw,
          raw,
          quip: data.quip ?? null,
          matchType: data.matchType ?? 'miss',
          autocorrected: data.autocorrected ?? false,
        })
        if (advanceRef.current) window.clearTimeout(advanceRef.current)
        advanceRef.current = window.setTimeout(() => advance(next), REVIEW_MS[item.tier ?? 'duck'])
      } catch {
        setError('Signal lost. Check your connection and send it again.')
      } finally {
        submittingRef.current = false
        setSending(false)
      }
    },
    [session, playerId, runId, index, results, advance],
  )

  const submitRef = useRef(submitAnswer)
  submitRef.current = submitAnswer

  // The 3-2-1 walk-up before each ball. The clock waits for it.
  useEffect(() => {
    if (phase !== 'playing' || review || results.length >= 7) return
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((value) => Math.max(0, value - 1)), COUNTDOWN_STEP_MS)
    return () => window.clearTimeout(timer)
  }, [phase, review, countdown, results.length])

  // One clock per ball. Stops the moment a review card is on screen.
  useEffect(() => {
    if (phase !== 'playing' || review || results.length >= 7 || countdown > 0) return
    deadlineRef.current = Date.now() + ANSWER_MS
    autoFiredRef.current = false
    setRemaining(ANSWER_MS)
    const interval = window.setInterval(() => {
      const left = Math.max(0, deadlineRef.current - Date.now())
      setRemaining(left)
      if (left <= 0 && !autoFiredRef.current) {
        autoFiredRef.current = true
        void submitRef.current('')
      }
    }, 100)
    return () => window.clearInterval(interval)
  }, [phase, review, index, results.length, countdown])

  useEffect(() => {
    if (phase === 'playing' && !review && countdown === 0) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
      return () => window.clearTimeout(timer)
    }
  }, [phase, review, index, countdown])

  const start = useCallback(async () => {
    if (!playerId) return
    setError(null)
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Could not deal a fresh innings.')
      const next = data as Session
      setSession(next)
      setRunId(next.runId)
      setResults([])
      setIndex(0)
      setReview(null)
      setSummary(null)
      setEcho(null)
      setConfirm(null)
      setInput('')
      setRemaining(ANSWER_MS)
      setCountdown(3)
      setPhase('playing')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not deal a fresh innings.')
    }
  }, [playerId])

  const scene: SceneId = phase === 'playing' && review ? (review.tier ?? 'duck') : 'idle'

  // The moon keeps a bite for every Six already hit, not the one in the air.
  const moonBites = (review ? results.slice(0, -1) : results).filter((result) => result.tier === 'six').length

  const handleStrike = useCallback(() => playStrike(reviewRef.current?.tier ?? 'duck'), [])

  const handleImpact = useCallback(() => {
    setLanded(true)
    playResult(reviewRef.current?.tier ?? 'duck')
  }, [])

  const replay = useCallback(() => {
    if (advanceRef.current) window.clearTimeout(advanceRef.current)
    advanceRef.current = window.setTimeout(() => advance(results), REVIEW_MS[review?.tier ?? 'duck'])
    setLanded(false)
    setTake((value) => value + 1)
  }, [advance, results, review])

  const goHome = useCallback(() => {
    if (advanceRef.current) window.clearTimeout(advanceRef.current)
    advanceRef.current = null
    setReview(null)
    setPhase('intro')
  }, [])

  const toggleSound = useCallback(() => {
    const next = !muted
    setMuted(next)
    setMutedState(next)
  }, [muted])

  const handleShare = async () => {
    if (!summary) return
    const text = `${buildShareText(summary)}\n\n${window.location.origin}`
    try {
      if (navigator.share) {
        await navigator.share({ text })
        return
      }
    } catch {
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      setError('Clipboard is blocked. Select the scorecard and copy it by hand.')
    }
  }

  const liveScore = useMemo(
    () => results.reduce((total, result) => total + result.score, 0),
    [results],
  )

  if (booting) {
    return (
      <>
        <StadiumScene view="home" scene="idle" take={0} />
        <main className="shell">
          <div className="loading">Walking out to bat…</div>
        </main>
      </>
    )
  }

  return (
    <>
      {/* The backdrop sits beside the shell, not inside it: a positioned sibling
          of the content container can't out-paint the flow content. */}
      {phase === 'done' ? null : (
        <StadiumScene
          view={phase === 'playing' ? 'play' : 'home'}
          scene={scene}
          take={take}
          sixes={moonBites}
          onStrike={handleStrike}
          onImpact={handleImpact}
        />
      )}
      <main className="shell">
      {phase === 'intro' ? (
        <Intro
          error={error}
          onStart={() => void start()}
          onRetry={() => void boot()}
          howtoOpen={howtoOpen}
          setHowtoOpen={setHowtoOpen}
          muted={muted}
          onToggleSound={toggleSound}
        />
      ) : null}

      {phase === 'playing' && session ? (
        <Play
          session={session}
          index={index}
          results={results}
          review={review}
          landed={landed}
          onReplay={replay}
          remaining={remaining}
          countdown={countdown}
          input={input}
          sending={sending}
          completing={completing}
          liveScore={liveScore}
          error={error}
          echo={echo}
          confirm={confirm}
          muted={muted}
          onToggleSound={toggleSound}
          inputRef={inputRef}
          onInput={setInput}
          onSubmit={() => void submitAnswer(input.trim())}
          onNext={() => advance(results)}
          onFinish={() => runId && playerId && void completeInnings(runId, playerId)}
          onRestart={() => void start()}
          onHome={goHome}
        />
      ) : null}

      {phase === 'done' && summary ? (
        <ResultView
          summary={summary}
          session={session}
          reveal={reveal}
          sheetOpen={sheetOpen}
          copied={copied}
          error={error}
          onShare={() => void handleShare()}
          onPlayAgain={() => void start()}
          onHome={goHome}
          muted={muted}
          onToggleSound={toggleSound}
          onToggleSheet={() => {
            setSheetOpen((open) => !open)
            if (!reveal && summary) void loadReveal(summary.runId)
          }}
        />
      ) : null}

      {phase === 'done' && !summary ? <div className="loading">Checking the scorecard…</div> : null}
      </main>
    </>
  )
}

const LADDER: TierId[] = ['single', 'legbye', 'slog', 'two', 'four', 'six']

function SoundButton({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  return (
    <button
      className="icon-btn"
      type="button"
      onClick={onToggle}
      aria-label="Sound"
      aria-pressed={!muted}
    >
      <svg viewBox="0 0 8 8" aria-hidden="true">
        <path d="M0 3h1v2H0zM1 2h1v4H1zM2 1h1v6H2z" />
        {muted ? (
          <path d="M4 2h1v1H4zM7 2h1v1H7zM5 3h2v2H5zM4 5h1v1H4zM7 5h1v1H7z" />
        ) : (
          <path d="M4 3h1v2H4zM6 2h1v4H6z" />
        )}
      </svg>
    </button>
  )
}

function HomeButton({ onHome }: { onHome: () => void }) {
  return (
    <button className="icon-btn" type="button" onClick={onHome} aria-label="Back to home">
      <svg viewBox="0 0 8 8" aria-hidden="true">
        <path d="M3 1h1v1H3zM2 2h2v1H2zM1 3h6v2H1zM2 5h2v1H2zM3 6h1v1H3z" />
      </svg>
    </button>
  )
}

/** What each ball was worth, the way a scorer would write the over. */
function BallTracker({ results, active }: { results: ResultItem[]; active: number }) {
  return (
    <ol className="balls" aria-label={`${results.length} of 7 balls played`}>
      {Array.from({ length: 7 }, (_, slot) => {
        const result = results[slot]
        return (
          <li
            key={slot}
            className={result ? 'done' : slot === active ? 'active' : undefined}
            style={
              result
                ? ({ '--tier': TIERS[result.tier ?? 'duck'].color } as CSSProperties)
                : undefined
            }
          >
            {result ? ballMark(result.tier) : null}
          </li>
        )
      })}
    </ol>
  )
}

function ballMark(tier: TierId | null): string {
  return tier ? TIERS[tier].mark : '0'
}

/* ------------------------------------------------------------------- intro */

function Intro({
  error,
  onStart,
  onRetry,
  howtoOpen,
  setHowtoOpen,
  muted,
  onToggleSound,
}: {
  error: string | null
  onStart: () => void
  onRetry: () => void
  howtoOpen: boolean
  setHowtoOpen: (open: boolean) => void
  muted: boolean
  onToggleSound: () => void
}) {
  return (
    <section className="intro">
      <div className="intro-top">
        <SoundButton muted={muted} onToggle={onToggleSound} />
      </div>

      <header className="intro-head">
        <h1 className="sr-only">Cricllion</h1>
        <div aria-hidden="true">
          <PluckedText
            text="CRICLLION"
            textClassName="wordmark-text"
            charClassName={(_, letterIndex) => (letterIndex < 4 ? 'wordmark-red' : 'wordmark-light')}
          />
        </div>
        <p className="intro-tagline">
          Seven cricket questions. The rarer your answer, the further it goes.
        </p>
      </header>

      <div className="intro-dock">
        {error ? <div className="banner">{error}</div> : null}

        <section className="panel ladder" aria-label="Points per ball">
          <ul>
            {LADDER.map((id, step) => (
              <li key={id} style={{ '--tier': TIERS[id].color, '--step': step } as CSSProperties}>
                <b>{TIERS[id].score}</b>
                <i aria-hidden="true" />
                <span>{TIERS[id].name}</span>
              </li>
            ))}
          </ul>
        </section>

        <button className="big-btn" type="button" onClick={onStart}>
          Start batting
        </button>

        {error ? (
          <button className="small-btn" type="button" onClick={onRetry}>
            Reload the pitch
          </button>
        ) : null}

        <details
          className="rules"
          open={howtoOpen}
          onToggle={(event) => setHowtoOpen((event.currentTarget as HTMLDetailsElement).open)}
        >
          <summary>How to play</summary>
          <ul className="panel rules-list">
            <li>
              <strong>Seven questions, 20 seconds each.</strong> Tests, ODIs, T20Is, the IPL and
              the women&apos;s game are all in.
            </li>
            <li>
              <strong>Rarer answers score more.</strong> From a Single ({TIERS.single.score}) up to
              a Six ({TIERS.six.score}).
            </li>
            <li>
              <strong>A wrong answer costs nothing.</strong> Try again until the clock runs out.
              Close spellings count.
            </li>
            <li>
              <strong>Run out of time and you are bowled for a Duck.</strong>
            </li>
            <li>
              <strong>The top score is {MAX_DAY_SCORE}.</strong> Hit seven Sixes and you get a{' '}
              {PERFECT_BONUS}-point bonus on top.
            </li>
          </ul>
        </details>
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------- play */

function Play({
  session,
  index,
  results,
  review,
  landed,
  onReplay,
  remaining,
  countdown,
  input,
  sending,
  completing,
  liveScore,
  error,
  echo,
  confirm,
  muted,
  onToggleSound,
  inputRef,
  onInput,
  onSubmit,
  onNext,
  onFinish,
  onRestart,
  onHome,
}: {
  session: Session
  index: number
  results: ResultItem[]
  review: ReviewState | null
  landed: boolean
  onReplay: () => void
  remaining: number
  countdown: number
  input: string
  sending: boolean
  completing: boolean
  liveScore: number
  error: string | null
  echo: string | null
  confirm: { raw: string; correction: string } | null
  muted: boolean
  onToggleSound: () => void
  inputRef: React.RefObject<HTMLInputElement | null>
  onInput: (value: string) => void
  onSubmit: () => void
  onNext: () => void
  onFinish: () => void
  onRestart: () => void
  onHome: () => void
}) {
  const prompt: Prompt | undefined = session.prompts[index]
  const seconds = Math.max(0, Math.ceil(remaining / 1000))
  const low = remaining <= 7000 && !review && countdown === 0
  const step = Math.min(index + 1, 7)
  const meter = Math.max(0, Math.min(1, remaining / ANSWER_MS))

  // Keep the score a secret until the ball lands.
  const showLast = !review || landed
  const shownResults = showLast ? results : results.slice(0, -1)
  const shownScore = showLast ? liveScore : liveScore - (review?.score ?? 0)

  const screenRef = useRef<HTMLElement | null>(null)
  useKeyboardFit(screenRef)

  if (!prompt) {
    return (
      <section className="play-screen">
        <div className="stage">
          <div className="banner">{error ?? 'That ball went missing.'}</div>
        </div>
        <button className="small-btn" type="button" onClick={onRestart}>
          Start a new innings
        </button>
      </section>
    )
  }

  return (
    <section className="play-screen" ref={screenRef}>
      <header className="hud">
        <div className="hud-row">
          <HomeButton onHome={onHome} />
          <p className="score">
            {shownScore}
            <span> / {MAX_DAY_SCORE}</span>
          </p>
          <SoundButton muted={muted} onToggle={onToggleSound} />
        </div>
        <BallTracker results={shownResults} active={review ? -1 : index} />
      </header>

      {review ? (
        <ReviewCard
          review={review}
          landed={landed}
          last={results.length >= 7}
          completing={completing}
          onNext={onNext}
          onReplay={onReplay}
        />
      ) : countdown > 0 ? (
        <div className="countdown">
          <p>Ball {step} of 7</p>
          <div key={countdown}>{countdown}</div>
        </div>
      ) : (
        <article className="panel prompt-card">
          <div className="prompt-top">
            <span>Ball {step} of 7</span>
            <b className={low ? 'low' : undefined} role="timer" aria-label={`${seconds} seconds left`}>
              {seconds}
            </b>
          </div>
          <h2 className="prompt-title">{prompt.text}</h2>
          <div className={`clock${low ? ' low' : ''}`} aria-hidden="true">
            <span style={{ transform: `scaleX(${meter})` }} />
          </div>
        </article>
      )}

      {!review && countdown === 0 ? (
        <div className="answer-dock">
          <div className="notes" aria-live="polite">
            {error ? (
              <p className="note error">{error}</p>
            ) : confirm ? (
              <p className="note">
                Did you mean <b>{confirm.correction}</b>? Play it again to confirm.
              </p>
            ) : echo ? (
              <p className="note">{echo}</p>
            ) : null}
          </div>
          {results.length >= 7 ? (
            <button className="big-btn" type="button" onClick={onFinish} disabled={completing}>
              {completing ? 'Adding up' : 'See scorecard'}
            </button>
          ) : (
            <form
              className="answer-bar"
              onSubmit={(event) => {
                event.preventDefault()
                onSubmit()
              }}
            >
              <input
                ref={inputRef}
                className="answer-input"
                value={input}
                onChange={(event) => onInput(event.target.value)}
                placeholder="Think rare"
                aria-label="Your answer"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={120}
                enterKeyHint="go"
              />
              <button className="big-btn" type="submit" disabled={sending}>
                Play<span className="roomy">&nbsp;the shot</span>
              </button>
            </form>
          )}
        </div>
      ) : null}
    </section>
  )
}

/**
 * Phone keyboards cover the bottom of the page without resizing it, so shrink
 * the play screen to the part that is still visible.
 */
function useKeyboardFit(ref: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const fit = () => {
      const screen = ref.current
      if (!screen || viewport.scale > 1.01) return
      screen.style.height = `${viewport.height}px`
      screen.style.top = `${viewport.offsetTop}px`
      screen.classList.toggle('compact', viewport.height < 620)
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    return () => {
      viewport.removeEventListener('resize', fit)
      viewport.removeEventListener('scroll', fit)
    }
  }, [ref])
}

function ReviewCard({
  review,
  landed,
  last,
  completing,
  onNext,
  onReplay,
}: {
  review: ReviewState
  landed: boolean
  last: boolean
  completing: boolean
  onNext: () => void
  onReplay: () => void
}) {
  const tier = TIERS[review.tier ?? 'duck']
  const said = review.raw.trim()
  const corrected = said.length > 0 && said.toLowerCase() !== review.displayAnswer.toLowerCase()

  return (
    <div className="review" data-tier={tier.id} style={{ '--tier': tier.color } as CSSProperties}>
      <div role="status">
        {landed ? <h2 className="call">{tier.name}</h2> : null}
      </div>
      <div className="review-dock">
        {landed ? (
          <div className="panel verdict">
            <div>
              <h3>{review.tier ? review.displayAnswer : 'Bowled!'}</h3>
              <p>{review.tier ? (review.quip ?? tier.blurb) : 'The clock ran out before you answered.'}</p>
              {review.tier && corrected ? <p>You said “{said}”.</p> : null}
            </div>
            <b>{review.score > 0 ? `+${review.score}` : 0}</b>
          </div>
        ) : null}
        <div className="review-actions">
          <button className="big-btn" type="button" onClick={onNext} disabled={completing}>
            {last ? 'Scorecard' : 'Next ball'}
          </button>
          <button className="small-btn" type="button" onClick={onReplay} disabled={completing}>
            Replay
          </button>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ result */

function ResultView({
  summary,
  session,
  reveal,
  sheetOpen,
  copied,
  error,
  onShare,
  onPlayAgain,
  onHome,
  muted,
  onToggleSound,
  onToggleSheet,
}: {
  summary: Summary
  session: Session | null
  reveal: Reveal | null
  sheetOpen: boolean
  copied: boolean
  error: string | null
  onShare: () => void
  onPlayAgain: () => void
  onHome: () => void
  muted: boolean
  onToggleSound: () => void
  onToggleSheet: () => void
}) {
  const promptById = new Map(
    (session?.prompts ?? []).map((prompt, slot) => [`p${slot + 1}`, prompt.text]),
  )

  return (
    <section className="result">
      <header className="result-head">
        <div className="hud-row">
          <HomeButton onHome={onHome} />
          <SoundButton muted={muted} onToggle={onToggleSound} />
        </div>
        <h1>{summary.score}</h1>
        <p className="result-of">out of {MAX_DAY_SCORE}</p>
        <p className="result-verdict">
          {summary.bonus > 0
            ? `Perfect innings. ${summary.bonus} bonus points.`
            : summary.band.verdict}
        </p>
      </header>

      <WagonWheel results={summary.results} />

      <ol className="result-list" aria-label="Innings breakdown">
        {summary.results.map((result) => (
          <li
            key={result.promptId}
            style={{ '--tier': TIERS[result.tier ?? 'duck'].color } as CSSProperties}
          >
            <span className="row-mark">
              <span className="sr-only">{TIERS[result.tier ?? 'duck'].name}</span>
              <span aria-hidden="true">{ballMark(result.tier)}</span>
            </span>
            <span className="row-text">
              <strong>{result.miss ? 'Out of time' : result.answer}</strong>
              <span>{promptById.get(result.promptId)}</span>
            </span>
            <b>{result.score}</b>
          </li>
        ))}
      </ol>

      {error ? <div className="banner">{error}</div> : null}

      <div className="result-actions">
        <button className="big-btn" type="button" onClick={onShare}>
          {copied ? 'Copied' : 'Share scorecard'}
        </button>
        <button className="small-btn" type="button" onClick={onPlayAgain}>
          Play again
        </button>
        <button className="small-btn" type="button" onClick={onToggleSheet} aria-expanded={sheetOpen}>
          {sheetOpen ? 'Hide answers' : 'See all answers'}
        </button>
      </div>

      {sheetOpen ? <AnswerSheet reveal={reveal} summary={summary} /> : null}
    </section>
  )
}

/* ------------------------------------------------------------------- sheet */

const TIER_ORDER: TierId[] = ['six', 'four', 'two', 'slog', 'legbye', 'single', 'duck']

function AnswerSheet({ reveal, summary }: { reveal: Reveal | null; summary: Summary }) {
  if (!reveal) return <div className="loading">Opening the book…</div>
  const total = reveal.prompts.reduce((count, prompt) => count + prompt.answers.length, 0)

  return (
    <section className="sheet">
      <div className="sheet-intro">
        <h2>The answer sheet</h2>
        <span className="meta-line">{total.toLocaleString()} answers</span>
      </div>
      {reveal.prompts.map((prompt) => (
        <SheetPrompt
          key={prompt.id}
          prompt={prompt}
          mine={summary.results.find((result) => result.promptId === `p${prompt.slot}`)}
        />
      ))}
    </section>
  )
}

function SheetPrompt({ prompt, mine }: { prompt: RevealedPrompt; mine?: ResultItem }) {
  const groups = TIER_ORDER.map((tier) => ({
    tier,
    answers: prompt.answers.filter((answer) => answer.tier === tier),
  })).filter((group) => group.answers.length > 0)
  const gem = prompt.answers.find((answer) => answer.tier === 'six')

  return (
    <details className="sheet-prompt">
      <summary>
        <span className="sheet-num">{pad2(prompt.slot)}</span>
        <span className="sheet-text">{prompt.text}</span>
        <span className="sheet-you">{mine ? (mine.miss ? 'missed' : mine.answer) : ''}</span>
      </summary>
      <div className="sheet-body">
        {groups.map((group) => {
          const tier = TIERS[group.tier]
          return (
            <div
              className="tier-group"
              key={group.tier}
              style={{ '--tier': tier.color } as CSSProperties}
            >
              <h4>
                <TierTile tier={group.tier} small /> {tier.name}{' '}
                <span>· {tier.score} pts · {group.answers.length}</span>
              </h4>
              <div className="answer-list">
                {group.answers.map((answer) => (
                  <span key={answer.answer} className={group.tier === 'six' ? 'gem' : undefined}>
                    {answer.answer}
                  </span>
                ))}
              </div>
            </div>
          )
        })}
        {gem?.quip ? <p className="gem-quip">{gem.quip}</p> : null}
      </div>
    </details>
  )
}