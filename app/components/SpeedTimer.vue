<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

type Penalty = 'none' | '+2' | 'DNF'
type TimerMode = 'ready' | 'holding' | 'running' | 'holding-stop' | 'inspection' | 'inspection-hold'
type Solve = { id: string; timeMs: number; penalty: Penalty; scramble: string; createdAt: string }
type Session = { id: string; name: string; createdAt: string; solves: Solve[] }
type TimerStore = { activeSessionId: string; sessions: Session[]; inspectionEnabled: boolean }

const STORAGE_KEY = 'cubeflow-speedtimer-v1'
const INSPECTION_MS = 15_000
const INSPECTION_DNF_MS = 17_000
const faces = ['R', 'L', 'U', 'D', 'F', 'B']
const turns = ['', "'", '2']

function makeId() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` }
function makeSession(name: string): Session { return { id: makeId(), name, createdAt: new Date().toISOString(), solves: [] } }
function freshStore(): TimerStore {
  const first = { id: 'session-local', name: 'Session 1', createdAt: '', solves: [] }
  return { activeSessionId: first.id, sessions: [first], inspectionEnabled: false }
}
function makeScramble() {
  const sequence: string[] = []
  let previousFace = ''
  let previousAxis = ''
  const axisFor: Record<string, string> = { R: 'x', L: 'x', U: 'y', D: 'y', F: 'z', B: 'z' }
  while (sequence.length < 20) {
    const face = faces[Math.floor(Math.random() * faces.length)]!
    if (face === previousFace || axisFor[face] === previousAxis) continue
    sequence.push(face + turns[Math.floor(Math.random() * turns.length)])
    previousFace = face
    previousAxis = axisFor[face]!
  }
  return sequence.join(' ')
}
function isPenalty(value: unknown): value is Penalty { return value === 'none' || value === '+2' || value === 'DNF' }
function restoreStore(value: unknown): TimerStore | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Partial<TimerStore>
  if (!Array.isArray(source.sessions)) return null
  const sessions = source.sessions.filter((item): item is Session => !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string' && Array.isArray(item.solves)).map(item => ({
    id: item.id,
    name: item.name.slice(0, 50) || 'Session',
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
    solves: item.solves.filter((solve): solve is Solve => !!solve && typeof solve === 'object' && typeof solve.id === 'string' && Number.isFinite(solve.timeMs) && solve.timeMs >= 0 && isPenalty(solve.penalty) && typeof solve.scramble === 'string').map(solve => ({
      id: solve.id,
      timeMs: solve.timeMs,
      penalty: solve.penalty,
      scramble: solve.scramble,
      createdAt: typeof solve.createdAt === 'string' ? solve.createdAt : new Date().toISOString()
    }))
  }))
  if (!sessions.length) return null
  const activeSessionId = sessions.some(item => item.id === source.activeSessionId) ? source.activeSessionId! : sessions[0]!.id
  return { activeSessionId, sessions, inspectionEnabled: source.inspectionEnabled === true }
}

const store = ref<TimerStore>(freshStore())
const hydrated = ref(false)
const mode = ref<TimerMode>('ready')
const scramble = ref('')
const elapsedMs = ref(0)
const inspectionElapsedMs = ref(0)
const lastDisplay = ref('0.00')
const runningPenalty = ref<Penalty>('none')
const inspectionStartedAt = ref(0)
const solveStartedAt = ref(0)
const clearArmed = ref(false)
const copyStatus = ref('')
const intervalId = ref<number | null>(null)
let copyStatusTimeout: ReturnType<typeof setTimeout> | null = null

const currentSession = computed(() => store.value.sessions.find(item => item.id === store.value.activeSessionId) || store.value.sessions[0]!)
const solves = computed(() => currentSession.value?.solves || [])
const lastSolve = computed(() => solves.value.at(-1) || null)
const recentSolves = computed(() => [...solves.value].reverse().slice(0, 30))
const allSolvesCount = computed(() => store.value.sessions.reduce((sum, item) => sum + item.solves.length, 0))
const modeLabel = computed(() => ({ ready: 'Ready when you are', holding: 'Release to start', running: 'Solve in progress', 'holding-stop': 'Release to stop', inspection: 'Inspection', 'inspection-hold': 'Release to start' }[mode.value]))
const inspectionPenalty = computed<Penalty>(() => inspectionElapsedMs.value >= INSPECTION_DNF_MS ? 'DNF' : inspectionElapsedMs.value >= INSPECTION_MS ? '+2' : 'none')
const timerDisplay = computed(() => {
  if (mode.value === 'running' || mode.value === 'holding-stop') return formatMs(elapsedMs.value)
  if (mode.value === 'inspection' || mode.value === 'inspection-hold') return formatMs(Math.max(0, INSPECTION_MS - inspectionElapsedMs.value))
  if (mode.value === 'holding') return '0.00'
  return lastDisplay.value
})

function effectiveMs(solve: Solve) {
  if (solve.penalty === 'DNF') return Number.POSITIVE_INFINITY
  return solve.timeMs + (solve.penalty === '+2' ? 2000 : 0)
}
function formatMs(ms: number) {
  if (!Number.isFinite(ms)) return 'DNF'
  const centiseconds = Math.floor(Math.max(0, ms) / 10)
  const seconds = Math.floor(centiseconds / 100)
  const fraction = String(centiseconds % 100).padStart(2, '0')
  if (seconds >= 60) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${fraction}`
  return `${seconds}.${fraction}`
}
function formatSolve(solve: Solve) { return solve.penalty === 'DNF' ? 'DNF' : formatMs(effectiveMs(solve)) }
function averageOf(window: Solve[]): number {
  if (window.length < 3) return Number.POSITIVE_INFINITY
  const ordered = window.map(effectiveMs).sort((a, b) => a - b).slice(1, -1)
  if (ordered.some(value => !Number.isFinite(value))) return Number.POSITIVE_INFINITY
  return ordered.reduce((sum, value) => sum + value, 0) / ordered.length
}
function currentAverage(windowSize: number) {
  if (solves.value.length < windowSize) return null
  return averageOf(solves.value.slice(-windowSize))
}
function bestAverage(windowSize: number) {
  if (solves.value.length < windowSize) return null
  let best = Number.POSITIVE_INFINITY
  for (let index = 0; index <= solves.value.length - windowSize; index++) {
    best = Math.min(best, averageOf(solves.value.slice(index, index + windowSize)))
  }
  return Number.isFinite(best) ? best : null
}
function meanTime(items: Solve[]) {
  const values = items.map(effectiveMs).filter(Number.isFinite)
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}
function medianTime(items: Solve[]) {
  const values = items.map(effectiveMs).filter(Number.isFinite).sort((a, b) => a - b)
  if (!values.length) return null
  const middle = Math.floor(values.length / 2)
  return values.length % 2 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2
}
function deviation(items: Solve[]) {
  const values = items.map(effectiveMs).filter(Number.isFinite)
  if (values.length < 2) return null
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length)
}

