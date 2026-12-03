// The window with the app behind it replaced by a stand-in that keeps a log the way the real
// one does. What is checked is what the author sees and what the window asks the app to do.
import type { Finding } from './exportcheck'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { GitConflict, GitState, Synced, Writing, CheckedRef, ExternalUse, ProjectView, AiTextRow, Api, AskEvent, Expert, LiveHint, LiveOutcome, ScopeProgress, LogView, Settings, SettingsView, ThreadMessage, TurnRow, Use, BibFile, Orphan, KeptLayout, PdfChoice, SourcesView, StoredNotice, PicturesToMove, UpdateFound, UpdateProgress, ExportOptions } from './api'
import { App, shownVersion } from './App'
import { layoutInFrontMatter } from './dialogs'
import type { Editor, EditorHandlers, Format, View } from './editor'
import { type Preferences, STANDARD } from './preferences'
import { linkLines } from './text'

/** What the stand-in editor was told, for the tests to read. */
type Seen = { /** What the editor was last told the document is written in. */ writing?: Writing; jumps: number[]; formats: Format[]; pictures: string[]; finds: number[]; view: View | null; cursors: [number, number][]; /** Where the mark of a drop was shown, null where it was taken away. */ drops: ({ x: number; y: number } | null)[]; /** What the real editor says when the selection changes. */ select(from: number, to: number): void; /** What the real editor says when a picture is pasted or dropped. */ picture(file: File): void; /** What the real editor says it found that the export reads differently, and what it was asked to mend. */ check(found: Finding[]): void; mends: Finding[] }

/** A LaTeX document as the stand-in opens it. */
const LATEX = '\\documentclass{article}\n\\begin{document}\n\\section{Method}\nWe recruited 48 subjects.\n\\end{document}\n'

/** A text field in place of the real editor, which needs a browser's layout. */
const plainEditor = (parent: HTMLElement, handlers: EditorHandlers): Editor & Seen => {
  const field = document.createElement('textarea')
  field.setAttribute('aria-label', 'Document')
  field.addEventListener('input', () => handlers.onChange())
  // as the real editor does: told once the pasted text is in the document, with the line it starts on
  field.addEventListener('paste', event => {
    const pasted = event.clipboardData?.getData('text') ?? ''
    const line = field.value.slice(0, field.selectionStart).split('\n').length
    setTimeout(() => handlers.onPaste(pasted, line))
  })
  parent.append(field)
  const jumps: number[] = []
  const formats: Format[] = []
  const pictures: string[] = []
  lastEditor = { getText: () => field.value, setText: text => void (field.value = text), replaceText: text => void (field.value = text), setFormat: writing => void (lastEditor.writing = writing), insert: text => (field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end'), handlers.onChange()), jumpToLine: line => void jumps.push(line), format: (kind, picture) => void (picture === undefined ? formats.push(kind) : pictures.push(picture)), find: () => void lastEditor.finds.push(1), setView: view => void (lastEditor.view = view), cursorAt: (x, y) => void lastEditor.cursors.push([x, y]), dropAt: point => void lastEditor.drops.push(point), mend: finding => void lastEditor.mends.push(finding), check: found => handlers.onChecked?.(found), mends: [], picture: file => handlers.onPicture?.(file), focus: () => {}, destroy: () => field.remove(), select: (from, to) => handlers.onSelect?.(from, to), jumps, formats, pictures, finds: [], cursors: [], drops: [], view: null }
  return lastEditor
}
let lastEditor: Editor & Seen
/** What the app's window calls when files are dropped on it; set by the stand-in. */
let dropFiles: (paths: string[], x: number, y: number) => void = () => {}
/** What the app's window calls while files are held over it, and with null when they leave. */
let dragFiles: (at: { x: number; y: number } | null) => void = () => {}

/** What the app does when the window is closed or the editor quit while changes are unsaved; set by the stand-in. */
let askClose: () => void = () => {}
/** "Check for Updates…" in the menu at the top of the screen. */
let updateAsked: () => void = () => {}
/** What the stand-in's download tells the window, while an update is installed. */
let updateHeard: (progress: UpdateProgress) => void = () => {}
/** The answers the author gives, one per closing, and what the window said about unsaved changes. */
const closing = { answers: [] as ('save' | 'discard' | 'stay')[], unsaved: [] as boolean[] }

/** The disclosure's files as the app names them: beside the document, after it (#74). */
const disclosurePaths = (o: ExportOptions) => ['register', ...(o.withPrompts ? ['prompts'] : []), ...(o.withOutside ? ['outside'] : [])].map(part => `/work/thesis.ai-${part}.${o.language}.${o.format}`)
/** The disclosure's files written so far in a test, and the author's answers when asked whether to replace them. */
const disclosureWritten = new Set<string>()
const replacing = { answers: [] as boolean[] }

/** What the stand-in finds in an export of another tool. */
const CHATS = { form: 'chatgpt', name: 'conversations.json', list: [{ index: 0, title: 'Mixed model in R', tool: 'ChatGPT', date: '2026-11-01', turns: 2 }, { index: 1, title: 'Holiday plans', tool: 'ChatGPT', date: '2026-11-02', turns: 1 }], canKeepAsFile: true }

/**
 * The document is open: its name is shown and the text field is there. The field comes a moment
 * after the name, so a test that types or drops right after the name alone fails now and then.
 */
async function documentOpened(name = 'thesis.md') {
  await screen.findByText(name)
  await screen.findByLabelText('Document')
}

function standIn(options: { /** The repository the document lies in. */ git?: Partial<GitState>;  /** Headings of the second level the document has. */ headings?: string[]; /** Each step of the reference check waits for this. */ checkWaits?: () => Promise<void>; isReady?: boolean; holdAnswer?: boolean; answer?: string; refuse?: boolean; settings?: Partial<SettingsView>; withoutTools?: boolean; review?: LiveOutcome; hasPandoc?: boolean; pdfEngines?: string[]; orphans?: Orphan[]; stylePicked?: string; picturePicked?: string | null; notices?: StoredNotice[]; picturesToMove?: PicturesToMove; marks?: Record<string, number[]>; exportChoice?: PdfChoice; keptLayouts?: KeptLayout[]; chatPicked?: string; /** The files of a project of several files the document is one of, by name. */ book?: string[]; /** The saved states there are to go back to, newest first, each with its text. */ states?: { id: string; ts: string; words: number; text: string }[]; /** What the server says about a newer version, or (a text) why it cannot be asked. Without it the editor does not check. */ update?: UpdateFound | string; installFails?: string; /** The download of an update waits for this. */ installWaits?: () => Promise<void> } = {}) {
  disclosureWritten.clear()
  replacing.answers = []
  let exportChoice: PdfChoice | null = options.exportChoice ?? null
  let book: { goal: string; words?: number; files: string[]; aiReadsFiles?: boolean } | null = options.book === undefined ? null : { goal: '', files: [...options.book] }
  let openPath = ''
  const last = (path: string) => path.split('/').pop()!
  let keptLayouts: KeptLayout[] = options.keptLayouts ?? []
  const turns: TurnRow[] = []
  let release = () => {}
  const calls: { saved: string[]; asked: { text: string; replyTo: string | null; persona: string | null; documentText: string }[]; annotated: [string, Use, string][]; exported: unknown[]; settings: [Settings, string | null][]; tested: Settings[]; party: unknown[][]; pasted: [string, number][]; comments: [string, string][]; live: unknown[][]; reviewed: string[]; scope: string[]; checked: string[]; searched: string[]; exports: [string, string, string][]; previews: [string, string, PdfChoice][]; pdf: PdfChoice[]; adopted: string[]; moved: ([string, string] | [string, string, string])[]; preferences: Preferences[]; picked: string[]; feedback: [string, string, string][]; usage: [boolean, boolean][]; updates: string[]; terms: string[]; reportFiles: [string, number, string | null][]; project: unknown[][]; files: unknown[][]; support: string[]; pages: string[]; pictures: string[]; marks: Record<string, number[]>; restored: [string, string][]; /** What the window's text was when the file's was taken: null where nothing was unsaved. */ reloaded: (string | null)[]; kept: number; /** What was asked of git, in order. */ git: string[] } = { git: [], reloaded: [], kept: 0, restored: [], marks: options.marks ?? {}, pictures: [], feedback: [], usage: [], updates: [], terms: [], reportFiles: [], project: [], files: [], support: [], pages: [], saved: [], asked: [], annotated: [], exported: [], settings: [], tested: [], party: [], pasted: [], comments: [], live: [], reviewed: [], scope: [], checked: [], searched: [], exports: [], previews: [], pdf: [], adopted: [], moved: [], preferences: [], picked: [] }
  const watch = { isOn: false, personas: ['reviewer-2'], hints: [] as LiveHint[] }
  /** The file's text where another program wrote the file since the editor last read it. */
  const disk = { theirs: null as string | null }
  /** The repository as the stand-in has it, and what the next pull and push come to. */
  const repository: { state: GitState | null; pull: Synced; push: Synced; merge: Synced; conflicts: GitConflict[] } = {
    merge: { outcome: 'done', commits: 1 },
    conflicts: [],
    state: options.git === undefined ? null : { root: '/work', branch: 'main', upstream: 'origin/main', hasRemote: true, ahead: 0, behind: 0, changed: [], buildFiles: 0, trackedBuild: [], stagedElsewhere: 0, sidecar: 'exclude', aiTurns: 0, isMerging: false, ...options.git },
    pull: { outcome: 'upToDate' },
    push: { outcome: 'done', commits: 0 },
  }
  const pace = () => ({ pauseMs: settings.preferences.livePauseSeconds === STANDARD.livePauseSeconds ? 30 : settings.preferences.livePauseSeconds * 1000, gapMs: settings.preferences.liveGapSeconds * 1000, perHour: settings.preferences.livePerHour })
  let plan = ''
  let bibFiles: BibFile[] = []
  let refsChecked: SourcesView['checked'] = null
  let style: SourcesView['style'] = null
  let isChecked = false
  // the stand-in's plan: one point per line that starts with '- '
  const progress = (text: string): ScopeProgress | null => {
    const points = plan.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2))
    if (points.length === 0) return null
    const words = text.split(/\s+/).filter(Boolean).length
    return { goal: 'Show it.', words: { done: words, target: 100 }, figures: { done: 0 }, tables: { done: 0 }, references: { done: 0 }, daysLeft: 12, wordsPerDay: 8, points: points.map((text, i) => (isChecked ? { text, isTicked: false, status: i === 0 ? 'covered' : 'missing', where: i === 0 ? 'thesis.md:3' : undefined, note: i === 0 ? 'named' : undefined } : { text, isTicked: false })), checkedAt: isChecked ? '2026-11-23T10:10:00.000Z' : undefined, sections: [{ name: 'Methods', target: 50, stage: 'draft', words: 7, markers: 1, isFound: true }], markers: 1, content: 0.2, finish: 0.35, overall: isChecked ? 0.4 : 0.2 }
  }
  const aiText: AiTextRow[] = []
  let external: ExternalUse[] = []
  // the stand-in's detection: text the answer said, word for word
  const detect = (text: string, source: 'paste' | 'typed', line: number, documentText: string): AiTextRow[] => {
    const turn = turns.find(t => t.answer !== '' && text.includes(t.answer))
    if (turn === undefined || aiText.some(row => row.turn === turn.id)) return []
    const row: AiTextRow = { id: `a${aiText.length + 1}`, ts: '2026-11-23T10:05:00.000Z', source, match: 'exact', kind: 'text', words: turn.answer.split(/\s+/).length, excerpt: turn.answer, line, turn: turn.id, outside: '', asked: turn.asked, note: '', stillInText: documentText.includes(turn.answer) }
    aiText.unshift(row)
    return [row]
  }
  const figure = { palette: { H: '#6b4226' }, sprite: ['.HH.', 'HSSH'], prompt: 'You are an expert. Your perspective: the weak points.', isPromptEdited: false }
  let folder = 'images'
  let project: ProjectView = { files: [], overrides: {}, folder: '/home/me/.config/queskat/projects/thesis.md-1' }
  const experts: Expert[] = [
    { id: 'reviewer-2', name: 'Reviewer #2', short: 'Reviewer #2', role: 'Weaknesses, limitations, tough questions', category: 'feedback', isCustom: false, isMember: true, brief: '', ...figure },
    { id: 'clinician', name: 'The Clinician', short: 'Clinician', role: 'Clinical relevance', category: 'content', isCustom: false, isMember: false, brief: '', ...figure },
  ]
  let everyone = ''
  const states = [...(options.states ?? [])]
  const view = (text = ''): LogView => ({
    stats: { turns: turns.length, today: turns.length, unannotated: turns.filter(t => t.isOpen).length, aiText: 0, annotations: turns.filter(t => t.use !== '').length, rejected: 0, guardEvents: 0 },
    turns: [...turns].reverse(),
    guard: options.refuse && turns.length > 0 ? [{ ts: '2026-11-23T10:00:00Z', tool: 'write_note', input: 'write_note ../../thesis.md', files: [], refused: true, turn: 't1' }] : [],
    aiText: aiText.map(row => ({ ...row, stillInText: text.includes(row.excerpt) })),
    external: external.map(row => ({ ...row })),
    words: 7,
    chars: { withSpaces: 12345, withoutSpaces: 10321 },
    savedStates: states.length,
  })
  let settings: SettingsView = { backend: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', maxTokens: 0, general: { backend: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', maxTokens: 0 }, isAiOwn: false, preferences: { ...STANDARD }, version: '0.1.0', system: 'macos aarch64', feedbackByMail: true, contact: 'me@example.org', repository: 'https://github.com/dozwa/queskat', asking: { isDue: false, withStar: true }, showTour: false, usage: { isAvailable: false, isAsked: false, installation: null }, terms: { isDue: false, isChange: false, version: '2026-11-28' }, canCheckForUpdate: options.update !== undefined, notices: [], settingsFolder: '/home/me/.config/queskat', hasKey: options.isReady ?? true, isReady: options.isReady ?? true, modelStatus: 'tested', isFirstRun: false, openAtStart: '/work/thesis.md', ...options.settings }
  const api: Api = {
    sendFeedback: async (way, title, text) => void calls.feedback.push([way, title, text]),
    termsText: async language => (language === 'de' ? '# Nutzungsbedingungen\n\nDer Anbieter haftet nicht.' : '# Terms of use\n\nThe provider is not liable.'),
    termsAgreed: async () => {
      calls.terms.push('agreed')
      settings = { ...settings, terms: { ...settings.terms, isDue: false } }
    },
    quit: async () => void calls.terms.push('quit'),
    // the stand-in's server: what `update` says, or the reason it cannot be asked; the check at start is silent then
    updateAtStart: async () => {
      if (options.update === undefined || !settings.preferences.updateCheck || settings.terms.isDue) return null
      calls.updates.push('start')
      return typeof options.update === 'string' ? null : options.update
    },
    checkForUpdate: async () => {
      calls.updates.push('check')
      if (options.update === undefined || typeof options.update === 'string') throw options.update ?? 'This version does not check for updates.'
      return options.update
    },
    skipUpdate: async version => void calls.updates.push(`skip ${version}`),
    installUpdate: async () => {
      calls.updates.push('install')
      if (options.installFails !== undefined) throw options.installFails
      // the download goes on until the test lets it end
      await options.installWaits?.()
    },
    usageAnswered: async (ping, figures) => {
      calls.usage.push([ping, figures])
      settings = { ...settings, preferences: { ...settings.preferences, usagePing: ping, usageFigures: figures }, usage: { isAvailable: true, isAsked: true, installation: ping || figures ? 'a1b2c3' : null } }
      return settings.preferences
    },
    usagePreview: async () => ['{ "kind": "start", "installation": "(a random number, made when you agree)" }', '{ "kind": "session", "aiRequests": 0 }'],
    privacyStatement: async language => (language === 'de' ? 'Datenschutzerklärung: Nutzungszahlen' : 'Privacy statement: usage figures'),
    recordSeen: async () => {},
    recentDiagnostics: async () => ['2026-11-24T10:01:00.000Z start QuesKat 0.1.0, macos aarch64', '2026-11-24T10:02:10.500Z call exportDocument failed 4012ms: pandoc ended with <path>', '2026-11-24T10:02:11.000Z document at-failed-export: 41 bytes, 41 characters, 4 lines'].join('\n'),
    clearDiagnostics: async () => void calls.support.push('log deleted'),
    pickReportFile: async () => '/work/queskat-report.txt',
    writeReportFile: async (target, minutes, documentText) => void calls.reportFiles.push([target, minutes, documentText]),
    stateExternal: async stated => {
      calls.project.push(['state', stated])
      // what is added is kept: a chat for each conversation chosen or a marked text, a file as it is
      const added = stated.add.flatMap((add, at): ExternalUse['attachments'] => {
        const kept = { bytes: 100, sha256: 'ab12'.repeat(16), state: 'intact' as const, use: '' as const, note: '' }
        if (add.kind === 'chats') return add.conversations.map(index => ({ ...kept, file: `chat-${at}-${index}.json`, kind: 'chat' as const, turns: CHATS.list[index]?.turns ?? 0, title: CHATS.list[index]?.title ?? '', from: CHATS.form }))
        if (add.kind === 'text') return [{ ...kept, file: `text-${at}.md`, kind: 'text' as const, turns: 0, title: '', from: '' }]
        return [{ ...kept, file: `f${at}-notes.pdf`, kind: 'file' as const, turns: 0, title: 'notes.pdf', from: '' }]
      })
      const now = { ...stated, attachments: [...stated.attachments, ...added], add: [] }
      external = stated.id === '' ? [...external, { ...now, id: `x${external.length + 1}` }] : external.map(row => (row.id === stated.id ? { ...now, id: `${stated.id}b` } : row))
    },
    pickChat: async () => options.chatPicked ?? '/downloads/conversations.json',
    readChats: async path => (path.endsWith('.json') ? CHATS : { form: '', name: 'notes.pdf', list: [], canKeepAsFile: true }),
    withdrawExternal: async id => {
      calls.project.push(['withdraw', id])
      external = external.filter(row => row.id !== id)
    },
    project: async () => project,
    pickLinkedFile: async () => '/work/wording.md',
    pickPicture: async folder => (calls.pictures.push(`from ${folder}`), options.picturePicked === undefined ? '/work/figures/plot.png' : options.picturePicked),
    picture: async path => {
      if (!path.endsWith('.png')) throw `${path} is not a picture the export can use.`
      const name = path.slice(path.lastIndexOf('/') + 1)
      return path.startsWith('/work/') ? { path: path.slice('/work/'.length), name, isInside: true } : { path: `..${path}`, name, isInside: false }
    },
    copyPicture: async (path, into) => {
      calls.pictures.push(`copied ${path}`)
      folder = into ?? folder
      return { path: `${folder}/${path.slice(path.lastIndexOf('/') + 1)}`, name: path.slice(path.lastIndexOf('/') + 1), isInside: true }
    },
    pastePicture: async (kind, content) => (calls.pictures.push(`pasted ${kind} of ${content.length} bytes`), { path: `${folder}/picture-2026-11-27.${kind}`, name: `picture-2026-11-27.${kind}`, isInside: true }),
    picturesFolder: async () => folder,
    onFilesDropped: (dropped, dragged) => {
      dropFiles = dropped
      dragFiles = dragged ?? (() => {})
      return () => void (dropFiles = () => {})
    },
    linkFile: async (path, personas) => {
      calls.project.push(['link', path, personas])
      if (path.endsWith('.pdf')) throw `${path} cannot be read as text.`
      const file = { path, name: path.split('/').pop()!, personas, isMissing: false, chars: 120, isCut: false, isConverted: false }
      project = { ...project, files: [...project.files.filter(f => f.path !== path), file] }
      return project
    },
    unlinkFile: async path => {
      calls.project.push(['unlink', path])
      project = { ...project, files: project.files.filter(f => f.path !== path) }
      return project
    },
    setProject: async overrides => {
      calls.project.push(['set', overrides])
      project = { ...project, overrides }
      // as the app does: the document's own AI is what holds from now on
      settings = { ...settings, ...(overrides.ai ?? settings.general), isAiOwn: overrides.ai !== undefined }
      return project
    },
    setPrompt: async (id, prompt) => {
      calls.project.push(['prompt', id, prompt])
      const expert = experts.find(e => e.id === id)!
      Object.assign(expert, prompt === '' ? { prompt: figure.prompt, isPromptEdited: false } : { prompt, isPromptEdited: true })
    },
    supportAnswered: async what => void calls.support.push(what),
    tourSeen: async () => void calls.support.push('tour'),
    getSettings: async () => settings,
    setApiKey: async (backend, apiKey) => void calls.project.push(['key', backend, apiKey]),
    setSettings: async (next, apiKey) => {
      calls.settings.push([next, apiKey])
      settings = { ...settings, ...next, general: next, isReady: true, isFirstRun: false, modelStatus: 'untested' }
    },
    testConnection: async next => {
      calls.tested.push(next)
      if (next.baseUrl === 'http://localhost:1234/v1') throw 'localhost:1234 could not be reached. Is the local model server running?'
      return [{ id: 'gemma3:4b', name: 'gemma3:4b', status: 'untested' }, { id: 'qwen3.5:9b', name: 'qwen3.5:9b', status: 'failed' }]
    },
    setPreferences: async preferences => {
      calls.preferences.push(preferences)
      // as the app does: held to the limits, and returned as kept
      const kept = { ...preferences, textSize: Math.min(Math.max(preferences.textSize, 13), 28) }
      settings = { ...settings, preferences: kept }
      return kept
    },
    showSettingsFolder: async () => void calls.picked.push('shown'),
    showWritten: async (path, how) => void calls.picked.push(`${how}:${path}`),
    pickFolder: async () => '/work/exports',
    pickDocument: async folder => (calls.picked.push(`open in ${folder}`), null),
    pickNewDocument: async folder => (calls.picked.push(`new in ${folder}`), null),
    confirmLeave: async () => true,
    pictureShown: async way => (way === 'images/cat.png' ? 'data:image/png;base64,iVBORw==' : null),
    setUnsaved: async is => void closing.unsaved.push(is),
    onCloseAsked: asked => ((askClose = asked), () => (askClose = () => {})),
    onUpdateAsked: asked => ((updateAsked = asked), () => (updateAsked = () => {})),
    onUpdateProgress: heard => ((updateHeard = heard), () => (updateHeard = () => {})),
    askBeforeClosing: async () => closing.answers.shift() ?? 'stay',
    openDocument: async path => {
      openPath = path
      // a file that ends in .tex is a LaTeX document
      if (path.endsWith('.tex')) return { path, name: last(path), text: LATEX, format: 'latex', language: 'en', orphans: [], notices: [] }
      const other = book !== null && last(path) !== 'thesis.md'
      return { path, name: other ? last(path) : 'thesis.md', text: other ? `# ${last(path)}\n` : '# Thesis\n\nWe recruited 48 subjects.\n', format: 'markdown', language: 'en', orphans: options.orphans ?? [], notices: options.notices ?? [] }
    },
    pickProject: async document => document.replace(/thesis\.md$/, 'book.queskat.json'),
    pickProjectFile: async folder => `${folder}/results.md`,
    projectFiles: async text => {
      if (book === null) return null
      const files = book.files.map(name => {
        const isOpen = openPath === `/work/${name}`
        const planned = name === 'method.md' ? { target: 400, progress: 0.25, points: 4, pointsMade: 1 } : { points: 0, pointsMade: 0 }
        return { path: `/work/${name}`, name, words: isOpen ? text.split(/\s+/).filter(Boolean).length : 100, ...planned, isMissing: false, isOpen }
      })
      return { path: '/work/book.queskat.json', name: 'book', goal: book.goal, ...(book.words === undefined ? {} : { wordsTarget: book.words }), words: files.reduce((sum, file) => sum + file.words, 0), chars: 9000, aiReadsFiles: book.aiReadsFiles ?? false, files }
    },
    makeProject: async path => {
      calls.files.push(['make', path])
      book = { goal: '', files: ['thesis.md'] }
      return path
    },
    addProjectFile: async path => {
      calls.files.push(['add', path])
      book!.files.push(last(path))
    },
    removeProjectFile: async path => {
      calls.files.push(['remove', path])
      book!.files = book!.files.filter(name => name !== last(path))
    },
    orderProjectFiles: async paths => {
      calls.files.push(['order', ...paths])
      book!.files = paths.map(last)
    },
    renameProjectFile: async (path, name) => {
      calls.files.push(['rename', path, name])
      if (!name.endsWith('.md')) throw 'The file needs a name that ends in .md, without a folder.'
      book!.files = book!.files.map(file => (file === last(path) ? name : file))
      return `/work/${name}`
    },
    setProjectAiReadsFiles: async may => {
      calls.files.push(['aiReads', may])
      book = { ...book!, aiReadsFiles: may }
    },
    setProjectGoal: async (goal, words) => {
      calls.files.push(['goal', goal, words])
      book = { ...book!, goal, ...(words === null ? {} : { words }) }
    },
    adoptLog: async name => {
      calls.adopted.push(name)
      return { path: '/work/thesis.md', name: 'thesis.md', text: '# Thesis\n\nWe recruited 48 subjects.\n', format: 'markdown', language: 'en', orphans: [], notices: [] }
    },
    pickMove: async () => '/work/drafts/chapter-1.md',
    openGuide: async which => void calls.pages.push(which),
    figures: async () => ({ sections: [{ title: 'Thesis', level: 1, words: 5 }, ...(options.headings ?? []).map(title => ({ title, level: 2, words: 0 }))], pictures: 2, tables: 1, cited: 3, footnotes: 0 }),
    countSelection: async (text, from, to) => {
      const part = text.slice(from, to)
      return { words: part.split(/\s+/).filter(Boolean).length, chars: { withSpaces: part.length, withoutSpaces: part.replace(/\s/g, '').length } }
    },
    picturesToMove: async () => options.picturesToMove ?? { inside: [], outside: [] },
    moveDocument: async (target, text, pictures) => {
      calls.moved.push(pictures === undefined ? [target, text] : [target, text, pictures])
      return { path: target, name: 'chapter-1.md', text, format: 'markdown', language: 'en', orphans: [], notices: [] }
    },
    newDocument: async path => ({ path, name: 'new.md', text: '', format: 'markdown', language: 'en', orphans: [], notices: [] }),
    saveDocument: async text => {
      // a file someone else wrote is not written over
      if (disk.theirs !== null) return { found: [], changedOutside: true }
      calls.saved.push(text)
      return { found: detect(text, 'typed', 0, text), changedOutside: false }
    },
    documentOnDisk: async () => (disk.theirs === null ? { state: 'same' } : { state: 'changed', text: disk.theirs }),
    reloadDocument: async unsaved => {
      const text = disk.theirs ?? ''
      calls.reloaded.push(unsaved)
      disk.theirs = null
      return text
    },
    keepDocument: async () => {
      calls.kept += 1
      disk.theirs = null
    },
    gitState: async () => repository.state,
    gitSetSidecar: async choice => {
      calls.git.push(`sidecar ${choice}`)
      if (repository.state !== null) repository.state = { ...repository.state, sidecar: choice }
    },
    gitCommit: async (paths, message) => {
      calls.git.push(`commit ${paths.join(' ')} | ${message}`)
      if (repository.state !== null) repository.state = { ...repository.state, changed: repository.state.changed.filter(file => !paths.includes(file.path)), ahead: repository.state.ahead + 1, aiTurns: 0 }
    },
    gitUntrackBuild: async paths => {
      calls.git.push(`untrack ${paths.join(' ')}`)
      if (repository.state !== null) repository.state = { ...repository.state, trackedBuild: [], ahead: repository.state.ahead + 1 }
    },
    gitPull: async () => {
      calls.git.push('pull')
      return repository.pull
    },
    gitPush: async () => {
      calls.git.push('push')
      const commits = repository.state?.ahead ?? 0
      if (repository.push.outcome === 'done' && repository.state !== null) repository.state = { ...repository.state, ahead: 0 }
      return repository.push.outcome === 'done' ? { outcome: 'done', commits } : repository.push
    },
    gitMerge: async () => {
      calls.git.push('merge')
      if (repository.merge.outcome === 'conflicts' && repository.state !== null) repository.state = { ...repository.state, isMerging: true }
      return repository.merge
    },
    gitConflicts: async () => repository.conflicts,
    gitResolve: async (path, takes) => {
      calls.git.push(`resolve ${path} ${takes.join(' ')}`)
      repository.conflicts = repository.conflicts.filter(file => file.path !== path)
    },
    gitAbortMerge: async () => {
      calls.git.push('abort')
      if (repository.state !== null) repository.state = { ...repository.state, isMerging: false }
    },
    gitFinishMerge: async () => {
      calls.git.push('finish')
      if (repository.state !== null) repository.state = { ...repository.state, isMerging: false, behind: 0, ahead: repository.state.ahead + 1 }
    },
    gitStop: async () => void calls.git.push('stop'),
    reportPaste: async (pasted, line, documentText) => {
      calls.pasted.push([pasted, line])
      return detect(pasted, 'paste', line, documentText)
    },
    liveView: async () => ({ ...watch, hints: [...watch.hints], ...pace() }),
    setLive: async (isOn, personas, documentText) => {
      calls.live.push([isOn, personas, documentText])
      Object.assign(watch, { isOn, personas })
    },
    liveReview: async (documentText): Promise<LiveOutcome> => {
      calls.reviewed.push(documentText)
      if (options.review !== undefined) return options.review
      turns.push({ id: `t${turns.length + 1}`, ts: '2026-11-23T10:06:00.000Z', category: 'feedback', asked: 'Live review (reviewer-2) of thesis.md l.4–4', answer: 'reviewer-2 l.4: Why should a reader believe this?', excerpt: 'reviewer-2 l.4: Why should a reader believe this?', model: 'claude-opus-5-5', provider: 'Anthropic', toolsUsed: [], use: '', note: '', isOpen: true, isAiText: false, replyTo: null, persona: 'reviewer-2', who: 'Reviewer #2' })
      watch.hints.unshift({ turn: `t${turns.length}`, persona: 'reviewer-2', who: 'Reviewer #2', line: 4, text: 'Why should a reader believe this?', ts: '2026-11-23T10:06:00.000Z' })
      return { kind: 'reviewed', hints: 1, ts: '2026-11-23T10:06:00.000Z' }
    },
    exportSetup: async () => [{ hasPandoc: options.hasPandoc ?? true, pdfEngines: options.pdfEngines ?? ['typst'], isOwn: true, hasZotero: false, fonts: ['Arial', 'Libertinus Serif', 'Times New Roman'] }, '/work/thesis.pdf', '/work/thesis.docx', exportChoice, book === null ? null : { name: 'book', files: book.files.length, pdf: '/work/book.pdf', docx: '/work/book.docx' }],
    keepExportChoice: async pdf => void (exportChoice = pdf),
    layouts: async () => keptLayouts,
    keepLayout: async (name, pdf) => {
      if (name.includes('/')) throw 'A layout\'s name is made of letters, digits, spaces and a few signs.'
      return (keptLayouts = [...keptLayouts.filter(one => one.name !== name), { name, paper: pdf.paper, layout: pdf.layout }].sort((a, b) => a.name.localeCompare(b.name)))
    },
    removeLayout: async name => (keptLayouts = keptLayouts.filter(one => one.name !== name)),
    // a colleague's file, as the system's dialog would hand it over
    importLayout: async () => {
      keptLayouts = [...keptLayouts, { name: 'Medicine', paper: 'letter', layout: { ...STANDARD_LAYOUT, marginCm: 3.5, twoColumns: true } }]
      return ['Medicine', keptLayouts]
    },
    exportLayout: async name => `/shared/${name}.json`,
    pickExport: async (_format, suggested) => suggested,
    pickWordTemplate: async () => '/templates/faculty.docx',
    previewDocument: async (format, documentText, pdf) => {
      calls.previews.push([format, documentText, pdf])
      return { path: `/tmp/queskat-preview/thesis.${format}`, cited: 2, fromZotero: 0, missing: [], warnings: [], missingFonts: [] }
    },
    exportDocument: async (format, target, documentText, pdf) => {
      calls.exports.push([format, target, documentText])
      calls.pdf.push(pdf)
      // the stand-in computer has the typefaces `exportSetup` lists, and no others
      const here = ['arial', 'libertinus serif', 'times new roman']
      const missingFonts = [...new Set([pdf.layout.font, pdf.layout.headingFont, pdf.layout.codeFont].map(font => font.trim()).filter(font => font !== '' && !here.includes(font.toLowerCase())))]
      return { path: target, cited: 2, fromZotero: 0, missing: ['ghost1999'], warnings: [], missingFonts }
    },
    sources: async () => ({ files: bibFiles, entries: bibFiles.reduce((n, f) => n + f.entries, 0), cited: 2, missing: bibFiles.length > 0 ? ['ghost1999'] : [], checked: refsChecked, style }),
    pickBibliography: async () => '/work/refs.bib',
    pickStyle: async () => options.stylePicked ?? '/work/apa.csl',
    setStyle: async path => {
      if (!path.endsWith('.csl')) throw 'A reference style is a .csl file, as zotero.org/styles has them.'
      style = { path, name: 'apa.csl', title: 'American Psychological Association 7th edition', isFromDocument: false }
    },
    removeStyle: async () => {
      style = null
    },
    addBibliography: async path => {
      bibFiles.push({ path, name: 'refs.bib', format: 'BibTeX', entries: 3, isFromDocument: false })
    },
    removeBibliography: async path => {
      bibFiles = bibFiles.filter(f => f.path !== path)
    },
    searchSources: async query => {
      calls.searched.push(query)
      return { from: 'bibliography', hits: [{ citekey: 'smith2020', title: 'Walking breaks and attention', authors: 'Smith, Lee', year: '2020', doi: '10.1000/walk.2020', file: 'refs.bib' }] }
    },
    checkReferencesPart: async (_text, from, citedOnly) => {
      await options.checkWaits?.()
      const all: CheckedRef[] = [
        { key: 'smith2020', derived: false, file: 'refs.bib', title: 'Walking breaks and attention', year: '2020', doi: '10.1000/walk.2020', status: 'ok' },
        { key: 'lee2021', derived: false, file: 'refs.bib', title: 'Sitting time, measured', year: '2021', doi: '10.1000/sit.2021', status: 'mismatch', found: { doi: '10.1000/sit.2021', title: 'Standing desks in schools', year: '2021' } },
        { key: 'nodoi', derived: false, file: 'refs.bib', title: 'An entry with nothing else', year: '', doi: '', status: 'no_doi', suggestion: '10.1000/entry' },
      ]
      const wanted = citedOnly ? all.slice(0, 1) : all
      // two at a time, as the app takes a few at a time
      refsChecked = { ts: '2026-11-23T10:00:00.000Z', rows: [...(from === 0 ? [] : refsChecked?.rows ?? []), ...wanted.slice(from, from + 2)] }
      return { checked: refsChecked, total: wanted.length }
    },
    // the stand-in reads a plan's goal and points; a plan with a comment is one the fields do not hold
    scope: async documentText => ({
      text: plan,
      template: '## Goal\n\n## Points\n',
      templateDe: '## Ziel\n\n## Kernaussagen\n',
      progress: progress(documentText),
      plan: { goal: /## Goal\n([^#\n]*)/.exec(plan)?.[1] ?? '', sections: [], points: plan.split('\n').filter(line => line.startsWith('- ')).map(line => ({ text: line.slice(2).replace(/^\[x\] /, ''), isTicked: line.startsWith('- [x] ') })) },
      holdsAll: !plan.includes('<!--'),
    }),
    setScopePlan: async fields => {
      plan = `## Goal\n${fields.goal}\n\n## Points\n${fields.points.map(point => `- ${point.isTicked ? '[x] ' : ''}${point.text}`).join('\n')}`
      calls.scope.push(plan)
    },
    setScope: async text => {
      calls.scope.push(text)
      plan = text
    },
    checkPoints: async documentText => {
      calls.checked.push(documentText)
      isChecked = true
      return { covered: 1, partial: 0, missing: 1 }
    },
    commentAiText: async (id, note) => {
      calls.comments.push([id, note])
      aiText.find(row => row.id === id)!.note = note
    },
    savedStates: async () => states.map(({ id, ts, words }) => ({ id, ts, words })),
    savedState: async id => {
      const state = states.find(state => state.id === id)
      if (state === undefined) throw 'That saved state is no longer there.'
      return state.text
    },
    restoreState: async (id, text) => {
      const state = states.find(state => state.id === id)
      if (state === undefined) throw 'That saved state is no longer there.'
      calls.restored.push([id, text])
      // as the app does: the text as it was is one more state, and what was asked after the state no longer counts
      states.unshift({ id: 'before', ts: '2026-11-29T12:00:00.000Z', words: 9, text })
      const setAside = turns.length
      turns.length = 0
      return { text: state.text, setAside }
    },
    hintMarks: async () => ({ ...calls.marks }),
    setHintMarks: async (turn, done) => void (calls.marks[turn] = done),
    stopAnswer: async () => {
      calls.picked.push('stopped')
      release()
    },
    ask: async (input, onEvent: (event: AskEvent) => void) => {
      calls.asked.push(input)
      const id = `t${turns.length + 1}`
      let answer = options.answer ?? 'On line 3: why subjects and not participants?'
      onEvent({ kind: 'started', id })
      onEvent({ kind: 'tool', name: 'read_document' })
      if (options.holdAnswer === true) {
        // an answer that comes in slowly, until the author stops it
        answer = 'Why subjects'
        onEvent({ kind: 'text', text: answer })
        await new Promise<void>(stopped => (release = stopped))
        answer += '\n\n[The answer is incomplete: The author stopped it.]'
        turns.push({ id, ts: '2026-11-23T10:00:00Z', category: 'general', asked: input.text, answer, excerpt: answer, model: 'claude-opus-5-5', provider: 'Anthropic', toolsUsed: [], use: '', note: '', isOpen: true, isAiText: false, replyTo: input.replyTo, persona: input.persona ?? '', who: '' })
        return { id, answer, isAiText: false, refused: 0, cutOff: 'The author stopped it.', withoutTools: false }
      }
      onEvent({ kind: 'text', text: answer })
      turns.push({ id, ts: '2026-11-23T10:00:00Z', category: 'general', asked: input.text, answer, excerpt: answer, model: 'claude-opus-5-5', provider: 'Anthropic', toolsUsed: ['read_document'], use: '', note: '', isOpen: true, isAiText: false, replyTo: input.replyTo, persona: input.persona ?? '', who: experts.find(e => e.id === input.persona)?.name ?? '' })
      return { id, answer, isAiText: false, refused: 0, cutOff: null, withoutTools: options.withoutTools ?? false }
    },
    logView: async text => view(text),
    thread: async id => {
      const out: ThreadMessage[] = []
      for (const turn of turns) {
        if (turn.replyTo !== null) out.push({ id: turn.id, role: 'author', who: 'You', persona: '', ts: turn.ts, text: turn.asked })
        out.push({ id: turn.id, role: 'ai', who: turn.who === '' ? 'Assistant' : turn.who, persona: turn.persona, ts: turn.ts, text: turn.answer })
        if (turn.id === id) break
      }
      return out
    },
    annotate: async (reference, use, note) => {
      calls.annotated.push([reference, use, note])
      if (reference.startsWith('external:')) {
        // a chat kept with a statement of outside use, named by its file
        external = external.map(row => ({ ...row, attachments: row.attachments.map(kept => (`external:${kept.file}` === reference ? { ...kept, use, note } : kept)) }))
        return
      }
      const turn = turns.find(t => t.id === reference)!
      Object.assign(turn, { use, note, isOpen: false })
    },
    party: async () => ({ experts: experts.map(e => ({ ...e })), everyone, sharedPalette: { S: '#f2c9a0' } }),
    setBrief: async (key, body) => {
      calls.party.push(['brief', key, body])
      if (key === 'everyone') everyone = body
      else experts.find(e => e.id === key)!.brief = body
    },
    setMember: async (id, isMember) => {
      calls.party.push(['member', id, isMember])
      experts.find(e => e.id === id)!.isMember = isMember
    },
    addExpert: async (name, role, looksAt) => {
      calls.party.push(['add', name, role, looksAt])
      if (name === 'Reviewer #2') throw 'There is already an expert called “Reviewer #2”, or the name has no letters to make an id from.'
      experts.push({ id: 'health-economist', name, short: name, role, category: 'content', isCustom: true, isMember: true, brief: '', ...figure })
      return 'health-economist'
    },
    exportDisclosure: async o => {
      calls.exported.push(o)
      const paths = disclosurePaths(o)
      paths.forEach(path => disclosureWritten.add(path))
      return { paths, register: '# AI register (disclosure of AI use)' }
    },
    disclosureExisting: async o => disclosurePaths(o).filter(path => disclosureWritten.has(path)),
    confirmReplace: async names => (calls.picked.push(`replace:${names.join(',')}`), replacing.answers.shift() ?? false),
  }
  return { api, calls, disk, repository }
}

