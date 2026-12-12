<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Bookmark, Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Copy, Download, FileText, Grid2X2, Heart, LayoutDashboard, Menu, Pencil, Plus, RotateCcw, Search, Sparkles, Timer, Trash2, Trophy, UserRound, Video, X, Zap } from '@lucide/vue'
import { allLessons, beginnerLessons, cfopLessons, methodTracks } from '~/data/lessons'
import type { Lesson, MethodTrack, Track } from '~/data/lessons'
import { builtInCases, keyholeCases } from '~/utils/case-data'
import type { CubeCase } from '~/utils/case-data'
import { cubeModel, isValidAlgorithm, previewForAlgorithm } from '~/utils/cube'
import { downloadCasesPdf, downloadLessonsPdf } from '~/utils/pdf'
import { newDiagram, caseDiagram, validDiagram, validCaseExtras } from '~/utils/diagram'
import type { CasePersonalization } from '~/utils/diagram'
import { videoForLesson, parseVideo } from '~/utils/videos'
import { twoLookIds } from '~/data/two-look'
import { commonSequences } from '~/data/common-sequences'
import { guideBooks, type GuideId } from '~/data/guide-index'
import { referenceSources } from '~/utils/case-data'
import type { CmsResponse, CmsContent } from '../../shared/cms'
import type { TwoLookSet } from '~/data/two-look'
// @ts-ignore Shared annotation key for personal algorithms.
import { algorithmKey } from '~/lib/algorithm-markings.js'

type View = 'cubedesk' | 'dashboard' | 'twolook' | 'two2' | 'fundamentals' | 'learn' | 'videos' | 'algorithms' | 'guides' | 'published' | 'methods' | 'solver' | 'timer' | 'algs' | 'race' | 'account' | 'collection' | 'cms'
type MethodEdit = Pick<MethodTrack, 'name' | 'shortName' | 'level' | 'focus' | 'summary' | 'guideUrl'>
type CaseEdit = { name: string; group: string; description: string }
type FaceKey = 'U' | 'R' | 'F' | 'D' | 'L' | 'B'
type DiagramSet = 'OLL' | 'PLL' | 'F2L'
type FacePalette = Record<FaceKey, string>
type DiagramPalettes = Record<DiagramSet, FacePalette>
type StudioState = {
  version: number
  preferredTrack: Track
  completedLessons: string[]
  masteredCases: string[]
  favoriteCases: string[]
  preferredAlgorithms: Record<string, string>
  customCases: CubeCase[]
  notes: Record<string, string>
  lessonEdits: Record<string, Lesson>
  customLessons: Lesson[]
  methodEdits: Partial<Record<Track, MethodEdit>>
  caseEdits: Record<string, CaseEdit>
  diagramPalettes: DiagramPalettes
  casePersonalizations: Record<string, CasePersonalization>
}

const storageKey = 'cubeflow-studio-v1'
const defaultFacePalette: FacePalette = { U: '#f8d45a', R: '#f5a35e', F: '#52b88c', D: '#f3f3ed', L: '#ed6b60', B: '#6486db' }
const makeDefaultPalettes = (): DiagramPalettes => ({ OLL: { ...defaultFacePalette }, PLL: { ...defaultFacePalette }, F2L: { ...defaultFacePalette } })
const faceOptions: { key: FaceKey; name: string }[] = [{ key: 'U', name: 'Top' }, { key: 'R', name: 'Right' }, { key: 'F', name: 'Front' }, { key: 'L', name: 'Left' }, { key: 'B', name: 'Back' }, { key: 'D', name: 'Bottom' }]
const freshState = (): StudioState => ({ version: 1, preferredTrack: 'beginner', completedLessons: [], masteredCases: [], favoriteCases: [], preferredAlgorithms: {}, customCases: [], notes: {}, lessonEdits: {}, customLessons: [], methodEdits: {}, caseEdits: {}, diagramPalettes: makeDefaultPalettes(), casePersonalizations: {} })
const studio = reactive<StudioState>(freshState())
const hydrated = ref(false)
const cms = reactive<CmsResponse>({ configured: false, authenticated: false, revision: null, content: { version: 1, pdfs: {}, cases: {} } })
const cmsLoaded = ref(false)
const cmsSaving = ref(false)
const cmsStatus = ref('')
const cmsError = ref('')
const cmsEditingCaseId = ref<string | null>(null)
const view = ref<View>('dashboard')
const fundamentalsPuzzle = ref<'2x2' | '3x3'>('3x3')
const track = ref<Track>('beginner')
const selectedLessonId = ref('notation')
const lessonNav = ref<HTMLElement | null>(null)
const selectedCaseId = ref<string | null>(null)
const caseStudioRef = ref<{ dirty: boolean } | null>(null)
const mobileNavOpen = ref(false)
const query = ref('')
const libraryFilter = ref('All cases')
const twoLookSet = ref<TwoLookSet>('OLL')
const groupFilter = ref('All groups')
const caseFormOpen = ref(false)
const editingCaseId = ref<string | null>(null)
const editingBuiltIn = ref(false)
const caseForm = reactive({ name: '', set: 'OLL' as CubeCase['set'], group: '', algorithm: '', description: '' })
const formError = ref('')
const lessonEditorOpen = ref(false)
const lessonDraft = ref<Lesson | null>(null)
const lessonError = ref('')
const lessonDeleteArmed = ref(false)
const methodEditorOpen = ref(false)
const methodDraft = reactive<MethodEdit>({ name: '', shortName: '', level: '', focus: '', summary: '', guideUrl: '' })
const deleteArmed = ref(false)
const toast = ref('')
let toastTimer: ReturnType<typeof setTimeout> | null = null

const navItems = [
  { id: 'cubedesk' as View, label: 'CubeDesk', icon: Timer },
  { id: 'dashboard' as View, label: 'Overview', icon: LayoutDashboard },
  { id: 'learn' as View, label: 'Learn to solve', icon: BookOpen },
  { id: 'videos' as View, label: 'CubeHead videos', icon: Video },
  { id: 'twolook' as View, label: 'Two-look CFOP', icon: Sparkles },
  { id: 'two2' as View, label: '2×2 academy', icon: Grid2X2 },
  { id: 'fundamentals' as View, label: 'Notation & sequences', icon: CircleHelp },
  { id: 'algorithms' as View, label: 'Algorithm library', icon: Grid2X2 },
  { id: 'methods' as View, label: 'Method algorithms', icon: BookOpen },
  { id: 'guides' as View, label: 'Complete guides', icon: BookOpen },
  { id: 'published' as View, label: 'Published PDFs', icon: FileText },
  { id: 'cms' as View, label: 'Content manager', icon: Pencil },
  { id: 'timer' as View, label: 'Speed timer', icon: Timer },
  { id: 'algs' as View, label: 'Alg trainer', icon: Grid2X2 },
  { id: 'race' as View, label: 'Race CPU', icon: Trophy },
  { id: 'account' as View, label: 'Log in / Sign up', icon: UserRound },
  { id: 'solver' as View, label: 'Guided solver', icon: Zap },
  { id: 'collection' as View, label: 'My collection', icon: Bookmark }
]
const cfopColors = ['coral', 'amber', 'violet', 'mint']
const effectivePersonalizations = computed<Record<string, CasePersonalization>>(() => ({ ...cms.content.cases, ...studio.casePersonalizations }))
const effectiveAlgorithms = computed<Record<string, string>>(() => ({ ...Object.fromEntries(Object.entries(cms.content.cases).map(([id, edit]) => [id, edit.algorithm])), ...studio.preferredAlgorithms }))
const effectiveNotes = computed<Record<string, string>>(() => ({ ...Object.fromEntries(Object.entries(cms.content.cases).map(([id, edit]) => [id, edit.notes])), ...studio.notes }))
const pdfUrls = computed<Partial<Record<GuideId, string>>>(() => ({ f2l: cms.content.pdfs.f2l || referenceSources.f2l.url, oll: cms.content.pdfs.oll || referenceSources.oll.url, pll: cms.content.pdfs.pll || referenceSources.pll.url }))
function paletteFor(set: CubeCase['set']): FacePalette { return studio.diagramPalettes[set === 'F2L' || set === 'Custom' || set === 'ZBLL' ? 'F2L' : set] }
const allCases = computed<CubeCase[]>(() => [
  ...builtInCases.map(item => {
    const edit = studio.caseEdits[item.id]
    return edit ? { ...item, name: edit.name, group: edit.group, description: edit.description } : item
  }),
  ...studio.customCases
])
const studyCases = computed<CubeCase[]>(() => [...allCases.value, ...keyholeCases.map(item => ({ ...item, ...studio.caseEdits[item.id] }))])
const displayMethods = computed<MethodTrack[]>(() => methodTracks.map(method => ({
  ...method,
  ...studio.methodEdits[method.id],
  lessons: [
    ...method.lessons.map(lesson => ({ ...lesson, ...studio.lessonEdits[lesson.id], id: lesson.id, track: method.id })),
    ...studio.customLessons.filter(lesson => lesson.track === method.id)
  ]
})))
const allLessonList = computed(() => displayMethods.value.flatMap(method => method.lessons))
const cfopPreviewLessons = computed(() => displayMethods.value.find(method => method.id === 'cfop')!.lessons.filter(lesson => cfopLessons.some(original => original.id === lesson.id)).slice(0, 4))
const currentMethod = computed(() => displayMethods.value.find(item => item.id === track.value) || displayMethods.value[0]!)
const preferredMethod = computed(() => displayMethods.value.find(item => item.id === studio.preferredTrack) || displayMethods.value[0]!)
const lessonList = computed(() => currentMethod.value.lessons)
const currentLesson = computed<Lesson>(() => allLessonList.value.find(item => item.id === selectedLessonId.value) || beginnerLessons[0]!)
const isFinalLesson = computed(() => currentLesson.value.id === lessonList.value.at(-1)?.id)
const nextActionLabel = computed(() => !isFinalLesson.value ? 'Next lesson' : track.value === 'beginner' ? 'Try CFOP' : track.value === 'cfop' ? 'Explore cases' : 'Explore methods')
const selectedCase = computed(() => studyCases.value.find(item => item.id === selectedCaseId.value) || null)