const bestSingle = computed(() => {
  const times = solves.value.map(effectiveMs).filter(Number.isFinite)
  return times.length ? Math.min(...times) : null
})
const worstSingle = computed(() => {
  if (!solves.value.length) return null
  if (solves.value.some(item => item.penalty === 'DNF')) return Number.POSITIVE_INFINITY
  const times = solves.value.map(effectiveMs).filter(Number.isFinite)
  return times.length ? Math.max(...times) : null
})
const sessionMean = computed(() => meanTime(solves.value))
const sessionMedian = computed(() => medianTime(solves.value))
const sessionDeviation = computed(() => deviation(solves.value))
const ao5 = computed(() => currentAverage(5))
const ao12 = computed(() => currentAverage(12))
const bestAo5 = computed(() => bestAverage(5))
const bestAo12 = computed(() => bestAverage(12))
const successRate = computed(() => solves.value.length ? solves.value.filter(item => item.penalty !== 'DNF').length / solves.value.length * 100 : null)
const currentStreak = computed(() => {
  let count = 0
  for (let index = solves.value.length - 1; index >= 0 && solves.value[index]!.penalty !== 'DNF'; index--) count++
  return count
})
const longestStreak = computed(() => {
  let longest = 0, current = 0
  for (const solve of solves.value) {
    current = solve.penalty === 'DNF' ? 0 : current + 1
    longest = Math.max(longest, current)
  }
  return longest
})
const todayCount = computed(() => {
  const today = new Date().toDateString()
  return solves.value.filter(item => new Date(item.createdAt).toDateString() === today).length
})
const improvement = computed(() => {
  if (solves.value.length < 10) return null
  const previous = meanTime(solves.value.slice(-10, -5))
  const recent = meanTime(solves.value.slice(-5))
  return previous === null || recent === null ? null : recent - previous
})
const consistency = computed(() => {
  if (sessionMean.value === null || sessionMean.value === 0) return null
  const close = solves.value.filter(item => {
    const time = effectiveMs(item)
    return Number.isFinite(time) && Math.abs(time - sessionMean.value!) <= sessionMean.value! * 0.1
  }).length
  return close / Math.max(1, solves.value.filter(item => item.penalty !== 'DNF').length) * 100
})
const lastIsPersonalBest = computed(() => {
  if (!lastSolve.value || !Number.isFinite(effectiveMs(lastSolve.value))) return false
  const previous = solves.value.slice(0, -1).map(effectiveMs).filter(Number.isFinite)
  return !previous.length || effectiveMs(lastSolve.value) < Math.min(...previous)
})