test('the author asks, reads the answer, classifies it, and the log shows the choice', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)

  // the document named at start is opened, and nothing waits yet
  expect(await screen.findByText('thesis.md')).toBeTruthy()
  expect(((await screen.findByLabelText('Document')) as HTMLTextAreaElement).value).toContain('48 subjects')
  expect(screen.getByText('saved')).toBeTruthy()

  // the author types on: the question is asked about the text as it is now, saved or not
  await user.type(screen.getByLabelText('Document'), 'More.')
  expect(screen.getByText('not saved')).toBeTruthy()
  await user.type(screen.getByLabelText('Ask the AI'), 'Any feedback?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/why subjects and not participants/)
  expect(calls.asked).toEqual([{ text: 'Any feedback?', replyTo: null, persona: null, documentText: '# Thesis\n\nWe recruited 48 subjects.\nMore.' }])
  expect(calls.saved).toEqual([]) // asking does not save the document

  // a line the answer names leads there in the editor
  await user.click(screen.getByRole('button', { name: 'line 3' }))
  await waitFor(() => expect(lastEditor.jumps).toEqual([3]))

  // one input waits, and the tab says so
  expect(within(screen.getByRole('tab', { name: /Log/ })).getByText('1')).toBeTruthy()
  await user.type(screen.getByLabelText('Comment on this input'), 'my field says subjects')
  await user.click(screen.getByRole('button', { name: '✗ not used' }))
  await waitFor(() => expect(calls.annotated).toEqual([['t1', 'rejected', 'my field says subjects']]))
  await screen.findByText(/decided against it/)
  expect(screen.queryByRole('button', { name: '✓ used' })).toBeNull()

  // a reply continues the thread
  await user.type(screen.getByLabelText('Reply'), 'It is the usual term.')
  await user.click(screen.getByRole('button', { name: 'Reply' }))
  await waitFor(() => expect(calls.asked[1]).toMatchObject({ text: 'It is the usual term.', replyTo: 't1' }))

  // the log lists both, what waits first; the disclosure is written on request
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  const rows = screen.getAllByRole('button').filter(b => b.className === 'turn')
  expect(rows.map(r => r.textContent)).toEqual([expect.stringContaining('• to classify'), expect.stringContaining('✗ not used')])
  await user.click(screen.getByRole('button', { name: 'Disclosure…' }))
  expect(screen.getByText(/One AI input is not classified yet/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Write the disclosure' }))
  await screen.findByText('/work/thesis.ai-register.en.md')
  expect(calls.exported).toEqual([{ language: 'en', format: 'md', withPrompts: false, withAnswers: false, withOutside: false }])
  // it lies beside the document: it can be shown there, and its text copied
  const copied: string[] = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
  // the outcome is a message that names the file and where it lies; it can be shown there
  const message = within(screen.getByRole('dialog', { name: 'Disclosure written' }))
  expect(message.getByText('thesis.ai-register.en.md')).toBeTruthy()
  await user.click(message.getByRole('button', { name: 'Show in its folder' }))
  expect(calls.picked).toEqual(['folder:/work/thesis.ai-register.en.md'])
  // closed, the dialog behind it still holds the text, to read and to copy
  await user.click(message.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog', { name: 'Disclosure written' })).toBeNull()
  expect(screen.getByText('# AI register (disclosure of AI use)')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Copy the text' }))
  await screen.findByText('Copied.')
  expect(copied).toEqual(['# AI register (disclosure of AI use)'])
})

test('saving sends the text as typed, and a refused write is shown in the log', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ refuse: true })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  // the file's name is shown a moment before the text field is there
  await user.type(await screen.findByLabelText('Document'), 'Mine.')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.saved).toEqual(['# Thesis\n\nWe recruited 48 subjects.\nMine.']))
  await screen.findByText('saved')

  await user.type(screen.getByLabelText('Ask the AI'), 'rewrite it')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/why subjects/)
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  expect(screen.getByText('Writes the AI tried and the editor refused')).toBeTruthy()
  expect(screen.getByText(/write_note \.\.\/\.\.\/thesis\.md/)).toBeTruthy()
})

test('until the AI is set up the panel says so and asks nothing', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ isReady: false })
  render(<App api={api} makeEditor={plainEditor} />)
  await screen.findByText(/set it up first/)
  expect(screen.queryByLabelText('Ask the AI')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Open settings' }))
  expect(screen.getByLabelText(/^API key/)).toBeTruthy()
  expect(calls.asked).toEqual([])
})

test('on the first start the author sets up a local model, and is told it is untested and has no tools', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ isReady: false, withoutTools: true, settings: { isFirstRun: true, hasKey: false } })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'Set up the AI' }))

  await user.click(dialog.getByRole('radio', { name: /A model on this computer/ }))
  expect(dialog.queryByLabelText(/^API key/)).toBeNull() // a local model needs no key
  expect(dialog.getByText('Nothing leaves this computer.')).toBeTruthy()

  // a server that is not running is said in plain words; nothing is saved
  await user.click(dialog.getByRole('button', { name: 'LM Studio' }))
  await user.click(dialog.getByRole('button', { name: 'Test the connection' }))
  expect((await dialog.findByRole('alert')).textContent).toContain('Is the local model server running?')

  await user.click(dialog.getByRole('button', { name: 'Ollama' }))
  await user.click(dialog.getByRole('button', { name: 'Test the connection' }))
  await dialog.findByText('Connected: 2 models')
  expect((dialog.getByLabelText(/Model/) as HTMLSelectElement).value).toBe('gemma3:4b')
  expect(dialog.getByText(/not tested for the assist-only rules/)).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.settings).toEqual([[{ backend: 'openai-compatible', model: 'gemma3:4b', baseUrl: 'http://localhost:11434/v1', maxTokens: 0 }, null]]))

  // the window now asks, and says what kind of model answers
  expect(await screen.findByText('untested model')).toBeTruthy()
  expect(screen.getByRole('note').textContent).toMatch(/^Untested model: it may not keep to the assist-only rules/)
  await user.type(screen.getByLabelText('Ask the AI'), 'Any feedback?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/why subjects/)
  expect(screen.getByRole('note').textContent).toContain('This model cannot use tools: your document is sent along with each question')
})

test('a tested model carries no notice, and choosing Claude sends the key to the app only', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(screen.queryByRole('note')).toBeNull()
  expect(screen.queryByText('untested model')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  expect((dialog.getByRole('radio', { name: /Anthropic API key/ }) as HTMLInputElement).checked).toBe(true)
  await user.type(dialog.getByLabelText(/^API key/), 'sk-ant-secret')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.settings).toEqual([[{ backend: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', maxTokens: 0 }, 'sk-ant-secret']]))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.body.textContent).not.toContain('sk-ant-secret')
})

const HINTS = '- Line 3: name the offices.\n- Line 5: needs a source.\n  - a nested point\n\n| Line | Hint |\n|---|---|\n| 3 | subjects → participants |\n| 5 | data is plural |\n\nA closing remark.'

const REVIEW = 'The authors claim novelty. I remain unconvinced.\n\n**Major concerns**\n\n**1. No contribution (l. 1–3)** The aim is to practise. *Which one sentence should a reader keep?*\n\n**2. A judgement without a reason (l. 7)** “that is great”.\n\n**Minor concerns**\n\n- **Compound (l. 3):** one word.\n- **Comma (l. 3):** before “to”.\n\n**Fragen an den Autor**\n\n- Is this an exercise?\n- In which language do you write?\n\n**Recommendation:** major revision.'

test('the main concerns of a review are ticked off like its other hints, and its questions to the author are not', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ answer: REVIEW })
  const { container } = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.type(screen.getByLabelText('Ask the AI'), 'hi')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/major revision/)
  // the two items of the list first, as they were counted before paragraphs were, then the two numbered paragraphs
  const hints = [...container.querySelectorAll('.answer [data-hint]')].sort((a, b) => Number(a.getAttribute('data-hint')) - Number(b.getAttribute('data-hint')))
  expect(hints.map(hint => `${hint.tagName} ${hint.textContent?.slice(0, 12)}`)).toEqual(['LI Compound (l.', 'LI Comma (l. 3)', 'P 1. No contri', 'P 2. A judgeme'])
  expect(screen.getByText('0 of 4 hints done.')).toBeTruthy()
  // a title in bold, the opening line and the recommendation are no hints
  expect(screen.getByText('Major concerns').closest('[data-hint]')).toBeNull()
  expect(screen.getByText(/major revision/).closest('[data-hint]')).toBeNull()
  // a question is answered, not ticked off: no box, and not counted
  const question = screen.getByText('Is this an exercise?').closest('li')!
  expect(question.className).toContain('question')
  expect(question.querySelector('input')).toBeNull()

  // answered where it stands: the answer is kept in what the one who asked is told about the document, and nothing is sent
  await user.click(within(question).getByRole('button', { name: 'Answer' }))
  expect(within(question).getByText(/Nothing is sent now/)).toBeTruthy()
  await user.type(within(question).getByLabelText('Your answer'), 'Yes, an exercise.')
  await user.click(within(question).getByRole('button', { name: 'Keep the answer' }))
  await waitFor(() => expect(calls.party.at(-1)).toEqual(['brief', 'everyone', 'Asked: Is this an exercise?\nMy answer: Yes, an exercise.']))
  expect(await within(question).findByRole('status')).toBeTruthy()
  expect(calls.asked.length).toBe(1)

  await user.click(within(hints[2] as HTMLElement).getByRole('checkbox'))
  await waitFor(() => expect(calls.marks).toEqual({ t1: [2] }))
  expect(container.querySelector('.answer p.done')?.textContent).toContain('No contribution')
  await user.click(screen.getByRole('button', { name: 'Mark all' }))
  await waitFor(() => expect(calls.marks).toEqual({ t1: [0, 1, 2, 3] }))
})