const learnedCount = computed(() => studio.masteredCases.filter(id => builtInCases.some(item => item.id === id)).length)
const lessonCount = computed(() => studio.completedLessons.filter(id => allLessonList.value.some(lesson => lesson.id === id)).length)
const totalProgress = computed(() => Math.round(((lessonCount.value + learnedCount.value) / (allLessonList.value.length + builtInCases.length)) * 100))
const nextLesson = computed(() => preferredMethod.value.lessons.find(item => !studio.completedLessons.includes(item.id)) || (studio.preferredTrack === 'beginner' ? displayMethods.value.find(method => method.id === 'cfop')?.lessons.find(item => !studio.completedLessons.includes(item.id)) : null) || preferredMethod.value.lessons[0]!)
const isCustomLesson = computed(() => !!lessonDraft.value && !allLessons.some(item => item.id === lessonDraft.value!.id))
const collectionCases = computed(() => studyCases.value.filter(item => item.custom || studio.favoriteCases.includes(item.id) || !!studio.casePersonalizations[item.id]))
const twoLookCases = computed(() => twoLookIds[twoLookSet.value].map(id => allCases.value.find(item => item.id === id)!).filter(Boolean))
const twoLookGuide = computed(() => allLessonList.value.filter(lesson => lesson.id.startsWith('twolook-')))
function inTwoLook(item: CubeCase) {
  return libraryFilter.value === '2-look OLL' ? twoLookIds.OLL.includes(item.id) : libraryFilter.value === '2-look PLL' ? twoLookIds.PLL.includes(item.id) : true
}
const groups = computed(() => {
  const source = allCases.value.filter(item => inTwoLook(item) && (['OLL', 'PLL', 'F2L'].includes(libraryFilter.value) ? item.set === libraryFilter.value : true))
  return [...new Set(source.map(item => item.group))]
})
const filteredCases = computed(() => {
  if (libraryFilter.value === 'Common sequences') return []
  const needle = query.value.trim().toLowerCase()
  return allCases.value.filter(item => {
    if (!inTwoLook(item)) return false
    if (libraryFilter.value === 'OLL' && item.set !== 'OLL') return false
    if (libraryFilter.value === 'PLL' && item.set !== 'PLL') return false
    if (libraryFilter.value === 'F2L' && item.set !== 'F2L') return false
    if (libraryFilter.value === 'My cases' && !item.custom) return false
    if (libraryFilter.value === 'Favorites' && !studio.favoriteCases.includes(item.id)) return false
    if (groupFilter.value !== 'All groups' && item.group !== groupFilter.value) return false
    const algorithm = effectiveAlgorithms.value[item.id] || item.algorithm
    return !needle || [item.name, item.group, item.set, algorithm].some(value => value.toLowerCase().includes(needle))
  })
})
const libraryGroups = computed(() => {
  const source = guideBooks.find(book => book.id === libraryFilter.value.toLowerCase())
  return [...new Set(filteredCases.value.map(item => item.group))].map(name => ({
    name,
    summary: source?.sections.find(section => section.groups?.includes(name))?.summary || '',
    cases: filteredCases.value.filter(item => item.group === name)
  }))
})