const headlineStats = computed(() => [
  { label: 'Solves', value: String(solves.value.length), note: `${allSolvesCount.value} across all sessions`, accent: 'violet' },
  { label: 'Session mean', value: sessionMean.value === null ? '—' : formatMs(sessionMean.value), note: 'DNFs excluded · +2 included', accent: 'mint' },
  { label: 'Current ao5', value: ao5.value === null ? '—' : formatMs(ao5.value), note: solves.value.length < 5 ? `${5 - solves.value.length} more solves needed` : 'Best and worst trimmed', accent: 'amber' },
  { label: 'Best single', value: bestSingle.value === null ? '—' : formatMs(bestSingle.value), note: 'Personal best in this session', accent: 'coral' }
])
const detailStats = computed(() => [
  { label: 'Current ao12', value: ao12.value === null ? '—' : formatMs(ao12.value), note: solves.value.length < 12 ? '12 solves needed' : 'Best and worst trimmed' },
  { label: 'Best ao5', value: bestAo5.value === null ? '—' : formatMs(bestAo5.value), note: 'Fastest rolling average' },
  { label: 'Best ao12', value: bestAo12.value === null ? '—' : formatMs(bestAo12.value), note: 'Fastest rolling average' },
  { label: 'Median', value: sessionMedian.value === null ? '—' : formatMs(sessionMedian.value), note: 'Middle solve time' },
  { label: 'Standard deviation', value: sessionDeviation.value === null ? '—' : `${(sessionDeviation.value / 1000).toFixed(2)}s`, note: 'Lower means more consistent' },
  { label: 'Consistency band', value: consistency.value === null ? '—' : `${consistency.value.toFixed(0)}%`, note: 'Solves within ±10% of mean' },
  { label: 'Success rate', value: successRate.value === null ? '—' : `${successRate.value.toFixed(0)}%`, note: `${solves.value.filter(item => item.penalty === 'DNF').length} DNFs` },
  { label: 'Current streak', value: String(currentStreak.value), note: 'Consecutive non-DNF solves' },
  { label: 'Longest streak', value: String(longestStreak.value), note: 'Best clean run this session' },
  { label: 'Solved today', value: String(todayCount.value), note: 'Based on this device’s date' },
  { label: 'Last 5 vs prior 5', value: improvement.value === null ? '—' : `${improvement.value <= 0 ? '−' : '+'}${formatMs(Math.abs(improvement.value))}`, note: improvement.value === null ? '10 solves needed' : improvement.value <= 0 ? 'Faster recently' : 'Slower recently' },
  { label: 'Worst single', value: worstSingle.value === null ? '—' : formatMs(worstSingle.value), note: worstSingle.value === Number.POSITIVE_INFINITY ? 'Includes a DNF' : 'Including +2 penalties' }
])
const recordStats = computed(() => [
  { label: 'Personal best single', value: bestSingle.value === null ? '—' : formatMs(bestSingle.value) },
  { label: 'Best average of 5', value: bestAo5.value === null ? '—' : formatMs(bestAo5.value) },
  { label: 'Best average of 12', value: bestAo12.value === null ? '—' : formatMs(bestAo12.value) },
  { label: 'Longest clean streak', value: String(longestStreak.value) }
])

const chart = computed(() => {
  const items = solves.value.slice(-30)
  const finite = items.map(effectiveMs).filter(Number.isFinite)
  if (!finite.length) return { points: '', dots: [] as { x: number; y: number; label: string }[], low: null as number | null, high: null as number | null }
  const low = Math.min(...finite), high = Math.max(...finite)
  const padding = Math.max((high - low) * 0.18, 700)
  const min = Math.max(0, low - padding), max = high + padding
  const dots = items.flatMap((solve, index) => {
    const time = effectiveMs(solve)
    if (!Number.isFinite(time)) return []
    const x = items.length < 2 ? 390 : 24 + index / (items.length - 1) * 732
    const y = 184 - (time - min) / Math.max(1, max - min) * 146
    return [{ x, y, label: `Solve ${solves.value.length - items.length + index + 1}: ${formatSolve(solve)}` }]
  })
  return { points: dots.map(point => `${point.x},${point.y}`).join(' '), dots, low, high }
})
const distribution = computed(() => {
  const buckets = [
    { label: 'Under 10s', count: 0 }, { label: '10–15s', count: 0 }, { label: '15–20s', count: 0 },
    { label: '20–25s', count: 0 }, { label: '25–30s', count: 0 }, { label: '30s+', count: 0 }, { label: 'DNF', count: 0 }
  ]
  for (const solve of solves.value) {
    if (solve.penalty === 'DNF') { buckets[6]!.count++; continue }
    const seconds = effectiveMs(solve) / 1000
    const index = seconds < 10 ? 0 : seconds < 15 ? 1 : seconds < 20 ? 2 : seconds < 25 ? 3 : seconds < 30 ? 4 : 5
    buckets[index]!.count++
  }
  return buckets
})
const maxDistribution = computed(() => Math.max(1, ...distribution.value.map(item => item.count)))