test('each hint of an answer can be ticked off as done, all at once too, and the ticks are kept', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ answer: HINTS })
  const { container, unmount } = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.type(screen.getByLabelText('Ask the AI'), 'hi')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText('A closing remark.')
  // a box for every list item, the nested one too, and for every row below the table's head; none for a paragraph
  const boxes = () => [...container.querySelectorAll<HTMLInputElement>('.answer input.hint-done')]
  expect(boxes().map(box => box.getAttribute('aria-label'))).toEqual(['Hint 1 is done', 'Hint 2 is done', 'Hint 3 is done', 'Hint 4 is done', 'Hint 5 is done'])
  expect(container.querySelectorAll('.answer thead th').length).toBe(3)
  expect(screen.getByText('0 of 5 hints done.')).toBeTruthy()

  const second = screen.getByRole('checkbox', { name: 'Hint 2 is done' })
  await user.click(second)
  // the answer is not built anew by a tick: the box is the one that was pressed, and keeps the cursor
  expect(screen.getByRole('checkbox', { name: 'Hint 2 is done' })).toBe(second)
  expect(document.activeElement).toBe(second)
  await user.click(screen.getByRole('checkbox', { name: 'Hint 4 is done' }))
  await waitFor(() => expect(calls.marks).toEqual({ t1: [1, 3] }))
  expect(screen.getByText('2 of 5 hints done.')).toBeTruthy()
  expect(container.querySelector('.answer li.done')?.textContent).toContain('needs a source')
  expect(container.querySelector('.answer tr.done')?.textContent).toContain('subjects → participants')
  // the nested point is a hint of its own: it is not done because the one above it is
  expect(container.querySelectorAll('.answer li.done').length).toBe(1)

  await user.click(screen.getByRole('checkbox', { name: 'Hint 2 is done' }))
  await waitFor(() => expect(calls.marks).toEqual({ t1: [3] }))
  await user.click(screen.getByRole('button', { name: 'Mark all' }))
  await waitFor(() => expect(calls.marks).toEqual({ t1: [0, 1, 2, 3, 4] }))
  expect(boxes().every(box => box.checked)).toBe(true)
  expect(screen.queryByRole('button', { name: 'Mark all' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Unmark all' }))
  await waitFor(() => expect(calls.marks).toEqual({ t1: [] }))
  expect(boxes().some(box => box.checked)).toBe(false)

  // the document is opened again: what was ticked is ticked
  await user.click(screen.getByRole('checkbox', { name: 'Hint 5 is done' }))
  await waitFor(() => expect(calls.marks).toEqual({ t1: [4] }))
  unmount()
  const again = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  await user.click(again.container.querySelector<HTMLElement>('button.turn')!)
  await screen.findByText('A closing remark.')
  expect([...again.container.querySelectorAll<HTMLInputElement>('.answer input.hint-done')].map(box => box.checked)).toEqual([false, false, false, false, true])
})

test('an answer without lists or tables has nothing to tick, and one that is still being written neither', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ answer: 'One paragraph, no list.' })
  const { container } = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.type(screen.getByLabelText('Ask the AI'), 'hi')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText('One paragraph, no list.')
  expect(container.querySelector('.answer input')).toBeNull()
  expect(screen.queryByText(/hints? done/)).toBeNull()
})

test('HTML in an answer is shown as text, and a web address is not a link', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ answer: 'See <img src=x onerror="window.pwned=1"> and [this page](https://example.org/x).' })
  const { container } = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.type(screen.getByLabelText('Ask the AI'), 'hi')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText('this page')
  expect(container.querySelector('.answer img')).toBeNull()
  expect(container.querySelector('.answer a')).toBeNull()
  expect((window as unknown as { pwned?: number }).pwned).toBeUndefined()
})

test('mentions of a line become jumps, except inside code', () => {
  expect(linkLines('See line 12 and Zeile 3, lines 4–6; not `line 9`.')).toBe('See [line 12](#line-12) and [Zeile 3](#line-3), [lines 4–6](#line-4); not `line 9`.')
  // as models write it: capitalised, inside bold
  expect(linkLines('- **Line 14:** unclear')).toBe('- **[Line 14](#line-14):** unclear')
  expect(linkLines('```\nline 1\n```\nl. 7')).toBe('```\nline 1\n```\n[l. 7](#line-7)')
})

test('the author briefs an expert, asks it for a review, and replies to it', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Experts' }))

  // the party first, the others after; each with its figure
  const names = screen.getAllByRole('listitem').map(item => within(item).getByRole('img').getAttribute('aria-label'))
  expect(names).toEqual(['Reviewer #2', 'The Clinician'])

  await user.type(screen.getByLabelText('Briefing for every expert'), 'A pilot study.')
  await user.click(within(screen.getByLabelText('Briefing for every expert').parentElement!).getByRole('button', { name: 'Save' }))
  const reviewer = within(screen.getAllByRole('listitem')[0]!)
  await user.click(reviewer.getByRole('button', { name: 'Brief' }))
  await user.type(screen.getByLabelText('Briefing for Reviewer #2'), 'Go easy on the sampling.')
  await user.click(within(screen.getByLabelText('Briefing for Reviewer #2').parentElement!).getByRole('button', { name: 'Save' }))
  await within(screen.getAllByRole('listitem')[0]!).findByRole('button', { name: 'Briefed' })
  await user.click(screen.getByLabelText('The Clinician is in the party'))
  await waitFor(() => expect(calls.party).toEqual([['brief', 'everyone', 'A pilot study.'], ['brief', 'reviewer-2', 'Go easy on the sampling.'], ['member', 'clinician', true]]))

  // a review is a logged question to that expert, shown under the expert's name
  await user.click(within(screen.getAllByRole('listitem')[0]!).getByRole('button', { name: 'Ask for a review' }))
  await screen.findByText(/why subjects and not participants/)
  expect(calls.asked[0]).toMatchObject({ text: 'Please review my document.', persona: 'reviewer-2', replyTo: null })
  expect(screen.getByRole('heading', { name: /Reviewer #2/ })).toBeTruthy()

  // the reply goes to the same expert, not to the assistant
  await user.type(screen.getByLabelText('Reply'), 'It is the usual term.')
  await user.click(screen.getByRole('button', { name: 'Reply' }))
  await waitFor(() => expect(calls.asked[1]).toMatchObject({ text: 'It is the usual term.', persona: 'reviewer-2', replyTo: 't1' }))

  // a new question can go to any member of the party, or to the assistant
  await user.click(screen.getByRole('button', { name: 'New question' }))
  const who = screen.getByLabelText('Who to ask') as HTMLSelectElement
  expect([...who.options].map(o => o.text)).toEqual(['Assistant', 'Reviewer #2', 'The Clinician'])
  await user.selectOptions(who, 'clinician')
  await user.type(screen.getByLabelText('Ask the AI'), 'Does this matter to patients?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await waitFor(() => expect(calls.asked[2]).toMatchObject({ persona: 'clinician', replyTo: null }))

  await user.click(screen.getByRole('tab', { name: /Log/ }))
  expect(screen.getAllByText('Reviewer #2').length).toBeGreaterThan(0)
})

test('the author adds an expert of their own, and a name that is taken is refused in plain words', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Experts' }))
  await user.click(screen.getByRole('button', { name: 'New expert…' }))
  expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)

  await user.type(screen.getByLabelText('Name'), 'Reviewer #2')
  await user.type(screen.getByLabelText('Field'), 'x')
  await user.type(screen.getByLabelText('What they look at'), 'y')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  expect((await screen.findByRole('alert')).textContent).toContain('There is already an expert called')
  expect(screen.getAllByRole('listitem').length).toBe(2)

  await user.clear(screen.getByLabelText('Name'))
  await user.type(screen.getByLabelText('Name'), 'The Health Economist')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(screen.getAllByRole('listitem').length).toBe(3))
  expect(calls.party.at(-1)).toEqual(['add', 'The Health Economist', 'x', 'y'])
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByLabelText('Name')).toBeNull() // the form closes once the expert exists
})

test('AI text pasted into the document is logged, said once, and can be commented; the text is left alone', async () => {
  const user = userEvent.setup()
  const answer = 'Participants were randomly assigned to one of the two conditions by a colleague.'
  const { api, calls } = standIn({ answer })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const field = (await screen.findByLabelText('Document')) as HTMLTextAreaElement

  // pasting before anything was asked, or pasting one's own words, says nothing
  await user.click(field)
  await user.paste('My own sentence about the offices.')
  await waitFor(() => expect(calls.pasted.length).toBe(1))
  expect(screen.queryByRole('status')).toBeNull()

  await user.type(screen.getByLabelText('Ask the AI'), 'Write it for me.')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findAllByText(answer)

  await user.click(field)
  await user.paste(`\n${answer}`)
  const notice = await screen.findByRole('status')
  expect(notice.textContent).toContain('Logged: 13 words you pasted match text from an AI answer. Nothing was changed')
  expect(field.value.endsWith(answer)).toBe(true) // nothing blocked, nothing marked
  expect(calls.pasted[1]).toEqual([`\n${answer}`, 4])
  expect(calls.saved).toEqual([]) // reporting a paste does not save the document

  await user.click(within(notice).getByRole('button', { name: 'Show in the log' }))
  expect(screen.queryByRole('status')).toBeNull()
  const row = within(screen.getByRole('heading', { name: 'AI text that entered your document' }).parentElement!).getAllByRole('listitem').at(-1)!
  expect(row.textContent).toContain('pasted · 13 words · word for word')
  expect(row.textContent).toContain('Still in your text')
  expect(row.textContent).toContain('from the answer to “Write it for me.”')
  await user.click(within(row).getByRole('button', { name: 'line 4' }))
  expect(lastEditor.jumps).toEqual([4])

  await user.type(within(row).getByLabelText(/^Comment on/), 'A placeholder.')
  await user.click(within(row).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.comments).toEqual([['a1', 'A placeholder.']]))

  // the author rewrites the passage: the entry stays and says so; saving finds nothing new
  await user.clear(field)
  await user.type(field, 'A colleague drew lots.')
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.getByText(/No longer in your text/)).toBeTruthy())
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByDisplayValue('A placeholder.')).toBeTruthy() // the comment is kept
})

test('with live review on, a pause in writing sends the text for hints; off, nothing is sent', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const field = (await screen.findByLabelText('Document')) as HTMLTextAreaElement

  // off: the author writes and pauses, and nothing is sent
  await user.type(field, 'First.')
  await new Promise(resolve => setTimeout(resolve, 80))
  expect(calls.reviewed).toEqual([])

  await user.click(screen.getByRole('tab', { name: /^Live/ }))
  expect(screen.getByText(/the paragraphs you change are sent to the AI once you pause/)).toBeTruthy()
  expect(screen.getByText('Turn live review on to get hints while you write.')).toBeTruthy()
  // who watches is the author's choice, from the party
  expect(screen.queryByLabelText(/The Clinician/)).toBeNull()
  await user.click(screen.getByLabelText('Live review'))
  await waitFor(() => expect(calls.live).toEqual([[true, ['reviewer-2'], '# Thesis\n\nWe recruited 48 subjects.\nFirst.']]))

  // on: nothing while the author is writing, one review once they pause
  await user.click(screen.getByRole('tab', { name: 'Ask' }))
  await user.type(field, ' Breaks help everyone.')
  expect(calls.reviewed).toEqual([])
  await waitFor(() => expect(calls.reviewed).toEqual(['# Thesis\n\nWe recruited 48 subjects.\nFirst. Breaks help everyone.']))
  expect(calls.saved).toEqual([]) // a review does not save the document

  // the hint is announced on the tab, shown with who gave it, and leads to its line and its logged turn
  const tab = await screen.findByRole('tab', { name: /^Live review\s*1/ })
  await user.click(tab)
  expect(screen.getByRole('tab', { name: /^Live/ }).textContent).toBe('Live review')
  expect(screen.getByText('Why should a reader believe this?')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toMatch(/^1 hint at /)
  await user.click(screen.getByRole('button', { name: 'line 4' }))
  expect(lastEditor.jumps).toEqual([4])
  // a hint that is not classified counts among what waits in the log
  expect(screen.getByRole('tab', { name: /^Log/ }).textContent).toContain('1')
  // the choices stand at the hint, the same as under any answer; replying is the second, named way
  const run = within(screen.getByText('Why should a reader believe this?').closest('li.run') as HTMLElement)
  await user.click(run.getByRole('button', { name: /adapted|changed/ }))
  await waitFor(() => expect(calls.annotated.at(-1)?.slice(0, 2)).toEqual([calls.annotated.at(-1)![0], 'adapted']))
  await user.click(run.getByRole('button', { name: 'Reply to this hint' }))
  expect(await screen.findByLabelText('Reply')).toBeTruthy()

  // turned off again: writing on sends nothing more
  await user.click(screen.getByRole('tab', { name: /^Live/ }))
  await user.click(screen.getByLabelText('Live review'))
  await waitFor(() => expect(calls.live.at(-1)![0]).toBe(false))
  await user.type(field, ' More.')
  await new Promise(resolve => setTimeout(resolve, 80))
  expect(calls.reviewed.length).toBe(1)
})

test('a review that comes too soon is asked for again later, and a failed one is said plainly', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB }, review: { kind: 'wait', ms: 40 } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: /^Live/ }))
  await user.click(screen.getByLabelText('Live review'))
  await user.type(screen.getByLabelText('Document'), 'More words here.')
  await waitFor(() => expect(calls.reviewed.length).toBe(1))
  expect((await screen.findByRole('status')).textContent).toBe('waiting: at most one review every minute')
  await waitFor(() => expect(calls.reviewed.length).toBeGreaterThan(1))
})

test('a plan is edited as text when the author wants that, and always when it says more than the fields hold', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Plan' }))
  await user.click(await screen.findByRole('button', { name: 'Make a plan' }))
  const dialog = () => within(screen.getByRole('dialog', { name: 'Your plan' }))

  // the text is the second way: what the plan starts from, with how each part is written beside it
  await user.click(dialog().getByRole('button', { name: 'Edit as text' }))
  const field = dialog().getByLabelText('Your plan as text') as HTMLTextAreaElement
  expect(field.value).toBe('## Goal\n\n## Points\n')
  expect(dialog().getByText(/One line for each thing the text must say/)).toBeTruthy()
  await user.click(dialog().getByRole('button', { name: 'Back to the fields' }))
  expect(dialog().getByLabelText('Goal')).toBeTruthy()
  await user.click(dialog().getByRole('button', { name: 'Edit as text' }))
  await user.type(dialog().getByLabelText('Your plan as text'), '- Breaks help\n<!-- ask Lee -->')
  await user.click(dialog().getByRole('button', { name: 'Save the plan' }))
  await waitFor(() => expect(calls.scope).toEqual(['## Goal\n\n## Points\n- Breaks help\n<!-- ask Lee -->']))

  // a comment is nothing the fields hold: this plan opens as text, says why, and offers no fields that would drop it
  await user.click(await screen.findByRole('button', { name: 'Edit the plan' }))
  expect((dialog().getByLabelText('Your plan as text') as HTMLTextAreaElement).value).toContain('<!-- ask Lee -->')
  expect(dialog().getByText(/says more than the fields hold/)).toBeTruthy()
  expect(dialog().queryByRole('button', { name: 'Back to the fields' })).toBeNull()
  // cancelled, it stays as it was
  await user.click(dialog().getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(calls.scope.length).toBe(1)
})

test('the author makes a plan, sees how far the text is, and has the points checked', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB }, headings: ['Methods', 'Results'] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Plan' }))

  // no plan: an invitation, and a dialog with a field for each part of the plan, not a format to type
  await user.click(await screen.findByRole('button', { name: 'Make a plan' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Your plan' }))
  await user.type(dialog.getByLabelText('Goal'), 'Show it.')
  expect((dialog.getByLabelText('Words') as HTMLInputElement).type).toBe('number')
  expect((dialog.getByLabelText('Deadline') as HTMLInputElement).type).toBe('date')
  await user.click(dialog.getByRole('button', { name: 'Add a point' }))
  await user.type(within(dialog.getByRole('group', { name: 'Point 1' })).getByLabelText('What the text must say'), '48 people in two offices')
  await user.click(dialog.getByRole('button', { name: 'Add a point' }))
  await user.type(within(dialog.getByRole('group', { name: 'Point 2' })).getByLabelText('What the text must say'), 'Breaks help')
  // the headings of the text are offered as sections; a lone title above them is no section, and none is taken twice
  await user.click(dialog.getByRole('button', { name: 'Take the headings of your text' }))
  expect(dialog.getByText('2 headings taken.')).toBeTruthy()
  expect((within(dialog.getByRole('group', { name: 'Section 2' })).getByLabelText('Heading of the section') as HTMLInputElement).value).toBe('Results')
  await user.click(dialog.getByRole('button', { name: 'Take the headings of your text' }))
  expect(dialog.getByText('No heading that the plan does not name yet.')).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Remove Methods' }))
  await user.click(dialog.getByRole('button', { name: 'Remove Results' }))
  // a section's name is what the plan is read by: a wrong one is marked at its field, and the plan is not saved with it
  await user.click(dialog.getByRole('button', { name: 'Add a section' }))
  const section = within(dialog.getByRole('group', { name: 'Section 1' }))
  await user.type(section.getByLabelText('Heading of the section'), 'Part 1: Aim')
  expect(section.getByRole('alert').textContent).toBe('A name without a colon, please: the plan is read by it.')
  expect((dialog.getByRole('button', { name: 'Save the plan' }) as HTMLButtonElement).disabled).toBe(true)
  await user.click(section.getByRole('button', { name: 'Remove Part 1: Aim' }))
  await user.click(dialog.getByRole('button', { name: 'Save the plan' }))
  await waitFor(() => expect(calls.scope).toEqual(['## Goal\nShow it.\n\n## Points\n- 48 people in two offices\n- Breaks help']))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  // progress against the plan, before any check
  expect(await screen.findByText('20 %')).toBeTruthy()
  expect(screen.getByText(/12 days left/)).toBeTruthy()
  expect((screen.getByLabelText('Words') as HTMLProgressElement).max).toBe(100)
  expect(screen.getByText(/7 of 50 words · draft · 1 marker/)).toBeTruthy()
  expect(screen.getAllByText('· not checked').length).toBe(2)
  expect(calls.checked).toEqual([])

  // the check is the author's click; it says what it sends, and its result shows per point
  expect(screen.getByText(/sends your plan's points and the document to the AI/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Check the points' }))
  expect((await screen.findByRole('status')).textContent).toBe('1 covered, 0 partly, 1 missing')
  expect(calls.checked).toEqual(['# Thesis\n\nWe recruited 48 subjects.\n'])
  expect(screen.getByText('✓ covered')).toBeTruthy()
  expect(screen.getByText('○ missing')).toBeTruthy()
  expect(screen.getByText('40 %')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'line 3' }))
  expect(lastEditor.jumps).toEqual([3])

  // the progress follows the text as the author writes
  await user.type(screen.getByLabelText('Document'), 'Six more words in the text.')
  await waitFor(() => expect(screen.getByText(/12 of 100/)).toBeTruthy())
})