function announce(message: string) {
  toast.value = message
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 3000)
}
function cmsMessage(error: unknown) {
  const item = error as { data?: { message?: string; statusMessage?: string }; statusMessage?: string; message?: string }
  return item.data?.statusMessage || item.data?.message || item.statusMessage || item.message || 'Cloud save failed. Please try again.'
}
async function loadCms() {
  try {
    const response = await $fetch<CmsResponse>('/api/cms', { cache: 'no-store' })
    Object.assign(cms, response)
    cmsLoaded.value = true
    cmsError.value = ''
  } catch (error) { cmsError.value = cmsMessage(error) }
}
async function loginCms(password: string) {
  cmsError.value = ''
  try {
    await $fetch('/api/cms/login', { method: 'POST', body: { password } })
    await loadCms()
    cmsStatus.value = 'Cubeflow signed in.'
  } catch (error) { cmsError.value = cmsMessage(error) }
}
async function logoutCms() {
  try { await $fetch('/api/cms/logout', { method: 'POST' }); cmsEditingCaseId.value = null; cms.authenticated = false; cms.content = { version: 1, pdfs: {}, cases: {} }; cms.revision = null; cmsStatus.value = 'Signed out.' }
  catch (error) { cmsError.value = cmsMessage(error) }
}
async function publishCms(change: (next: CmsContent) => void) {
  if (cmsSaving.value) throw new Error('A cloud save is already in progress.')
  cmsSaving.value = true
  cmsError.value = ''
  try {
    const next: CmsContent = JSON.parse(JSON.stringify(cms.content))
    change(next)
    const response = await $fetch<{ revision: string }>('/api/cms', { method: 'PUT', body: { content: next, revision: cms.revision } })
    cms.content = next
    cms.revision = response.revision
  } finally { cmsSaving.value = false }
}
async function saveCmsPdf(guide: GuideId, rawUrl: string) {
  try {
    const url = new URL(rawUrl.trim())
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use a public HTTPS PDF or Scribd link.')
    await publishCms(next => { next.pdfs[guide] = url.toString() })
    cmsStatus.value = `${guide.toUpperCase()} source published to cloud.`
  } catch (error) { cmsError.value = cmsMessage(error) }
}
function openCmsCase(id: string) {
  openCase(id)
  cmsEditingCaseId.value = id
}
function go(destination: View) {
  view.value = destination
  if (destination === 'published') window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#published-pdfs`)
  else if (destination === 'two2') window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#2x2`)
  else if (destination === 'fundamentals') window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#fundamentals`)
  else if (window.location.hash === '#published-pdfs' || window.location.hash === '#2x2' || window.location.hash === '#fundamentals') window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  mobileNavOpen.value = false
  selectedCaseId.value = null
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
function openLesson(id: string) {
  const lesson = allLessonList.value.find(item => item.id === id)
  if (!lesson) return
  track.value = lesson.track
  studio.preferredTrack = lesson.track
  selectedLessonId.value = id
  go('learn')
}
function setTrack(next: Track) {
  const method = displayMethods.value.find(item => item.id === next)
  if (!method) return
  track.value = next
  studio.preferredTrack = next
  selectedLessonId.value = (method.lessons.find(item => !studio.completedLessons.includes(item.id)) || method.lessons[0]!).id
}
function openMethod(next: Track) { setTrack(next); go('learn') }
function openMethodEditor() {
  const method = currentMethod.value
  Object.assign(methodDraft, { name: method.name, shortName: method.shortName, level: method.level, focus: method.focus, summary: method.summary, guideUrl: method.guideUrl })
  methodEditorOpen.value = true
}
function saveMethod() {
  if (!methodDraft.name.trim() || !methodDraft.shortName.trim() || !methodDraft.summary.trim()) return
  studio.methodEdits[track.value] = {
    name: methodDraft.name.trim(), shortName: methodDraft.shortName.trim(), level: methodDraft.level.trim(),
    focus: methodDraft.focus.trim(), summary: methodDraft.summary.trim(), guideUrl: methodDraft.guideUrl.trim()
  }
  methodEditorOpen.value = false

  announce('Method details saved on this device')
}
function resetMethod() {
  delete studio.methodEdits[track.value]
  methodEditorOpen.value = false
  announce('Method details restored')
}
function openLessonEditor() {
  lessonDraft.value = JSON.parse(JSON.stringify(currentLesson.value)) as Lesson
  const video = videoForLesson(currentLesson.value)
  lessonDraft.value.videoUrl = video.url
  lessonDraft.value.videoTitle = video.title
  lessonDeleteArmed.value = false
  lessonError.value = ''
  lessonEditorOpen.value = true
}
function restoreRecommendedVideo() {
  if (!lessonDraft.value) return
  const video = videoForLesson({ ...lessonDraft.value, videoUrl: undefined, videoTitle: undefined })
  lessonDraft.value.videoUrl = video.url
  lessonDraft.value.videoTitle = video.title
}
function createLesson() {
  lessonDraft.value = {
    id: `custom-lesson-${crypto.randomUUID()}`, track: track.value, number: String(lessonList.value.length).padStart(2, '0'),
    title: '', short: '', duration: '5 min', color: 'violet', intro: '', outcome: '',
    steps: [{ title: '', body: '' }], algorithms: [], tip: '', checkpoint: ''
  }
  lessonDeleteArmed.value = false
  lessonError.value = ''
  lessonEditorOpen.value = true
}
function saveLesson() {
  const draft = lessonDraft.value
  if (!draft) return
  if (!draft.title.trim() || !draft.intro.trim() || !draft.outcome.trim() || !draft.steps.length || draft.steps.some(step => !step.title.trim() || !step.body.trim())) {
    lessonError.value = 'Add a title, introduction, goal and at least one complete step.'; return
  }
  if (draft.algorithms.some(alg => !alg.label.trim() || !isValidAlgorithm(alg.moves))) {
    lessonError.value = 'Each move sequence needs a label and valid space-separated cube notation.'; return
  }
  if (draft.videoUrl && !parseVideo(draft.videoUrl)) { lessonError.value = 'Use an HTTPS YouTube video or playlist URL, or leave it blank.'; return }
  const clean: Lesson = {
    ...draft,
    number: draft.number.trim() || '00', title: draft.title.trim(), short: draft.short.trim(), duration: draft.duration.trim() || '5 min',
    intro: draft.intro.trim(), outcome: draft.outcome.trim(), tip: draft.tip.trim(), checkpoint: draft.checkpoint.trim(),
    steps: draft.steps.map(step => ({ title: step.title.trim(), body: step.body.trim() })),
    algorithms: draft.algorithms.map(alg => ({ label: alg.label.trim(), moves: alg.moves.trim(), note: alg.note.trim() }))
  }
  const customIndex = studio.customLessons.findIndex(item => item.id === clean.id)
  if (customIndex >= 0) studio.customLessons.splice(customIndex, 1, clean)
  else if (isCustomLesson.value) studio.customLessons.push(clean)
  else studio.lessonEdits[clean.id] = clean
  selectedLessonId.value = clean.id
  lessonEditorOpen.value = false
  announce('Lesson saved on this device')
}
function resetLesson() {
  if (!lessonDraft.value || isCustomLesson.value) return
  delete studio.lessonEdits[lessonDraft.value.id]
  lessonEditorOpen.value = false
  announce('Original lesson restored')
}
function deleteLesson() {
  if (!lessonDraft.value || !isCustomLesson.value) return
  if (!lessonDeleteArmed.value) { lessonDeleteArmed.value = true; return }
  const id = lessonDraft.value.id
  studio.customLessons = studio.customLessons.filter(item => item.id !== id)
  studio.completedLessons = studio.completedLessons.filter(item => item !== id)
  selectedLessonId.value = currentMethod.value.lessons[0]!.id
  lessonEditorOpen.value = false
  announce('Custom lesson deleted')
}
function toggleIn(list: string[], id: string) {
  const index = list.indexOf(id)
  if (index >= 0) list.splice(index, 1)
  else list.push(id)
}
function toggleLesson() {
  toggleIn(studio.completedLessons, currentLesson.value.id)
  announce(studio.completedLessons.includes(currentLesson.value.id) ? 'Lesson marked complete' : 'Lesson marked to revisit')
}
function toggleMastered(id: string) {
  toggleIn(studio.masteredCases, id)
  announce(studio.masteredCases.includes(id) ? 'Case marked learned' : 'Case marked to practice')
}
function toggleFavorite(id: string) {
  toggleIn(studio.favoriteCases, id)
  announce(studio.favoriteCases.includes(id) ? 'Saved to your collection' : 'Removed from your collection')
}
function openCase(id: string) {
  selectedCaseId.value = id
  const item = studyCases.value.find(entry => entry.id === id)
  cmsEditingCaseId.value = cms.authenticated && !item?.custom ? id : null
  deleteArmed.value = false
}
async function openGlobalCase(event: Event) {
  const id = (event as CustomEvent<string>).detail
  if (typeof id !== 'string' || !id) return
  if (!cmsLoaded.value) await loadCms()
  view.value = 'algorithms'
  mobileNavOpen.value = false
  openCase(id)
  await nextTick()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
const handleGlobalCaseOpen = (event: Event) => { void openGlobalCase(event) }
function closeCase() {
  if (caseStudioRef.value?.dirty && !window.confirm('Discard the unsaved case changes?')) return
  selectedCaseId.value = null
  cmsEditingCaseId.value = null
}
function openCaseForm(item?: CubeCase) {
  if (caseStudioRef.value?.dirty && !window.confirm('Discard the unsaved case changes and edit case details?')) return
  editingCaseId.value = item?.id || null
  editingBuiltIn.value = !!item && !item.custom
  caseForm.name = item?.name || ''
  caseForm.set = item?.set || 'OLL'
  caseForm.group = item?.group || ''
  caseForm.algorithm = item?.algorithm || ''
  caseForm.description = item?.description || ''
  formError.value = ''
  caseFormOpen.value = true
  selectedCaseId.value = null
}
function saveCase() {
  const name = caseForm.name.trim()
  const algorithm = caseForm.algorithm.trim()
  if (!name) { formError.value = 'Give your case a name.'; return }
  if (editingBuiltIn.value && editingCaseId.value) {
    studio.caseEdits[editingCaseId.value] = { name, group: caseForm.group.trim() || 'My cases', description: caseForm.description.trim() }
    const id = editingCaseId.value
    caseFormOpen.value = false
    openCase(id)
    announce('Case details saved on this device')
    return
  }
  if (!isValidAlgorithm(algorithm)) { formError.value = 'Enter moves separated by spaces, such as R U R\' U\'.'; return }
  const canonical = algorithm
  if (studio.customCases.some(item => item.name.toLowerCase() === name.toLowerCase() && item.id !== editingCaseId.value)) {
    formError.value = 'You already have a custom case with this name.'; return
  }
  const id = editingCaseId.value || `custom-${Date.now()}`
  const next: CubeCase = {
    id, set: caseForm.set, number: null, name,
    group: caseForm.group.trim() || (caseForm.set === 'Custom' ? 'My cases' : `My ${caseForm.set} cases`),
    algorithm: canonical, alternatives: [], preview: previewForAlgorithm(canonical),
    custom: true, description: caseForm.description.trim()
  }
  const index = studio.customCases.findIndex(item => item.id === id)
  const algorithmChanged = index >= 0 && studio.customCases[index]!.algorithm !== canonical
  if (algorithmChanged && studio.casePersonalizations[id]) {
    studio.casePersonalizations[id]!.algorithm = canonical
    studio.casePersonalizations[id]!.diagram = newDiagram(canonical)
  }
  if (index >= 0) studio.customCases.splice(index, 1, next)
  else studio.customCases.push(next)
  if (algorithmChanged) delete studio.preferredAlgorithms[id]
  caseFormOpen.value = false
  announce(index >= 0 ? 'Case updated' : 'Your case is ready')
  if (view.value === 'collection') openCase(id)
}
function resetCaseDetails() {
  if (!editingBuiltIn.value || !editingCaseId.value) return
  const id = editingCaseId.value
  delete studio.caseEdits[id]
  caseFormOpen.value = false
  openCase(id)
  announce('Original case details restored')
}
async function savePersonalization(value: CasePersonalization, finish: (ok: boolean, message: string) => void) {
  if (!selectedCase.value) { finish(false, 'No case is selected.'); return }
  const id = selectedCase.value.id
  if (cmsEditingCaseId.value === id) {
    try {
      await publishCms(next => { next.cases[id] = value })
      delete studio.casePersonalizations[id]
      delete studio.preferredAlgorithms[id]
      delete studio.notes[id]
      cmsStatus.value = 'Case published to cloud.'
      finish(true, 'Algorithm and diagram published to cloud for every visitor.')
      return
    } catch (error) { finish(false, cmsMessage(error)); return }
  }
  studio.casePersonalizations[id] = value
  studio.preferredAlgorithms[id] = value.algorithm
  studio.notes[id] = value.notes
  announce('Case changes saved on this device')
  finish(true, 'All case changes saved on this device.')
}
function aufFor(item: CubeCase) { return effectivePersonalizations.value[item.id]?.auf ?? (effectiveAlgorithms.value[item.id] && effectiveAlgorithms.value[item.id] !== item.algorithm ? '' : item.reference?.auf) }
function diagramFor(item: CubeCase) { return effectivePersonalizations.value[item.id]?.diagram || caseDiagram(item, effectiveAlgorithms.value[item.id]) }
function exportCases(items: CubeCase[]) { return downloadCasesPdf(items, effectiveAlgorithms.value, effectivePersonalizations.value, studio.diagramPalettes) }
function deleteCustomCase() {
  const item = selectedCase.value
  if (!item?.custom) return
  if (!deleteArmed.value) { deleteArmed.value = true; return }
  studio.customCases.splice(studio.customCases.findIndex(entry => entry.id === item.id), 1)
  studio.favoriteCases = studio.favoriteCases.filter(id => id !== item.id)
  studio.masteredCases = studio.masteredCases.filter(id => id !== item.id)
  delete studio.preferredAlgorithms[item.id]
  delete studio.notes[item.id]
  delete studio.casePersonalizations[item.id]
  selectedCaseId.value = null
  announce('Custom case deleted')
}
async function copyAlgorithm(text: string) {
  await navigator.clipboard.writeText(text)
  announce('Algorithm copied')
}
function nextInLesson() {
  const index = lessonList.value.findIndex(item => item.id === currentLesson.value.id)
  if (index < lessonList.value.length - 1) selectedLessonId.value = lessonList.value[index + 1]!.id
  else if (track.value === 'beginner') setTrack('cfop')
  else if (track.value === 'cfop') go('algorithms')
  else go('dashboard')
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && view.value === 'cubedesk') { event.preventDefault(); go('dashboard'); return }
  if (event.key === 'Escape') { closeCase(); caseFormOpen.value = false; lessonEditorOpen.value = false; methodEditorOpen.value = false; mobileNavOpen.value = false }
  if (event.key === 'Tab') {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    if (!dialog) return
    const targets = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]')].filter(el => el.getClientRects().length && !el.closest('details:not([open]) > :not(summary)'))
    const first = targets[0], last = targets.at(-1)
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
  }
}

let returnFocus: HTMLElement | null = null
watch([selectedCaseId, caseFormOpen, lessonEditorOpen, methodEditorOpen], async () => {
  if (!import.meta.client) return
  const open = !!(selectedCaseId.value || caseFormOpen.value || lessonEditorOpen.value || methodEditorOpen.value)
  if (open && !document.body.style.overflow) returnFocus = document.activeElement as HTMLElement
  document.body.style.overflow = open ? 'hidden' : ''
  await nextTick()
  if (open) document.querySelector<HTMLElement>('[role="dialog"] .modal-close')?.focus()
  else returnFocus?.focus()
})

