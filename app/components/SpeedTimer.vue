<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'

const emit = defineEmits<{ close: [] }>()

type Penalty = 'none' | '+2' | 'DNF'
type TimerMode = 'ready' | 'holding' | 'running' | 'holding-stop' | 'inspection' | 'inspection-hold'
type Solve = { id: string; timeMs: number; penalty: Penalty; scramble: string; createdAt: string }
type Session = { id: string; name: string; createdAt: string; solves: Solve[] }
type TimerPane = 'timer' | 'stats' | 'trainer' | 'solves' | 'sessions' | 'settings'
type TimerStore = { activeSessionId: string; sessions: Session[]; inspectionEnabled: boolean; theme: 'dark' | 'light'; pattern: 'dots' | 'grid' | 'plain'; timerFont: 'clean' | 'mono'; profileName: string; profileColor: string }

const STORAGE_KEY = 'cubeflow-speedtimer-v1'
const INSPECTION_MS = 15_000
const INSPECTION_DNF_MS = 17_000
const faces = ['R', 'L', 'U', 'D', 'F', 'B']
const turns = ['', "'", '2']

function makeId() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` }
function makeSession(name: string): Session { return { id: makeId(), name, createdAt: new Date().toISOString(), solves: [] } }
function freshStore(): TimerStore {
  const first = { id: 'session-local', name: 'Session 1', createdAt: '', solves: [] }
  return { activeSessionId: first.id, sessions: [first], inspectionEnabled: false, theme: 'dark', pattern: 'dots', timerFont: 'clean', profileName: 'Cubing profile', profileColor: '#7c6ce0' }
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
  const theme = source.theme === 'light' ? 'light' : 'dark'
  const pattern = source.pattern === 'grid' || source.pattern === 'plain' ? source.pattern : 'dots'
  const timerFont = source.timerFont === 'mono' ? 'mono' : 'clean'
  const profileColor = typeof source.profileColor === 'string' && /^#[\da-f]{6}$/i.test(source.profileColor) ? source.profileColor : '#7c6ce0'
  return {
    activeSessionId,
    sessions,
    inspectionEnabled: source.inspectionEnabled === true,
    theme,
    pattern,
    timerFont,
    profileName: typeof source.profileName === 'string' ? source.profileName.slice(0, 32) || 'Cubing profile' : 'Cubing profile',
    profileColor
  }
}

const store = ref<TimerStore>(freshStore())
const hydrated = ref(false)
const mode = ref<TimerMode>('ready')
const activePane = ref<TimerPane>('timer')
const trainingFocus = ref('Full solve')
const sessionNameDraft = ref('')
const renameSessionOpen = ref(false)
const deleteSessionArmed = ref<string | null>(null)
const scramble = ref('')
const scrambleLocked = ref(false)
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
const allRecentSolves = computed(() => [...solves.value].reverse())
const allSolvesCount = computed(() => store.value.sessions.reduce((sum, item) => sum + item.solves.length, 0))
const modeLabel = computed(() => ({ ready: 'Ready when you are', holding: 'Release to start', running: 'Solve in progress', 'holding-stop': 'Release to stop', inspection: 'Inspection', 'inspection-hold': 'Release to start' }[mode.value]))
const navItems: { id: TimerPane; label: string; icon: string }[] = [
  { id: 'timer', label: 'Timer', icon: '◷' }, { id: 'stats', label: 'Stats', icon: '◴' },
  { id: 'trainer', label: 'Trainer', icon: '⌁' }, { id: 'solves', label: 'Solves', icon: '≡' },
  { id: 'sessions', label: 'Sessions', icon: '▤' }, { id: 'settings', label: 'Settings', icon: '⚙' }
]
const profileInitials = computed(() => store.value.profileName.trim().split(/\s+/).slice(0, 2).map(item => item[0]?.toUpperCase() || '').join('') || 'CP')
const currentPaneTitle = computed(() => navItems.find(item => item.id === activePane.value)?.label || 'Timer')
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
const railStats = computed(() => [
  { label: 'PB', value: bestSingle.value === null ? '—' : formatMs(bestSingle.value), accent: 'good' },
  { label: 'Worst', value: worstSingle.value === null ? '—' : formatMs(worstSingle.value), accent: 'bad' },
  { label: 'Average', value: sessionMean.value === null ? '—' : formatMs(sessionMean.value), accent: '' },
  { label: 'ao5 PB', value: bestAo5.value === null ? '—' : formatMs(bestAo5.value), accent: 'good' },
  { label: 'ao5', value: ao5.value === null ? '—' : formatMs(ao5.value), accent: '' },
  { label: 'ao12 PB', value: bestAo12.value === null ? '—' : formatMs(bestAo12.value), accent: 'good' },
  { label: 'ao12', value: ao12.value === null ? '—' : formatMs(ao12.value), accent: '' }
])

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
  if (!scrambleLocked.value) scramble.value = makeScramble()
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
function setPenalty(solveId: string, penalty: Penalty) {
  const solve = currentSession.value.solves.find(item => item.id === solveId)
  if (solve) solve.penalty = solve.penalty === penalty ? 'none' : penalty
}
function refreshScramble() {
  if (!scrambleLocked.value) scramble.value = makeScramble()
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
function openRenameSession() {
  sessionNameDraft.value = currentSession.value.name
  renameSessionOpen.value = true
}
function saveSessionName() {
  const name = sessionNameDraft.value.trim().slice(0, 50)
  if (name) currentSession.value.name = name
  renameSessionOpen.value = false
}
function deleteSession(sessionId: string) {
  if (store.value.sessions.length <= 1) return
  if (deleteSessionArmed.value !== sessionId) { deleteSessionArmed.value = sessionId; return }
  const index = store.value.sessions.findIndex(item => item.id === sessionId)
  if (index < 0) return
  store.value.sessions.splice(index, 1)
  if (store.value.activeSessionId === sessionId) store.value.activeSessionId = store.value.sessions[Math.max(0, index - 1)]!.id
  deleteSessionArmed.value = null
}
function startTrainingSession() {
  const session = makeSession(`${trainingFocus.value} practice`)
  store.value.sessions.push(session)
  store.value.activeSessionId = session.id
  scramble.value = makeScramble()
  lastDisplay.value = '0.00'
  activePane.value = 'timer'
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
watch(() => store.value.activeSessionId, () => { clearArmed.value = false; lastDisplay.value = '0.00'; refreshScramble() })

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

provide('speedTimerContext', reactive({
  close: () => emit('close'), store, activePane, navItems, profileInitials, currentPaneTitle, mode, scramble, hydrated,
  scrambleLocked, copyStatus, refreshScramble, copyScramble, modeLabel, timerDisplay, toggleFromClick,
  inspectionPenalty, lastSolve, formatSolve, lastIsPersonalBest, headlineStats, detailStats, chart, formatMs,
  distribution, maxDistribution, recordStats, trainingFocus, sessionMean, startTrainingSession,
  allRecentSolves, solves, currentSession, onPenaltyChange, deleteSolve, clearSession, clearArmed,
  createSession, openRenameSession, renameSessionOpen, sessionNameDraft, saveSessionName, deleteSession,
  deleteSessionArmed, effectiveMs, setPenalty, recentSolves, currentStreak, allSolvesCount, railStats, exportCsv
}))
</script>

<template>
  <TimerWorkspace />
</template>