test('the author adds a bibliography, finds a reference and has the references checked', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Sources' }))

  // nothing yet: how to get a bibliography, and nothing to check
  expect(await screen.findByText(/No bibliography yet/)).toBeTruthy()
  // the text cites all the same, and the author is told what happens to those citations
  expect(screen.getByRole('note').textContent).toMatch(/^Your text cites 2 references, and there is no bibliography file\./)
  expect((screen.getByRole('button', { name: 'Check the references' }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText('There is nothing to check until a bibliography file is added above.')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Add a bibliography file' }))
  expect(await screen.findByText('BibTeX, 3 references')).toBeTruthy()
  // a key the document cites and the file does not hold is named
  expect(screen.getByText('@ghost1999')).toBeTruthy()

  await user.type(screen.getByLabelText('Search your references'), 'walking{Enter}')
  expect(await screen.findByText(/Zotero is not running/)).toBeTruthy()
  expect(calls.searched).toEqual(['walking'])
  // the key is a thing of its own: a click copies it, and nothing else of the hit comes along
  await user.click(screen.getByRole('button', { name: '@smith2020' }))
  expect(await navigator.clipboard.readText()).toBe('@smith2020')
  expect(screen.getByText('copied')).toBeTruthy()
  // the key goes into the text where the cursor is, by the author's click
  await user.click(screen.getByRole('button', { name: 'Cite' }))
  expect((screen.getByLabelText('Document') as HTMLTextAreaElement).value).toContain('[@smith2020]')

  // the check: what needs a look comes first, and a suggested DOI is not called verified
  // what the document cites is the check on offer; all of the file is the second choice
  expect(screen.getByRole('button', { name: 'Check the 1 cited reference' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Check all 3' }))
  expect((await screen.findByText(/1 fine, 1 to look at, 1 without a DOI/)).getAttribute('role')).toBe('status')
  const verdicts = Array.from(document.querySelectorAll('.refs .verdict')).map(v => v.textContent)
  expect(verdicts).toEqual(['the DOI belongs to something else', 'no DOI', 'DOI and title agree'])
  expect(screen.getByText(/Crossref has: Standing desks in schools/)).toBeTruthy()
  expect(screen.getByText(/Check it yourself before you use it/)).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Check the 1 cited reference' }))
  await waitFor(() => expect(document.querySelectorAll('.refs .verdict').length).toBe(1))

  await user.click(screen.getByRole('button', { name: 'Take off the list' }))
  expect(await screen.findByText(/No bibliography yet/)).toBeTruthy()
})

test('a running check of the references shows how far it is and can be stopped, keeping what it found', async () => {
  const user = userEvent.setup()
  const steps: (() => void)[] = []
  const { api } = standIn({ checkWaits: () => new Promise<void>(go => steps.push(go)) })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Sources' }))
  await user.click(await screen.findByRole('button', { name: 'Add a bibliography file' }))
  await user.click(await screen.findByRole('button', { name: 'Check all 3' }))

  // at work: said in words, counted, and not a greyed button
  const sign = await screen.findByText('Checking against Crossref…')
  expect(sign.closest('[role="status"]')?.textContent).toContain('0 of 3')
  expect(screen.queryByRole('button', { name: 'Check all 3' })).toBeNull()
  // nothing is done yet: the line keeps moving, and no bar stands at nothing
  expect(document.querySelector('.working .working-line')).toBeTruthy()
  expect(screen.queryByRole('progressbar')).toBeNull()

  // stopped between two steps: the step under way ends and what it found is kept, the rest is not asked for
  await user.click(screen.getByRole('button', { name: 'Stop' }))
  steps.shift()!()
  expect(await screen.findByText('Stopped: 2 of 3 checked. What was found is below.')).toBeTruthy()
  expect(document.querySelectorAll('.refs .verdict').length).toBe(2)
  expect(screen.getByRole('button', { name: 'Check all 3' })).toBeTruthy()
  expect(steps.length).toBe(0)
})

test('the author exports the document as it is in the editor, and is told which keys were not found', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.type(screen.getByLabelText('Document'), ' Not saved yet.')
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  expect(await screen.findByText(/Zotero with Better BibTeX is not running/)).toBeTruthy()
  await user.selectOptions(screen.getByLabelText('Format'), 'docx')
  await user.click(screen.getByRole('button', { name: 'Export' }))
  const status = await screen.findByRole('status')
  expect(status.textContent).toContain('/work/thesis.docx')
  expect(status.textContent).toContain('Not found anywhere, and left as they are in the text: @ghost1999.')
  // the outcome is a message of its own, named after what was done, and not a paragraph in the form
  const message = within(screen.getByRole('dialog', { name: 'Exported' }))
  expect(message.getByText('thesis.docx')).toBeTruthy()
  // the file just written can be opened and found from here
  await user.click(message.getByRole('button', { name: 'Open' }))
  await user.click(message.getByRole('button', { name: 'Show in its folder' }))
  expect(calls.picked).toEqual(['open:/work/thesis.docx', 'folder:/work/thesis.docx'])
  // back to the form for another export, or closed: then the export is closed with it
  await user.click(message.getByRole('button', { name: 'Export once more…' }))
  expect(screen.queryByRole('dialog', { name: 'Exported' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Export the document' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await user.click(within(await screen.findByRole('dialog', { name: 'Exported' })).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  calls.exports.length = 1
  expect(calls.exports.length).toBe(1)
  const [format, target, exportedText] = calls.exports[0]!
  expect([format, target]).toEqual(['docx', '/work/thesis.docx'])
  expect(exportedText).toContain('Not saved yet.')
  expect(calls.saved).toEqual([])
})

test('without pandoc the export says what to install and does not try', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ hasPandoc: false })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  expect(await screen.findByText(/pandoc was not found/)).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(true)
  expect(calls.exports).toEqual([])
})

/** An empty storage for this window, as a fresh install has it. */
function windowStorage() {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) })
}

/** The preferences of an author who added the tabs that are out of the row as standard. */
const EVERY_TAB: Preferences = { ...STANDARD, hiddenTabs: [] }

const STANDARD_LAYOUT: PdfChoice['layout'] = { font: '', headingFont: '', codeFont: '', fontSize: null, marginCm: null, marginTopCm: null, marginBottomCm: null, marginLeftCm: null, marginRightCm: null, twoSided: false, lineSpacing: null, twoColumns: false, pageNumbers: null, noNumberOnFirstPage: false, indent: false, ragged: false, numbered: false }

test('the type and layout of a PDF can be set as a call for papers asks, are remembered, and the front matter comes first', async () => {
  const user = userEvent.setup()
  windowStorage()
  const { api, calls } = standIn({ pdfEngines: ['typst', 'pdflatex'] })
  const { unmount } = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  // closed until something is set: the standard needs no attention
  const layout = (await screen.findByText('Type and layout')).closest('details')!
  expect(layout.open).toBe(false)
  await user.click(screen.getByText('Type and layout'))

  await user.type(screen.getByLabelText('Typeface of the text'), 'Times New Roman')
  await user.selectOptions(screen.getByLabelText('Size'), '12')
  await user.selectOptions(screen.getByLabelText('Margins'), '2.5')
  await user.selectOptions(screen.getByLabelText('Line spacing'), '1.5')
  await user.click(screen.getByLabelText(/Indent the first line/))
  await user.click(screen.getByLabelText(/Number the headings/))
  expect(screen.getByText(/Type and layout · set by you/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await screen.findByRole('status')
  expect(calls.pdf[0]?.layout).toEqual({ ...STANDARD_LAYOUT, font: 'Times New Roman', fontSize: 12, marginCm: 2.5, lineSpacing: 1.5, indent: true, numbered: true })

  // a typeface the computer does not have, and an engine that cannot use the system's typefaces, are said
  expect(screen.queryByText(/not among the typefaces/)).toBeNull()
  await user.type(screen.getByLabelText('Typeface of the text'), ' Extra')
  expect(screen.getByText(/“Times New Roman Extra” is not among the typefaces/)).toBeTruthy()
  await user.selectOptions(screen.getByLabelText('Typeset with'), 'pdflatex')
  expect(screen.getByText(/pdfLaTeX cannot use the typefaces of your system/)).toBeTruthy()
  unmount()

  // next time the layout is still there, and the part is open because something is set
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  expect(((await screen.findByLabelText('Margins')) as HTMLSelectElement).value).toBe('2.5')
  expect((await screen.findByText(/Type and layout/)).closest('details')!.open).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Back to the standard' }))
  expect((screen.getByLabelText('Margins') as HTMLSelectElement).value).toBe('')
  expect((screen.getByLabelText(/Indent the first line/) as HTMLInputElement).checked).toBe(false)
})

test('a project keeps its own layout, and a project without one starts from what was chosen last on this computer', async () => {
  const user = userEvent.setup()
  windowStorage()
  // chosen in some other project on this computer
  localStorage.setItem('queskat.pdf', JSON.stringify({ engine: null, paper: 'letter', layout: { ...STANDARD_LAYOUT, marginCm: 4 } }))
  const first = standIn()
  const { unmount } = render(<App api={first.api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  expect(((await screen.findByLabelText('Margins')) as HTMLSelectElement).value).toBe('4')
  // what is set now is kept with the project, not only in the window
  await user.selectOptions(screen.getByLabelText('Margins'), '2.5')
  expect((await first.api.exportSetup())[3]?.layout.marginCm).toBe(2.5)
  unmount()

  // a project with a layout of its own shows that one, whatever this computer chose last
  const own = standIn({ exportChoice: { engine: null, paper: 'a4', layout: { ...STANDARD_LAYOUT, marginCm: 3, numbered: true }, wordTemplate: '' } })
  render(<App api={own.api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  await waitFor(() => expect((screen.getByLabelText('Margins') as HTMLSelectElement).value).toBe('3'))
  expect((screen.getByLabelText('Paper') as HTMLSelectElement).value).toBe('a4')
  expect((screen.getByLabelText(/Number the headings/) as HTMLInputElement).checked).toBe(true)
})

test('headings, code, single sides, columns and page numbers can be set, and what the computer lacks or LaTeX needs is said', async () => {
  const user = userEvent.setup()
  windowStorage()
  const { api, calls } = standIn({ pdfEngines: ['typst', 'xelatex'] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  await user.click(await screen.findByText('Type and layout'))

  await user.type(screen.getByLabelText('Typeface of the headings'), 'Arial')
  await user.type(screen.getByLabelText('Typeface of code'), 'Fira Code')
  await user.selectOptions(screen.getByLabelText('Size'), '14')
  // no number on the first page needs numbers that are placed here
  expect((screen.getByLabelText('No number on the first page') as HTMLInputElement).disabled).toBe(true)
  await user.selectOptions(screen.getByLabelText('Page numbers'), 'top-outer')
  await user.click(screen.getByLabelText('No number on the first page'))
  await user.click(screen.getByLabelText('Two columns'))
  // the sides are called by what they are on the page
  await user.click(screen.getByText('A margin of its own for single sides'))
  await user.type(screen.getByLabelText('Left (cm)'), '3.5')
  await user.click(screen.getByLabelText(/Two-sided/))
  expect(screen.getByLabelText('Inside (cm)')).toBeTruthy()
  expect(within(screen.getByLabelText('Page numbers')).getByRole('option', { name: 'At the top, outside' })).toBeTruthy()

  // only the typeface this computer does not have is named; a size LaTeX's classes lack is explained once LaTeX is chosen
  expect(screen.getByText(/“Fira Code” is not among the typefaces/)).toBeTruthy()
  expect(screen.queryByText(/“Arial” is not among/)).toBeNull()
  expect(screen.queryByText(/KOMA-Script/)).toBeNull()
  await user.selectOptions(screen.getByLabelText('Typeset with'), 'xelatex')
  expect(screen.getByText(/KOMA-Script/)).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Export' }))
  await screen.findByRole('status')
  // after the export, too: this PDF does not have the typeface it was meant to have
  expect(within(screen.getByRole('status')).getByText(/This computer does not have “Fira Code”/)).toBeTruthy()
  expect(calls.pdf[0]?.layout).toEqual({ ...STANDARD_LAYOUT, headingFont: 'Arial', codeFont: 'Fira Code', fontSize: 14, pageNumbers: 'top-outer', noNumberOnFirstPage: true, twoColumns: true, marginLeftCm: 3.5, twoSided: true })
})

test('a Word file takes the layout as its styles, or a template of the author\'s in its place', async () => {
  const user = userEvent.setup()
  windowStorage()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  await user.selectOptions(await screen.findByLabelText('Format'), 'docx')
  // the same layout as for a PDF, without what Word sets itself
  expect(screen.getByText(/gets the paper and what is set under/)).toBeTruthy()
  await user.click(screen.getByText('Type and layout'))
  await user.selectOptions(screen.getByLabelText('Margins'), '2.5')
  expect(screen.queryByLabelText(/Ragged right/)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await screen.findByRole('status')
  expect(calls.exports[0]?.slice(0, 2)).toEqual(['docx', '/work/thesis.docx'])
  expect(calls.pdf[0]).toMatchObject({ wordTemplate: '', layout: { marginCm: 2.5 } })

  // a template of the author's: named, kept with the project, and the layout steps back
  await user.click(screen.getByRole('button', { name: 'Choose a Word template…' }))
  expect(await screen.findByText('faculty.docx')).toBeTruthy()
  expect(screen.getByText(/come from your template/)).toBeTruthy()
  expect(screen.queryByText(/^Type and layout/)).toBeNull()
  expect((await api.exportSetup())[3]?.wordTemplate).toBe('/templates/faculty.docx')
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await waitFor(() => expect(calls.pdf[1]?.wordTemplate).toBe('/templates/faculty.docx'))
  // a PDF still has its layout; taking the template off brings it back for Word
  await user.selectOptions(screen.getByLabelText('Format'), 'pdf')
  expect(screen.getByText(/^Type and layout/)).toBeTruthy()
  await user.selectOptions(screen.getByLabelText('Format'), 'docx')
  await user.click(screen.getByRole('button', { name: 'Take it off' }))
  expect(screen.getByText(/^Type and layout/)).toBeTruthy()
})

test('a layout is kept under a name, used again, passed on as a file and taken in from one', async () => {
  const user = userEvent.setup()
  windowStorage()
  const { api, calls } = standIn({ keptLayouts: [{ name: 'Abstract', paper: 'a4', layout: { ...STANDARD_LAYOUT, fontSize: 10, twoColumns: true } }] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  await user.click(await screen.findByText('Type and layout'))

  // set one by hand and keep it; a name that cannot be a file's is refused and said
  await user.selectOptions(screen.getByLabelText('Margins'), '2.5')
  await user.click(screen.getByRole('button', { name: 'Keep this layout…' }))
  await user.type(screen.getByLabelText('Name of the layout'), 'a/b')
  await user.click(screen.getByRole('button', { name: 'Keep' }))
  expect((await screen.findByRole('alert')).textContent).toContain('name is made of letters')
  await user.clear(screen.getByLabelText('Name of the layout'))
  await user.type(screen.getByLabelText('Name of the layout'), 'Thesis')
  await user.click(screen.getByRole('button', { name: 'Keep' }))
  await waitFor(() => expect((screen.getByLabelText('Kept layouts') as HTMLSelectElement).value).toBe('Thesis'))
  expect(screen.queryByRole('alert')).toBeNull()

  // another kept one sets the paper and the whole layout, and the project keeps it
  await user.selectOptions(screen.getByLabelText('Kept layouts'), 'Abstract')
  expect((screen.getByLabelText('Size') as HTMLSelectElement).value).toBe('10')
  expect((screen.getByLabelText('Margins') as HTMLSelectElement).value).toBe('')
  expect((screen.getByLabelText('Two columns') as HTMLInputElement).checked).toBe(true)
  expect((await api.exportSetup())[3]?.layout.fontSize).toBe(10)

  // passed on as a file, and one from a colleague taken in and used at once
  await user.click(screen.getByRole('button', { name: 'Save “Abstract” as a file to pass on…' }))
  expect((await screen.findByText(/Saved as/)).textContent).toContain('/shared/Abstract.json')
  await user.click(screen.getByRole('button', { name: 'From a file…' }))
  await waitFor(() => expect((screen.getByLabelText('Kept layouts') as HTMLSelectElement).value).toBe('Medicine'))
  expect((screen.getByLabelText('Margins') as HTMLSelectElement).value).toBe('3.5')
  expect((screen.getByLabelText('Paper') as HTMLSelectElement).value).toBe('letter')
  await user.click(screen.getByRole('button', { name: 'Remove “Medicine”' }))
  await waitFor(() => expect(within(screen.getByLabelText('Kept layouts')).queryByRole('option', { name: 'Medicine' })).toBeNull())
  // removing a kept layout does not change what is set
  expect((screen.getByLabelText('Margins') as HTMLSelectElement).value).toBe('3.5')
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await screen.findByText(/Written to/)
  expect(calls.pdf[0]).toMatchObject({ paper: 'letter', layout: { marginCm: 3.5, twoColumns: true } })
})

test('a preview sets the document with the layout as it is now and opens it, without writing an export', async () => {
  const user = userEvent.setup()
  windowStorage()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  await user.click(await screen.findByText('Type and layout'))
  await user.selectOptions(screen.getByLabelText('Margins'), '3')
  await user.click(screen.getByRole('button', { name: 'Preview' }))
  expect((await screen.findByRole('status')).textContent).toContain('nothing was written beside your document')
  // the temporary file is opened; no export was made and no place was asked for
  expect(calls.previews.map(([format, , pdf]) => [format, pdf.layout.marginCm])).toEqual([['pdf', 3]])
  expect(calls.picked).toEqual(['open:/tmp/queskat-preview/thesis.pdf'])
  expect(calls.exports).toEqual([])
  // a change makes the preview old: its note goes
  await user.selectOptions(screen.getByLabelText('Margins'), '2')
  expect(screen.queryByRole('status')).toBeNull()
  // a Word file can be looked at the same way
  await user.selectOptions(screen.getByLabelText('Format'), 'docx')
  await user.click(screen.getByRole('button', { name: 'Preview' }))
  await waitFor(() => expect(calls.picked[1]).toBe('open:/tmp/queskat-preview/thesis.docx'))
})

test('the layout a document sets in its front matter is named', () => {
  expect(layoutInFrontMatter('---\ntitle: Thesis\nfontsize: 12pt\ngeometry: margin=3cm\nlinestretch: 1.5\n---\n\n# Text\n\nfontsize: no\n')).toEqual(['fontsize', 'geometry', 'linestretch'])
  expect(layoutInFrontMatter('---\nclassoption: twocolumn\nheader-includes: |\n  \\usepackage{x}\nmonofont: Menlo\n---\n')).toEqual(['classoption', 'header-includes', 'monofont'])
  expect(layoutInFrontMatter('# No front matter\n\nfontsize: 12pt\n')).toEqual([])
})

test('a PDF is set with Typst on the chosen paper, and an installed LaTeX can be chosen and is remembered', async () => {
  const user = userEvent.setup()
  windowStorage()
  const { api, calls } = standIn({ pdfEngines: ['typst', 'xelatex'] })
  const { unmount } = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))

  // the standard: Typst
  expect(((await screen.findByLabelText('Typeset with')) as HTMLSelectElement).value).toBe('typst')
  await user.selectOptions(screen.getByLabelText('Paper'), 'letter')
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await screen.findByRole('status')
  expect(calls.pdf).toEqual([{ engine: 'typst', paper: 'letter', layout: STANDARD_LAYOUT, wordTemplate: '' }])

  // the author's own LaTeX
  await user.selectOptions(screen.getByLabelText('Typeset with'), 'xelatex')
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await waitFor(() => expect(calls.pdf[1]).toEqual({ engine: 'xelatex', paper: 'letter', layout: STANDARD_LAYOUT, wordTemplate: '' }))
  // a Word file has the paper too, and no typesetter
  await user.selectOptions(screen.getByLabelText('Format'), 'docx')
  expect((screen.getByLabelText('Paper') as HTMLSelectElement).value).toBe('letter')
  expect(screen.queryByLabelText('Typeset with')).toBeNull()
  unmount()

  // next time the choice is still there
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  expect(((await screen.findByLabelText('Typeset with')) as HTMLSelectElement).value).toBe('xelatex')
  expect((screen.getByLabelText('Paper') as HTMLSelectElement).value).toBe('letter')
  vi.unstubAllGlobals()
})

test('with Typst alone there is nothing to choose but the paper', async () => {
  const user = userEvent.setup()
  windowStorage()
  // a system set to German: A4
  vi.stubGlobal('navigator', { ...navigator, language: 'de-DE' })
  // the editor's own words stay English here; what follows the system is the paper
  const { api } = standIn({ settings: { preferences: { ...STANDARD, interfaceLanguage: 'en' } } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  expect(((await screen.findByLabelText('Paper')) as HTMLSelectElement).value).toBe('a4')
  expect(screen.queryByLabelText('Typeset with')).toBeNull()
  vi.unstubAllGlobals()
})

test('Claude Code is chosen without a key or an address, and the dialog says whose sign-in is used', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('radio', { name: /Claude Code on this computer/ }))
  expect(dialog.queryByLabelText(/^API key/)).toBeNull()
  expect(dialog.queryByLabelText(/Address of the API/)).toBeNull()
  expect(dialog.getByText(/The editor does not see or store that sign-in/)).toBeTruthy()
  expect((dialog.getByLabelText(/^Model/) as HTMLInputElement).value).toBe('sonnet')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.settings).toEqual([[{ backend: 'claude-code', model: 'sonnet', baseUrl: '', maxTokens: 0 }, null]]))
})

test('Cmd or Ctrl with F opens the find bar, wherever the cursor is', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByPlaceholderText(/Ask about your text/))
  await user.keyboard('{Control>}f{/Control}')
  expect(lastEditor.finds).toEqual([1])
})

test('a picture from the clipboard is saved beside the document and named in the text, and is not taken for pasted text', async () => {
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  act(() => lastEditor.picture(new File([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], 'image.png', { type: 'image/png' })))
  await waitFor(() => expect(lastEditor.pictures).toEqual(['images/picture-2026-11-27.png']))
  expect(calls.pictures).toEqual(['pasted png of 7 bytes'])
  expect(calls.pasted).toEqual([])
  // a kind the export cannot use is refused in plain words, and nothing is written
  act(() => lastEditor.picture(new File([new Uint8Array([1])], 'photo.heic', { type: 'image/heic' })))
  expect((await screen.findByRole('alert')).textContent).toContain('“image/heic” cannot be used by the export')
  expect(lastEditor.pictures.length).toBe(1)
})

test('pictures dropped on the window go where they are dropped, and one outside the folder is asked about with a folder to name', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // while the files are held over the window, the text shows where they would go
  act(() => dragFiles({ x: 300, y: 200 }))
  act(() => dragFiles(null))
  expect(lastEditor.drops).toEqual([{ x: 300, y: 200 }, null])
  act(() => dropFiles(['/work/figures/plot.png', '/home/me/logo.png'], 320, 240))
  await waitFor(() => expect(lastEditor.pictures).toEqual(['figures/plot.png']))
  expect(lastEditor.cursors).toEqual([[320, 240]])
  const dialog = within(await screen.findByRole('dialog', { name: 'Where the picture lies' }))
  const folder = dialog.getByLabelText(/Folder for this project/) as HTMLInputElement
  expect(folder.value).toBe('images')
  await user.clear(folder)
  expect((dialog.getByRole('button', { name: 'Copy it beside the document' }) as HTMLButtonElement).disabled).toBe(true)
  await user.type(folder, 'figures')
  await user.click(dialog.getByRole('button', { name: 'Copy it beside the document' }))
  await waitFor(() => expect(lastEditor.pictures).toEqual(['figures/plot.png', 'figures/logo.png']))
  expect(calls.pictures).toEqual(['copied /home/me/logo.png'])
  // the folder is the project's from now on: the next question starts with it
  act(() => dropFiles(['/home/me/other.png'], 10, 10))
  expect(((await screen.findByLabelText(/Folder for this project/)) as HTMLInputElement).value).toBe('figures')
})

test('a document that names pictures from its folder asks what becomes of them before it moves', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ picturesToMove: { inside: ['images/plot.png'], outside: ['../shared/logo.svg'] } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'Move…' }))
  const dialog = await screen.findByRole('dialog', { name: 'The pictures of this document' })
  expect(dialog.textContent).toContain('names 2 pictures')
  expect(dialog.textContent).toContain('images/plot.png')
  expect(dialog.textContent).toContain('../shared/logo.svg')
  expect(calls.moved).toEqual([])
  // cancelling moves nothing
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(calls.moved).toEqual([])
  await user.click(screen.getByRole('button', { name: 'Move…' }))
  await user.click(await screen.findByRole('button', { name: 'Copy them along' }))
  await waitFor(() => expect(calls.moved).toEqual([['/work/drafts/chapter-1.md', '# Thesis\n\nWe recruited 48 subjects.\n', 'copy']]))
})

test('pictures that all lie outside the folder can only be named from the new place', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ picturesToMove: { inside: [], outside: ['../shared/logo.svg'] } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'Move…' }))
  await screen.findByRole('dialog', { name: 'The pictures of this document' })
  expect(screen.queryByRole('button', { name: 'Copy them along' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Leave them, rewrite the ways' }))
  await waitFor(() => expect(calls.moved[0]?.[2]).toBe('leave'))
})

test('while text is selected the top bar counts the selection, and the document again when it ends', async () => {
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const bar = screen.getByRole('banner')
  expect(within(bar).getByText(/12,345 characters/)).toBeTruthy()
  // "We recruited 48 subjects." in '# Thesis\n\nWe recruited 48 subjects.\n'
  act(() => lastEditor.select(10, 35))
  const counted = await within(bar).findByRole('status')
  expect(counted.textContent).toBe('Selected: 4 words · 25 characters')
  // its detail opens under it: the selection beside the document
  await userEvent.click(counted)
  const detail = within(within(bar).getByRole('group', { name: 'The count in detail' }))
  expect(detail.getByRole('row', { name: 'Characters without spaces 10,321 22' })).toBeTruthy()
  expect(detail.getByRole('row', { name: 'Words 7 4' })).toBeTruthy()
  await userEvent.click(counted)
  expect(within(bar).queryByRole('group', { name: 'The count in detail' })).toBeNull()
  // the selection moves on while the count is still out: the last one stands
  act(() => lastEditor.select(10, 12))
  await waitFor(() => expect(within(bar).getByRole('status').textContent).toBe('Selected: 1 word · 2 characters'))
  act(() => lastEditor.select(12, 12))
  await waitFor(() => expect(within(bar).queryByRole('status')).toBeNull())
  expect(within(bar).getByText(/12,345 characters/)).toBeTruthy()
})

test('a stored file that was set aside or is from a newer editor is named, and the notice can be closed', async () => {
  const user = userEvent.setup()
  const notices: StoredNotice[] = [{ what: 'setAside', file: '/home/me/config/projects/thesis.md-1/project.json', keptAs: '/home/me/config/projects/thesis.md-1/project.json.broken-2026-11-27' }]
  const { api } = standIn({ notices, settings: { notices: [{ what: 'newer', file: 'C:\\Users\\me\\config\\settings.json' }] } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const note = await screen.findByText(/project\.json could not be read/)
  expect(note.textContent).toContain('kept as project.json.broken-2026-11-27')
  expect(screen.getByText(/A newer version of the editor wrote settings\.json/)).toBeTruthy()
  await user.click(within(note.parentElement!).getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/could not be read/)).toBeNull()
})

test('a renamed document is offered its old log, and takes it only when the author says so', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ orphans: [{ name: 'draft.md', isSameText: true, questions: 4 }] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const offer = await screen.findByText(/This folder holds an AI log for/)
  expect(offer.textContent).toContain('draft.md (4 questions)')
  expect(offer.textContent).toContain('Its last saved text is exactly this document.')
  expect(calls.adopted).toEqual([])
  await user.click(screen.getByRole('button', { name: 'Yes, continue its log' }))
  await waitFor(() => expect(calls.adopted).toEqual(['draft.md']))
  await waitFor(() => expect(screen.queryByText(/This folder holds an AI log for/)).toBeNull())
})

test('saying no to the old log leaves it alone, and moving sends the text as it is in the editor', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ orphans: [{ name: 'draft.md', isSameText: false, questions: 1 }] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  expect((await screen.findByText(/This folder holds an AI log for/)).textContent).toContain('Its last saved text differs from this document.')
  await user.click(screen.getByRole('button', { name: 'No, this is a new document' }))
  expect(screen.queryByText(/This folder holds an AI log for/)).toBeNull()
  expect(calls.adopted).toEqual([])

  await user.type(screen.getByLabelText('Document'), ' Not saved yet.')
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Move…' }))
  await screen.findByText('chapter-1.md')
  expect(calls.moved.length).toBe(1)
  expect(calls.moved[0]![0]).toBe('/work/drafts/chapter-1.md')
  expect(calls.moved[0]![1]).toContain('Not saved yet.')
  // the moved document is saved where it is now
  expect(within(screen.getByRole('banner')).getByText('saved')).toBeTruthy()
})

test('an action button asks with what was typed, or its own question, and names the action', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const actions = within(screen.getByRole('group', { name: 'Ready-made requests' }))
  // explaining needs something to explain: a click says so at the field, asks nothing, and typing takes the note away
  await user.click(actions.getByRole('button', { name: 'Explain' }))
  expect(screen.getByText('“Explain” needs something to go on: type what you want explained, then click it again.')).toBeTruthy()
  expect(calls.asked).toEqual([])
  await user.type(screen.getByLabelText('Ask the AI'), 'x')
  expect(screen.queryByText(/needs something to go on/)).toBeNull()
  await user.clear(screen.getByLabelText('Ask the AI'))

  await user.click(actions.getByRole('button', { name: 'Language' }))
  await waitFor(() => expect(calls.asked.length).toBe(1))
  expect(calls.asked[0]).toMatchObject({ text: 'Check the language of the whole document.', command: 'language', persona: null, replyTo: null })
  // in the thread the next message is a reply: no action buttons there
  await waitFor(() => expect(screen.queryByRole('group', { name: 'Ready-made requests' })).toBeNull())

  await user.click(screen.getByRole('button', { name: 'New question' }))
  await user.type(screen.getByLabelText('Ask the AI'), 'effect size')
  await user.click(within(screen.getByRole('group', { name: 'Ready-made requests' })).getByRole('button', { name: 'Explain' }))
  await waitFor(() => expect(calls.asked.length).toBe(2))
  expect(calls.asked[1]).toMatchObject({ text: 'effect size', command: 'explain' })
})

test('the status bar says Claude Code when Claude Code answers', async () => {
  const { api } = standIn({ settings: { backend: 'claude-code', model: 'haiku', baseUrl: '' } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(await screen.findByText('haiku · Claude Code')).toBeTruthy()
})

/** A working storage for one test: this test window has none of its own. */
function withStorage() {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) })
}