watch(libraryFilter, () => { groupFilter.value = 'All groups' })
watch([view, selectedLessonId], async () => {
  if (view.value !== 'learn' || !import.meta.client) return
  await nextTick()
  const list = lessonNav.value
  const active = list?.querySelector<HTMLButtonElement>('button.active')
  if (!list || !active || window.innerWidth > 760) return
  const left = active.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft
  list.scrollTo({ left: Math.max(0, left - 8), behavior: 'smooth' })
}, { flush: 'post' })
watch(studio, () => {
  if (hydrated.value && import.meta.client) {
    try { localStorage.setItem(storageKey, JSON.stringify(studio)) }
    catch { announce('Browser storage is full. Your latest edit could not be saved.') }
  }
}, { deep: true })
onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
    if (saved?.version === 1) {
      studio.completedLessons = Array.isArray(saved.completedLessons) ? saved.completedLessons : []
      studio.preferredTrack = methodTracks.some(item => item.id === saved.preferredTrack) ? saved.preferredTrack : beginnerLessons.every(item => studio.completedLessons.includes(item.id)) ? 'cfop' : 'beginner'
      studio.masteredCases = Array.isArray(saved.masteredCases) ? saved.masteredCases : []
      studio.favoriteCases = Array.isArray(saved.favoriteCases) ? saved.favoriteCases : []

      studio.preferredAlgorithms = saved.preferredAlgorithms && typeof saved.preferredAlgorithms === 'object' ? saved.preferredAlgorithms : {}
      studio.customCases = Array.isArray(saved.customCases) ? saved.customCases : []
      studio.notes = saved.notes && typeof saved.notes === 'object' ? saved.notes : {}
      studio.lessonEdits = saved.lessonEdits && typeof saved.lessonEdits === 'object' ? saved.lessonEdits : {}
      studio.customLessons = Array.isArray(saved.customLessons) ? saved.customLessons.filter((item: Lesson) => methodTracks.some(method => method.id === item?.track)) : []
      studio.methodEdits = saved.methodEdits && typeof saved.methodEdits === 'object' ? saved.methodEdits : {}
      for (const [id, value] of Object.entries(saved.casePersonalizations || {})) {
        const edit = value as CasePersonalization
        if (validDiagram(edit?.diagram) && validCaseExtras(edit) && typeof edit.algorithm === 'string' && isValidAlgorithm(edit.algorithm) && typeof edit.notes === 'string' && typeof edit.tutorial === 'string' && typeof edit.videoUrl === 'string' && (!edit.videoUrl || parseVideo(edit.videoUrl))) studio.casePersonalizations[id] = edit
      }
      studio.caseEdits = saved.caseEdits && typeof saved.caseEdits === 'object' ? saved.caseEdits : {}
      for (const set of ['OLL', 'PLL', 'F2L'] as const) {
        const savedPalette = saved.diagramPalettes?.[set]
        if (!savedPalette || typeof savedPalette !== 'object') continue
        for (const face of faceOptions) {
          const color = savedPalette[face.key]
          if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) studio.diagramPalettes[set][face.key] = color
        }
      }
    }
  } catch { /* A malformed browser save starts fresh. */ }
  track.value = studio.preferredTrack
  selectedLessonId.value = nextLesson.value.id
  hydrated.value = true
  if (window.location.hash === '#published-pdfs') view.value = 'published'
  if (window.location.hash === '#2x2') view.value = 'two2'
  if (window.location.hash === '#fundamentals') view.value = 'fundamentals'
  window.addEventListener('cubeflow:open-case', handleGlobalCaseOpen)
  void loadCms()
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => { window.removeEventListener('cubeflow:open-case', handleGlobalCaseOpen); window.removeEventListener('keydown', onKeydown); if (toastTimer) clearTimeout(toastTimer) })
</script>

