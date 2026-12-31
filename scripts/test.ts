import { CURATED_PROMPTS } from '../content/prompts'
import { STORY_PROMPTS } from '../content/stories'
import suppliedBank from '../content/bank-50.json'
import { RETIRED_PROMPTS, buildPromptBank } from '../lib/content'
import { getBank, getDb, matchAnswer } from '../lib/db'
import { normalizeAnswer } from '../lib/normalize'
import { drawPrompts } from '../lib/schedule'
import { MAX_DAY_SCORE, PERFECT_SCORE, ROUNDS_PER_DAY, TIERS, bandFor, perfectBonus } from '../lib/tiers'

let failures = 0

function check(label: string, condition: boolean, detail = ''): void {
  if (condition) {
    console.log(`  ok   ${label}`)
  } else {
    failures++
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function main(): Promise<void> {
console.log('=== content ===')
const { prompts, version, warnings } = buildPromptBank()
const totalAnswers = prompts.reduce((total, prompt) => total + prompt.answers.length, 0)
console.log(`prompts: ${prompts.length} · answers: ${totalAnswers} · version: ${version}`)
console.log(`warnings: ${warnings.length}`)
for (const warning of warnings) console.log(`  - ${warning}`)

const written = [...STORY_PROMPTS, ...CURATED_PROMPTS, ...suppliedBank].map((prompt) => prompt.id)
check('every prompt but the retired ones is dealt', prompts.length === written.length - RETIRED_PROMPTS.size, `got ${prompts.length}`)
check('retired ids are real', [...RETIRED_PROMPTS].every((id) => written.includes(id)))
check('no duplicate answers', warnings.length === 0)
const sixless = prompts.filter((prompt) => !prompt.answers.some((answer) => answer.tier === 'six'))
check('every prompt can score a Six', sixless.length === 0, sixless.map((prompt) => prompt.id).join())
const wordy = prompts.filter((prompt) => prompt.text.length > 80)
check('prompts fit on a phone', wordy.length === 0, wordy.map((prompt) => prompt.id).join())

const ids = new Set<string>()
let bankProblems = 0
for (const prompt of prompts) {
  if (ids.has(prompt.id)) {
    console.log(`  duplicate id: ${prompt.id}`)
    bankProblems++
  }
  ids.add(prompt.id)
  if (prompt.answers.length < 5) {
    console.log(`  ${prompt.id}: only ${prompt.answers.length} answers`)
    bankProblems++
  }
}
check('every prompt has at least five answers', bankProblems === 0)

const byCategory = new Map<string, number>()
for (const prompt of prompts) {
  byCategory.set(prompt.category, (byCategory.get(prompt.category) ?? 0) + 1)
}
console.log('categories:', Object.fromEntries(byCategory))

console.log('\n=== normalisation ===')
check('case folded', normalizeAnswer('  Sachin   TENDULKAR ') === 'sachin tendulkar')
check('accents stripped', normalizeAnswer('Moeen Alí') === 'moeen ali')
check('apostrophes dropped', normalizeAnswer("Kevin O'Brien") === 'kevin obrien')
check('leading article dropped', normalizeAnswer("The Oval") === 'oval')
check('punctuation flattened', normalizeAnswer('Jake Fraser-McGurk') === 'jake fraser mcgurk')

console.log('\n=== seed + matching ===')
await getDb()
check('db seeded', prompts.length > 0)

const grounds = prompts.find((prompt) => prompt.id === 'test-grounds')
if (!grounds) {
  check('test-grounds prompt exists', false)
} else {
  const exact = await matchAnswer('test-grounds', "Lord's")
  check('exact match', exact?.tier === 'single' && exact?.score === 1, JSON.stringify(exact))
  const article = await matchAnswer('test-grounds', 'The Oval!')
  check('punctuation tolerant', article?.tier === 'legbye' && article?.score === 3, JSON.stringify(article))
  const alias = await matchAnswer('test-grounds', 'Eden Garden')
  check('alias hits a tier', alias?.answer === 'Eden Gardens' && alias.score === 1, JSON.stringify(alias))
  const typo = await matchAnswer('test-grounds', 'Wankde')
  check('one-character typo forgiven', typo?.tier === 'legbye', JSON.stringify(typo))
  const miss = await matchAnswer('test-grounds', 'quantum physics')
  check('nonsense misses', miss === null, JSON.stringify(miss))
  const six = await matchAnswer('test-grounds', 'Bourda')
  check('top tier is 70', six?.tier === 'six' && six?.score === 70, JSON.stringify(six))
}

console.log('\n=== scoring ===')
check('seven Sixes is a perfect innings', TIERS.six.score * ROUNDS_PER_DAY === PERFECT_SCORE)
check('perfect innings scores 500', PERFECT_SCORE + perfectBonus(PERFECT_SCORE) === 500 && MAX_DAY_SCORE === 500)
check('no bonus short of perfect', perfectBonus(PERFECT_SCORE - 1) === 0 && perfectBonus(0) === 0)
check('bands change at 101, 201 and 301', [100, 101, 200, 201, 300, 301].map((n) => bandFor(n).tier).join() === 'duck,slog,slog,four,four,six')

console.log('\n=== 70% autocorrect ===')
const hosts = prompts.find((prompt) => prompt.id === 't20-world-cup-hosts')
if (!hosts) {
  check('t20-world-cup-hosts prompt exists', false)
} else {
  // "Banglades" is 9 of Bangladesh's 10 letters (90%) and should be corrected.
  const near = await matchAnswer(hosts.id, 'Banglades')
  check('near match autocorrects', near?.answer === 'Bangladesh' && near.matchType === 'fuzzy', JSON.stringify(near))
  // "ban" is 3 of 10 (30%), below the threshold.
  const tooFar = await matchAnswer(hosts.id, 'ban')
  check('below 70% is rejected', tooFar === null, JSON.stringify(tooFar))
}

console.log('\n=== partial player names ===')
check('first name resolves to full name', (await matchAnswer('ipl-centurions', 'virat'))?.answer === 'Virat Kohli')
check('last name resolves to full name', (await matchAnswer('ipl-centurions', 'kohli'))?.answer === 'Virat Kohli')
check('player last name', (await matchAnswer('odi-double-century', 'gayle'))?.answer === 'Chris Gayle')

const playersPrompt = prompts.find((prompt) => prompt.id === 'india-captains')
if (playersPrompt) {
  const sachin = await matchAnswer(playersPrompt.id, 'sachin')
  check('surname alias', sachin?.answer === 'Sachin Tendulkar', JSON.stringify(sachin))
  const kohli = await matchAnswer(playersPrompt.id, 'Virat Kholi')
  check('player typo forgiven', kohli?.answer === 'Virat Kohli', JSON.stringify(kohli))
}

console.log('\n=== story questions ===')
for (const [id, typed, expected] of [
  ['brothers', 'waugh', 'Steve Waugh'],
  ['brothers', 'mark waugh', 'Mark Waugh'],
  ['xi-2011-final', 'bhajji', 'Harbhajan Singh'],
  ['xi-1983-final', 'kapil', 'Kapil Dev'],
  ['surname-jobs', 'smith', 'Steve Smith'],
  ['gully-rules', 'one tip one hand', 'One tip one hand'],
  ['fielder-shouts', "How's that", 'Howzat'],
  ['cricket-films', 'dhoni', 'MS Dhoni: The Untold Story'],
  ['cricket-films', 'mr & mrs mahi', 'Mr & Mrs Mahi'],
  ['grounds-named-after-people', 'lords', "Lord's"],
  ['grounds-named-after-people', 'motera', 'Narendra Modi Stadium'],
  ['orange-cap', 'sooryavanshi', 'Vaibhav Suryavanshi'],
  ['play-stopped', 'bees', 'Bees'],
  ['lost-ipl-teams', 'kochi', 'Kochi Tuskers Kerala'],
  ['shastri-lines', 'like a tracer bullet', 'Tracer bullet'],
  ['trophies', 'bgt', 'Border-Gavaskar Trophy'],
] as const) {
  const hit = await matchAnswer(id, typed)
  check(`${id}: "${typed}"`, hit?.answer === expected, JSON.stringify(hit))
}
// Every alias must lead back to the answer it was written for.
let stolen = 0
for (const prompt of STORY_PROMPTS) {
  for (const answer of prompt.answers) {
    for (const alias of [answer.answer, ...(answer.aliases ?? [])]) {
      const hit = await matchAnswer(prompt.id, alias)
      if (hit?.answer !== answer.answer) {
        stolen++
        console.log(`  ${prompt.id}: "${alias}" gives ${hit?.answer ?? 'nothing'}, not ${answer.answer}`)
      }
    }
  }
}
check('story aliases reach their answers', stolen === 0)

console.log('\n=== session draw ===')
const draws: string[][] = []
for (let attempt = 0; attempt < 40; attempt++) {
  const drawn = drawPrompts(await getBank(), 7)
  const texts = drawn.map((prompt) => prompt.text)
  draws.push(texts)
  const tally = new Map<string, number>()
  for (const prompt of drawn) tally.set(prompt.category, (tally.get(prompt.category) ?? 0) + 1)
  const most = Math.max(...tally.values())
  console.log(`  draw ${attempt + 1}: ${texts.join(' | ')}`)
  check(`draw ${attempt + 1} has 7 prompts`, drawn.length === 7)
  check(`draw ${attempt + 1} has no repeats`, new Set(texts).size === 7)
  const classics = drawn.filter((prompt) => prompt.classic).length
  check(`draw ${attempt + 1} has two classics`, classics === 2, `got ${classics}`)
  check(`draw ${attempt + 1} spreads categories (max 2)`, most <= 2, `most ${most}`)
}
check(
  'consecutive draws differ',
  draws.some((texts, index) => index > 0 && texts.join('|') !== draws[index - 1].join('|')),
)

console.log(`\ntiers: ${Object.values(TIERS).map((tier) => `${tier.name}=${tier.score}`).join(', ')}`)

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
}

void main()