test('the side panel is as wide as the author made it, also the next time', async () => {
  withStorage()
  const user = userEvent.setup()
  const first = render(<App api={standIn().api} makeEditor={plainEditor} />)
  const divider = await screen.findByRole('separator', { name: 'Width of the side panel' })
  divider.focus()
  await user.keyboard('{ArrowLeft}{ArrowLeft}')
  const width = Number(divider.getAttribute('aria-valuenow'))
  expect(width).toBe(448)
  // never so wide that no room is left for the text
  await user.keyboard('{ArrowLeft}'.repeat(40))
  expect(Number(divider.getAttribute('aria-valuenow'))).toBe(window.innerWidth - 320)
  await user.keyboard('{Home}{ArrowLeft}')
  first.unmount()

  render(<App api={standIn().api} makeEditor={plainEditor} />)
  expect((await screen.findByRole('separator', { name: 'Width of the side panel' })).getAttribute('aria-valuenow')).toBe('424')
  vi.unstubAllGlobals()
})

test('the picture button lets the author choose the file, and asks before a picture outside the folder is copied', async () => {
  const user = userEvent.setup()
  // in the document's folder: written as it lies, nothing asked
  const inside = standIn()
  const first = render(<App api={inside.api} makeEditor={plainEditor} />)
  await user.click(within(await screen.findByRole('toolbar', { name: 'Markdown' })).getByRole('button', { name: 'Picture' }))
  await waitFor(() => expect(lastEditor.pictures).toEqual(['figures/plot.png']))
  expect(inside.calls.pictures).toEqual(['from /work'])
  expect(screen.queryByRole('dialog')).toBeNull()
  first.unmount()

  // the author cancels the choice: nothing is written
  const second = render(<App api={standIn({ picturePicked: null }).api} makeEditor={plainEditor} />)
  await user.click(within(await screen.findByRole('toolbar', { name: 'Markdown' })).getByRole('button', { name: 'Picture' }))
  await new Promise(resolve => setTimeout(resolve, 20))
  expect([lastEditor.pictures, lastEditor.formats]).toEqual([[], []])
  second.unmount()

  // somewhere else: copied beside the document, named where it is, or left
  const outside = standIn({ picturePicked: '/home/me/plot.png' })
  const third = render(<App api={outside.api} makeEditor={plainEditor} />)
  const button = within(await screen.findByRole('toolbar', { name: 'Markdown' })).getByRole('button', { name: 'Picture' })
  await user.click(button)
  let dialog = within(await screen.findByRole('dialog', { name: 'Where the picture lies' }))
  expect(dialog.getByText(/plot\.png is not in your document's folder/)).toBeTruthy()
  expect(dialog.getByText(/\.\.\/home\/me\/plot\.png/)).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(lastEditor.pictures).toEqual([])
  await user.click(button)
  dialog = within(await screen.findByRole('dialog', { name: 'Where the picture lies' }))
  await user.click(dialog.getByRole('button', { name: 'Name it where it is' }))
  expect(lastEditor.pictures).toEqual(['../home/me/plot.png'])
  await user.click(button)
  dialog = within(await screen.findByRole('dialog', { name: 'Where the picture lies' }))
  await user.click(dialog.getByRole('button', { name: 'Copy it beside the document' }))
  await waitFor(() => expect(lastEditor.pictures).toEqual(['../home/me/plot.png', 'images/plot.png']))
  expect(outside.calls.pictures.filter(call => call.startsWith('copied'))).toEqual(['copied /home/me/plot.png'])
  expect(screen.queryByRole('dialog')).toBeNull()
  third.unmount()

  // a file that is no picture: said, and nothing written
  render(<App api={standIn({ picturePicked: '/work/notes.txt' }).api} makeEditor={plainEditor} />)
  await user.click(within(await screen.findByRole('toolbar', { name: 'Markdown' })).getByRole('button', { name: 'Picture' }))
  expect(await screen.findByText(/notes\.txt is not a picture the export can use/)).toBeTruthy()
  expect(lastEditor.pictures).toEqual([])
})

test('markdown buttons, line numbers and the source view are the author\'s choice, and stay chosen', async () => {
  withStorage()
  const user = userEvent.setup()
  const first = render(<App api={standIn().api} makeEditor={plainEditor} />)
  // the buttons are there from the start, for someone new to markdown; the rest is off
  const bar = await screen.findByRole('toolbar', { name: 'Markdown' })
  await waitFor(() => expect(lastEditor.view).toEqual({ lineNumbers: false, source: false, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: false }))
  await user.click(within(bar).getByRole('button', { name: 'Bold' }))
  await user.click(within(bar).getByRole('button', { name: 'Table' }))
  expect(lastEditor.formats).toEqual(['bold', 'table'])
  expect(within(bar).getByRole('button', { name: 'Bold' }).title).toContain('**bold**')

  await user.click(screen.getByRole('button', { name: 'Line numbers' }))
  await user.click(screen.getByRole('button', { name: 'Source' }))
  await waitFor(() => expect(lastEditor.view).toEqual({ lineNumbers: true, source: true, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: false }))
  await user.click(screen.getByRole('button', { name: 'Markdown buttons' }))
  expect(screen.queryByRole('toolbar', { name: 'Markdown' })).toBeNull()
  first.unmount()

  render(<App api={standIn().api} makeEditor={plainEditor} />)
  await documentOpened()
  await waitFor(() => expect(lastEditor.view).toEqual({ lineNumbers: true, source: true, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: false }))
  expect(screen.queryByRole('toolbar', { name: 'Markdown' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Source' }).getAttribute('aria-pressed')).toBe('true')
  vi.unstubAllGlobals()
})

test('the author can read how markdown works, and go on to the full guide in the browser', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  const opened: string[] = []
  api.openGuide = async which => void opened.push(which)
  render(<App api={api} makeEditor={plainEditor} />)
  await user.click(await screen.findByRole('button', { name: 'How markdown works' }))
  const help = screen.getByRole('dialog', { name: 'How markdown works' })
  for (const typed of ['## Heading', '**bold** and *italic*', '[@smith2020]', 'bibliography: refs.bib']) expect(help.textContent).toContain(typed)
  // the window follows no address itself: it asks the app for one of the two guides
  expect(help.querySelector('a')).toBeNull()
  await user.click(within(help).getByRole('button', { name: 'Markdown in 60 seconds' }))
  expect(opened).toEqual(['markdown'])
  await user.click(within(help).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog', { name: 'How markdown works' })).toBeNull()
})

test('the settings change how the editor looks at once, keep it on Save, and put it back on Cancel', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const root = document.documentElement
  const openSection = async (name: string) => {
    if (screen.queryByRole('dialog', { name: 'Settings' }) === null) await user.click(screen.getByRole('button', { name: 'Settings…' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
    await user.click(dialog.getByRole('tab', { name }))
    return dialog
  }

  // seen while it is chosen, gone when the author cancels
  let dialog = await openSection('Text and look')
  await user.click(dialog.getByRole('radio', { name: 'Dark' }))
  expect(root.dataset.theme).toBe('dark')
  await user.clear(dialog.getByLabelText(/^Size of your text/))
  await user.type(dialog.getByLabelText(/^Size of your text/), '400{Enter}')
  expect(root.style.getPropertyValue('--text-size')).toBe('28px') // held to what can be read
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(root.dataset.theme).toBeUndefined()
  expect(root.style.getPropertyValue('--text-size')).toBe('18px')
  expect(calls.preferences).toEqual([])

  // look, files, live review and language in one go; the AI's settings are not touched
  dialog = await openSection('Text and look')
  await user.click(dialog.getByRole('radio', { name: 'Dark' }))
  await user.selectOptions(dialog.getByLabelText(/^Length of a line/), 'wide')
  await user.click(dialog.getByRole('checkbox', { name: /spelling mistakes/ }))
  await user.click(dialog.getByRole('checkbox', { name: /line breaks inside a paragraph/ }))
  await user.click(dialog.getByRole('checkbox', { name: /lines of a paragraph run together/ }))
  dialog = await openSection('Files')
  await user.click(dialog.getByRole('button', { name: 'Choose: Folder for documents' }))
  expect(await dialog.findByText('/work/exports')).toBeTruthy()
  await user.selectOptions(dialog.getByLabelText(/^Saving/), '30')
  dialog = await openSection('Live review')
  await user.clear(dialog.getByLabelText(/^Pause before a review/))
  await user.type(dialog.getByLabelText(/^Pause before a review/), '45')
  await user.clear(dialog.getByLabelText(/^Time between two reviews/))
  await user.type(dialog.getByLabelText(/^Time between two reviews/), '600{Enter}')
  expect(dialog.getByRole('status').textContent).toContain('at most 6 reviews are sent in an hour')
  dialog = await openSection('Language')
  await user.selectOptions(dialog.getByLabelText(/^Language of the disclosure/), 'de')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls.settings).toEqual([])
  expect(calls.preferences).toEqual([{ ...EVERY_TAB, theme: 'dark', lineWidth: 'wide', spellcheck: false, checkLineBreaks: false, joinLines: true, documentsFolder: '/work/exports', autosaveSeconds: 30, livePauseSeconds: 45, liveGapSeconds: 600, disclosureLanguage: 'de' }])

  // and the window is as set: dark, wide lines, no spelling marks, "Open" starts in the folder, live review says its pace
  expect(root.dataset.theme).toBe('dark')
  expect(root.style.getPropertyValue('--measure')).toBe('920px')
  await waitFor(() => expect(lastEditor.view?.spellcheck).toBe(false))
  expect(lastEditor.view?.checkLineBreaks).toBe(false)
  expect(lastEditor.view?.joinLines).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Open…' }))
  await waitFor(() => expect(calls.picked).toEqual(['open in /work/exports']))
  await user.click(screen.getByRole('tab', { name: /Live review/ }))
  expect(await screen.findByText(/once you pause for 45 seconds: at most one review every 10 minutes and 20 an hour/)).toBeTruthy()
  await user.type(screen.getByLabelText('Document'), ' x')
  await user.click(screen.getByRole('tab', { name: 'Ask' }))
  await user.type(screen.getByLabelText('Ask the AI'), 'Any feedback?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/why subjects/)
  await user.click(screen.getByRole('button', { name: 'Disclosure…' }))
  expect((within(screen.getByRole('dialog')).getByLabelText(/Language/) as HTMLSelectElement).value).toBe('de')
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Close|Cancel/ }))

  // everything but the AI goes back to how the editor came
  dialog = await openSection('About')
  expect(dialog.getByText('version 0.1.0')).toBeTruthy()
  expect(dialog.getByText('/home/me/.config/queskat')).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Show the folder' }))
  expect(calls.picked).toContain('shown')
  await user.click(dialog.getByRole('button', { name: 'Everything but the AI back to standard' }))
  expect(root.dataset.theme).toBeUndefined()
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.preferences[1]).toEqual(STANDARD))
  root.removeAttribute('style')
})

test('an answer\'s length can be limited, but not to less than a model needs to answer at all', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  const save = dialog.getByRole('button', { name: 'Save' }) as HTMLButtonElement
  expect(save.disabled).toBe(true) // nothing changed yet
  await user.type(dialog.getByLabelText(/^Longest answer/), '100')
  expect(dialog.getByText(/At least 500, or empty for no limit/)).toBeTruthy()
  expect(save.disabled).toBe(true)
  await user.clear(dialog.getByLabelText(/^Longest answer/))
  await user.type(dialog.getByLabelText(/^Longest answer/), '2000')
  await user.click(save)
  await waitFor(() => expect(calls.settings).toEqual([[{ backend: 'anthropic', model: 'claude-opus-5-5', baseUrl: '', maxTokens: 2000 }, null]]))
  expect(calls.preferences).toEqual([])

  // Claude Code decides the length itself, and the dialog says so instead of offering a field
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const again = within(screen.getByRole('dialog', { name: 'Settings' }))
  expect((again.getByLabelText(/^Longest answer/) as HTMLInputElement).value).toBe('2000')
  await user.click(again.getByRole('radio', { name: /Claude Code/ }))
  expect(again.queryByLabelText(/^Longest answer/)).toBeNull()
  expect(again.getByText(/How long an answer may be is Claude Code’s own decision/)).toBeTruthy()
})

test('with saving by itself on, the text is saved once the author pauses', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: { ...STANDARD, autosaveSeconds: 0.2 } } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.type(screen.getByLabelText('Document'), 'Mine.')
  expect(calls.saved).toEqual([]) // not while typing
  await waitFor(() => expect(calls.saved).toEqual(['# Thesis\n\nWe recruited 48 subjects.\nMine.']))
  await screen.findByText('saved')
})

test('the row holds four tabs as standard, and the author adds the others in the settings', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const row = () => within(screen.getByRole('tablist')).getAllByRole('tab').map(tab => tab.textContent?.replace(/\d+$/, ''))
  expect(row()).toEqual(['Ask', 'Experts', 'Sources', 'Log'])

  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Text and look' }))
  for (const name of ['Live review', 'Plan', 'Project']) expect((dialog.getByRole('checkbox', { name }) as HTMLInputElement).checked).toBe(false)
  for (const name of ['Experts', 'Sources', 'Log']) expect((dialog.getByRole('checkbox', { name }) as HTMLInputElement).checked).toBe(true)
  await user.click(dialog.getByRole('checkbox', { name: 'Plan' }))
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.preferences.at(-1)).toMatchObject({ hiddenTabs: ['live', 'project'] }))
  await waitFor(() => expect(row()).toEqual(['Ask', 'Experts', 'Plan', 'Sources', 'Log']))
})

test('a tab the author hides is out of the row, and comes back while it is opened or live review is on', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const row = () => within(screen.getByRole('tablist')).getAllByRole('tab').map(tab => tab.textContent?.replace(/\d+$/, ''))
  expect(row()).toEqual(['Ask', 'Experts', 'Live review', 'Plan', 'Project', 'Sources', 'Log'])

  // hidden in the settings while it is the open one: the panel moves to the next tab that is shown
  await user.click(screen.getByRole('tab', { name: 'Experts' }))
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Text and look' }))
  expect(dialog.queryByRole('checkbox', { name: 'Ask' })).toBeNull()
  for (const name of ['Experts', 'Live review', 'Log']) await user.click(dialog.getByRole('checkbox', { name }))
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.preferences.at(-1)).toMatchObject({ hiddenTabs: ['experts', 'live', 'log'] }))
  await waitFor(() => expect(row()).toEqual(['Ask', 'Plan', 'Project', 'Sources']))
  expect(screen.getByRole('tab', { name: 'Plan' }).getAttribute('aria-selected')).toBe('true')

  // its shortcut still opens it, and it is in the row for as long as it is open
  await user.click(screen.getByLabelText('Document'))
  await user.keyboard('{Control>}6{/Control}')
  expect(row()).toEqual(['Ask', 'Plan', 'Project', 'Sources', 'Log'])
  expect(screen.getByRole('tab', { name: /Log/ }).getAttribute('aria-selected')).toBe('true')
  await user.click(screen.getByRole('tab', { name: 'Ask' }))
  expect(row()).toEqual(['Ask', 'Plan', 'Project', 'Sources'])

  // a tab that is unticked is out of the row, also that of a live review that is on: the status bar says that it runs and leads to it
  expect(screen.queryByRole('button', { name: 'Live review on' })).toBeNull()
  await user.keyboard('{Control>}3{/Control}')
  await user.click(await screen.findByRole('checkbox', { name: /Live review/ }))
  await user.click(screen.getByRole('tab', { name: 'Ask' }))
  await waitFor(() => expect(row()).toEqual(['Ask', 'Plan', 'Project', 'Sources']))
  await user.click(screen.getByRole('button', { name: 'Live review on' }))
  expect(row()).toEqual(['Ask', 'Live review', 'Plan', 'Project', 'Sources'])
  expect(screen.getByRole('tab', { name: /Live review/ }).getAttribute('aria-selected')).toBe('true')
})

test('shortcuts do what their buttons do, and the author can give them other keys', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const text = screen.getByLabelText('Document')
  await user.type(text, 'Mine.')
  await user.keyboard('{Control>}b{/Control}{Control>}s{/Control}')
  expect(lastEditor.formats).toEqual(['bold'])
  await waitFor(() => expect(calls.saved.length).toBe(1))
  expect(within(screen.getByRole('toolbar', { name: 'Markdown' })).getByRole('button', { name: 'Bold' }).title).toContain('(Ctrl+B)')
  // a markdown shortcut writes into the text only: in the question field it does nothing
  await user.click(screen.getByLabelText('Ask the AI'))
  await user.keyboard('{Control>}b{/Control}')
  expect(lastEditor.formats).toEqual(['bold'])

  // the tabs of the side panel have keys too, from the text as from anywhere else
  await user.click(text)
  await user.keyboard('{Control>}6{/Control}')
  expect(screen.getByRole('tab', { name: /Log/ }).getAttribute('aria-selected')).toBe('true')
  await user.keyboard('{Control>}2{/Control}')
  expect(screen.getByRole('tab', { name: 'Experts' }).getAttribute('aria-selected')).toBe('true')
  expect(lastEditor.formats).toEqual(['bold'])

  await user.keyboard('{Control>},{/Control}')
  const dialog = within(await screen.findByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Shortcuts' }))
  expect(within(dialog.getByRole('row', { name: /^Show Plan/ })).getByText('Ctrl+4')).toBeTruthy()
  const row = () => within(dialog.getByRole('row', { name: /^Bold/ }))
  expect(row().getByText('Ctrl+B')).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Change the shortcut for Bold' }))
  expect(row().getByText('Press the keys…')).toBeTruthy()
  // keys another shortcut has, keys without Ctrl, and keys every program shares are refused with the reason
  await user.keyboard('{Control>}i{/Control}')
  expect(dialog.getByRole('alert').textContent).toContain('Ctrl+I is the shortcut for “Italic”')
  await user.keyboard('x')
  expect(dialog.getByRole('alert').textContent).toContain('A shortcut needs the Ctrl key')
  await user.keyboard('{Control>}c{/Control}')
  expect(dialog.getByRole('alert').textContent).toContain('Ctrl+C stays what it is')
  await user.keyboard('{Control>}{Shift>}B{/Shift}{/Control}')
  expect(dialog.queryByRole('alert')).toBeNull()
  expect(row().getByText('Ctrl+Shift+B')).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Remove the shortcut for Italic' }))
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.preferences.at(-1)?.shortcuts).toEqual({ bold: 'Mod-Shift-b', italic: '' }))

  // the old keys are free, the new ones work, and the button's tooltip names them
  await user.click(text)
  await user.keyboard('{Control>}b{/Control}{Control>}i{/Control}')
  expect(lastEditor.formats).toEqual(['bold'])
  await user.keyboard('{Control>}{Shift>}B{/Shift}{/Control}')
  expect(lastEditor.formats).toEqual(['bold', 'bold'])
  expect(within(screen.getByRole('toolbar', { name: 'Markdown' })).getByRole('button', { name: 'Bold' }).title).toContain('(Ctrl+Shift+B)')
})

test('the author chooses a reference style file for the export, and takes it off again', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  const opened: string[] = []
  api.openGuide = async which => void opened.push(which)
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Sources' }))
  // without a choice the export's style is named, so nobody wonders where it came from
  expect(await screen.findByText(/None chosen: citations and the reference list are exported in Harvard \(Cite Them Right; author and year\), the style built into the editor/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Choose a style file' }))
  expect(await screen.findByText('American Psychological Association 7th edition')).toBeTruthy()
  expect(screen.getByText('apa.csl')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Choose another style file' })).toBeTruthy()
  // where to get styles: the app opens that one page, the window follows no address
  await user.click(screen.getByRole('button', { name: 'Reference styles to download' }))
  expect(opened).toEqual(['styles'])
  await user.click(screen.getByRole('button', { name: 'Take off: back to the standard style' }))
  expect(await screen.findByText(/None chosen/)).toBeTruthy()
})

test('a file that is no style is refused in plain words', async () => {
  const user = userEvent.setup()
  render(<App api={standIn({ stylePicked: '/work/refs.bib' }).api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Sources' }))
  await user.click(await screen.findByRole('button', { name: 'Choose a style file' }))
  expect((await screen.findByRole('alert')).textContent).toContain('A reference style is a .csl file')
  expect(screen.getByText(/None chosen/)).toBeTruthy()
})

test('the editor speaks German as soon as it is chosen, and the three languages are saved apart', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // words and characters, with the other count of characters behind it
  // words and characters; a click opens the detail: both counts of characters, the sections, what else the text holds, what is left out
  await user.click(await screen.findByText('7 words · 12,345 characters'))
  const detail = within(screen.getByRole('group', { name: 'The count in detail' }))
  expect(detail.getByRole('row', { name: 'Characters with spaces 12,345' })).toBeTruthy()
  expect(detail.getByRole('row', { name: 'Characters without spaces 10,321' })).toBeTruthy()
  expect((await detail.findByText('Thesis')).parentElement?.textContent).toBe('Thesis5')
  expect(detail.getByText('2 pictures · 1 table · 3 sources cited · 0 footnotes')).toBeTruthy()
  expect(detail.getByText(/^Not counted: front matter, code, comments/)).toBeTruthy()
  await user.click(detail.getByRole('button', { name: 'Copy the figures' }))
  expect(await navigator.clipboard.readText()).toContain('Characters without spaces: 10,321\nThesis: 5\n2 pictures, 1 table')
  // closed again by Escape, with nothing saved
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: 'The count in detail' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  let dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Language' }))

  // tried at once, the dialog included; English text and German answers stay what they are
  await user.selectOptions(dialog.getByLabelText(/^Language of the editor/), 'de')
  dialog = within(screen.getByRole('dialog', { name: 'Einstellungen' }))
  expect(document.documentElement.lang).toBe('de')
  expect(screen.getByText('7 Wörter · 12.345 Zeichen')).toBeTruthy()
  await user.selectOptions(dialog.getByLabelText(/^Sprache, in der Sie schreiben/), 'en')
  await user.selectOptions(dialog.getByLabelText(/^Sprache, in der die KI antwortet/), 'de')
  await user.click(dialog.getByRole('button', { name: 'Speichern' }))
  expect(calls.preferences.at(-1)).toMatchObject({ interfaceLanguage: 'de', writingLanguage: 'en', aiLanguage: 'de' })

  // the window itself: buttons, tabs, and the ready-made requests
  const banner = within(screen.getByRole('banner'))
  banner.getByRole('button', { name: 'Exportieren…' })
  expect(banner.queryByRole('button', { name: 'Export…' })).toBeNull()
  screen.getByRole('tab', { name: /Quellen/ })

  // the experts that come with the editor have German names and fields; the app's names are untouched
  await user.click(screen.getByRole('tab', { name: 'Experten' }))
  screen.getByText('Die Klinikerin')
  screen.getByText('Schwächen, Limitationen, unbequeme Fragen')
  expect(screen.queryByText('The Clinician')).toBeNull()

  // and back, without starting again
  await user.click(banner.getByRole('button', { name: 'Einstellungen…' }))
  dialog = within(screen.getByRole('dialog', { name: 'Einstellungen' }))
  await user.click(dialog.getByRole('tab', { name: 'Sprache' }))
  await user.selectOptions(dialog.getByLabelText(/^Sprache des Editors/), 'en')
  await user.click(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Save' }))
  within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' })
})

test('buttons and panels are drawn as large as the author sets them, and the text keeps its own size', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const root = document.documentElement
  expect(root.style.getPropertyValue('--ui-zoom')).toBe('')
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Text and look' }))
  await user.selectOptions(dialog.getByLabelText(/Size of buttons and panels/), 'Large')
  expect(root.style.getPropertyValue('--ui-zoom')).toBe('1.15')
  expect(root.style.getPropertyValue('--text-size')).toBe('18px')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.preferences.at(-1)).toMatchObject({ uiSize: 'large', textSize: 18 }))
  expect(root.style.getPropertyValue('--ui-zoom')).toBe('1.15')
})

test('a bug is reported from a button everybody sees, in three parts, and goes out as the mail that was shown', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // the footer says which version this is, and that it is an alpha
  expect(within(screen.getByRole('contentinfo')).getByText('alpha 0.1.0')).toBeTruthy()
  // a version that says what it is stands as it is: the dev app and an alpha are told apart at a glance
  const alpha = (version: string) => `alpha ${version}`
  expect([shownVersion('0.1.1-dev', alpha), shownVersion('0.1.1-alpha', alpha), shownVersion('0.1.0', alpha)]).toEqual(['0.1.1-dev', '0.1.1-alpha', 'alpha 0.1.0'])

  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Report a bug' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Report a bug' }))
  const mail = dialog.getByRole('button', { name: 'Open as mail' }) as HTMLButtonElement
  expect(mail.disabled).toBe(true)
  await user.type(dialog.getByLabelText('In one line'), 'Export stops')
  await user.type(dialog.getByLabelText(/What you did/), 'Chose PDF.')
  await user.type(dialog.getByLabelText(/What happened/), 'Nothing arrives.')
  await user.type(dialog.getByLabelText(/What you expected/), 'A PDF.')
  const outgoing = () => (dialog.getByLabelText(/What goes out/) as HTMLTextAreaElement).value
  expect(outgoing()).toBe('Bug: Export stops\n\nWhat I did:\nChose PDF.\n\nWhat happened:\nNothing arrives.\n\nWhat I expected:\nA PDF.\n\n---\nQuesKat 0.1.0, macos aarch64\nShown in: en\nAI: anthropic, model claude-opus-5-5')
  expect(outgoing()).not.toContain('48 subjects')
  expect(calls.feedback).toEqual([])

  // the technical log goes only when asked for, and is shown line by line before it does
  const withLog = dialog.getByRole('checkbox', { name: /technical log of the last 10 minutes/ }) as HTMLInputElement
  expect(withLog.checked).toBe(false)
  await user.click(withLog)
  await waitFor(() => expect(outgoing()).toContain('--- Technical log, last 10 minutes ---\n10:01:00 start QuesKat 0.1.0, macos aarch64\n10:02:10 call exportDocument failed 4012ms: pandoc ended with <path>\n10:02:11 document at-failed-export'))
  expect(outgoing()).not.toContain('48 subjects')
  await user.click(withLog)
  expect(outgoing()).not.toContain('Technical log')

  // a file to attach holds the log; the document's text goes into it only after the author agreed
  await user.click(dialog.getByRole('button', { name: 'Save a file to attach…' }))
  await waitFor(() => expect(calls.reportFiles).toEqual([['/work/queskat-report.txt', 10, null]]))
  expect(dialog.getByRole('status').textContent).toContain('without any text of yours')
  await user.click(dialog.getByRole('checkbox', { name: /Put the text of my document into this file too/ }))
  expect(dialog.getByText(/An issue on GitHub is public/)).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Save a file to attach…' }))
  await waitFor(() => expect(calls.reportFiles.at(-1)).toEqual(['/work/queskat-report.txt', 10, expect.stringContaining('We recruited 48 subjects.')]))
  expect(dialog.getByRole('status').textContent).toContain('with the text of your document')
  expect(outgoing()).not.toContain('48 subjects')

  // without the details only the author's words go, and what is handed over is what was shown
  await user.click(dialog.getByRole('checkbox', { name: /editor’s version/ }))
  await user.click(mail)
  expect(calls.feedback).toEqual([['mail', 'Bug: Export stops', 'What I did:\nChose PDF.\n\nWhat happened:\nNothing arrives.\n\nWhat I expected:\nA PDF.']])
  expect(dialog.getByRole('status').textContent).toContain('sent only when you send it there')
  await user.click(dialog.getByRole('button', { name: 'Close' }))

  // About names the contact and the project's page, and has the same forms
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const settings = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(settings.getByRole('tab', { name: 'About' }))
  settings.getByText('me@example.org')
  await user.click(settings.getByRole('button', { name: 'github.com/dozwa/queskat' }))
  expect(calls.pages).toEqual(['repository'])
  await user.click(settings.getByRole('button', { name: 'Give feedback…' }))
  const feedback = within(screen.getByRole('dialog', { name: 'Feedback' }))
  await user.type(feedback.getByLabelText('In one line'), 'Footnotes')
  await user.type(feedback.getByLabelText(/What you want to say/), 'I miss them in the export.')
  await user.click(feedback.getByRole('checkbox'))
  await user.click(feedback.getByRole('button', { name: 'Open as GitHub issue' }))
  expect(calls.feedback.at(-1)).toEqual(['issue', 'Idea: Footnotes', 'I miss them in the export.'])
  // closing the form leaves the settings open
  await user.click(feedback.getByRole('button', { name: 'Close' }))
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
})