<template>
  <div v-if="view === 'cubedesk'" class="cubedesk-embed-shell">
    <iframe class="cubedesk-embed-frame" src="https://www.cubedesk.io/" title="CubeDesk speedcubing timer" allow="fullscreen; clipboard-read; clipboard-write; gamepad; bluetooth" allowfullscreen />
    <div class="cubedesk-embed-tools"><span>CubeDesk · Fullscreen</span><span><kbd>Esc</kbd> HOME</span><button type="button" @click="go('dashboard')">Back to CubeFlow</button><a href="https://www.cubedesk.io/" target="_blank" rel="noopener noreferrer">Open CubeDesk ↗</a></div>
  </div>
  <div v-else class="app-shell">
    <Transition name="boot-fade"><div v-if="!hydrated" class="boot-screen" role="status" aria-label="Loading CubeFlow"><img class="boot-screen-logo" src="/cubeflow-logo.svg" alt="CubeFlow logo" /><p>Getting your cube studio ready</p></div></Transition>
    <nav class="mobile-dock" aria-label="Persistent navigation"><button v-for="item in navItems.filter(item => item.id !== 'videos')" :key="item.id" :class="{active:view===item.id}" :aria-current="view===item.id?'page':undefined" @click="go(item.id)"><component :is="item.icon" :size="18" /><span>{{ item.label }}</span></button></nav>
    <div v-if="mobileNavOpen" class="mobile-backdrop" @click="mobileNavOpen = false" />
    <aside class="sidebar" :class="{ 'sidebar--open': mobileNavOpen }">
      <button type="button" class="brand" @click="go('dashboard')" aria-label="Cubeflow home">
        <BrandMark :size="30" />
        <span class="brand-copy"><strong>CUBEFLOW</strong><small>LEARN &middot; SOLVE &middot; REPEAT</small></span>
      </button>
      <div class="sidebar-label">WORKSPACE</div>
      <nav class="side-nav" aria-label="Main navigation">
        <button v-for="item in navItems" :key="item.id" type="button" :class="{ active: view === item.id }" :aria-current="view===item.id?'page':undefined" @click="go(item.id)">
          <component :is="item.icon" :size="19" :stroke-width="1.9" />
          <span>{{ item.label }}</span>
          <ChevronRight v-if="view === item.id" :size="15" class="nav-chevron" />
        </button>
      </nav>
      <div class="sidebar-spacer" />
      <div class="sidebar-progress">
        <div class="sidebar-progress-icon"><Sparkles :size="18" /></div>
        <strong>Your cubing journey</strong>
        <p>{{ lessonCount }} of {{ allLessonList.length }} lessons complete</p>
        <div class="sidebar-progress-track"><span :style="{ width: `${Math.round(lessonCount / allLessonList.length * 100)}%` }" /></div>
        <button type="button" @click="openLesson(nextLesson.id)">Keep learning <ArrowRight :size="15" /></button>
      </div>
      <div class="sidebar-footer"><span class="online-dot" /> Your progress saves locally</div>
    </aside>

    <div class="main-shell">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="mobile-menu icon-button" aria-label="Open menu" @click="mobileNavOpen = true"><Menu :size="23" /></button>
          <span class="topbar-section">CUBEFLOW STUDIO</span><ChevronRight :size="14" class="breadcrumb-chevron" />
          <strong>{{ navItems.find(item => item.id === view)?.label }}</strong>
        </div>
        <div class="topbar-right">
          <span class="topbar-save"><span /> {{ view === 'cms' ? 'Cloud content manager' : 'Saved on this device' }}</span>
          <button type="button" class="topbar-avatar" aria-label="Open my collection" @click="go('collection')">{{ totalProgress }}<small>%</small></button>
        </div>
      </header>

      <main class="main-content">
        <template v-if="view === 'dashboard'">
          <section class="hero-panel">
            <div class="hero-copy">
              <span class="hero-eyebrow"><span /> THE 3&times;3 LEARNING STUDIO</span>
              <h1>Every turn gets<br />you <em>closer.</em></h1>
              <p>From your first layer-by-layer solve to CFOP, Roux, ZZ and Petrus. Find the method that clicks, then make it yours.</p>
              <div class="hero-actions">
                <button type="button" class="hero-primary" @click="openLesson(nextLesson.id)">Start learning <ArrowRight :size="18" /></button>
                <button type="button" class="hero-secondary" @click="go('solver')">Try the solver <ArrowUpRight :size="17" /></button>
                <button type="button" class="hero-secondary" @click="go('timer')"><Timer :size="16" /> Speed timer</button>
                <button type="button" class="hero-secondary" @click="go('algs')"><Grid2X2 :size="16" /> Train algorithms</button>
                <button type="button" class="hero-secondary" @click="go('race')"><Trophy :size="16" /> Race CPU</button>
                <button type="button" class="hero-secondary" @click="go('account')"><UserRound :size="16" /> Log in / Sign up</button>
              </div>
            </div>
            <HeroCube />
            <div class="hero-index">05 METHODS&nbsp;&nbsp; YOUR NEXT MOVE STARTS HERE</div>
          </section>

          <button type="button" class="landing-timer-tab" @click="go('timer')"><span class="landing-timer-topline">CUBEFLOW SPEED TIMER <i /> READY WHEN YOU ARE</span><strong>TIMER</strong><span class="landing-timer-copy">Start a solve <i>·</i> chase your PB <i>·</i> race the CPU</span><span class="landing-timer-action"><Timer :size="20" /><ArrowRight :size="18" /></span><span class="landing-timer-grid" aria-hidden="true" /></button>

          <div class="dashboard-stats">
            <div class="stat-item"><span class="stat-icon stat-icon--coral"><BookOpen :size="19" /></span><div><strong>{{ lessonCount }}<small> / {{ allLessonList.length }}</small></strong><span>Lessons complete</span></div></div>
            <div class="stat-item"><span class="stat-icon stat-icon--violet"><Grid2X2 :size="19" /></span><div><strong>{{ learnedCount }}<small> / {{ builtInCases.length }}</small></strong><span>Cases learned</span></div></div>
            <div class="stat-item"><span class="stat-icon stat-icon--mint"><Bookmark :size="19" /></span><div><strong>{{ studio.customCases.length }}</strong><span>Custom cases</span></div></div>
            <div class="stat-item stat-item--last"><span class="stat-icon stat-icon--amber"><Zap :size="19" /></span><div><strong>3&times;3</strong><span>Your cube, your pace</span></div></div>
          </div>

          <section class="two-look-spotlight"><div class="spotlight-symbol" aria-hidden="true"><span v-for="cell in 9" :key="cell" /></div><div><span class="eyebrow">NEW / THE TWO-LOOK PATH</span><h2>Your last layer. Simplified.</h2><p>9 OLL algorithms. 6 PLL algorithms. CubeHead videos and a toolkit you can make your own.</p></div><button type="button" @click="go('twolook')">Start two-look CFOP <ArrowUpRight :size="19" /></button></section>

          <section class="method-explorer" aria-labelledby="method-explorer-title">
            <div class="section-heading"><div><span class="eyebrow">CHOOSE YOUR APPROACH</span><h2 id="method-explorer-title">One cube. Five ways in.</h2><p>Beginner / LBL is the layer-by-layer route. The other tracks build different solving habits.</p></div></div>
            <div class="method-grid">
              <button v-for="method in displayMethods" :key="method.id" type="button" class="method-card" :class="`method-card--${method.id}`" @click="openMethod(method.id)">
                <span class="method-card-top"><span class="method-monogram">{{ method.monogram }}</span><span>{{ method.level }}</span></span>
                <strong>{{ method.name }}</strong>
                <span class="method-card-summary">{{ method.summary }}</span>
                <span class="method-card-foot"><span>{{ method.lessons.length }} {{ method.id === 'beginner' ? 'steps' : 'stages' }} <span aria-hidden="true">·</span> {{ method.lessons.filter(lesson => studio.completedLessons.includes(lesson.id)).length }} done</span><ArrowUpRight :size="17" /></span>
              </button>
            </div>
          </section>

          <div class="section-heading path-heading"><div><span class="eyebrow">GO DEEPER / CFOP</span><h2>Inside the CFOP path</h2><p>Cross, F2L, OLL, then PLL.</p></div><button type="button" class="section-link" @click="openLesson('cross')">Explore CFOP <ArrowRight :size="17" /></button></div>
          <div class="path-grid">
            <button v-for="(lesson, index) in cfopPreviewLessons" :key="lesson.id" type="button" class="path-card" :class="`path-card--${cfopColors[index]}`" @click="openLesson(lesson.id)">
              <span class="path-top"><span class="path-num">{{ lesson.number }}</span><ArrowUpRight :size="19" /></span>
              <span class="path-art" :class="`path-art--${lesson.id}`"><span v-for="cell in 9" :key="cell" /></span>
              <span class="path-title">{{ lesson.title }}</span>
              <span class="path-description">{{ lesson.short }}</span>
              <span class="path-foot"><span>{{ index === 0 ? 'THE FOUNDATION' : index === 1 ? 'BUILD THE LAYERS' : index === 2 ? 'FACE THE TOP' : 'FINISH STRONG' }}</span><ChevronRight :size="16" /></span>
            </button>
          </div>

          <ProductRecommendations />

          <div class="dashboard-bottom">
            <section class="continue-card">
              <div class="continue-meta"><span class="eyebrow">PICK UP WHERE YOU LEFT OFF</span><span class="mini-badge">{{ preferredMethod.shortName.toUpperCase() }}</span></div>
              <div class="continue-body"><div class="continue-icon"><BookOpen :size="25" /></div><div><h3>{{ nextLesson.title }}</h3><p>{{ nextLesson.intro }}</p></div></div>
              <button type="button" @click="openLesson(nextLesson.id)">Continue lesson <ArrowRight :size="17" /></button>

            </section>
            <section class="practice-card">
              <div class="practice-top"><span class="eyebrow">QUICK PRACTICE</span><span>&#10022;</span></div>
              <h3>Got a scrambled cube?</h3>
              <p>Enter your sticker colors and follow a 3D solution in 20 moves or fewer.</p>
              <button type="button" @click="go('solver')">Open guided solver <ArrowUpRight :size="17" /></button>
            </section>
          </div>
        </template>

        <template v-else-if="view === 'twolook'">
          <TwoLookCourse v-model:set="twoLookSet" :cases="allCases" :lessons="allLessonList" :mastered="studio.masteredCases" :completed="studio.completedLessons" :preferred="effectiveAlgorithms" :edits="effectivePersonalizations" :palette="paletteFor(twoLookSet)" @open="openCase" @lesson="openLesson" @mastered="toggleMastered" @pdf="exportCases(twoLookCases)" @guide="downloadLessonsPdf(twoLookGuide, 'Two-look CFOP')" />
        </template>

        <template v-else-if="view === 'videos'"><CubeHeadVideoLibrary /></template>

        <template v-else-if="view === 'two2'"><TwoByTwoCourse @fundamentals="fundamentalsPuzzle='2x2'; go('fundamentals')" /></template>

        <template v-else-if="view === 'fundamentals'"><CubeFundamentals :initial-puzzle="fundamentalsPuzzle" @open-two-by-two="go('two2')" @open-three-by-three="go('algorithms')" /></template>

        <template v-else-if="view === 'learn'">
          <div class="page-heading"><div><span class="eyebrow">LEARN / 3&times;3 CUBE</span><h1>Learn to solve, your way.</h1><p>Follow every stage, edit the lessons, and add your own ideas as you practice.</p></div><div class="learn-heading-actions"><button type="button" class="secondary-button" @click="createLesson"><Plus :size="17" /> New lesson</button><button type="button" class="secondary-button" @click="downloadLessonsPdf(lessonList, currentMethod.shortName)"><Download :size="17" /> Download guide</button></div></div>
          <div class="track-tabs" role="tablist" aria-label="Learning track"><button v-for="method in displayMethods" :key="method.id" type="button" role="tab" :aria-selected="track === method.id" :class="{ active: track === method.id }" @click="setTrack(method.id)"><span class="tab-emoji">&#10022;</span><strong>{{ method.name }}</strong><span>{{ method.lessons.length }} lessons</span></button></div>
          <div class="method-intro" :class="`method-intro--${track}`"><div><span class="eyebrow">{{ currentMethod.level }} / {{ currentMethod.focus }}</span><p>{{ currentMethod.summary }}</p></div><div class="method-intro-actions"><button type="button" @click="openMethodEditor"><Pencil :size="14" /> Edit method</button><a v-if="currentMethod.guideUrl" :href="currentMethod.guideUrl" target="_blank" rel="noopener noreferrer">More on {{ currentMethod.shortName }} <ArrowUpRight :size="15" /></a></div></div>
          <button v-if="track === 'cfop'" type="button" class="course-learning-link" @click="go('twolook')"><span><Sparkles :size="18" /><strong>The two-look classroom</strong><span>9 OLL + 6 PLL algorithms, guided practice & CubeHead videos</span></span><ArrowRight :size="19" /></button>
          <div class="learn-layout">
            <aside ref="lessonNav" class="lesson-list" aria-label="Lessons"><div class="lesson-list-title"><span>YOUR ROADMAP</span><span>{{ lessonList.filter(item => studio.completedLessons.includes(item.id)).length }}/{{ lessonList.length }}</span></div><button v-for="lesson in lessonList" :key="lesson.id" type="button" :class="{ active: currentLesson.id === lesson.id }" @click="selectedLessonId = lesson.id"><span class="lesson-list-num" :class="{ complete: studio.completedLessons.includes(lesson.id) }"><Check v-if="studio.completedLessons.includes(lesson.id)" :size="14" /><template v-else>{{ lesson.number }}</template></span><span><strong>{{ lesson.title }}</strong><small>{{ lesson.short }}</small></span><ChevronRight :size="16" /></button></aside>
            <article class="lesson-article">
              <div class="lesson-banner" :class="`lesson-banner--${currentLesson.color}`"><span>{{ currentMethod.name.toUpperCase() }} / STEP {{ currentLesson.number }}</span><div><span>{{ currentLesson.duration }} read</span><span>&#10022;</span></div></div>
              <div class="lesson-content"><div class="lesson-editor-toolbar"><span>{{ studio.lessonEdits[currentLesson.id] || studio.customLessons.some(item => item.id === currentLesson.id) ? 'PERSONALIZED LESSON' : 'ORIGINAL LESSON' }}</span><button type="button" @click="openLessonEditor"><Pencil :size="15" /> Edit lesson</button></div><div class="lesson-title-row"><div><span class="eyebrow">STEP {{ currentLesson.number }}</span><h2>{{ currentLesson.title }}</h2><p>{{ currentLesson.intro }}</p></div><div class="lesson-title-glyph">{{ currentLesson.number }}</div></div>
                <div class="outcome-box"><span class="outcome-icon"><CheckCircle2 :size="19" /></span><div><strong>Your goal</strong><p>{{ currentLesson.outcome }}</p></div></div>
                <MethodStageVisual :lesson="currentLesson" />
                <h3 class="article-section-heading">Let's break it down</h3>
                <div class="instruction-list"><div v-for="(step, index) in currentLesson.steps" :key="index" class="instruction"><span>{{ String(index + 1).padStart(2, '0') }}</span><div><h4>{{ step.title }}</h4><p>{{ step.body }}</p></div></div></div>
                <template v-if="currentLesson.algorithms.length"><h3 class="article-section-heading">Moves to know</h3><div class="lesson-alg-list"><div v-for="alg in currentLesson.algorithms" :key="alg.label" class="lesson-alg lesson-alg--visual"><div class="lesson-alg-visual"><CaseDiagram :diagram="newDiagram(alg.moves)" set="Custom" /><small>Practice setup</small></div><div class="lesson-alg-copy"><strong>{{ alg.label }}</strong><p>{{ alg.note }}</p><div class="lesson-alg-moves"><code>{{ alg.moves }}</code><button type="button" :aria-label="`Copy ${alg.label}`" @click="copyAlgorithm(alg.moves)"><Copy :size="16" /></button></div></div></div></div></template>
                <button v-if="currentLesson.id.startsWith('twolook-') || ['oll','pll'].includes(currentLesson.id)" type="button" class="course-learning-link" @click="twoLookSet = currentLesson.id.includes('pll') ? 'PLL' : 'OLL'; go('twolook')"><span><Grid2X2 :size="18" /><strong>Open the two-look case toolkit</strong></span><ArrowRight :size="18" /></button>
                <TutorialVideo :key="currentLesson.id" v-bind="videoForLesson(currentLesson)" />
                <GuideLibrary :pdf-urls="pdfUrls" v-if="track === 'cfop' && ['f2l','oll','pll'].includes(currentLesson.id)" :key="currentLesson.id" :guide-only="currentLesson.id as GuideId" :cases="studyCases" :personalizations="effectivePersonalizations" :preferred="effectiveAlgorithms" :learned="studio.masteredCases" @open-case="openCase" @learn="toggleMastered" />
                <div class="tip-box"><Sparkles :size="18" /><div><strong>Coach's note</strong><p>{{ currentLesson.tip }}</p></div></div>
                <div class="checkpoint"><span class="eyebrow">BEFORE YOU MOVE ON</span><p>{{ currentLesson.checkpoint }}</p></div>
                <div class="lesson-actions"><button type="button" class="secondary-button" @click="toggleLesson"><Check v-if="studio.completedLessons.includes(currentLesson.id)" :size="17" /><span v-else class="check-outline" />{{ studio.completedLessons.includes(currentLesson.id) ? 'Completed' : 'Mark complete' }}</button><button type="button" class="primary-button" @click="nextInLesson">{{ nextActionLabel }} <ArrowRight :size="17" /></button></div>
              </div>
            </article>
          </div>
        </template>

        <template v-else-if="view === 'algorithms'">
          <section class="library-hero"><div class="library-hero-copy"><span class="hero-eyebrow"><span /> PERSONAL CASE STUDIO</span><h1>Turn the case.<br /><em>Find your view.</em></h1><p>Build your own way to recognize. Paint yellow OLL shapes, map PLL cycles, and study all 77 F2L cases from the guide. Every case is your canvas.</p><div class="library-hero-actions"><button type="button" class="hero-secondary" @click="go('guides')"><BookOpen :size="17" /> Complete guides</button><button type="button" class="hero-secondary" @click="openCaseForm()"><Plus :size="17" /> Create a case</button></div><div class="library-hero-tags"><span>77 F2L</span><span>57 OLL</span><span>21 PLL</span><span>GUIDE CASES / YOUR EDITS</span></div></div><HeroCube /><div class="library-hero-orbit" /></section>
          <div class="library-summary"><div><span class="library-summary-icon library-summary-icon--peach">◇</span><strong>77</strong><span>F2L cases</span></div><div><span class="library-summary-icon library-summary-icon--yellow">&#10022;</span><strong>57</strong><span>OLL cases</span></div><div><span class="library-summary-icon library-summary-icon--purple">~</span><strong>21</strong><span>PLL cases</span></div><div><span class="library-summary-icon library-summary-icon--green"><Check :size="18" /></span><strong>{{ learnedCount }}</strong><span>Learned</span></div><div><span class="library-summary-icon library-summary-icon--peach"><Plus :size="18" /></span><strong>{{ studio.customCases.length }}</strong><span>Made by you</span></div></div>
          <div class="library-toolbar"><div class="search-field"><Search :size="19" /><input v-model="query" type="search" placeholder="Search names, groups or moves..." aria-label="Search algorithms" /><span>SEARCH</span></div><div class="toolbar-controls"><div class="select-wrap"><select v-model="groupFilter" aria-label="Filter group"><option>All groups</option><option v-for="group in groups" :key="group">{{ group }}</option></select><ChevronDown :size="16" /></div><button type="button" class="secondary-button" @click="exportCases(filteredCases)"><Download :size="16" /> Export PDF</button></div></div>
          <div class="filter-row"><div class="filter-tabs"><button v-for="filter in ['All cases', 'F2L', 'OLL', 'PLL', 'Common sequences', '2-look OLL', '2-look PLL', 'My cases', 'Favorites']" :key="filter" type="button" :class="{ active: libraryFilter === filter }" @click="libraryFilter = filter">{{ filter }}</button></div><span>{{ libraryFilter === 'Common sequences' ? `${commonSequences.length} sequences` : `${filteredCases.length} cases` }}</span></div>
          <div v-if="libraryFilter === 'Common sequences'"><button type="button" class="secondary-button" @click="fundamentalsPuzzle='3x3'; go('fundamentals')">Open full notation & sequences topic <ArrowUpRight :size="16" /></button><CommonSequences @open-case="openCase" /></div>
          <div v-else-if="['F2L','OLL','PLL'].includes(libraryFilter) && filteredCases.length" class="library-reference-groups"><section v-for="group in libraryGroups" :key="group.name" class="library-reference-group"><header><span class="eyebrow">{{ group.cases.length }} CASES</span><h2>{{ group.name }}</h2><p>{{ group.summary }}</p></header><div class="guide-case-list"><GuideCaseRow v-for="item in group.cases" :key="item.id" :item="item" :personalization="effectivePersonalizations[item.id]" :preferred="effectiveAlgorithms[item.id]" :learned="studio.masteredCases.includes(item.id)" :favorite="studio.favoriteCases.includes(item.id)" :palette="paletteFor(item.set)" @open="openCase(item.id)" @learn="toggleMastered(item.id)" @toggle-favorite="toggleFavorite(item.id)" /></div></section></div>
          <div v-else-if="filteredCases.length" class="case-grid"><article v-for="item in filteredCases" :key="item.id" class="case-card"><button type="button" class="case-card-main" @click="openCase(item.id)"><div class="case-card-top"><span class="case-type" :class="`case-type--${item.set.toLowerCase()}`">{{ item.set }}</span><span class="case-card-arrow"><ArrowUpRight :size="17" /></span></div><div class="case-card-center"><CaseDiagram :diagram="diagramFor(item)" :set="item.set" :palette="paletteFor(item.set)" /><div><span class="case-group">{{ item.group }}</span><h3>{{ item.name }}</h3><p>{{ item.custom ? 'Your custom case' : item.set === 'OLL' ? 'Orient the last layer' : item.set === 'F2L' ? 'Pair, then insert' : 'Permute the last layer' }}</p></div></div><div class="case-alg-preview"><AlgorithmNotation :algorithm="effectiveAlgorithms[item.id] || item.algorithm" :set="item.set" :marks="effectivePersonalizations[item.id]?.markings?.[algorithmKey(effectiveAlgorithms[item.id] || item.algorithm)]" compact /><span v-if="aufFor(item)"> / AUF: {{ aufFor(item) }}</span></div></button><div class="case-card-footer"><button type="button" :class="{ active: studio.masteredCases.includes(item.id) }" @click="toggleMastered(item.id)"><CheckCircle2 :size="15" /> {{ studio.masteredCases.includes(item.id) ? 'Learned' : 'Mark learned' }}</button><button type="button" class="case-favorite" :class="{ active: studio.favoriteCases.includes(item.id) }" :aria-label="studio.favoriteCases.includes(item.id) ? 'Remove favorite' : 'Add favorite'" @click="toggleFavorite(item.id)"><Heart :size="17" :fill="studio.favoriteCases.includes(item.id) ? 'currentColor' : 'none'" /></button></div></article></div>
          <div v-else class="empty-state"><div><Search :size="28" /></div><h3>No cases found</h3><p>Try another search or filter, or create a case of your own.</p><button type="button" class="secondary-button" @click="query = ''; libraryFilter = 'All cases'; groupFilter = 'All groups'">Clear filters</button></div>
        </template>

        <template v-else-if="view === 'methods'">
          <MethodAlgorithms :pdf-urls="pdfUrls" :methods="displayMethods" :cases="studyCases" :personalizations="effectivePersonalizations" :preferred="effectiveAlgorithms" :learned="studio.masteredCases" @lesson="openLesson" @open-case="openCase" @learn="toggleMastered" @library="libraryFilter=$event;groupFilter='All groups';query='';go('algorithms')" />
        </template>
        <template v-else-if="view === 'guides'">
          <GuideLibrary :pdf-urls="pdfUrls" :cases="studyCases" :personalizations="effectivePersonalizations" :preferred="effectiveAlgorithms" :learned="studio.masteredCases" @open-case="openCase" @learn="toggleMastered" />
        </template>

        <template v-else-if="view === 'published'">
          <PublishedPdf :state="cms" :ready="cmsLoaded" :load-error="cmsError" @edit="go('cms')" @refresh="loadCms" @login="loginCms" @logout="logoutCms" />
        </template>

        <template v-else-if="view === 'cms'">
          <CmsPanel :state="cms" :cases="studyCases" :saving="cmsSaving" :status="cmsStatus" :error="cmsError" @login="loginCms" @logout="logoutCms" @save-pdf="saveCmsPdf" @open-case="openCmsCase" @refresh="loadCms" />
        </template>

        <template v-else-if="view === 'solver'">
          <div class="page-heading"><div><span class="eyebrow">YOUR POCKET CUBE COACH</span><h1>Scrambled? Let's solve it.</h1><p>Paint your cube. Get a verified solution in 20 moves or fewer. Follow every turn in 3D.</p></div><span class="solver-heading-badge"><span /> ON-DEVICE SOLVER</span></div>
          <SolverPanel />
        </template>

        <template v-else-if="view === 'timer' || view === 'algs' || view === 'race' || view === 'account'">
          <SpeedTimer :key="view" :initial-pane="view === 'algs' ? 'algs' : view === 'race' ? 'race' : view === 'account' ? 'account' : 'timer'" @close="go('dashboard')" />
        </template>

        <template v-else-if="view === 'collection'">
          <div class="page-heading"><div><span class="eyebrow">YOUR PERSONAL CUBEBOOK</span><h1>Make this method yours.</h1><p>Your favorite cases, custom algorithms and notes stay on this device.</p></div><button type="button" class="primary-button" @click="openCaseForm()"><Plus :size="18" /> New case</button></div>
          <div class="collection-stats"><div><Heart :size="20" /><strong>{{ studio.favoriteCases.length }}</strong><span>Saved cases</span></div><div><Pencil :size="20" /><strong>{{ Object.keys(studio.preferredAlgorithms).length }}</strong><span>Custom algorithms</span></div><div><Grid2X2 :size="20" /><strong>{{ studio.customCases.length }}</strong><span>Original cases</span></div></div>
          <div class="section-heading collection-heading"><div><span class="eyebrow">YOUR COLLECTION</span><h2>Cases worth keeping close</h2></div><button v-if="collectionCases.length" type="button" class="section-link" @click="exportCases(collectionCases)">Download PDF <Download :size="16" /></button></div>
          <div v-if="collectionCases.length" class="case-grid"><article v-for="item in collectionCases" :key="item.id" class="case-card"><button type="button" class="case-card-main" @click="openCase(item.id)"><div class="case-card-top"><span class="case-type" :class="`case-type--${item.set.toLowerCase()}`">{{ item.set }}</span><span class="case-card-arrow"><ArrowUpRight :size="17" /></span></div><div class="case-card-center"><CaseDiagram :diagram="diagramFor(item)" :set="item.set" :palette="paletteFor(item.set)" /><div><span class="case-group">{{ item.group }}</span><h3>{{ item.name }}</h3><p>{{ item.custom ? 'Made by you' : 'Saved for practice' }}</p></div></div><div class="case-alg-preview"><AlgorithmNotation :algorithm="effectiveAlgorithms[item.id] || item.algorithm" :set="item.set" :marks="effectivePersonalizations[item.id]?.markings?.[algorithmKey(effectiveAlgorithms[item.id] || item.algorithm)]" compact /><span v-if="aufFor(item)"> / AUF: {{ aufFor(item) }}</span></div></button><div class="case-card-footer"><button type="button" :class="{ active: studio.masteredCases.includes(item.id) }" @click="toggleMastered(item.id)"><CheckCircle2 :size="15" /> {{ studio.masteredCases.includes(item.id) ? 'Learned' : 'Mark learned' }}</button><button type="button" class="case-favorite" :class="{ active: studio.favoriteCases.includes(item.id) }" :aria-label="studio.favoriteCases.includes(item.id) ? 'Remove favorite' : 'Add favorite'" @click="toggleFavorite(item.id)"><Heart :size="17" :fill="studio.favoriteCases.includes(item.id) ? 'currentColor' : 'none'" /></button></div></article></div>
          <div v-else class="empty-state collection-empty"><div><Bookmark :size="29" /></div><h3>Your collection starts here</h3><p>Favorite a case from the library or make your own to see it here.</p><div><button type="button" class="primary-button" @click="go('algorithms')">Browse algorithms <ArrowRight :size="16" /></button><button type="button" class="secondary-button" @click="openCaseForm()">Create a case</button></div></div>
        </template>
      </main>
      <footer class="site-footer" aria-label="Site credits">
        <div class="site-footer-brand">
          <BrandMark :size="24" />
          <span><strong>Created by Andrew Miao</strong><small>from SynQuara Digital</small></span>
        </div>
        <div class="site-footer-meta">
          <span>Cubeflow dev + testing</span>
          <span>Learn &middot; solve &middot; repeat</span>
        </div>
      </footer>
    </div>

    <div v-if="selectedCase" class="modal-backdrop" @mousedown.self="closeCase"><section class="case-modal case-studio-modal" role="dialog" aria-modal="true" :aria-label="selectedCase.name"><div class="modal-head"><div><span class="eyebrow">{{ selectedCase.custom ? 'YOUR CASE' : 'ALGORITHM DETAIL' }}</span><h2>{{ selectedCase.name }}</h2><p>{{ selectedCase.group }} &middot; {{ selectedCase.set }}</p></div><button type="button" class="modal-close" aria-label="Close case" @click="closeCase"><X :size="20" /></button></div><CaseStudio :pdf-urls="pdfUrls" :save-location="cmsEditingCaseId === selectedCase.id ? 'cloud' : 'device'" ref="caseStudioRef" :key="selectedCase.id" :item="selectedCase" :saved="effectivePersonalizations[selectedCase.id]" :algorithm="effectiveAlgorithms[selectedCase.id]" :notes="effectiveNotes[selectedCase.id]" :palette="paletteFor(selectedCase.set)" @save="savePersonalization" /><div class="modal-foot"><button type="button" class="modal-foot-button" :class="{ active: studio.favoriteCases.includes(selectedCase.id) }" @click="toggleFavorite(selectedCase.id)"><Heart :size="17" :fill="studio.favoriteCases.includes(selectedCase.id) ? 'currentColor' : 'none'" /> {{ studio.favoriteCases.includes(selectedCase.id) ? 'Saved' : 'Save case' }}</button><button type="button" class="modal-foot-button" :class="{ active: studio.masteredCases.includes(selectedCase.id) }" @click="toggleMastered(selectedCase.id)"><CheckCircle2 :size="17" /> {{ studio.masteredCases.includes(selectedCase.id) ? 'Learned' : 'Mark learned' }}</button><span class="modal-foot-spacer" /><button type="button" class="modal-foot-button" @click="openCaseForm(selectedCase)"><Pencil :size="16" /> {{ selectedCase.custom ? 'Edit' : 'Edit details' }}</button><button v-if="selectedCase.custom" type="button" class="modal-foot-button modal-delete" @click="deleteCustomCase"><Trash2 :size="16" /> {{ deleteArmed ? 'Confirm delete' : 'Delete' }}</button></div></section></div>

    <div v-if="caseFormOpen" class="modal-backdrop" @mousedown.self="caseFormOpen = false"><section class="form-modal" role="dialog" aria-modal="true" :aria-label="editingBuiltIn ? 'Edit case details' : editingCaseId ? 'Edit custom case' : 'Create custom case'"><div class="modal-head"><div><span class="eyebrow">MAKE IT YOURS</span><h2>{{ editingBuiltIn ? 'Edit case details' : editingCaseId ? 'Edit your case' : 'Create a new case' }}</h2><p>{{ editingBuiltIn ? 'Give this case your own name, group and recognition cue.' : 'Build a practice card from your own algorithm.' }}</p></div><button type="button" class="modal-close" aria-label="Close form" @click="caseFormOpen = false"><X :size="20" /></button></div><form class="case-form" @submit.prevent="saveCase"><div class="form-row"><div><label for="case-name">Case name</label><input id="case-name" v-model="caseForm.name" maxlength="60" placeholder="e.g. My favorite Sune" required /></div><div><label for="case-set">Collection</label><select id="case-set" v-model="caseForm.set" :disabled="editingBuiltIn"><option>F2L</option><option>OLL</option><option>PLL</option><option>Custom</option></select></div></div><label for="case-group">Group <span>optional</span></label><input id="case-group" v-model="caseForm.group" maxlength="50" placeholder="e.g. Cross cases" /><label for="case-alg">Solving algorithm</label><textarea id="case-alg" v-model="caseForm.algorithm" rows="3" spellcheck="false" placeholder="R U R' U R U2 R'" :disabled="editingBuiltIn" required /><p class="field-help">{{ editingBuiltIn ? 'Edit moves and diagrams in the case studio. The algorithm checker is available there.' : 'The diagram is generated from the reverse of this algorithm. Use standard cube notation and spaces between moves.' }}</p><label for="case-description">Description <span>optional</span></label><textarea id="case-description" v-model="caseForm.description" rows="2" maxlength="280" placeholder="What makes this case easy to recognize?" /><p v-if="formError" class="form-error" role="alert">{{ formError }}</p><div class="form-actions"><button v-if="editingBuiltIn && studio.caseEdits[editingCaseId || '']" type="button" class="secondary-button" @click="resetCaseDetails">Restore original</button><button type="button" class="secondary-button" @click="caseFormOpen = false">Cancel</button><button type="submit" class="primary-button"><Plus v-if="!editingCaseId" :size="17" /><Check v-else :size="17" /> {{ editingBuiltIn ? 'Save details' : editingCaseId ? 'Save changes' : 'Create case' }}</button></div></form></section></div>
    <div v-if="methodEditorOpen" class="modal-backdrop" @mousedown.self="methodEditorOpen = false">
      <section class="form-modal" role="dialog" aria-modal="true" aria-label="Edit method">
        <div class="modal-head"><div><span class="eyebrow">YOUR WAY TO SOLVE</span><h2>Edit method</h2><p>Rename this track and tailor its introduction for this browser.</p></div><button type="button" class="modal-close" aria-label="Close method dialog" @click="methodEditorOpen = false"><X :size="20" /></button></div>
        <form class="case-form studio-editor" @submit.prevent="saveMethod">
          <div class="form-row"><div><label for="method-name">Method name</label><input id="method-name" v-model="methodDraft.name" maxlength="45" required /></div><div><label for="method-short">Short label</label><input id="method-short" v-model="methodDraft.shortName" maxlength="22" required /></div></div>
          <div class="form-row"><div><label for="method-level">Level label</label><input id="method-level" v-model="methodDraft.level" maxlength="35" /></div><div><label for="method-focus">Method steps</label><input id="method-focus" v-model="methodDraft.focus" maxlength="100" /></div></div>
          <label for="method-summary">Description</label><textarea id="method-summary" v-model="methodDraft.summary" rows="3" maxlength="500" required />
          <label for="method-guide">Further reading link <span>optional</span></label><input id="method-guide" v-model="methodDraft.guideUrl" type="url" maxlength="300" placeholder="https://..." />
          <div class="form-actions"><button v-if="studio.methodEdits[track]" type="button" class="secondary-button" @click="resetMethod">Restore original</button><button type="button" class="secondary-button" @click="methodEditorOpen = false">Cancel</button><button type="submit" class="primary-button"><Check :size="17" /> Save method</button></div>
        </form>
      </section>
    </div>

    <div v-if="lessonEditorOpen && lessonDraft" class="modal-backdrop" @mousedown.self="lessonEditorOpen = false">
      <section class="form-modal lesson-form-modal" role="dialog" aria-modal="true" :aria-label="isCustomLesson && !studio.customLessons.some(item => item.id === lessonDraft?.id) ? 'Create lesson' : 'Edit lesson'">
        <div class="modal-head"><div><span class="eyebrow">PERSONAL TUTORIAL</span><h2>{{ isCustomLesson && !studio.customLessons.some(item => item.id === lessonDraft?.id) ? 'Create a lesson' : 'Edit lesson' }}</h2><p>Edit the lesson, move sequences and practice notes. Changes save in this browser.</p></div><button type="button" class="modal-close" aria-label="Close lesson dialog" @click="lessonEditorOpen = false"><X :size="20" /></button></div>
        <form class="case-form lesson-form" @submit.prevent="saveLesson">
          <div class="form-row"><div><label for="lesson-title">Lesson title</label><input id="lesson-title" v-model="lessonDraft.title" maxlength="80" required /></div><div><label for="lesson-short">Short description</label><input id="lesson-short" v-model="lessonDraft.short" maxlength="100" /></div></div>
          <div class="form-row form-row--three"><div><label for="lesson-number">Step label</label><input id="lesson-number" v-model="lessonDraft.number" maxlength="8" /></div><div><label for="lesson-duration">Reading time</label><input id="lesson-duration" v-model="lessonDraft.duration" maxlength="20" /></div><div><label for="lesson-color">Accent</label><select id="lesson-color" v-model="lessonDraft.color"><option value="violet">Violet</option><option value="coral">Coral</option><option value="amber">Amber</option><option value="mint">Mint</option></select></div></div>
          <label for="lesson-intro">Introduction</label><textarea id="lesson-intro" v-model="lessonDraft.intro" rows="3" maxlength="1000" required />
          <label for="lesson-outcome">Your goal</label><textarea id="lesson-outcome" v-model="lessonDraft.outcome" rows="2" maxlength="700" required />
          <div class="editor-section-head"><h3>Teaching steps</h3><button type="button" @click="lessonDraft.steps.push({ title: '', body: '' })"><Plus :size="15" /> Add step</button></div>
          <div v-for="(step, index) in lessonDraft.steps" :key="index" class="editor-repeat"><div class="editor-repeat-head"><strong>Step {{ index + 1 }}</strong><button type="button" :aria-label="`Remove step ${index + 1}`" @click="lessonDraft.steps.splice(index, 1)"><Trash2 :size="15" /> Remove</button></div><label :for="`step-title-${index}`">Step title</label><input :id="`step-title-${index}`" v-model="step.title" maxlength="90" required /><label :for="`step-body-${index}`">Instructions</label><textarea :id="`step-body-${index}`" v-model="step.body" rows="3" maxlength="1000" required /></div>
          <div class="editor-section-head"><h3>Move sequences</h3><button type="button" @click="lessonDraft.algorithms.push({ label: '', moves: '', note: '' })"><Plus :size="15" /> Add moves</button></div>
          <p class="field-help">These can be drills, patterns or solving algorithms. Use space-separated cube moves.</p>
          <div v-for="(alg, index) in lessonDraft.algorithms" :key="index" class="editor-repeat"><div class="editor-repeat-head"><strong>Sequence {{ index + 1 }}</strong><button type="button" :aria-label="`Remove sequence ${index + 1}`" @click="lessonDraft.algorithms.splice(index, 1)"><Trash2 :size="15" /> Remove</button></div><label :for="`alg-label-${index}`">Name</label><input :id="`alg-label-${index}`" v-model="alg.label" maxlength="80" required /><label :for="`alg-moves-${index}`">Moves</label><input :id="`alg-moves-${index}`" v-model="alg.moves" spellcheck="false" placeholder="R U R' U'" required /><label :for="`alg-note-${index}`">Practice note</label><input :id="`alg-note-${index}`" v-model="alg.note" maxlength="280" /></div>
          <div class="editor-section-head"><h3>Embedded video</h3></div>
          <label for="lesson-video">YouTube video or playlist URL</label><input id="lesson-video" v-model="lessonDraft.videoUrl" placeholder="https://www.youtube.com/watch?v=..." />
          <button type="button" class="text-action" @click="restoreRecommendedVideo">Use recommended video</button>
          <label for="lesson-video-title">Video title</label><input id="lesson-video-title" v-model="lessonDraft.videoTitle" maxlength="120" />
          <p class="form-help">Add a timestamp to start at a specific chapter. Leave the URL empty to hide the video.</p>
          <label for="lesson-tip">Coach's note</label><textarea id="lesson-tip" v-model="lessonDraft.tip" rows="2" maxlength="700" />

          <label for="lesson-checkpoint">Checkpoint</label><textarea id="lesson-checkpoint" v-model="lessonDraft.checkpoint" rows="2" maxlength="700" />
          <p v-if="lessonError" class="form-error" role="alert">{{ lessonError }}</p>
          <div class="form-actions"><button v-if="isCustomLesson && studio.customLessons.some(item => item.id === lessonDraft?.id)" type="button" class="secondary-button editor-delete" @click="deleteLesson"><Trash2 :size="15" /> {{ lessonDeleteArmed ? 'Confirm delete lesson' : 'Delete lesson' }}</button><button v-else-if="!isCustomLesson && studio.lessonEdits[lessonDraft.id]" type="button" class="secondary-button" @click="resetLesson">Restore original</button><button type="button" class="secondary-button" @click="lessonEditorOpen = false">Cancel</button><button type="submit" class="primary-button"><Check :size="17" /> Save lesson</button></div>
        </form>
      </section>
    </div>
    <div v-if="toast" class="toast" role="status"><Check :size="17" /> {{ toast }}</div>
  </div>