function setIntervalTick() {
  clearTick()
  intervalId.value = window.setInterval(() => {
    if (mode.value === 'running' || mode.value === 'holding-stop') elapsedMs.value = performance.now() - solveStartedAt.value
    if (mode.value === 'inspection' || mode.value === 'inspection-hold') inspectionElapsedMs.value = performance.now() - inspectionStartedAt.value
  }, 10)
}
function clearTick() {
  if (intervalId.value !== null) window.clearInterval(intervalId.value)
  intervalId.value = null
}
function beginInspectionOrSolve() {
  if (store.value.inspectionEnabled) {
    mode.value = 'inspection'
    inspectionStartedAt.value = performance.now()
    inspectionElapsedMs.value = 0
    setIntervalTick()
  } else startSolve('none')
}
function startSolve(penalty: Penalty) {
  clearTick()
  runningPenalty.value = penalty
  elapsedMs.value = 0
  solveStartedAt.value = performance.now()
  mode.value = 'running'
  setIntervalTick()
}
function finishInspection() {
  const penalty = inspectionElapsedMs.value >= INSPECTION_DNF_MS ? 'DNF' : inspectionElapsedMs.value >= INSPECTION_MS ? '+2' : 'none'
  startSolve(penalty)
}
function stopSolve() {
  if (mode.value !== 'running' && mode.value !== 'holding-stop') return
  const timeMs = Math.max(0, performance.now() - solveStartedAt.value)
  clearTick()
  const solve: Solve = { id: makeId(), timeMs, penalty: runningPenalty.value, scramble: scramble.value, createdAt: new Date().toISOString() }
  currentSession.value.solves.push(solve)
  lastDisplay.value = formatSolve(solve)
  elapsedMs.value = timeMs
  runningPenalty.value = 'none'
  mode.value = 'ready'
  scramble.value = makeScramble()
}
function handleKeyDown(event: KeyboardEvent) {
  if (event.code !== 'Space' || event.repeat) return
  const target = event.target as HTMLElement | null
  if (target?.matches('input, textarea, select, button, a, [contenteditable="true"]')) return
  event.preventDefault()
  if (mode.value === 'ready') mode.value = 'holding'
  else if (mode.value === 'running') mode.value = 'holding-stop'
  else if (mode.value === 'inspection') mode.value = 'inspection-hold'
}
function handleKeyUp(event: KeyboardEvent) {
  if (event.code !== 'Space') return
  if (mode.value === 'holding') beginInspectionOrSolve()
  else if (mode.value === 'holding-stop') stopSolve()
  else if (mode.value === 'inspection-hold') finishInspection()
}
function handleWindowBlur() {
  if (mode.value === 'holding') mode.value = 'ready'
  else if (mode.value === 'holding-stop') mode.value = 'running'
  else if (mode.value === 'inspection-hold') mode.value = 'inspection'
}
function toggleFromClick() {
  if (mode.value === 'ready') beginInspectionOrSolve()
  else if (mode.value === 'inspection') finishInspection()
  else if (mode.value === 'running') stopSolve()
}
function onPenaltyChange(solveId: string, event: Event) {
  const target = event.target as HTMLSelectElement | null
  if (!target || !isPenalty(target.value)) return
  const solve = currentSession.value.solves.find(item => item.id === solveId)
  if (solve) solve.penalty = target.value
}
function deleteSolve(solveId: string) {
  const index = currentSession.value.solves.findIndex(item => item.id === solveId)
  if (index >= 0) currentSession.value.solves.splice(index, 1)
  clearArmed.value = false
}
function createSession() {
  const session = makeSession(`Session ${store.value.sessions.length + 1}`)
  store.value.sessions.push(session)
  store.value.activeSessionId = session.id
  scramble.value = makeScramble()
  lastDisplay.value = '0.00'
}
function clearSession() {
  if (!clearArmed.value) { clearArmed.value = true; return }
  currentSession.value.solves.splice(0)
  clearArmed.value = false
  lastDisplay.value = '0.00'
}
async function copyScramble() {
  try {
    await navigator.clipboard.writeText(scramble.value)
    copyStatus.value = 'Copied'
  } catch { copyStatus.value = 'Clipboard unavailable' }
  if (copyStatusTimeout) clearTimeout(copyStatusTimeout)
  copyStatusTimeout = setTimeout(() => { copyStatus.value = '' }, 1800)
}
function exportCsv() {
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`
  const rows = [['solve', 'time', 'penalty', 'scramble', 'date'], ...solves.value.map((solve, index) => [String(index + 1), formatMs(solve.timeMs), solve.penalty === 'none' ? '' : solve.penalty, solve.scramble, solve.createdAt])]
  const csv = rows.map(row => row.map(quote).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${currentSession.value.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-solves.csv`
  link.click()
  URL.revokeObjectURL(url)
}

watch(store, () => {
  if (!hydrated.value) return
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store.value)) }
  catch { /* Keep the active timer usable if browser storage is full. */ }
}, { deep: true })
watch(() => store.value.activeSessionId, () => { clearArmed.value = false; lastDisplay.value = '0.00' })

onMounted(() => {
  try {
    const saved = restoreStore(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'))
    if (saved) store.value = saved
  } catch { /* A fresh timer starts if a saved session is unreadable. */ }
  if (!currentSession.value.createdAt) currentSession.value.createdAt = new Date().toISOString()
  scramble.value = makeScramble()
  hydrated.value = true
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('keyup', handleKeyUp)
  window.addEventListener('blur', handleWindowBlur)
})
onBeforeUnmount(() => {
  if (mode.value === 'running' || mode.value === 'holding-stop') stopSolve()
  clearTick()
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('keyup', handleKeyUp)
  window.removeEventListener('blur', handleWindowBlur)
  if (copyStatusTimeout) clearTimeout(copyStatusTimeout)
  if (hydrated.value) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store.value)) }
    catch { /* The timer remains usable if browser storage is full. */ }
  }
})
</script>