test('at a start when the editor asks for support it asks once, and what the author chooses is told to the app', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { asking: { isDue: true, withStar: false } } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const dialog = within(await screen.findByRole('dialog', { name: 'Does the editor help you?' }))
  // a star that was given is not asked for again
  expect(dialog.queryByRole('button', { name: 'Star it on GitHub' })).toBeNull()
  dialog.getByRole('button', { name: 'Give feedback' })
  await user.click(dialog.getByRole('button', { name: 'Buy me a coffee' }))
  expect(calls.support).toEqual(['coffee'])
  expect(calls.pages).toEqual(['coffee'])
  expect(screen.queryByRole('dialog', { name: 'Does the editor help you?' })).toBeNull()
  // nothing asks when it is not such a start
  const quiet = standIn()
  render(<App api={quiet.api} makeEditor={plainEditor} />)
  await screen.findAllByText('thesis.md')
  expect(screen.queryByRole('dialog', { name: 'Does the editor help you?' })).toBeNull()
})

test('the author links a file as background, says whom it is for, and rewords an expert', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Experts' }))
  // the tab is for the experts: of the files it keeps one line, and they are managed in a dialog of their own
  screen.getByText('No background files linked.')
  expect(screen.queryByText('None linked.')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Background files…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Background files' }))
  dialog.getByText('None linked.')
  await user.click(dialog.getByRole('button', { name: 'Link a file…' }))
  await dialog.findByText('wording.md')
  expect(calls.project).toEqual([['link', '/work/wording.md', []]])
  screen.getByText('1 background file linked.')

  // for everyone until an expert is ticked
  await user.click(screen.getByRole('button', { name: 'Who gets wording.md' }))
  await user.click(within(screen.getByRole('group', { name: 'Who gets wording.md' })).getByRole('checkbox', { name: 'Reviewer #2' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['link', '/work/wording.md', ['reviewer-2']]))
  expect(screen.getByRole('button', { name: 'Who gets wording.md' }).textContent).toBe('For Reviewer #2')
  await user.click(dialog.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  // the whole of what an expert is told can be reworded, and put back
  const reviewer = () => within(screen.getByText('Weaknesses, limitations, tough questions').closest('li')!)
  await user.click(reviewer().getByRole('button', { name: 'Prompt' }))
  const prompt = reviewer().getByLabelText('What Reviewer #2 is told') as HTMLTextAreaElement
  expect(prompt.value).toContain('the weak points')
  await user.clear(prompt)
  await user.type(prompt, 'You are kind.')
  await user.click(reviewer().getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['prompt', 'reviewer-2', 'You are kind.']))
  await user.click(await within(screen.getByText('Weaknesses, limitations, tough questions').closest('li')!).findByRole('button', { name: 'Back to the standard' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['prompt', 'reviewer-2', '']))

  await user.click(screen.getByRole('button', { name: 'Background files…' }))
  await user.click(screen.getByRole('button', { name: 'Unlink wording.md' }))
  await screen.findByText('None linked.')
  screen.getByText('No background files linked.')
})

test('languages can be set for one document alone, and distraction-free hides the explanations until it is turned off', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  let dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Language' }))
  await user.click(dialog.getByRole('checkbox', { name: /Only for thesis.md/ }))
  await user.selectOptions(dialog.getByLabelText(/^Language the AI answers in/), 'de')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['set', { writingLanguage: 'document', aiLanguage: 'de', disclosureLanguage: 'document' }]))
  // the general settings keep what they had
  expect(calls.preferences.at(-1)).toMatchObject({ aiLanguage: 'auto' })

  // opened again, the dialog shows what holds for this document, and unticking makes it general
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Language' }))
  expect((dialog.getByRole('checkbox', { name: /Only for thesis.md/ }) as HTMLInputElement).checked).toBe(true)
  expect((dialog.getByLabelText(/^Language the AI answers in/) as HTMLSelectElement).value).toBe('de')
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))

  // distraction-free: from the status bar, kept with the settings
  expect(document.documentElement.dataset.calm).toBeUndefined()
  await user.click(screen.getByRole('button', { name: 'Calm' }))
  await waitFor(() => expect(document.documentElement.dataset.calm).toBe(''))
  expect(calls.preferences.at(-1)).toMatchObject({ calm: true })
  await user.click(screen.getByRole('button', { name: 'Calm' }))
  await waitFor(() => expect(document.documentElement.dataset.calm).toBeUndefined())
})

test('AI use outside the editor is stated in a form with two things needed, corrected, and taken back', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // nothing logged yet: the dialog says why there is nothing to write, in its text and not in a tooltip, and writes nothing
  await user.click(screen.getByRole('button', { name: 'Disclosure…' }))
  const empty = within(await screen.findByRole('dialog', { name: /disclosure/i }))
  expect(empty.getByText('Nothing to disclose yet: the AI has not been asked, and no use of other AI tools is stated.')).toBeTruthy()
  expect((empty.getByRole('button', { name: 'Write the disclosure' }) as HTMLButtonElement).disabled).toBe(true)
  await user.click(empty.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  await user.click(screen.getByRole('button', { name: 'State AI use elsewhere…' }))
  let dialog = within(screen.getByRole('dialog', { name: 'AI use outside the editor' }))
  const save = dialog.getByRole('button', { name: 'Add to the log' }) as HTMLButtonElement
  expect(save.disabled).toBe(true)
  await user.type(dialog.getByLabelText('Tool'), 'ChatGPT')
  expect(save.disabled).toBe(true)
  await user.type(dialog.getByLabelText('What it was used for'), 'R code for the analysis')
  await user.type(dialog.getByLabelText(/What it worked on/), 'the trial data')
  await user.click(save)
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['state', { id: '', tool: 'ChatGPT', model: '', date: '', purpose: 'R code for the analysis', material: 'the trial data', result: '', checked: '', attachments: [], add: [] }]))
  await screen.findByText('R code for the analysis')
  expect(screen.queryByRole('dialog', { name: 'AI use outside the editor' })).toBeNull()
  // a statement alone is something to disclose
  expect((screen.getByRole('button', { name: 'Disclosure…' }) as HTMLButtonElement).disabled).toBe(false)

  await user.click(screen.getByRole('button', { name: 'Correct the statement about ChatGPT' }))
  dialog = within(screen.getByRole('dialog', { name: 'Correct the statement' }))
  await user.type(dialog.getByLabelText(/Model or version/), 'GPT-x')
  await user.click(dialog.getByRole('button', { name: 'Save the correction' }))
  await waitFor(() => expect(calls.project.at(-1)).toMatchObject(['state', { id: 'x1', model: 'GPT-x', purpose: 'R code for the analysis' }]))
  await screen.findByText('GPT-x')

  await user.click(screen.getByRole('button', { name: 'Take back the statement about ChatGPT' }))
  await waitFor(() => expect(screen.queryByText('R code for the analysis')).toBeNull())
  expect(calls.project.at(-1)).toEqual(['withdraw', 'x1b'])
})

test('chats from another tool are chosen from its export, kept with the statement, and can go into an appendix', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  await user.click(screen.getByRole('button', { name: 'State AI use elsewhere…' }))
  let dialog = within(screen.getByRole('dialog', { name: 'AI use outside the editor' }))
  await user.type(dialog.getByLabelText('Tool'), 'ChatGPT')
  await user.type(dialog.getByLabelText('What it was used for'), 'R code')

  // the export's conversations are offered; nothing is kept that is not ticked, and the form waits for the choice
  await user.click(dialog.getByRole('button', { name: 'Add a chat or file…' }))
  await dialog.findByText('conversations.json (ChatGPT export): which conversations belong to this work?')
  const save = dialog.getByRole('button', { name: 'Add to the log' }) as HTMLButtonElement
  expect(save.disabled).toBe(true)
  expect((dialog.getByRole('button', { name: 'Keep the chosen' }) as HTMLButtonElement).disabled).toBe(true)
  await user.click(dialog.getByRole('checkbox', { name: 'Mixed model in R, 2026-11-01, 2 exchanges' }))
  await user.click(dialog.getByRole('button', { name: 'Keep 1 conversation' }))
  dialog.getByText('1 chat from conversations.json')

  // a chat pasted as text, and one taken away again before saving
  await user.click(dialog.getByRole('button', { name: 'Paste a chat…' }))
  await user.type(dialog.getByLabelText(/The chat, as text/), 'Prompt: Why?')
  await user.click(dialog.getByRole('button', { name: 'Keep this text' }))
  await user.click(dialog.getByRole('button', { name: 'Paste a chat…' }))
  await user.type(dialog.getByLabelText(/The chat, as text/), 'wrong window')
  await user.click(dialog.getByRole('button', { name: 'Keep this text' }))
  await user.click(dialog.getAllByRole('button', { name: 'Take away pasted text' }).at(-1) as HTMLElement)
  await user.click(save)
  await waitFor(() => expect(calls.project.at(-1)).toMatchObject(['state', { tool: 'ChatGPT', attachments: [], add: [{ kind: 'chats', path: '/downloads/conversations.json', conversations: [0] }, { kind: 'text', text: 'Prompt: Why?' }] }]))
  await screen.findByText(/Kept with it: chat “Mixed model in R” \(ChatGPT export, 2 exchanges\); pasted text/)

  // each kept chat is classified like an answer of the editor's own AI; the choice goes into the disclosure
  const chat = within(screen.getByRole('group', { name: 'chat “Mixed model in R” (ChatGPT export, 2 exchanges)' }))
  await user.type(chat.getByLabelText('Comment on this input'), 'Wrote the code myself')
  await user.click(chat.getByRole('button', { name: '✎ changed' }))
  await waitFor(() => expect(calls.annotated.at(-1)).toEqual(['external:chat-0-0.json', 'adapted', 'Wrote the code myself']))
  expect(await chat.findByText(/in your own way · “Wrote the code myself”/)).toBeTruthy()
  expect(within(screen.getByRole('group', { name: 'pasted text' })).getByRole('button', { name: '✓ used' })).toBeTruthy()

  // a correction keeps what is there unless it is taken away
  await user.click(screen.getByRole('button', { name: 'Correct the statement about ChatGPT' }))
  dialog = within(screen.getByRole('dialog', { name: 'Correct the statement' }))
  await user.click(dialog.getByRole('button', { name: 'Take away pasted text' }))
  await user.click(dialog.getByRole('button', { name: 'Save the correction' }))
  await waitFor(() => expect(calls.project.at(-1)).toMatchObject(['state', { id: 'x1', attachments: [{ file: 'chat-0-0.json' }], add: [] }]))
  await waitFor(() => expect(screen.queryByText(/pasted text/)).toBeNull())

  // the disclosure offers the appendix only when something is kept
  await user.click(screen.getByRole('button', { name: 'Disclosure…' }))
  const disclosure = within(screen.getByRole('dialog', { name: /Disclos/ }))
  await user.click(disclosure.getByRole('checkbox', { name: /appendix of AI use outside the editor/ }))
  await user.click(disclosure.getByRole('button', { name: /Write|Export|Create/ }))
  await waitFor(() => expect(calls.exported.at(-1)).toMatchObject({ withOutside: true }))
})

test('a file that is no chat is kept as it is', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ chatPicked: '/downloads/notes.pdf' })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  await user.click(screen.getByRole('button', { name: 'State AI use elsewhere…' }))
  const dialog = within(screen.getByRole('dialog', { name: 'AI use outside the editor' }))
  await user.type(dialog.getByLabelText('Tool'), 'Elicit')
  await user.type(dialog.getByLabelText('What it was used for'), 'Finding studies')
  await user.click(dialog.getByRole('button', { name: 'Add a chat or file…' }))
  await dialog.findByText('file notes.pdf')
  await user.click(dialog.getByRole('button', { name: 'Add to the log' }))
  await waitFor(() => expect(calls.project.at(-1)).toMatchObject(['state', { add: [{ kind: 'file', path: '/downloads/notes.pdf' }] }]))
  await screen.findByText('Kept with it: file notes.pdf')
  // nothing kept that could be printed: the disclosure still offers the appendix, since the file is named there
  expect((screen.getByRole('button', { name: 'Disclosure…' }) as HTMLButtonElement).disabled).toBe(false)
})

test('a new author is shown around: the tour goes through the window part by part, marks what it speaks about, and is told to the app once it is through', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { showTour: true } })
  const { container } = render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const tour = within(await screen.findByRole('dialog', { name: 'You write, the AI reads' }))
  tour.getByText('Step 1 of 12')
  expect(tour.queryByRole('button', { name: 'Back' })).toBeNull()
  const marked = () => [...container.querySelectorAll('.toured')].map(part => part.textContent)

  // the AI is set up here, so that step offers nothing to do; Settings is marked
  await user.click(tour.getByRole('button', { name: 'Next' }))
  screen.getByRole('dialog', { name: 'Choose the AI' })
  expect(tour.queryByRole('button', { name: 'Set up the AI…' })).toBeNull()
  expect(marked()).toEqual(['Settings…'])
  await user.click(tour.getByRole('button', { name: 'Next' }))
  expect(marked()).toEqual(['Open…', 'New…'])

  // the steps about the side panel show the tab they speak about
  await user.click(tour.getByRole('button', { name: 'Next' }))
  await user.click(tour.getByRole('button', { name: 'Next' }))
  screen.getByRole('dialog', { name: 'Ask about your text' })
  expect(screen.getByRole('tab', { name: 'Ask' }).getAttribute('aria-selected')).toBe('true')
  for (const name of ['Experts', 'Live review', 'Plan', 'Sources', 'Log']) {
    await user.click(tour.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('tab', { name: new RegExp(`^${name}`) }).getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('.panel')?.classList.contains('toured')).toBe(true)
  }
  // back is a step back, tab and all
  await user.click(tour.getByRole('button', { name: 'Back' }))
  expect(screen.getByRole('tab', { name: 'Sources' }).getAttribute('aria-selected')).toBe('true')
  await user.click(tour.getByRole('button', { name: 'Next' }))

  await user.click(tour.getByRole('button', { name: 'Next' }))
  expect(marked()).toEqual(['Export…', 'Disclosure…'])
  await user.click(tour.getByRole('button', { name: 'Next' }))
  tour.getByText('Step 12 of 12')
  expect(calls.support).toEqual([])
  await user.click(tour.getByRole('button', { name: 'Done' }))
  expect(calls.support).toEqual(['tour'])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(marked()).toEqual([])
})

test('at the very first start the tour comes before the set-up, offers it, and skipping the tour leads to it', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ isReady: false, settings: { isFirstRun: true, hasKey: false, showTour: true, openAtStart: null } })
  render(<App api={api} makeEditor={plainEditor} />)
  const tour = within(await screen.findByRole('dialog', { name: 'You write, the AI reads' }))
  expect(screen.queryByRole('dialog', { name: 'Set up the AI' })).toBeNull()

  // no document is open: the tour says so where it speaks about parts that are not there
  await user.click(tour.getByRole('button', { name: 'Next' }))
  tour.getByRole('button', { name: 'Set up the AI…' })
  expect(tour.queryByRole('note')).toBeNull()
  await user.click(tour.getByRole('button', { name: 'Next' }))
  await user.click(tour.getByRole('button', { name: 'Next' }))
  expect(tour.getByRole('note').textContent).toBe('Open a document to see this part of the window.')

  await user.click(tour.getByRole('button', { name: 'Skip the tour' }))
  expect(calls.support).toEqual(['tour'])
  expect(screen.queryByRole('dialog', { name: 'Write' })).toBeNull()
  await screen.findByRole('dialog', { name: 'Set up the AI' })
})

test('the tour can be seen again: from the first page, and from About in the settings', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(screen.queryByRole('dialog')).toBeNull() // seen before: it does not start by itself
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const settings = within(await screen.findByRole('dialog', { name: 'Settings' }))
  await user.click(settings.getByRole('tab', { name: 'About' }))
  await user.click(settings.getByRole('button', { name: 'Show the tour' }))
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
  screen.getByRole('dialog', { name: 'You write, the AI reads' })
  // Escape closes it
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()

  const fresh = standIn({ settings: { openAtStart: null } })
  render(<App api={fresh.api} makeEditor={plainEditor} />)
  await user.click(await screen.findByRole('button', { name: 'Take the tour' }))
  screen.getByRole('dialog', { name: 'You write, the AI reads' })
})

test('usage figures are asked for once, nothing is ticked, and only what was ticked is agreed to', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { usage: { isAvailable: true, isAsked: false, installation: null } } })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'May the editor say that it is used?' }))
  const ping = dialog.getByRole('checkbox', { name: /a sign of use at each start/ }) as HTMLInputElement
  const figures = dialog.getByRole('checkbox', { name: /figures of each session/ }) as HTMLInputElement
  expect([ping.checked, figures.checked]).toEqual([false, false])
  // agreeing to nothing is not an agreement
  expect((dialog.getByRole('button', { name: 'Agree to what is ticked' }) as HTMLButtonElement).disabled).toBe(true)

  // what would go out and the statement can be read before deciding
  await user.click(dialog.getByRole('button', { name: 'Show what would be sent' }))
  expect(((await dialog.findByLabelText('At start')) as HTMLTextAreaElement).value).toContain('"kind": "start"')
  await user.click(dialog.getByRole('button', { name: 'Read the privacy statement' }))
  expect(((await dialog.findByLabelText('Privacy statement')) as HTMLTextAreaElement).value).toBe('Privacy statement: usage figures')

  await user.click(ping)
  await user.click(dialog.getByRole('button', { name: 'Agree to what is ticked' }))
  await waitFor(() => expect(calls.usage).toEqual([[true, false]]))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'May the editor say that it is used?' })).toBeNull())

  // the settings show what stands, and a tick taken away there is saved as a withdrawal
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  const settings = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(settings.getByRole('tab', { name: 'About' }))
  const standing = settings.getByRole('checkbox', { name: /a sign of use at each start/ }) as HTMLInputElement
  expect(standing.checked).toBe(true)
  expect(settings.getByText('This installation’s number: a1b2c3')).toBeTruthy()
  await user.click(standing)
  await user.click(settings.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.preferences.at(-1)).toMatchObject({ usagePing: false, usageFigures: false }))
})

test('closing the question about usage figures is a no, and without a server nobody is asked or shown anything', async () => {
  const user = userEvent.setup()
  const asked = standIn({ settings: { usage: { isAvailable: true, isAsked: false, installation: null } } })
  const first = render(<App api={asked.api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'May the editor say that it is used?' }))
  await user.click(dialog.getByRole('checkbox', { name: /figures of each session/ }))
  await user.click(dialog.getByRole('button', { name: 'Send nothing' }))
  await waitFor(() => expect(asked.calls.usage).toEqual([[false, false]]))
  first.unmount()

  const quiet = standIn()
  render(<App api={quiet.api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  const settings = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(settings.getByRole('tab', { name: 'About' }))
  expect(settings.queryByText('Usage figures')).toBeNull()
  expect(quiet.calls.usage).toEqual([])
})

test('a document can have an AI of its own: it is kept with the document, and the general settings stay', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  let dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  const own = dialog.getByRole('checkbox', { name: 'Only for thesis.md' }) as HTMLInputElement
  expect(own.checked).toBe(false)
  await user.click(own)
  const model = dialog.getByLabelText(/^Model/) as HTMLInputElement
  await user.clear(model)
  await user.type(model, 'claude-haiku-5-5')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['set', { ai: { backend: 'anthropic', model: 'claude-haiku-5-5', baseUrl: '', maxTokens: 0 } }]))
  expect(calls.settings).toEqual([])
  // the window says which model this document is asked with
  await waitFor(() => expect(within(screen.getByRole('contentinfo')).getByText(/claude-haiku-5-5/)).toBeTruthy())

  // giving it up shows the general settings again, and saving takes the document's own away
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
  const again = dialog.getByRole('checkbox', { name: 'Only for thesis.md' }) as HTMLInputElement
  expect(again.checked).toBe(true)
  expect((dialog.getByLabelText(/^Model/) as HTMLInputElement).value).toBe('claude-haiku-5-5')
  await user.click(again)
  expect((dialog.getByLabelText(/^Model/) as HTMLInputElement).value).toBe('claude-opus-5-5')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['set', {}]))
  expect(calls.settings).toEqual([])
  await waitFor(() => expect(within(screen.getByRole('contentinfo')).getByText(/claude-opus-5-5/)).toBeTruthy())
})

test('a file is linked for one expert from that expert’s own card, and taken away there', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Experts' }))
  const files = (name: string) => screen.getByRole('button', { name: `Background files of ${name}` })
  expect(files('Reviewer #2').textContent).toBe('Files')
  // the expert's own link opens the dialog of the files, set to this expert
  await user.click(files('Reviewer #2'))
  const dialog = within(screen.getByRole('dialog', { name: 'Background files' }))
  const shown = () => dialog.getByLabelText('Show') as HTMLSelectElement
  expect(shown().value).toBe('reviewer-2')
  const reviewer = () => within(screen.getByRole('group', { name: 'Background files of Reviewer #2' }))
  reviewer().getByText('No file is linked for Reviewer #2 alone.')
  await user.click(reviewer().getByRole('button', { name: 'Link a file for Reviewer #2…' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['link', '/work/wording.md', ['reviewer-2']]))
  await waitFor(() => expect(files('Reviewer #2').textContent).toBe('Files (1)'))
  // the list of all files says the same
  await user.selectOptions(shown(), '')
  expect(dialog.getByRole('button', { name: 'Who gets wording.md' }).textContent).toBe('For Reviewer #2')

  // the same file for a second expert: both get it
  await user.selectOptions(shown(), 'clinician')
  await user.click(dialog.getByRole('button', { name: 'Link a file for The Clinician…' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['link', '/work/wording.md', ['reviewer-2', 'clinician']]))

  // taken from one it stays with the other; taken from the last it is unlinked, not handed to everyone
  await user.selectOptions(shown(), 'reviewer-2')
  await user.click(dialog.getByRole('button', { name: 'Take wording.md away from Reviewer #2' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['link', '/work/wording.md', ['clinician']]))
  await user.selectOptions(shown(), 'clinician')
  await user.click(dialog.getByRole('button', { name: 'Take wording.md away from The Clinician' }))
  await waitFor(() => expect(calls.project.at(-1)).toEqual(['unlink', '/work/wording.md']))
  await user.selectOptions(shown(), '')
  await dialog.findByText('None linked.')
})

test('Escape closes a dialog', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  await user.click(await screen.findByLabelText('Format'))
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByLabelText('Format')).toBeNull())
})