</template>

<style scoped>
.cubedesk-embed-shell{position:fixed;inset:0;z-index:2000;background:#0b0d10;color:#e8edf2;font:500 11px Inter,system-ui,sans-serif}.cubedesk-embed-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff}.cubedesk-embed-tools{position:absolute;z-index:2;left:16px;bottom:16px;display:flex;align-items:center;gap:12px;padding:9px 11px;border:1px solid #ffffff24;border-radius:10px;background:#101319eF;box-shadow:0 10px 36px #0007;backdrop-filter:blur(16px);opacity:.35;transition:opacity .2s}.cubedesk-embed-tools:hover,.cubedesk-embed-tools:focus-within{opacity:1}.cubedesk-embed-tools>span:first-child{padding-right:11px;border-right:1px solid #ffffff24;font-weight:700;letter-spacing:.04em}.cubedesk-embed-tools>span:nth-child(2){color:#9ba5b5;font-size:9px}.cubedesk-embed-tools kbd{padding:3px 5px;border:1px solid #ffffff30;border-radius:4px;background:#ffffff12;color:#fff;font:600 9px ui-monospace,monospace}.cubedesk-embed-tools button,.cubedesk-embed-tools a{padding:6px 9px;border:1px solid #ffffff25;border-radius:6px;background:transparent;color:#f1f5f9;font:600 10px Inter,system-ui,sans-serif;text-decoration:none;white-space:nowrap;cursor:pointer}.cubedesk-embed-tools button:hover,.cubedesk-embed-tools a:hover{background:#ffffff14}@media(max-width:560px){.cubedesk-embed-tools{left:9px;bottom:9px;gap:6px;padding:7px}.cubedesk-embed-tools>span:first-child{display:none}.cubedesk-embed-tools button,.cubedesk-embed-tools a{font-size:9px;padding:6px}}
.landing-timer-tab{position:relative;isolation:isolate;display:grid;grid-template-columns:1fr auto;align-items:center;gap:5px 25px;width:100%;min-height:190px;margin:24px 0 31px;padding:26px 34px;overflow:hidden;border:1px solid #4ed58d45;border-radius:20px;background:radial-gradient(ellipse at 82% 15%,#38c77927 0,transparent 38%),linear-gradient(110deg,#0c1312,#101714 62%,#101e17);color:#f2f6f4;text-align:left;cursor:pointer;box-shadow:0 18px 60px #0a130c1e;transition:transform .22s,border-color .22s,box-shadow .22s}.landing-timer-tab:hover{transform:translateY(-3px);border-color:#48d58b9c;box-shadow:0 24px 70px #12352135}.landing-timer-tab:focus-visible{outline:3px solid #57d691;outline-offset:4px}.landing-timer-topline{position:relative;z-index:1;display:flex;align-items:center;gap:9px;color:#7bdca6;font-size:9px;font-weight:800;letter-spacing:.16em}.landing-timer-topline i,.landing-timer-copy i{width:4px;height:4px;border-radius:50%;background:#56d58d}.landing-timer-tab>strong{position:relative;z-index:1;grid-column:1;font:700 clamp(56px,8vw,104px)/.92 Outfit,Inter,sans-serif;letter-spacing:-.075em}.landing-timer-copy{position:relative;z-index:1;grid-column:1;display:flex;align-items:center;gap:10px;color:#aab7af;font-size:12px}.landing-timer-copy i{width:3px;height:3px;background:#78887d}.landing-timer-action{position:relative;z-index:1;grid-column:2;grid-row:1/4;display:grid;place-items:center;gap:10px;width:60px;height:60px;border:1px solid #60da9950;border-radius:18px;background:#38c77916;color:#83e6ac;transition:background .2s,transform .2s}.landing-timer-tab:hover .landing-timer-action{transform:translateX(3px);background:#38c77928}.landing-timer-grid{position:absolute;z-index:-1;inset:0;opacity:.2;pointer-events:none;background-image:linear-gradient(#8fce9b12 1px,transparent 1px),linear-gradient(90deg,#8fce9b12 1px,transparent 1px);background-size:34px 34px;mask-image:linear-gradient(90deg,transparent 25%,#000)}@media(max-width:600px){.landing-timer-tab{min-height:156px;padding:21px;border-radius:15px}.landing-timer-topline{font-size:7px;letter-spacing:.1em}.landing-timer-tab>strong{font-size:58px}.landing-timer-copy{font-size:9px;gap:6px}.landing-timer-action{width:46px;height:46px;border-radius:14px}}
</style>