<template>
  <div class="speed-timer-page">
    <header class="timer-page-heading">
      <div><span class="timer-eyebrow">TRAIN / MEASURE / REPEAT</span><h1>Speed timer</h1><p>Every solve, split and personal best in one place. Your sessions stay on this device.</p></div>
      <div class="timer-session-controls"><label><span>ACTIVE SESSION</span><select v-model="store.activeSessionId" :disabled="mode !== 'ready'"><option v-for="item in store.sessions" :key="item.id" :value="item.id">{{ item.name }} · {{ item.solves.length }}</option></select></label><button class="timer-button timer-button--light" type="button" :disabled="mode !== 'ready'" @click="createSession">＋ New session</button></div>
    </header>

    <section class="timer-console-grid">
      <div class="timer-console-card">
        <div class="timer-console-top"><span class="timer-live"><i /> 3×3 SPEEDSOLVE</span><span class="timer-keycap">SPACE</span></div>
        <button class="timer-pad" :class="`timer-pad--${mode}`" type="button" :disabled="!hydrated" :aria-label="`${modeLabel}. Timer reads ${timerDisplay}. Click or use space bar.`" @click="toggleFromClick">
          <span class="timer-pad-label">{{ modeLabel }}</span>
          <strong aria-live="off">{{ timerDisplay }}</strong>
          <span class="timer-pad-prompt">{{ mode === 'running' || mode === 'holding-stop' ? 'Stop your solve' : mode === 'inspection' || mode === 'inspection-hold' ? inspectionPenalty === 'DNF' ? 'DNF if you start now' : inspectionPenalty === '+2' ? '+2 if you start now' : 'Inspection time' : mode === 'holding' ? 'Release to go' : 'Click here or hold space' }}</span>
        </button>
        <div class="timer-console-bottom"><label class="inspection-option"><input v-model="store.inspectionEnabled" type="checkbox" :disabled="mode !== 'ready'" /><span>15-second inspection</span></label><span v-if="mode === 'inspection' || mode === 'inspection-hold'" class="inspection-penalty" :class="`inspection-penalty--${inspectionPenalty === 'none' ? 'ok' : 'warn'}`">{{ inspectionPenalty === 'none' ? 'No penalty' : inspectionPenalty }}</span><span v-else class="timer-hint">Hold space, release to start · space to stop</span></div>
        <div v-if="lastSolve" class="timer-last-result"><span>LAST SOLVE</span><strong>{{ formatSolve(lastSolve) }}</strong><b v-if="lastIsPersonalBest">NEW SESSION PB</b><small v-else>{{ new Date(lastSolve.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}</small></div>
      </div>

      <aside class="timer-side-card">
        <div class="scramble-head"><div><span class="timer-eyebrow">YOUR NEXT ATTEMPT</span><h2>Scramble</h2></div><button class="scramble-refresh" type="button" :disabled="mode !== 'ready'" aria-label="Generate a new scramble" @click="scramble = makeScramble()">↻</button></div>
        <p class="scramble-sequence" aria-label="Current 3 by 3 scramble">{{ hydrated ? scramble : 'Preparing your scramble…' }}</p>
        <button class="timer-button timer-button--copy" type="button" :disabled="!hydrated" @click="copyScramble">{{ copyStatus || 'Copy scramble' }}</button>
        <p class="scramble-footnote">A fresh 20-move scramble is saved with each solve.</p>
        <div class="session-quick-stats"><div><span>SESSION SOLVES</span><strong>{{ solves.length }}</strong></div><div><span>ALL SESSIONS</span><strong>{{ allSolvesCount }}</strong></div><div><span>CURRENT STREAK</span><strong>{{ currentStreak }}</strong></div></div>
      </aside>
    </section>

    <section class="timer-headline-stats" aria-label="Session overview">
      <article v-for="item in headlineStats" :key="item.label" class="timer-headline-card" :class="`timer-headline-card--${item.accent}`"><span>{{ item.label }}</span><strong>{{ item.value }}</strong><small>{{ item.note }}</small></article>
    </section>

    <section class="timer-analysis-grid">
      <article class="timer-panel timer-trend-panel">
        <div class="timer-panel-heading"><div><span class="timer-eyebrow">LAST 30 SOLVES</span><h2>Time trend</h2></div><span v-if="chart.low !== null && chart.high !== null" class="chart-range">{{ formatMs(chart.low) }} – {{ formatMs(chart.high) }}</span></div>
        <div v-if="chart.dots.length" class="timer-chart-wrap">
          <svg class="timer-chart" viewBox="0 0 780 212" role="img" aria-label="Solve times chart, lower points are faster">
            <line v-for="y in [38, 82, 126, 170]" :key="y" x1="20" :y1="y" x2="770" :y2="y" />
            <polyline :points="chart.points" />
            <circle v-for="(dot, index) in chart.dots" :key="`${dot.x}-${index}`" :cx="dot.x" :cy="dot.y" r="4"><title>{{ dot.label }}</title></circle>
          </svg>
          <div class="chart-axis-labels"><span>Older</span><span>Latest solves →</span></div>
        </div>
        <div v-else class="timer-chart-empty"><span>—</span><p>Your time trend appears after your first non-DNF solve.</p></div>
        <p class="timer-panel-note">Each dot is one solve. A lower point means a faster time; +2 penalties are included.</p>
      </article>

      <article class="timer-panel timer-distribution-panel">
        <div class="timer-panel-heading"><div><span class="timer-eyebrow">PACE BREAKDOWN</span><h2>Time distribution</h2></div><span class="distribution-total">{{ solves.length }} total</span></div>
        <div class="distribution-bars"><div v-for="item in distribution" :key="item.label" class="distribution-row"><span>{{ item.label }}</span><div class="distribution-track"><i :style="{ width: `${item.count / maxDistribution * 100}%` }" /></div><b>{{ item.count }}</b></div></div>
        <p class="timer-panel-note">Counts use adjusted times after +2 penalties.</p>
      </article>
    </section>

    <section class="timer-detail-section">
      <div class="timer-section-heading"><div><span class="timer-eyebrow">THE FULL PICTURE</span><h2>Session statistics</h2><p>Rolling averages trim one fastest and one slowest solve.</p></div><span v-if="currentSession.createdAt" class="session-date">Started {{ new Date(currentSession.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) }}</span></div>
      <div class="timer-detail-grid"><article v-for="item in detailStats" :key="item.label" class="timer-detail-card"><span>{{ item.label }}</span><strong>{{ item.value }}</strong><small>{{ item.note }}</small></article></div>
    </section>

    <section class="timer-record-strip" aria-label="Session records">
      <div class="record-strip-heading"><span class="timer-eyebrow">SESSION RECORDS</span><strong>Records to chase</strong></div>
      <div v-for="item in recordStats" :key="item.label" class="record-item"><span>{{ item.label }}</span><strong>{{ item.value }}</strong></div>
    </section>

    <section class="timer-history-panel">
      <div class="timer-section-heading timer-history-heading"><div><span class="timer-eyebrow">EVERY ATTEMPT, KEPT</span><h2>Solve history <small>{{ solves.length }}</small></h2><p>Change a penalty or remove a solve. Scrambles are stored for review.</p></div><div class="history-actions"><button class="timer-button timer-button--light" type="button" :disabled="!solves.length" @click="exportCsv">↓ Export CSV</button><button class="timer-button timer-button--danger" type="button" :disabled="!solves.length" @click="clearSession">{{ clearArmed ? 'Confirm clear' : 'Clear session' }}</button></div></div>
      <div v-if="recentSolves.length" class="solve-history-list">
        <article v-for="(solve, index) in recentSolves" :key="solve.id" class="solve-history-row">
          <span class="solve-number">{{ solves.length - index }}</span><strong class="solve-time" :class="{ 'solve-time--dnf': solve.penalty === 'DNF' }">{{ formatSolve(solve) }}</strong><span class="solve-scramble">{{ solve.scramble }}</span><time class="solve-date">{{ new Date(solve.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }}</time>
          <label class="penalty-control"><span class="visually-hidden">Penalty for solve {{ solves.length - index }}</span><select :value="solve.penalty" @change="onPenaltyChange(solve.id, $event)"><option value="none">No penalty</option><option value="+2">+2 seconds</option><option value="DNF">DNF</option></select></label><button class="solve-delete" type="button" :aria-label="`Delete solve ${solves.length - index}`" @click="deleteSolve(solve.id)">×</button>
        </article>
      </div>
      <div v-else class="timer-history-empty"><strong>No solves in this session yet.</strong><span>Start the timer and your solve list, averages and charts will build here.</span></div>
      <p v-if="solves.length > 30" class="history-limit-note">Showing the latest 30 solves. All {{ solves.length }} solves are included in your statistics and export.</p>
    </section>
    <p class="timer-local-note">Your times and session data are saved locally in this browser. They do not sync to an account.</p>
  </div>
</template>

<style scoped>
.speed-timer-page{--timer-ink:#252c3d;--timer-muted:#8d96a6;--timer-line:#e8eaf0;--timer-purple:#7464d6;color:var(--timer-ink)}
.timer-page-heading,.timer-session-controls,.timer-console-top,.timer-console-bottom,.scramble-head,.timer-panel-heading,.timer-section-heading,.history-actions{display:flex;align-items:center;justify-content:space-between;gap:16px}
.timer-page-heading{margin:0 0 23px}.timer-page-heading h1{font-family:Outfit, sans-serif;font-size:38px;letter-spacing:-.055em;margin:5px 0}.timer-page-heading p,.timer-section-heading p{color:var(--timer-muted);font-size:12px;margin:4px 0 0}.timer-eyebrow{color:#9083db;font-size:9px;font-weight:800;letter-spacing:.15em}.timer-session-controls{align-items:flex-end}.timer-session-controls label{display:grid;gap:6px}.timer-session-controls label>span{color:#9aa1ae;font-size:9px;font-weight:800;letter-spacing:.12em}.timer-session-controls select,.penalty-control select{height:38px;border:1px solid var(--timer-line);border-radius:9px;background:#fff;color:#465064;padding:0 12px;font:600 11px 'DM Sans',sans-serif}.timer-button{height:38px;padding:0 13px;border:1px solid transparent;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;gap:7px;font:700 11px 'DM Sans',sans-serif;white-space:nowrap;cursor:pointer;transition:background .16s,border-color .16s,transform .16s}.timer-button:disabled,.scramble-refresh:disabled{opacity:.45;cursor:not-allowed}.timer-button--light{background:#fff;border-color:var(--timer-line);color:#50596b}.timer-button--light:hover:not(:disabled){background:#f6f5ff;border-color:#d6d0f6}.timer-button--copy{background:#f0edff;color:#6d5dcc;width:100%}.timer-button--copy:hover:not(:disabled){background:#e6e1ff}.timer-button--danger{background:#fff1ef;color:#ce7166;border-color:#f7ded9}.timer-button--danger:hover:not(:disabled){background:#ffe6e2}
.timer-console-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(260px,.8fr);gap:17px}.timer-console-card,.timer-side-card,.timer-panel,.timer-history-panel{background:#fff;border:1px solid var(--timer-line);border-radius:16px;box-shadow:0 6px 20px #20283a05}.timer-console-card{padding:20px 22px 15px;background:radial-gradient(ellipse at 50% 35%,#292e49,#191f31 76%);border-color:#262c40;color:#fff;overflow:hidden}.timer-console-top{margin-bottom:15px}.timer-live{display:flex;align-items:center;gap:8px;color:#c5c7e6;font-size:9px;font-weight:800;letter-spacing:.12em}.timer-live i{height:7px;width:7px;background:#58ceaa;border-radius:50%;box-shadow:0 0 0 4px #58ceaa20}.timer-keycap{border:1px solid #ffffff27;color:#aeb5ca;background:#ffffff08;border-radius:6px;padding:5px 8px;font-size:8px;font-weight:800;letter-spacing:.12em}.timer-pad{width:100%;height:210px;border:1px solid #ffffff13;border-radius:13px;background:#ffffff06;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;transition:background .15s,border .15s,transform .15s}.timer-pad:hover:not(:disabled){background:#ffffff0d;border-color:#aaa0ee65}.timer-pad:active:not(:disabled){transform:scale(.996)}.timer-pad:focus-visible{outline:3px solid #aa9cff;outline-offset:3px}.timer-pad--holding,.timer-pad--inspection-hold{background:#f0c46d!important;color:#272d3c!important;border-color:#f0c46d!important}.timer-pad--running,.timer-pad--holding-stop{background:#dcf6eb!important;color:#1b5c4b!important;border-color:#a9e4cc!important}.timer-pad--inspection{background:#fff7df!important;color:#685019!important;border-color:#f1d17e!important}.timer-pad-label{color:inherit;opacity:.72;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}.timer-pad strong{font-family:Outfit,sans-serif;font-size:clamp(58px,8vw,88px);font-weight:600;letter-spacing:-.065em;line-height:1;margin:11px 0 8px;font-variant-numeric:tabular-nums}.timer-pad-prompt{color:inherit;opacity:.58;font-size:10px}.timer-console-bottom{margin-top:14px;min-height:21px}.inspection-option{display:flex;align-items:center;gap:8px;color:#bfc4d4;font-size:10px}.inspection-option input{accent-color:#9c8df1}.inspection-option input:disabled{opacity:.55}.timer-hint{color:#8e97ad;font-size:9px}.inspection-penalty{font-size:10px;font-weight:800}.inspection-penalty--ok{color:#60d0aa}.inspection-penalty--warn{color:#ffbd80}.timer-last-result{display:flex;align-items:center;gap:10px;border-top:1px solid #ffffff12;margin-top:13px;padding-top:11px}.timer-last-result>span{font-size:8px;letter-spacing:.12em;color:#9aa2b8;font-weight:800}.timer-last-result strong{font-size:13px;font-variant-numeric:tabular-nums}.timer-last-result b{color:#ffd27d;background:#ffd27d19;border-radius:5px;padding:4px 6px;font-size:8px;letter-spacing:.08em}.timer-last-result small{margin-left:auto;color:#8e97ad;font-size:9px}
.timer-side-card{padding:20px 20px 15px}.scramble-head{align-items:flex-start}.scramble-head h2,.timer-panel-heading h2,.timer-section-heading h2{font-family:Outfit,sans-serif;font-size:21px;letter-spacing:-.04em;margin:4px 0 0}.scramble-refresh{height:34px;width:34px;border:1px solid var(--timer-line);border-radius:9px;background:#fff;color:#7768d5;font-size:22px;line-height:1;cursor:pointer}.scramble-refresh:hover:not(:disabled){background:#f4f1ff}.scramble-sequence{min-height:90px;margin:17px 0 13px;padding:13px 14px;border-radius:10px;background:#f6f7fa;color:#485166;font:600 13px/1.9 'DM Sans',sans-serif;letter-spacing:.025em;word-spacing:4px}.scramble-footnote{color:#9aa1af;font-size:9px;line-height:1.5;margin:8px 0 13px}.session-quick-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;border-top:1px solid #eff0f4;padding-top:13px}.session-quick-stats div{display:grid;gap:4px}.session-quick-stats span{color:#9ba2af;font-size:7px;font-weight:800;letter-spacing:.08em}.session-quick-stats strong{font-family:Outfit,sans-serif;font-size:19px;font-variant-numeric:tabular-nums}
.timer-headline-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0}.timer-headline-card{min-height:104px;padding:16px;border:1px solid var(--timer-line);border-radius:13px;background:#fff;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;box-shadow:0 5px 15px #1b233005}.timer-headline-card>span{color:#8e96a4;font-size:9px;font-weight:700}.timer-headline-card strong{font-family:Outfit,sans-serif;font-size:27px;line-height:1.15;letter-spacing:-.045em;margin:5px 0 3px;font-variant-numeric:tabular-nums}.timer-headline-card small{font-size:8px;color:#a2a9b5}.timer-headline-card--violet{border-top:3px solid #8979e1}.timer-headline-card--mint{border-top:3px solid #65c5a5}.timer-headline-card--amber{border-top:3px solid #e8b967}.timer-headline-card--coral{border-top:3px solid #ed9384}
.timer-analysis-grid{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(280px,.8fr);gap:15px}.timer-panel{padding:19px 20px 14px;min-height:275px}.timer-panel-heading{align-items:flex-start}.chart-range,.distribution-total{color:#969eac;font-size:9px;font-weight:700}.timer-chart-wrap{margin-top:16px}.timer-chart{display:block;width:100%;height:auto;overflow:visible}.timer-chart line{stroke:#eef0f4;stroke-width:1}.timer-chart polyline{fill:none;stroke:#8575e0;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}.timer-chart circle{fill:#fff;stroke:#8878e3;stroke-width:2.5}.chart-axis-labels{display:flex;justify-content:space-between;color:#abb1bc;font-size:8px;margin:0 7px}.timer-chart-empty{height:143px;display:grid;place-content:center;text-align:center;color:#b3b7c0}.timer-chart-empty span{font-size:29px}.timer-chart-empty p{font-size:10px;margin:5px}.timer-panel-note{color:#a0a7b2;font-size:8px;margin:13px 0 0}.distribution-bars{display:grid;gap:11px;margin:22px 0}.distribution-row{display:grid;grid-template-columns:62px 1fr 20px;align-items:center;gap:8px}.distribution-row>span{color:#838c9d;font-size:8px}.distribution-row>b{text-align:right;color:#626c7e;font-size:9px}.distribution-track{height:7px;background:#f0f1f5;border-radius:8px;overflow:hidden}.distribution-track i{display:block;height:100%;min-width:0;border-radius:8px;background:linear-gradient(90deg,#9a8de9,#c0b6ff);transition:width .25s}
.timer-detail-section{margin:25px 0 17px}.timer-section-heading{align-items:flex-end;margin-bottom:14px}.timer-section-heading h2{font-size:24px}.session-date{color:#9ea5b1;font-size:9px}.timer-detail-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.timer-detail-card{min-height:89px;border:1px solid var(--timer-line);border-radius:11px;background:#fff;padding:13px 14px;display:flex;flex-direction:column;justify-content:center}.timer-detail-card>span{color:#8992a2;font-size:9px;font-weight:700}.timer-detail-card strong{font-family:Outfit,sans-serif;color:#343c4d;font-size:22px;line-height:1.1;margin:5px 0 3px;font-variant-numeric:tabular-nums}.timer-detail-card small{color:#a1a8b4;font-size:8px}.timer-record-strip{display:grid;grid-template-columns:1.15fr repeat(4,1fr);align-items:center;gap:10px;padding:14px 17px;margin:0 0 24px;border:1px solid #e9e5fa;border-radius:13px;background:linear-gradient(105deg,#f7f5ff,#fff)}.record-strip-heading{display:grid;gap:4px}.record-strip-heading>strong{font:700 12px 'DM Sans',sans-serif}.record-item{display:grid;gap:4px;border-left:1px solid #e6e3f2;padding-left:13px}.record-item span{color:#9199a8;font-size:8px}.record-item strong{font:700 14px Outfit,sans-serif;font-variant-numeric:tabular-nums}
.timer-history-panel{padding:20px}.timer-history-heading{align-items:flex-end;margin-bottom:14px}.timer-section-heading h2 small{font:600 11px 'DM Sans',sans-serif;color:#9ca3b1;background:#f0eff7;border-radius:6px;padding:4px 7px;vertical-align:middle;margin-left:3px}.history-actions{gap:8px}.solve-history-list{border-top:1px solid #eff0f4}.solve-history-row{min-height:58px;display:grid;grid-template-columns:33px 76px minmax(120px,1fr) 122px 112px 30px;gap:10px;align-items:center;border-bottom:1px solid #f0f1f4}.solve-number{color:#aab0bb;font-size:9px;text-align:center}.solve-time{font:700 14px Outfit,sans-serif;font-variant-numeric:tabular-nums}.solve-time--dnf{color:#d17c70}.solve-scramble{color:#7f8999;font:500 9px/1.5 'DM Sans',sans-serif;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.solve-date{color:#a1a8b4;font-size:8px}.penalty-control select{height:29px;width:100%;padding:0 7px;font-size:9px}.solve-delete{height:28px;width:28px;border:0;border-radius:7px;background:transparent;color:#b0b6c1;font-size:19px;cursor:pointer}.solve-delete:hover{background:#fff0ee;color:#d37d71}.timer-history-empty{display:grid;gap:5px;justify-items:center;padding:44px 16px;text-align:center}.timer-history-empty strong{font:700 13px Outfit,sans-serif}.timer-history-empty span{color:#9ba2ae;font-size:10px}.history-limit-note,.timer-local-note{color:#a2a9b3;font-size:9px;text-align:center;margin:10px 0}.timer-local-note{margin:14px 0 0}.visually-hidden{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:1050px){.timer-console-grid{grid-template-columns:minmax(0,1.2fr) minmax(240px,.8fr)}.timer-detail-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.timer-record-strip{grid-template-columns:repeat(4,1fr)}.record-strip-heading{grid-column:1/-1}.record-item:first-of-type{border-left:0;padding-left:0}}
@media(max-width:760px){.timer-page-heading{align-items:flex-start;flex-direction:column}.timer-session-controls{width:100%;justify-content:flex-start}.timer-console-grid,.timer-analysis-grid{grid-template-columns:1fr}.timer-side-card{order:2}.timer-headline-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.timer-detail-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.timer-section-heading{align-items:flex-start;flex-direction:column}.timer-history-heading{align-items:flex-start}.solve-history-row{grid-template-columns:25px 62px minmax(70px,1fr) 88px 90px 25px;gap:5px}.solve-scramble{font-size:8px}.solve-date{font-size:7px}.penalty-control select{font-size:8px;padding:0 4px}.timer-record-strip{grid-template-columns:repeat(2,1fr)}.record-strip-heading{grid-column:1/-1}.record-item{min-height:35px}}
@media(max-width:520px){.timer-page-heading h1{font-size:32px}.timer-session-controls{align-items:flex-end;gap:8px}.timer-session-controls select{max-width:165px}.timer-console-card,.timer-side-card,.timer-panel,.timer-history-panel{padding-left:14px;padding-right:14px}.timer-pad{height:190px}.timer-headline-card{min-height:91px;padding:12px}.timer-headline-card strong{font-size:23px}.timer-headline-card small{font-size:7px}.timer-detail-grid{gap:7px}.timer-detail-card{padding:10px;min-height:80px}.timer-detail-card strong{font-size:19px}.timer-detail-card small{font-size:7px}.timer-record-strip{gap:8px;padding:12px}.record-item{padding-left:9px}.record-item strong{font-size:12px}.history-actions{width:100%;flex-wrap:wrap}.history-actions .timer-button{flex:1;padding:0 8px;font-size:9px}.solve-history-row{grid-template-columns:21px 54px minmax(50px,1fr) 76px 24px;gap:4px;padding:7px 0}.solve-scramble{display:none}.solve-time{font-size:12px}.solve-date{font-size:7px}.solve-delete{width:23px}.penalty-control select{height:27px;font-size:7px}.timer-history-panel{padding:14px 10px}.timer-session-controls label>span{font-size:8px}}
</style>