test('an answer that is coming in can be stopped, and what was read stays', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ holdAnswer: true })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
  await user.type(screen.getByLabelText('Ask the AI'), 'Any feedback?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText('Why subjects')
  await user.click(screen.getByRole('button', { name: 'Stop' }))
  expect(calls.picked).toEqual(['stopped'])
  // the part that came is the answer, marked as incomplete, and waits to be classified like any other
  await screen.findByText(/The answer is incomplete: The author stopped it\./)
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
  expect(await screen.findByRole('button', { name: '✓ used' })).toBeTruthy()
})

test('a classification can be changed afterwards', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.type(screen.getByLabelText('Ask the AI'), 'Any feedback?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await user.click(await screen.findByRole('button', { name: '✗ not used' }))
  await screen.findByText(/decided against it/)

  // thought better of it: the choices come back, with the way out of leaving it
  await user.click(screen.getByRole('button', { name: 'Change “✗ not used”' }))
  await user.click(screen.getByRole('button', { name: 'Leave it as it is' }))
  expect(screen.queryByRole('button', { name: '✓ used' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Change “✗ not used”' }))
  await user.type(screen.getByLabelText('Comment on this input'), 'took it after all')
  await user.click(screen.getByRole('button', { name: '✓ used' }))
  await waitFor(() => expect(calls.annotated).toEqual([['t1', 'rejected', ''], ['t1', 'adopted', 'took it after all']]))
  await screen.findByText(/as suggested/)
})

test('a document on its own becomes the first file of a project, and files are added to it', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Project' }))
  expect(screen.getByText(/This document is a project of its own/)).toBeTruthy()

  // what is typed is saved before the document is opened again as the project's first file
  await user.type(screen.getByLabelText('Document'), 'More.')
  await user.click(screen.getByRole('button', { name: 'Make a project of several files…' }))
  await waitFor(() => expect(calls.files).toEqual([['make', '/work/book.queskat.json']]))
  expect(calls.saved.at(-1)).toContain('More.')
  const files = within(await screen.findByRole('list', { name: 'Files' }))
  expect(files.getByText('thesis.md').getAttribute('aria-current')).toBe('true')
  expect(screen.getByRole('button', { name: 'book' }).getAttribute('title')).toContain('files of this project')
  // a project keeps at least one file
  expect(files.getByRole('button', { name: 'Take out' })).toHaveProperty('disabled', true)

  await user.click(screen.getByRole('button', { name: 'Add a file…' }))
  await waitFor(() => expect(calls.files.at(-1)).toEqual(['add', '/work/results.md']))
  expect(await files.findByRole('button', { name: 'results.md' })).toBeTruthy()
})

test('a file of a project can be exported and disclosed alone or with the whole project', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ book: ['thesis.md', 'method.md', 'results.md'] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Export…' }))
  const of = await screen.findByLabelText('Of')
  expect((of as HTMLSelectElement).value).toBe('document')
  await user.selectOptions(screen.getByLabelText('Format'), 'docx')
  await user.selectOptions(of, 'The whole project “book” (3 files)')
  expect(screen.getByText(/front matter are taken from the first file/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await waitFor(() => expect(calls.exports.at(-1)?.slice(0, 2)).toEqual(['docx', '/work/book.docx']))
  expect(calls.pdf.at(-1)?.wholeProject).toBe(true)
  // the choice is for this export: it is not kept with the project's layout
  expect((await api.exportSetup())[3]?.wholeProject ?? false).toBe(false)
  await user.selectOptions(of, 'This document')
  await user.click(screen.getByRole('button', { name: 'Export' }))
  await waitFor(() => expect(calls.exports.at(-1)?.slice(0, 2)).toEqual(['docx', '/work/thesis.docx']))
  expect(calls.pdf.at(-1)?.wholeProject ?? false).toBe(false)
  await user.click(within(screen.getByRole('dialog', { name: 'Exported' })).getByRole('button', { name: 'Close' }))

  // this file was never put to the AI; another file of the project may have been
  await user.click(screen.getByRole('button', { name: 'Disclosure…' }))
  await user.selectOptions(screen.getByLabelText('Of'), 'The whole project “book” (3 files)')
  // another file may have kept chats, so their appendix is offered for the whole
  await user.click(screen.getByLabelText(/appendix of AI use outside the editor/))
  await user.click(screen.getByRole('button', { name: 'Write the disclosure' }))
  await waitFor(() => expect(calls.exported).toEqual([{ language: 'en', format: 'md', withPrompts: false, withAnswers: false, withOutside: true, wholeProject: true }]))
})

test('the AI reads the other files of a project only when the author allows it', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB }, book: ['thesis.md', 'method.md'] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Project' }))
  const allow = (await screen.findByLabelText('The AI may read the other files of the project')) as HTMLInputElement
  // off until it is switched on: asked in a file, the AI stays with that file
  expect(allow.checked).toBe(false)
  expect(screen.getByText(/what it reads goes to your AI provider/)).toBeTruthy()
  await user.click(allow)
  await waitFor(() => expect(calls.files.at(-1)).toEqual(['aiReads', true]))
  await waitFor(() => expect((screen.getByLabelText('The AI may read the other files of the project') as HTMLInputElement).checked).toBe(true))
})

test('an explanation shows one line, and the rest only when it is asked for', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ settings: { preferences: EVERY_TAB } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Project' }))
  // the first line is there; what is good to know once is behind "More", for the mouse and the keyboard alike
  expect(screen.getByText(/This document is a project of its own/)).toBeTruthy()
  const rest = screen.getByText(/A project is one small file beside the chapters/)
  expect(rest.hidden).toBe(true)
  const more = screen.getByRole('button', { name: 'More' })
  expect(more.getAttribute('aria-expanded')).toBe('false')
  expect(more.getAttribute('aria-controls')).toBe(rest.id)
  more.focus()
  await user.keyboard('{Enter}')
  expect(rest.hidden).toBe(false)
  const less = screen.getByRole('button', { name: 'Less' })
  expect(less.getAttribute('aria-expanded')).toBe('true')
  await user.click(less)
  expect(rest.hidden).toBe(true)
})

test('the project tab shows every file against its plan and the whole against its target, and opens, orders, renames and takes out files', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: EVERY_TAB }, book: ['thesis.md', 'method.md', 'results.md'] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('tab', { name: 'Project' }))
  const rows = () => within(screen.getByRole('list', { name: 'Files' })).getAllByRole('listitem').map(row => row.textContent ?? '')
  await waitFor(() => expect(rows()).toHaveLength(3))
  expect(rows()[0]).toMatch(/^thesis\.mdopen.*no plan/)
  expect(rows()[1]).toMatch(/method\.md100 of 400 words · 25 % of its plan · 1 of 4 points/)
  expect(screen.getByText('No goal for the whole project yet.')).toBeTruthy()
  expect(screen.getByText('The files’ own plans add up to 400 words.')).toBeTruthy()

  // the whole: a goal in the author's words and a number of words
  await user.click(screen.getByRole('button', { name: 'Goal and words of the whole' }))
  await user.type(screen.getByLabelText('What the whole is to say or reach'), 'A book on walking breaks.')
  await user.type(screen.getByLabelText('Words in all files together'), '40.000')
  await user.click(screen.getByRole('button', { name: 'Save the goal' }))
  await waitFor(() => expect(calls.files.at(-1)).toEqual(['goal', 'A book on walking breaks.', 40000]))
  expect(await screen.findByText('A book on walking breaks.')).toBeTruthy()
  expect(screen.getByText(/of 40,000 words in all files/)).toBeTruthy()
  expect(screen.getByRole('progressbar', { name: 'Words in all files' })).toBeTruthy()

  // the order of the text
  await user.click(screen.getByRole('button', { name: 'Move results.md up' }))
  await waitFor(() => expect(calls.files.at(-1)).toEqual(['order', '/work/thesis.md', '/work/results.md', '/work/method.md']))
  await waitFor(() => expect(rows()[1]).toMatch(/^results\.md/))
  expect(screen.getByRole('button', { name: 'Move thesis.md up' })).toHaveProperty('disabled', true)

  // another file gets a new name here; a name the app refuses stays to be corrected
  await user.click(within(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('listitem')[1]!).getByRole('button', { name: 'Rename' }))
  const name = screen.getByLabelText('New name for results.md')
  await user.clear(name)
  await user.type(name, 'findings')
  await user.click(within(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('listitem')[1]!).getByRole('button', { name: 'Rename' }))
  expect((await screen.findByRole('alert')).textContent).toContain('ends in .md')
  await user.type(screen.getByLabelText('New name for results.md'), '.md')
  await user.click(within(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('listitem')[1]!).getByRole('button', { name: 'Rename' }))
  await waitFor(() => expect(calls.files.at(-1)).toEqual(['rename', '/work/results.md', 'findings.md']))
  await waitFor(() => expect(rows()[1]).toMatch(/^findings\.md/))
  // the open document is renamed with the window's own "Move…", which takes the text as it is
  await user.click(within(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('listitem')[0]!).getByRole('button', { name: 'Rename' }))
  await waitFor(() => expect(calls.moved).toHaveLength(1))

  // a click opens another file, and what was typed in this one is saved first
  await user.type(screen.getByLabelText('Document'), 'Unsaved.')
  await user.click(screen.getByRole('button', { name: 'method.md' }))
  await waitFor(() => expect(screen.getByText('method.md', { selector: '[aria-current]' })).toBeTruthy())
  expect(calls.saved.at(-1)).toContain('Unsaved.')
  expect((screen.getByLabelText('Document') as HTMLTextAreaElement).value).toBe('# method.md\n')

  await user.click(within(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('listitem')[1]!).getByRole('button', { name: 'Take out' }))
  await waitFor(() => expect(calls.files.at(-1)).toEqual(['remove', '/work/findings.md']))
  await waitFor(() => expect(rows()).toHaveLength(2))
})

const NEWER: UpdateFound = { state: 'newer', version: '0.2.0-alpha', notes: '### Added\n\n- **Tables** can be sorted. See [the guide](https://example.org/guide).', date: '2026-12-01', isNews: true, canInstall: true }

test('a newer version is shown by itself once, with what changed, and installing saves the document first', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ update: NEWER })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'Updates' }))
  expect(dialog.getByText('Version 0.2.0-alpha is available, released on 2026-12-01. You have 0.1.0.')).toBeTruthy()
  const notes = within(dialog.getByLabelText('What changed'))
  expect(notes.getByText('Tables')).toBeTruthy()
  // the notes are text: a link in them leads nowhere
  expect(notes.queryByRole('link')).toBeNull()
  expect(notes.getByText('the guide')).toBeTruthy()
  expect(calls.updates).toEqual(['start'])

  // not now: the notice is gone, and the footer still says that there is a newer version
  await user.click(dialog.getByRole('button', { name: 'Later' }))
  expect(screen.queryByRole('dialog', { name: 'Updates' })).toBeNull()
  expect(calls.updates).toEqual(['start'])
  await user.type(await screen.findByRole('textbox', { name: 'Document' }), 'More.')
  await user.click(screen.getByRole('button', { name: '0.2.0-alpha is available' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Updates' })).getByRole('button', { name: 'Install and restart' }))
  await waitFor(() => expect(calls.updates).toEqual(['start', 'install']))
  expect(calls.saved.at(-1)).toContain('More.')
})

test('a version the author was told about before only stands in the footer, and one that cannot install itself points to the releases', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ update: { ...NEWER, isNews: false, canInstall: false } })
  render(<App api={api} makeEditor={plainEditor} />)
  const more = await screen.findByRole('button', { name: '0.2.0-alpha is available' })
  expect(screen.queryByRole('dialog', { name: 'Updates' })).toBeNull()
  await user.click(more)
  const dialog = within(screen.getByRole('dialog', { name: 'Updates' }))
  expect(dialog.queryByRole('button', { name: 'Install and restart' })).toBeNull()
  expect(dialog.getByText(/cannot update itself/)).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Releases page' }))
  expect(calls.pages).toEqual(['releases'])
})

test('checking by hand says that this is the newest version, or why the server could not be asked', async () => {
  const user = userEvent.setup()
  const newest = standIn({ update: { state: 'newest' } })
  const first = render(<App api={newest.api} makeEditor={plainEditor} />)
  await screen.findByRole('textbox', { name: 'Document' })
  expect(screen.queryByRole('dialog', { name: 'Updates' })).toBeNull()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('tab', { name: 'About' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Check for updates…' }))
  expect(await within(await screen.findByRole('dialog', { name: 'Updates' })).findByText('You have the newest version (0.1.0).')).toBeTruthy()
  expect(newest.calls.updates).toEqual(['start', 'check'])
  first.unmount()

  // the server is down: the start says nothing, the check by hand says why
  const down = standIn({ update: 'The server could not be reached.' })
  render(<App api={down.api} makeEditor={plainEditor} />)
  await screen.findByRole('textbox', { name: 'Document' })
  expect(screen.queryByRole('dialog', { name: 'Updates' })).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('tab', { name: 'About' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Check for updates…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Updates' }))
  expect((await dialog.findByRole('alert')).textContent).toBe('The check did not work. The server could not be reached.')
  expect(dialog.getByRole('button', { name: 'Releases page' })).toBeTruthy()
})

test('a skipped version leaves the status bar', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ update: NEWER })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'Updates' }))
  expect(screen.getByRole('button', { name: '0.2.0-alpha is available' })).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Skip this version' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Updates' })).toBeNull())
  expect(screen.queryByRole('button', { name: '0.2.0-alpha is available' })).toBeNull()
  expect(calls.updates).toEqual(['start', 'skip 0.2.0-alpha'])
})

test('"Check for Updates…" in the menu opens the same dialog, also over the settings', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ update: { state: 'newest' } })
  render(<App api={api} makeEditor={plainEditor} />)
  await screen.findByRole('textbox', { name: 'Document' })
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  act(() => updateAsked())
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
  expect(await within(await screen.findByRole('dialog', { name: 'Updates' })).findByText('You have the newest version (0.1.0).')).toBeTruthy()
  expect(calls.updates).toEqual(['start', 'check'])
})

test('with the check at start switched off nothing is asked, and a version that does not check shows nothing about updates', async () => {
  const user = userEvent.setup()
  const off = standIn({ update: NEWER, settings: { preferences: { ...STANDARD, updateCheck: false } } })
  const first = render(<App api={off.api} makeEditor={plainEditor} />)
  await screen.findByRole('textbox', { name: 'Document' })
  expect(off.calls.updates).toEqual([])
  expect(screen.queryByRole('dialog', { name: 'Updates' })).toBeNull()
  // the settings say what the check sends, and switching it on again is saved
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  const settings = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(settings.getByRole('tab', { name: 'About' }))
  const check = settings.getByRole('checkbox', { name: 'Ask at each start whether there is a newer version' }) as HTMLInputElement
  expect(check.checked).toBe(false)
  expect(settings.getByText(/one request to GitHub/)).toBeTruthy()
  await user.click(check)
  await user.click(settings.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(off.calls.preferences.at(-1)).toMatchObject({ updateCheck: true }))
  first.unmount()

  const without = standIn()
  render(<App api={without.api} makeEditor={plainEditor} />)
  await screen.findByRole('textbox', { name: 'Document' })
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  const none = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(none.getByRole('tab', { name: 'About' }))
  expect(none.queryByRole('button', { name: 'Check for updates…' })).toBeNull()
  expect(none.queryByText(/one request to GitHub/)).toBeNull()
  expect(without.calls.updates).toEqual([])
})

test('while an update is fetched the dialog shows how far it is, and then that it is installed', async () => {
  const user = userEvent.setup()
  let arrive = () => {}
  const { api } = standIn({ update: NEWER, installWaits: () => new Promise<void>(resolve => (arrive = resolve)) })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'Updates' }))
  await user.click(dialog.getByRole('button', { name: 'Install and restart' }))
  expect(await dialog.findByText(/Fetching and installing/)).toBeTruthy()
  act(() => updateHeard({ done: 4_200_000, total: 12_000_000, isFetched: false }))
  expect(dialog.getByText('4.2 of 12.0 MB')).toBeTruthy()
  expect((dialog.getByRole('progressbar') as HTMLProgressElement).value).toBe(4_200_000)
  // a server that does not say how large the file is: only what has come
  act(() => updateHeard({ done: 5_000_000, total: null, isFetched: false }))
  expect(dialog.getByText('5.0 MB')).toBeTruthy()
  act(() => updateHeard({ done: 12_000_000, total: 12_000_000, isFetched: true }))
  expect(dialog.getByText(/Checking the signature and installing/)).toBeTruthy()
  // the window cannot be closed meanwhile
  expect((dialog.getByRole('button', { name: 'Later' }) as HTMLButtonElement).disabled).toBe(true)
  arrive()
})

test('an update that fails says why and leaves the editor as it is', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ update: NEWER, installFails: 'The update could not be installed: the signature does not fit.' })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'Updates' }))
  await user.click(dialog.getByRole('button', { name: 'Install and restart' }))
  expect((await dialog.findByRole('alert')).textContent).toBe('The update could not be installed: the signature does not fit.')
  expect(calls.updates).toEqual(['start', 'install'])
  expect((dialog.getByRole('button', { name: 'Install and restart' }) as HTMLButtonElement).disabled).toBe(false)
})

test('at the first start the terms are shown before anything else, and the editor goes on only with an agreement', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ update: NEWER, settings: { terms: { isDue: true, isChange: false, version: '2026-11-28' }, showTour: true, usage: { isAvailable: true, isAsked: false, installation: null } } })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'Terms of use and privacy' }))
  expect(dialog.getByText(/^Before you start/)).toBeTruthy()
  expect(await dialog.findByText('The provider is not liable.')).toBeTruthy()
  // nothing else asks or shows itself meanwhile, and the server was not asked about a newer version
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(calls.updates).toEqual([])
  // Escape is no answer
  await user.keyboard('{Escape}')
  expect(screen.getByRole('dialog', { name: 'Terms of use and privacy' })).toBeTruthy()
  // the privacy statement can be read in the same place
  await user.click(dialog.getByRole('tab', { name: 'Privacy statement' }))
  expect(await dialog.findByText('Privacy statement: usage figures')).toBeTruthy()
  expect(dialog.getByText(/is not a consent to usage figures/)).toBeTruthy()

  await user.click(dialog.getByRole('button', { name: 'I agree to the terms of use' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Terms of use and privacy' })).toBeNull())
  expect(calls.terms).toEqual(['agreed'])
  // now what waited comes: the check for a newer version ran
  await waitFor(() => expect(calls.updates).toEqual(['start']))
})

test('changed terms are asked for again after an update, and not agreeing closes the editor', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { terms: { isDue: true, isChange: true, version: '2026-11-28' } } })
  render(<App api={api} makeEditor={plainEditor} />)
  const dialog = within(await screen.findByRole('dialog', { name: 'Terms of use and privacy' }))
  expect(dialog.getByText(/comes with changed terms of use or a changed privacy statement/)).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Do not agree and quit' }))
  expect(calls.terms).toEqual(['quit'])
  expect(screen.getByRole('dialog', { name: 'Terms of use and privacy' })).toBeTruthy()
})

test('the terms and the privacy statement can be read again in the settings', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await screen.findByLabelText('Document')
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings…' }))
  const settings = within(screen.getByRole('dialog', { name: 'Settings' }))
  await user.click(settings.getByRole('tab', { name: 'About' }))
  await user.click(settings.getByRole('button', { name: 'Terms of use' }))
  expect(await settings.findByText('The provider is not liable.')).toBeTruthy()
  await user.click(settings.getByRole('button', { name: 'Privacy statement' }))
  expect(await settings.findByText('Privacy statement: usage figures')).toBeTruthy()
  expect(settings.queryByText('The provider is not liable.')).toBeNull()
})

test('places the export reads differently are counted in the status bar, listed with what to do, mended by a click, and named in the export dialog', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // a text the export reads as the view shows it has no such count
  expect(screen.queryByRole('button', { name: /the export reads differently/ })).toBeNull()
  const list: Finding = { rule: 'listNeedsEmptyLine', line: 3, from: 20, to: 30, fix: [20] }
  const lines: Finding = { rule: 'linesRunTogether', line: 12, from: 80, to: 99, count: 4 }
  act(() => lastEditor.check([list, lines]))
  await user.click(screen.getByRole('button', { name: '2 places the export reads differently' }))
  const panel = within(screen.getByRole('group', { name: 'What the export reads differently' }))
  expect(panel.getByText('An empty line is missing before this list: the export sets it as running text.')).toBeTruthy()
  expect(panel.getByText(/These 4 lines become one in the export/)).toBeTruthy()
  // each place leads to its line; only what an empty line mends beyond doubt has a button for it
  await user.click(panel.getByRole('button', { name: 'Line 12' }))
  expect(lastEditor.jumps).toEqual([12])
  expect(panel.getAllByRole('button', { name: 'Insert the empty line' }).length).toBe(1)
  await user.click(panel.getByRole('button', { name: 'Insert the empty line' }))
  expect(lastEditor.mends).toEqual([list])
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: 'What the export reads differently' })).toBeNull()
  // the export dialog says it and does not refuse the export; its link leads to the list
  await user.click(screen.getByRole('button', { name: 'Export…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Export the document' }))
  expect(dialog.getByText(/2 places of the text will come out differently/)).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Show them' }))
  expect(screen.queryByRole('dialog', { name: 'Export the document' })).toBeNull()
  expect(screen.getByRole('group', { name: 'What the export reads differently' })).toBeTruthy()
  await user.keyboard('{Escape}')

  // the author switches the hints off: the text is no longer underlined, the count stays as a quiet hint, and the export dialog says nothing (#72)
  withStorage()
  await user.click(screen.getByRole('button', { name: 'Export hints' }))
  await waitFor(() => expect(lastEditor.view?.exportMarks).toBe(false))
  expect(screen.getByRole('button', { name: 'Export hints' }).getAttribute('aria-pressed')).toBe('false')
  expect(screen.getByRole('button', { name: '2 places the export reads differently' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Export…' }))
  const quiet = within(await screen.findByRole('dialog', { name: 'Export the document' }))
  expect(quiet.queryByText(/places of the text will come out differently/)).toBeNull()
  vi.unstubAllGlobals()
})

const MORNING = { id: '2026-11-29T09-00-00-000Z', ts: '2026-11-29T09:00:00.000Z', words: 6, text: '# Thesis\n\nWe recruited 48 subjects.\n\nA paragraph of the morning.\n' }
const EARLIER = { id: '2026-11-28T16-30-00-000Z', ts: '2026-11-28T16:30:00.000Z', words: 4, text: '# Thesis\n\nWe recruited 48 subjects.\n' }

test('the author looks at a saved state, sees what would change and what happens to the record, and goes back to it', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: { ...STANDARD, keepStates: true } }, states: [MORNING, EARLIER] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // a question to the AI, and a line that is not saved yet
  await user.type(screen.getByLabelText('Ask the AI'), 'is this clear?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/why subjects/)
  await user.type(screen.getByLabelText('Document'), '\nA line I regret.')

  await user.click(screen.getByRole('button', { name: 'States…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Saved states' }))
  // what going back does to the record is said before anything is chosen, and nothing can be done yet
  expect(dialog.getByText(/its record of AI use with it: questions and answers from after that state no longer count, but stay in the log/)).toBeTruthy()
  expect(dialog.getByText('Choose a state to see what would change.')).toBeTruthy()
  expect((dialog.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
  const list = within(dialog.getByRole('radiogroup', { name: 'The saved states, newest first' }))
  expect(list.getAllByRole('radio')).toHaveLength(2)
  expect(list.getByText('6 words')).toBeTruthy()

  // the state of the morning: one paragraph would come back, the line just typed would go
  await user.click(list.getAllByRole('radio')[0]!)
  const changes = within(await dialog.findByRole('group', { name: 'What would change' }))
  expect(await changes.findByText('Against the text as it is now: 1 paragraph would come back, 1 paragraph would go.')).toBeTruthy()
  expect(changes.getByText('A paragraph of the morning.').closest('ins')).not.toBeNull()
  expect(changes.getByText('A line I regret.').closest('del')).not.toBeNull()

  await user.click(dialog.getByRole('button', { name: 'Restore' }))
  // the outcome is a message of its own: what the document is now, what no longer counts, and where the text went
  const done = within(await screen.findByRole('dialog', { name: 'Restored' }))
  expect(done.getByText(/^The document is as it was on /)).toBeTruthy()
  expect(done.getByText('1 question to the AI from after that state no longer counts; the log keeps it.')).toBeTruthy()
  expect(done.getByText('The text as it was just before is the newest saved state.')).toBeTruthy()
  // the unsaved text went along, so that it is kept; the editor shows the state, and it counts as saved
  expect(calls.restored).toEqual([[MORNING.id, '# Thesis\n\nWe recruited 48 subjects.\n\nA line I regret.']])
  expect((screen.getByLabelText('Document') as HTMLTextAreaElement).value).toBe(MORNING.text)
  await user.click(done.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText('saved')).toBeTruthy()
  expect(calls.saved).toEqual([])
})

test('a state that is the present text cannot be gone back to, Cancel changes nothing, and a failure is said where it happened', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ settings: { preferences: { ...STANDARD, keepStates: true } }, states: [EARLIER] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'States…' }))
  let dialog = within(await screen.findByRole('dialog', { name: 'Saved states' }))
  await user.click(dialog.getByRole('radio'))
  expect(await dialog.findByText('This state is the text as it is now.')).toBeTruthy()
  expect((dialog.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls.restored).toEqual([])

  // the state is gone by the time it is asked for: an error, in the dialog, and the document as it was
  await user.type(screen.getByLabelText('Document'), ' More.')
  await user.click(screen.getByRole('button', { name: 'States…' }))
  dialog = within(await screen.findByRole('dialog', { name: 'Saved states' }))
  await user.click(dialog.getByRole('radio'))
  await dialog.findByText(/1 paragraph would go/)
  api.restoreState = async () => {
    throw 'That saved state is no longer there.'
  }
  await user.click(dialog.getByRole('button', { name: 'Restore' }))
  expect((await dialog.findByRole('alert')).textContent).toBe('That saved state is no longer there.')
  expect((screen.getByLabelText('Document') as HTMLTextAreaElement).value).toBe('# Thesis\n\nWe recruited 48 subjects.\n More.')
})

test('states are reached only where some are kept or there are some, and the settings switch them on with their number', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(screen.queryByRole('button', { name: 'States…' })).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Files' }))
  // the number is asked for only once states are kept, and what a state is stands at the field
  expect(dialog.queryByLabelText(/^How many states are kept/)).toBeNull()
  await user.click(dialog.getByLabelText('Keep saved states of a document, to go back to'))
  const number = dialog.getByLabelText(/^How many states are kept/)
  expect((number as HTMLInputElement).value).toBe('10')
  expect(dialog.getByText(/kept at most every five minutes; beyond this number the oldest go\./)).toBeTruthy()
  await user.clear(number)
  await user.type(number, '400{Enter}')
  expect((number as HTMLInputElement).value).toBe('50')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls.preferences).toEqual([{ ...STANDARD, keepStates: true, keptStates: 50 }])

  // now there is a way to them, and a dialog that says there are none yet and what makes one
  await user.click(await screen.findByRole('button', { name: 'States…' }))
  const states = within(await screen.findByRole('dialog', { name: 'Saved states' }))
  expect(states.getByText('No state has been kept yet. One is kept when you save, at most every five minutes.')).toBeTruthy()
  expect((states.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
})

test('with keeping switched off, states from before are still there to go back to, and the dialog says no new ones are added', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ states: [EARLIER] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(await screen.findByRole('button', { name: 'States…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Saved states' }))
  expect(await dialog.findByText('Keeping states is switched off in the settings: these are from before, and no new ones are added.')).toBeTruthy()
})

test('the dialog of the saved states speaks German where the editor does', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ settings: { preferences: { ...STANDARD, interfaceLanguage: 'de', keepStates: true } }, states: [MORNING] })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(await screen.findByRole('button', { name: 'Stände…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Gespeicherte Stände' }))
  await user.click(await dialog.findByRole('radio'))
  expect(await dialog.findByText('Gegenüber dem jetzigen Text: 1 Absatz käme zurück, 0 Absätze fielen weg.')).toBeTruthy()
  expect(dialog.getByText('kommt zurück')).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Zurücksetzen' }))
  const done = within(await screen.findByRole('dialog', { name: 'Zurückgesetzt' }))
  expect(done.getByText('Der Text, wie er unmittelbar davor war, ist der neueste gespeicherte Stand.')).toBeTruthy()
})

test('what is sent to whom, what one agrees to and why something cannot be done is marked to stay when the calm mode hides explanations', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ settings: { preferences: { ...STANDARD, calm: true } } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await waitFor(() => expect(document.documentElement.dataset.calm).toBe(''))
  // the calm mode hides a dialog's and the panel's muted explanations, except those marked "stays" (styles.css)
  const stays = (text: string | RegExp) => expect(screen.getByText(text).closest('.stays')).not.toBeNull()
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  stays('Your questions and your document are sent to Anthropic when you ask.')
  stays('Kept in your system’s key store, not in a file.')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))

  await user.click(screen.getByRole('button', { name: /Report a bug/ }))
  const report = within(await screen.findByRole('dialog', { name: /bug/i }))
  stays(/^Nothing of your document, your questions or the AI log is added\./)
  // who can read an issue stands in the text for everyone, not in the button's tooltip
  stays('An issue needs a GitHub account, and everyone who can see the project can read it.')
  expect(report.getByRole('button', { name: /GitHub/ }).getAttribute('title')).toBeNull()
  // and a button that cannot be used yet has its reason beside it
  stays('A report needs a subject and what happened.')
  expect(report.getByRole('button', { name: 'Cancel' })).toBeTruthy()
})

test('the second button of a dialog is Cancel until something was done in it', async () => {
  const user = userEvent.setup()
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'Export…' }))
  const dialog = within(await screen.findByRole('dialog', { name: /export/i }))
  expect(dialog.getByRole('button', { name: 'Cancel' })).toBeTruthy()
  expect(dialog.queryByRole('button', { name: 'Close' })).toBeNull()
})

test('an opened explanation leads on to its page of the user guide, and is closed again whenever it is drawn', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  let dialog = within(await screen.findByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Files' }))
  // closed: one line and "More"; the link to the guide is part of what opens
  const note = dialog.getByText(/^Both are only where the dialogs start/)
  expect(within(note).queryByRole('button', { name: 'In the guide' })).toBeNull()
  await user.click(within(note).getByRole('button', { name: 'More' }))
  await user.click(within(note).getByRole('button', { name: 'In the guide' }))
  // the window names the page; the address is the app's
  expect(calls.pages).toEqual(['guide:Files-and-folders'])

  // opened anew, the explanation is one line again
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  await user.click(screen.getByRole('button', { name: 'Settings…' }))
  dialog = within(await screen.findByRole('dialog', { name: 'Settings' }))
  await user.click(dialog.getByRole('tab', { name: 'Files' }))
  expect(within(dialog.getByText(/^Both are only where the dialogs start/)).getByRole('button', { name: 'More' }).getAttribute('aria-expanded')).toBe('false')
})

test('closing with unsaved changes asks first: cancel keeps the editor open, saving saves before it closes, not saving closes at once', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  closing.answers = []
  closing.unsaved = []
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // nothing changed: the app is told so, and closes without a word to the window
  await waitFor(() => expect(closing.unsaved.at(-1)).toBe(false))
  await user.type(screen.getByLabelText('Document'), 'Mine.')
  await waitFor(() => expect(closing.unsaved.at(-1)).toBe(true))

  closing.answers.push('stay')
  askClose()
  await waitFor(() => expect(closing.answers).toEqual([]))
  expect(calls.terms).toEqual([])
  expect(calls.saved).toEqual([])

  closing.answers.push('save')
  askClose()
  await waitFor(() => expect(calls.terms).toEqual(['quit']))
  expect(calls.saved).toEqual(['# Thesis\n\nWe recruited 48 subjects.\nMine.'])
  await waitFor(() => expect(closing.unsaved.at(-1)).toBe(false))

  await user.type(screen.getByLabelText('Document'), ' More.')
  closing.answers.push('discard')
  askClose()
  await waitFor(() => expect(calls.terms).toEqual(['quit', 'quit']))
  expect(calls.saved).toHaveLength(1)
})

test('the disclosure can be a Word file or a PDF, beside the document, and what is there already is replaced only when the author says so (#74)', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // something to disclose: one question put to the AI
  await user.type(screen.getByLabelText('Ask the AI'), 'Any feedback?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/why subjects and not participants/)
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  await user.click(screen.getByRole('button', { name: 'Disclosure…' }))
  const dialog = within(await screen.findByRole('dialog', { name: /disclosure/i }))
  await user.selectOptions(dialog.getByLabelText('Format'), 'docx')
  await user.click(dialog.getByRole('checkbox', { name: /appendix with every prompt/ }))
  await user.click(dialog.getByRole('button', { name: 'Write the disclosure' }))
  await screen.findByText('/work/thesis.ai-prompts.en.docx')
  expect(calls.exported.at(-1)).toMatchObject({ format: 'docx', withPrompts: true })
  expect(calls.picked).toEqual([])
  await user.click(within(screen.getByRole('dialog', { name: 'Disclosure written' })).getByRole('button', { name: 'Close' }))

  // written again: the author is asked, and nothing is written when they say no
  replacing.answers.push(false)
  await user.click(dialog.getByRole('button', { name: 'Write again' }))
  await waitFor(() => expect(calls.picked).toEqual(['replace:thesis.ai-register.en.docx,thesis.ai-prompts.en.docx']))
  expect(calls.exported).toHaveLength(1)
  replacing.answers.push(true)
  await user.click(dialog.getByRole('button', { name: 'Write again' }))
  await waitFor(() => expect(calls.exported).toHaveLength(2))

  // a PDF is offered too
  await user.selectOptions(dialog.getByLabelText('Format'), 'pdf')
  await user.click(dialog.getByRole('button', { name: 'Write the disclosure' }))
  await waitFor(() => expect(calls.exported.at(-1)).toMatchObject({ format: 'pdf' }))
})

test('without pandoc the disclosure dialog says why Word and PDF cannot be made, and Markdown still can (#74)', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ hasPandoc: false })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // something to disclose: one question put to the AI
  await user.type(screen.getByLabelText('Ask the AI'), 'Any feedback?')
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText(/why subjects and not participants/)
  await user.click(screen.getByRole('tab', { name: /Log/ }))
  await user.click(screen.getByRole('button', { name: 'Disclosure…' }))
  const dialog = within(await screen.findByRole('dialog', { name: /disclosure/i }))
  await user.selectOptions(dialog.getByLabelText('Format'), 'pdf')
  expect(await dialog.findByText(/Word and PDF are made with pandoc, which was not found/)).toBeTruthy()
  expect((dialog.getByRole('button', { name: 'Write the disclosure' }) as HTMLButtonElement).disabled).toBe(true)
  await user.selectOptions(dialog.getByLabelText('Format'), 'md')
  expect(dialog.queryByText(/Word and PDF are made with pandoc/)).toBeNull()
  expect((dialog.getByRole('button', { name: 'Write the disclosure' }) as HTMLButtonElement).disabled).toBe(false)
})

/** The author comes back to the window: that is when the editor looks at the file. */
const comeBack = () => act(async () => void window.dispatchEvent(new Event('focus')))

test('a file changed outside the editor is loaded again when nothing here is unsaved, and the window says so', async () => {
  const user = userEvent.setup()
  const { api, calls, disk } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const field = screen.getByLabelText('Document') as HTMLTextAreaElement

  // nothing changed: nothing happens
  await comeBack()
  expect(calls.reloaded).toEqual([])

  // a pull wrote the file
  disk.theirs = '# Thesis\n\nWe recruited 48 participants.\n'
  await comeBack()
  expect(await screen.findByText(/was changed outside the editor. You had no unsaved changes, so it was loaded again/)).toBeTruthy()
  expect(field.value).toBe('# Thesis\n\nWe recruited 48 participants.\n')
  expect(calls.reloaded).toEqual([null])
  // that was not a change of the author's
  expect(screen.getByText('saved')).toBeTruthy()
  expect(calls.saved).toEqual([])
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/it was loaded again/)).toBeNull()
})

test('with unsaved changes the author chooses between their text and the file’s, and nothing is saved until then', async () => {
  const user = userEvent.setup()
  const { api, calls, disk } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const field = screen.getByLabelText('Document') as HTMLTextAreaElement
  await user.type(field, '\n\nMine, unsaved.')
  const mine = field.value

  disk.theirs = '# Thesis\n\nWe recruited 48 subjects.\n\nFrom a colleague.\n'
  await comeBack()
  const band = within(await screen.findByRole('alert'))
  expect(band.getByText(/was changed outside the editor, and your changes here are not saved/)).toBeTruthy()
  // the window's text is untouched, and a save writes nothing
  expect(field.value).toBe(mine)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(calls.saved).toEqual([])
  expect(screen.getByText('not saved')).toBeTruthy()

  // comparing shows what would come and what would go, and says what happens to either text
  await user.click(band.getByRole('button', { name: 'Compare…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'The file was changed outside the editor' }))
  expect(dialog.getByText(/1 paragraph would come from the file, 1 paragraph of yours would go/)).toBeTruthy()
  expect(dialog.getByText('From a colleague.')).toBeTruthy()
  expect(dialog.getByText('Mine, unsaved.')).toBeTruthy()
  expect(dialog.getByText(/yours is kept as a saved state/)).toBeTruthy()

  await user.click(dialog.getByRole('button', { name: 'Take the file’s text' }))
  await waitFor(() => expect(field.value).toBe('# Thesis\n\nWe recruited 48 subjects.\n\nFrom a colleague.\n'))
  // the author's text went along, to be kept as a saved state
  expect(calls.reloaded).toEqual([mine])
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('saved')).toBeTruthy()
})

test('keeping one’s own text lets the next save write over the file; a save that meets a changed file asks first', async () => {
  const user = userEvent.setup()
  const { api, calls, disk } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const field = screen.getByLabelText('Document') as HTMLTextAreaElement
  await user.type(field, 'Mine.')

  // the file changes, and the author saves before the window has looked
  disk.theirs = 'theirs\n'
  await user.click(screen.getByRole('button', { name: 'Save' }))
  const band = within(await screen.findByRole('alert'))
  expect(calls.saved).toEqual([])

  await user.click(band.getByRole('button', { name: 'Keep mine' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(calls.kept).toBe(1)
  expect(calls.reloaded).toEqual([])
  expect(field.value).toContain('Mine.')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.saved).toEqual([field.value]))
  expect(screen.getByText('saved')).toBeTruthy()
})

test('a LaTeX document is shown as LaTeX: the buttons write LaTeX, a source cites with \\cite, and what is markdown\'s alone is not offered', async () => {
  const user = userEvent.setup()
  const { api } = standIn({ settings: { openAtStart: '/work/paper.tex', preferences: EVERY_TAB } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened('paper.tex')
  // the editor is told what it shows
  await waitFor(() => expect(lastEditor.writing).toBe('latex'))

  // the buttons are LaTeX's: fewer, and each says what it writes
  const bar = within(screen.getByRole('toolbar', { name: 'LaTeX' }))
  expect(bar.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Section', 'Subsection', 'Bold', 'Emphasis', 'List', 'Numbered list', 'Citation', 'Footnote', 'Comment out'])
  expect(bar.getByRole('button', { name: 'Emphasis' }).getAttribute('title')).toContain('\\emph{emphasised}')
  expect(screen.queryByRole('button', { name: 'How markdown works' })).toBeNull()
  await user.click(bar.getByRole('button', { name: 'Section' }))
  expect(lastEditor.formats).toEqual(['heading'])

  // the source view and the export's hints are markdown's
  expect(screen.queryByRole('button', { name: 'Source' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Export hints' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Line numbers' })).toBeTruthy()

  // the export says why there is none, and opens no dialog
  await user.click(screen.getByRole('button', { name: 'Export…' }))
  expect(await screen.findByText(/A LaTeX document is not exported here: its PDF is made by LaTeX itself/)).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/is not exported here/)).toBeNull()
})

test('a markdown document keeps its buttons and views when LaTeX is around', async () => {
  const { api } = standIn()
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await waitFor(() => expect(lastEditor.writing).toBe('markdown'))
  expect(within(screen.getByRole('toolbar', { name: 'Markdown' })).getAllByRole('button')).toHaveLength(15)
  expect(screen.getByRole('button', { name: 'Source' })).toBeTruthy()
})

test('a document in a repository asks once what happens to the editor\'s own files, with what each answer means, and does nothing before the answer', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({ git: { sidecar: null } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  const dialog = within(await screen.findByRole('dialog', { name: 'This document lies in a git repository' }))
  // every answer says what reaches the server, without a click
  expect(dialog.getByText(/reach nobody/)).toBeTruthy()
  expect(dialog.getByText(/co-authors and Overleaf get the rule, never the files/)).toBeTruthy()
  expect(dialog.getByText(/Everyone with access to the repository can read them/)).toBeTruthy()
  expect((dialog.getByRole('radio', { name: /on this computer only/ }) as HTMLInputElement).checked).toBe(true)
  expect(calls.git).toEqual([])
  await user.click(dialog.getByRole('radio', { name: /for everyone/ }))
  await user.click(dialog.getByRole('button', { name: 'Keep this answer' }))
  expect(calls.git).toEqual(['sidecar ignore'])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('a document in no repository has no sync, and one whose question was answered is not asked again', async () => {
  const first = standIn()
  const { unmount } = render(<App api={first.api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(screen.queryByRole('button', { name: /Sync…/ })).toBeNull()
  unmount()
  const second = standIn({ git: {} })
  render(<App api={second.api} makeEditor={plainEditor} />)
  await documentOpened()
  expect(await screen.findByRole('button', { name: /Sync…/ })).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('the sync dialog commits the files the author ticked, says in the message that the AI was used, and pushes', async () => {
  const user = userEvent.setup()
  const { api, calls } = standIn({
    git: {
      ahead: 0,
      aiTurns: 2,
      buildFiles: 3,
      changed: [
        { path: 'thesis.md', what: 'changed', kind: 'document', isTicked: true },
        { path: 'refs.bib', what: 'new', kind: 'named', isTicked: true },
        { path: 'notes.txt', what: 'new', kind: 'other', isTicked: false },
        { path: 'thesis.ai-register.en.md', what: 'new', kind: 'disclosure', isTicked: false },
      ],
    },
  })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  // the button in the head says what there is to do
  const opener = await screen.findByRole('button', { name: /Sync…/ })
  expect(opener.textContent).toContain('4 changed')
  await user.click(opener)
  const dialog = within(await screen.findByRole('dialog', { name: 'Commit and sync' }))
  await dialog.findByText('thesis.md')
  const box = (name: string) => dialog.getByRole('checkbox', { name }) as HTMLInputElement
  expect([box('thesis.md').checked, box('refs.bib').checked, box('notes.txt').checked, box('thesis.ai-register.en.md').checked]).toEqual([true, true, false, false])
  expect(dialog.getByText(/3 files that LaTeX made while building are not offered/)).toBeTruthy()
  // the line about the AI is shown before it is written
  expect(dialog.getByText(/AI use: 2 requests to the AI about this document since its last commit/)).toBeTruthy()
  // nothing to push yet
  expect((dialog.getByRole('button', { name: 'Push' }) as HTMLButtonElement).disabled).toBe(true)

  await user.click(box('refs.bib'))
  await user.click(dialog.getByRole('button', { name: 'Commit 1 file' }))
  await dialog.findByText(/Committed on this computer/)
  expect(calls.git).toEqual(['commit thesis.md | Edit thesis.md\n\nAI use: 2 requests to the AI about this document since its last commit, recorded in the QuesKat log.'])

  await user.click(await dialog.findByRole('button', { name: 'Push 1 commit' }))
  await dialog.findByText(/1 commit sent to the server/)
  // Overleaf is named as a case, not as a given
  expect(dialog.getByText(/If this repository is connected to Overleaf/)).toBeTruthy()
  expect(calls.git[1]).toBe('push')
})

test('a pull loads what it brought, and where both sides have commits the dialog says that nothing was changed', async () => {
  const user = userEvent.setup()
  const { api, calls, disk, repository } = standIn({ git: { behind: 1 } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(await screen.findByRole('button', { name: /Sync…/ }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Commit and sync' }))
  await dialog.findByText(/1 there to pull/)
  repository.pull = { outcome: 'done', commits: 1 }
  disk.theirs = '# Thesis\n\nPulled from the server.\n'
  await user.click(dialog.getByRole('button', { name: 'Pull' }))
  await dialog.findByText(/1 commit taken from the server/)
  expect(lastEditor.getText()).toBe('# Thesis\n\nPulled from the server.\n')
  // nothing was unsaved, so nothing had to be kept aside
  expect(calls.reloaded).toEqual([null])

  repository.pull = { outcome: 'diverged', ahead: 1, behind: 2 }
  await user.click(dialog.getByRole('button', { name: 'Pull' }))
  expect(await dialog.findByText(/Both sides have commits the other lacks \(1 here, 2 on the server\)/)).toBeTruthy()
  expect(dialog.getByText(/Nothing was changed yet/)).toBeTruthy()
})

test('commits of both sides are merged; where both changed the same lines the author chooses for each place, and can stop the merge', async () => {
  const user = userEvent.setup()
  const { api, calls, disk, repository } = standIn({ git: { ahead: 1, behind: 2 } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(await screen.findByRole('button', { name: /Sync…/ }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Commit and sync' }))
  // the merge waits: the file holds both versions, and the window shows it so
  repository.merge = { outcome: 'conflicts', files: 2 }
  repository.conflicts = [
    { path: 'thesis.md', isDocument: true, what: 'both', hunks: [{ line: 3, mine: 'My sentence.\n', theirs: 'Their sentence.\n' }, { line: 9, mine: '', theirs: 'An added line.\n' }] },
    { path: 'fig.png', isDocument: false, what: 'both', hunks: [] },
  ]
  disk.theirs = '# Thesis\n\n<<<<<<< HEAD\nMy sentence.\n=======\nTheir sentence.\n>>>>>>> origin/main\n'
  await user.click(await dialog.findByRole('button', { name: 'Merge' }))
  await dialog.findByText(/2 files were changed on both sides in the same place/)
  expect(lastEditor.getText()).toContain('<<<<<<< HEAD')
  expect(dialog.getByText('My sentence.')).toBeTruthy()
  expect(dialog.getByText('(no lines)')).toBeTruthy()
  // nothing else is offered while the merge waits, and it cannot be finished yet
  expect(dialog.queryByRole('heading', { name: 'What you changed' })).toBeNull()
  expect((dialog.getByRole('button', { name: 'Pull' }) as HTMLButtonElement).disabled).toBe(true)
  expect((dialog.getByRole('button', { name: 'Finish the merge' }) as HTMLButtonElement).disabled).toBe(true)
  // a file is solved once each of its places has an answer
  const solve = dialog.getByRole('button', { name: 'Solve this file so' }) as HTMLButtonElement
  expect(solve.disabled).toBe(true)
  const places = dialog.getAllByRole('group')
  await user.click(within(places[0]!).getByRole('radio', { name: 'Theirs' }))
  expect(solve.disabled).toBe(true)
  await user.click(within(places[1]!).getByRole('radio', { name: 'Both, mine first' }))
  disk.theirs = '# Thesis\n\nTheir sentence.\n'
  await user.click(solve)
  await dialog.findByText('thesis.md is solved.')
  expect(lastEditor.getText()).toBe('# Thesis\n\nTheir sentence.\n')
  await user.click(dialog.getByRole('button', { name: 'Keep mine' }))
  await dialog.findByText(/Every conflict is solved/)
  await user.click(dialog.getByRole('button', { name: 'Finish the merge' }))
  await dialog.findByText(/The merge is finished/)
  expect(calls.git).toEqual(['merge', 'resolve thesis.md theirs both', 'resolve fig.png mine', 'finish'])
  expect(dialog.getByRole('heading', { name: 'What you changed' })).toBeTruthy()

  // again, and stopped this time
  repository.state = { ...repository.state!, ahead: 1, behind: 1 }
  repository.conflicts = [{ path: 'fig.png', isDocument: false, what: 'deletedThere', hunks: [] }]
  await user.click(dialog.getByRole('button', { name: 'Close' }))
  await user.click(await screen.findByRole('button', { name: /Sync…/ }))
  const again = within(await screen.findByRole('dialog', { name: 'Commit and sync' }))
  await user.click(await again.findByRole('button', { name: 'Merge' }))
  await again.findByText('changed here, deleted on the server')
  await user.click(again.getByRole('button', { name: 'Stop the merge' }))
  await again.findByText(/The merge was stopped/)
  expect(calls.git.slice(-2)).toEqual(['merge', 'abort'])
})

test('a repository in the middle of something is left alone in words, and build files it versions can be taken out', async () => {
  const user = userEvent.setup()
  const refusing = standIn({ git: { refused: 'A merge was started in this repository and is not finished.', changed: [{ path: 'thesis.md', what: 'changed', kind: 'document', isTicked: true }] } })
  const { unmount } = render(<App api={refusing.api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(await screen.findByRole('button', { name: /Sync…/ }))
  let dialog = within(await screen.findByRole('dialog', { name: 'Commit and sync' }))
  expect((await dialog.findByRole('alert')).textContent).toContain('A merge was started')
  expect(dialog.queryByRole('button', { name: /Commit 1 file/ })).toBeNull()
  expect((dialog.getByRole('button', { name: 'Pull' }) as HTMLButtonElement).disabled).toBe(true)
  unmount()

  const { api, calls } = standIn({ git: { trackedBuild: ['paper.aux', 'paper.pdf'] } })
  render(<App api={api} makeEditor={plainEditor} />)
  await documentOpened()
  await user.click(await screen.findByRole('button', { name: /Sync…/ }))
  dialog = within(await screen.findByRole('dialog', { name: 'Commit and sync' }))
  // what the commit means for others is said before the button is pressed
  expect(await dialog.findByText(/one commit of its own, which reaches the server with your next push/)).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Take them out of the versioning' }))
  await dialog.findByText(/The build files are out of the versioning/)
  expect(calls.git).toEqual(['untrack paper.aux paper.pdf'])
})
