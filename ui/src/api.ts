// Everything the window asks of the app. The window itself has no file or network access:
// the document, the log and the API key are only touched on the Rust side.
import { Channel, invoke } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { listen } from '@tauri-apps/api/event'
import { confirm, message, open, save } from '@tauri-apps/plugin-dialog'
import { m } from './i18n'
import type { Seen } from './diagnostics'
import type { Preferences } from './preferences'

/** An AI log in the document's folder whose document is gone. */
export type Orphan = { name: string; isSameText: boolean; questions: number }
/** A stored file that could not be read and was set aside, or that a newer version of the editor wrote and this one leaves alone. */
export type StoredNotice = { what: 'setAside'; file: string; keptAs: string } | { what: 'newer'; file: string }
/** What the author decided about the editor's own files in a repository. */
export type Sidecar = 'exclude' | 'ignore' | 'commit'
/** A file that differs from the last commit. */
export type GitChanged = { path: string; what: 'new' | 'changed' | 'deleted' | 'conflict'; kind: 'document' | 'named' | 'sidecar' | 'other' | 'disclosure'; isTicked: boolean }
/** The repository a document lies in. `ahead` and `behind` are as of the last look at the server. */
export type GitState = { root: string; branch: string | null; upstream: string | null; hasRemote: boolean; ahead: number; behind: number; changed: GitChanged[]; buildFiles: number; trackedBuild: string[]; stagedElsewhere: number; sidecar: Sidecar | null; /** Why the editor does nothing here for now. */ refused?: string; documentCommitted?: string; /** How often the AI was asked about the document since its last commit. */ aiTurns: number; /** A merge is under way: its conflicts are solved and it is finished, or it is stopped. */ isMerging: boolean }
/** What a pull or a push came to. */
export type Synced = { outcome: 'upToDate' } | { outcome: 'done'; commits: number } | { outcome: 'diverged'; ahead: number; behind: number } | { outcome: 'rejected' } | { outcome: 'noSignIn'; said: string } | { outcome: 'conflicts'; files: number }
/** How one place of a conflict, or one file, is solved. */
export type Take = 'mine' | 'theirs' | 'both'
/** A file a merge could not put together. `hunks` are the places of a text; empty where the file is taken whole. */
export type GitConflict = { path: string; isDocument: boolean; what: 'both' | 'deletedHere' | 'deletedThere' | 'deletedBoth'; hunks: { line: number; mine: string; theirs: string }[] }

/** What a document is written in; its file's name says which. */
export type Writing = 'markdown' | 'latex'

export type Opened = { path: string; name: string; text: string; format: Writing; language: string; orphans: Orphan[]; notices: StoredNotice[] }

export type BibFile = { path: string; name: string; format: string; entries: number; isFromDocument: boolean; error?: string }
export type RefRecord = { doi: string; title: string; year: string }
export type CheckedRef = { key: string; derived: boolean; file: string; title: string; year: string; doi: string; status: 'ok' | 'mismatch' | 'not_found' | 'no_doi' | 'error'; found?: RefRecord; suggestion?: string; detail?: string }
export type SourcesView = { files: BibFile[]; entries: number; cited: number; missing: string[]; checked: { ts: string; rows: CheckedRef[] } | null; style: Style | null }
/** The reference style of the export: a CSL file. `isFromDocument` when the front matter names it (`csl:`). */
export type Style = { path: string; name: string; title: string; isFromDocument: boolean; error?: string }
export type RefHit = { citekey: string | null; title: string; authors: string; year: string; doi: string; file?: string }
export type SourceHits = { from: 'zotero' | 'bibliography'; hits: RefHit[] }

/** A picture as the open document would name it: `path` goes between the brackets, `isInside` when it lies in the document's folder or below. */
/** The words and characters of a part of the text. */
export type Counted = { words: number; chars: { withSpaces: number; withoutSpaces: number } }
export type Picture = { path: string; name: string; isInside: boolean }
/** The pictures a move would leave behind, by the way the text names them: in the document's folder, and elsewhere. */
export type PicturesToMove = { inside: string[]; outside: string[] }

export type FileFormat = 'pdf' | 'docx'
export type ExportTools = { hasPandoc: boolean; pdfEngines: string[]; isOwn: boolean; hasZotero: boolean; /** The typefaces on this computer a PDF can be set in. */ fonts: string[] }
/** How the text of a PDF is set; whatever is empty, null or false is left to the standard. */
/** Where the page's number stands; on two-sided pages "outer" is the side away from the binding, else the right. */
export type PageNumbers = 'off' | 'bottom-centre' | 'bottom-outer' | 'top-outer'
/** How the text of an export is set. An empty name, null or false is the standard, which pandoc's template decides. */
export type PdfLayout = {
  font: string
  /** The typeface of the headings; empty for that of the text. */
  headingFont: string
  codeFont: string
  fontSize: number | null
  /** All four margins, in centimetres; a side's own value comes first. */
  marginCm: number | null
  marginTopCm: number | null
  marginBottomCm: number | null
  /** The inner margin when the pages are two-sided. */
  marginLeftCm: number | null
  marginRightCm: number | null
  twoSided: boolean
  lineSpacing: number | null
  twoColumns: boolean
  pageNumbers: PageNumbers | null
  noNumberOnFirstPage: boolean
  indent: boolean
  ragged: boolean
  numbered: boolean
}
/** A layout kept under a name on this computer, to use in any project and to pass on as a file. */
export type KeptLayout = { name: string; paper: PdfChoice['paper']; layout: PdfLayout }
/** What is chosen for an export; the paper and the layout hold for a Word file too. `wordTemplate` is a Word file of the author's whose styles a Word export takes in place of the layout, or empty. */
export type PdfChoice = { engine: string | null; paper: 'a4' | 'letter'; layout: PdfLayout; wordTemplate: string; /** For a file of a project: all its files as one. Chosen for one export, not kept. */ wholeProject?: boolean }
/** For a file of a project: its name, the number of its files, and where an export of the whole would go. */
export type WholeExport = { name: string; files: number; pdf: string; docx: string }
export type DocumentExport = { path: string; cited: number; fromZotero: number; missing: string[]; warnings: string[]; /** Typefaces the layout names that this computer does not have: the PDF has another one in their place. */ missingFonts: string[] }

export type Use = 'adopted' | 'adapted' | 'rejected' | 'info'

export type TurnRow = {
  id: string
  ts: string
  category: string
  asked: string
  answer: string
  /** the answer's beginning as plain words */
  excerpt: string
  model: string
  provider: string
  toolsUsed: string[]
  /** '' while the author has not classified it */
  use: Use | ''
  note: string
  isOpen: boolean
  isAiText: boolean
  replyTo: string | null
  /** the expert who answered: id and name; '' for the assistant itself */
  persona: string
  who: string
}

export type Expert = {
  id: string
  name: string
  short: string
  role: string
  category: string
  isCustom: boolean
  palette: Record<string, string>
  sprite: string[]
  isMember: boolean
  /** what the author told this expert about the document */
  brief: string
  /** What the expert is told about its perspective and voice, and whether the author reworded it in this project. */
  prompt: string
  isPromptEdited: boolean
}

/** A file of the author's that the AI is given as background knowledge. `personas` empty: for everyone. */
export type LinkedFile = { path: string; name: string; personas: string[]; isMissing: boolean; chars: number; isCut: boolean; isConverted: boolean }
/** What a project sets differently from the general settings; what is absent is as there. */
export type ProjectOverrides = Partial<Pick<Preferences, 'writingLanguage' | 'aiLanguage' | 'disclosureLanguage' | 'livePauseSeconds' | 'liveGapSeconds' | 'livePerHour'>> & { /** The document's own provider and model. */ ai?: Settings }
export type ProjectView = { files: LinkedFile[]; overrides: ProjectOverrides; folder: string }

export type PartyView = { experts: Expert[]; everyone: string; sharedPalette: Record<string, string> }

export type GuardRow = { ts: string; tool: string; input: string; files: string[]; refused: boolean; turn: string | null }

/** A hint an expert left on a line the author just wrote. */
export type LiveHint = { turn: string; persona: string; who: string; line: number; text: string; ts: string }

export type LiveView = { isOn: boolean; personas: string[]; hints: LiveHint[]; pauseMs: number; gapMs: number; perHour: number }

/** What a call for a live review came to. */
export type LiveOutcome =
  | { kind: 'off' }
  | { kind: 'unchanged' }
  | { kind: 'wait'; ms: number }
  | { kind: 'paused' }
  | { kind: 'failed'; message: string }
  | { kind: 'reviewed'; hints: number; ts: string }

export type Count = { done: number; target?: number }
export type PointStatus = 'covered' | 'partial' | 'missing'

export type ScopeProgress = {
  goal: string
  words: Count
  figures: Count
  tables: Count
  references: Count
  deadline?: string
  daysLeft?: number
  wordsPerDay?: number
  points: { text: string; section?: string; isTicked: boolean; status?: PointStatus; where?: string; note?: string }[]
  checkedAt?: string
  sections: { name: string; target?: number; stage?: 'outline' | 'draft' | 'revised' | 'final'; words: number; markers: number; isFound: boolean }[]
  markers: number
  /** 0–1 */
  content: number
  finish: number | null
  overall: number
}

/** What a document holds besides its count of words and characters (the core's `Figures`). */
export type Figures = { sections: { title: string; level: number; words: number }[]; pictures: number; tables: number; cited: number; footnotes: number }
/** The plan as its fields hold it (the core's `ScopePlan`). */
export type Stage = 'outline' | 'draft' | 'revised' | 'final'
export type ScopePlan = { goal: string; words?: number; figures?: number; tables?: number; references?: number; deadline?: string; sections: { name: string; target?: number; stage?: Stage }[]; points: { text: string; section?: string; isTicked: boolean }[] }
/** `holdsAll`: the fields hold all the plan says; if not, it is edited as text, so that nothing is lost. */
export type ScopeView = { text: string; template: string; templateDe: string; progress: ScopeProgress | null; plan: ScopePlan; holdsAll: boolean }
export type CheckSummary = { covered: number; partial: number; missing: number }

/** A passage of the document that matches a logged answer. */
export type AiTextRow = {
  id: string
  ts: string
  source: 'paste' | 'typed'
  match: 'exact' | 'near'
  /** 'correction': from an answer about grammar and spelling */
  kind: 'text' | 'correction'
  words: number
  excerpt: string
  line: number
  /** the turn whose answer it matches, and what the author had asked */
  turn: string
  /** The tool, when the passage is from a chat the author kept with a statement of outside use; else empty. */
  outside: string
  asked: string
  note: string
  stillInText: boolean
}

/** AI use outside the editor, as the author states it. `id` is empty for a new statement. */
export type ExternalUse = {
  id: string; tool: string; model: string; date: string; purpose: string; material: string; result: string; checked: string
  /** What is kept with the statement. In a correction: the ones that stay. */
  attachments: Attached[]
  /** What the author adds with this statement. */
  add: NewAttachment[]
}
/** A chat or file kept with a statement, as the log names it and as it is now on disk. */
export type Attached = { file: string; kind: 'chat' | 'text' | 'file'; bytes: number; sha256: string; turns: number; title: string; from: string; state: 'intact' | 'changed' | 'missing'; /** What the author did with a kept chat or text; '' while not said. */ use: Use | ''; note: string }
export type NewAttachment = { kind: 'file'; path: string } | { kind: 'chats'; path: string; conversations: number[] } | { kind: 'text'; text: string }
/** What a file of another AI tool holds. `form` is empty when the editor cannot read it as a chat. */
export type Conversations = { form: string; name: string; list: { index: number; title: string; tool: string; date: string; turns: number }[]; canKeepAsFile: boolean }

export type LogView = {
  /** the document's characters, counted as the words are: a run of spaces is one, marks and addresses are left out */
  chars: { withSpaces: number; withoutSpaces: number }
  /** what the author stated about other AI tools, the first statement first */
  external: ExternalUse[]
  stats: { turns: number; today: number; unannotated: number; aiText: number; annotations: number; rejected: number; guardEvents: number }
  turns: TurnRow[]
  guard: GuardRow[]
  /** AI text the editor saw enter the document, newest first. */
  aiText: AiTextRow[]
  words: number
  /** how many saved states there are to go back to */
  savedStates: number
}

/** The document as it was at an earlier save. */
export type SavedState = { id: string; ts: string; words: number }

/** What a save did: the AI text found in what changed, now logged; or nothing, because the file was changed outside the editor. */
export type Saved = { found: AiTextRow[]; changedOutside: boolean }

/** The document's file against what the editor last read or wrote: someone else may have written it (a pull, another program). */
export type OnDisk = { state: 'same' } | { state: 'changed'; text: string } | { state: 'gone' }

/** What going back to a saved state did: the text now, and the questions to the AI that no longer count. */
export type Restored = { text: string; setAside: number }

export type ThreadMessage = { id: string; role: 'ai' | 'author'; who: string; persona: string; ts: string; text: string }

export type AskEvent =
  | { kind: 'started'; id: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string }
  | { kind: 'refused'; tool: string; input: string }

export type AskResult = { id: string; answer: string; isAiText: boolean; refused: number; cutOff: string | null; withoutTools: boolean }

/** `maxTokens` is the longest answer the author allows; 0 for no limit of theirs. */
export type Settings = { backend: string; model: string; baseUrl: string; maxTokens: number }
/** Whether a model kept to the assist-only rules in the behaviour suite. */
export type ModelStatus = 'tested' | 'failed' | 'untested'
export type SettingsView = Settings & { /** The general AI settings; the fields above are what holds for the open document, which can have its own. */ general: Settings; isAiOwn: boolean; hasKey: boolean; isReady: boolean; modelStatus: ModelStatus; isFirstRun: boolean; openAtStart: string | null; preferences: Preferences; version: string; settingsFolder: string; system: string; feedbackByMail: boolean; contact: string; repository: string; asking: { isDue: boolean; withStar: boolean }; showTour: boolean; usage: { isAvailable: boolean; isAsked: boolean; installation: string | null }; /** The terms of use: whether the author has to agree before anything else, and whether they agreed to an earlier version. */ terms: { isDue: boolean; isChange: boolean; version: string }; /** This version can ask whether a newer one exists. */ canCheckForUpdate: boolean; notices: StoredNotice[] }
export type ModelChoice = { id: string; name: string; status: ModelStatus }

/** Where the disclosure goes: beside the document (or the project's file), named after it. */
export type ExportOptions = { language: 'en' | 'de'; format: 'md' | 'tex' | 'docx' | 'pdf'; withPrompts: boolean; withAnswers: boolean; withOutside: boolean; /** For a file of a project: the disclosure of the whole project. */ wholeProject?: boolean }
export type Exported = { paths: string[]; register: string }

/** Read when a file dialog opens, so the name is in the language shown now. */
/** One file of a project of several files, as the overview shows it. */
export interface ProjectFileRow {
  path: string
  /** Its way from the project's folder. */
  name: string
  words: number
  /** The words its own plan sets. */
  target?: number
  points: number
  pointsMade: number
  /** 0–1; missing without a plan. */
  progress?: number
  isMissing: boolean
  isOpen: boolean
}

/** A project of several markdown files with all its files. */
export interface ProjectOverview {
  path: string
  name: string
  goal: string
  wordsTarget?: number
  /** Whether the AI may read the other files when it is asked in one. */
  aiReadsFiles: boolean
  words: number
  chars: number
  files: ProjectFileRow[]
}

const markdown = () => [{ name: m.dialogs.fileMarkdown, extensions: ['md', 'markdown'] }]
const latex = () => [{ name: m.dialogs.fileLatex, extensions: ['tex'] }]
/** Every file the editor opens as a document, as one kind: a dialog for opening shows them together. */
const documents = () => [{ name: m.dialogs.fileDocuments, extensions: ['md', 'markdown', 'tex'] }]

/** The pages the editor can show in the browser; the addresses here are for reading, the app has its own. */
export const GUIDES = {
  markdown: {
    get name(): string {
      return m.formatbar.guides.markdown
    },
    address: 'commonmark.org/help',
  },
  pandoc: {
    get name(): string {
      return m.formatbar.guides.pandoc
    },
    address: 'pandoc.org/MANUAL.html',
  },
  styles: {
    get name(): string {
      return m.formatbar.guides.styles
    },
    address: 'zotero.org/styles',
  },
}
export type Guide = keyof typeof GUIDES
/** The pages of the user guide (the repository's wiki) an explanation can lead to; the app has the same list and the address. */
export const GUIDE_PAGES = ['Setting-up-the-AI', 'First-steps', 'Writing-markdown', 'Plan-and-progress', 'Sources-and-citations', 'Exporting-to-PDF-and-Word', 'Asking-the-AI', 'Classifying-answers', 'Experts', 'Live-review', 'The-AI-log', 'AI-text-in-your-document', 'Disclosure', 'Briefing-the-experts', 'Your-own-experts', 'Background-files', 'Settings', 'Keyboard-shortcuts', 'Languages', 'Files-and-folders', 'Privacy-and-what-is-sent-where', 'Limits-and-known-issues', 'Troubleshooting-and-bug-reports', 'FAQ'] as const
export type GuidePage = (typeof GUIDE_PAGES)[number]
/** A page the app opens in the browser: a guide, the project's page, or the page for a coffee. */
export type Page = Guide | 'repository' | 'coffee' | 'releases' | `guide:${GuidePage}`

/** How far the download of an update is: bytes fetched, of how many if the server said so; `isFetched` once all has come and it is being installed. */
export type UpdateProgress = { done: number; total: number | null; isFetched: boolean }

/** What a check for a newer version found: one, with what changed, or that this is the newest. */
export type UpdateFound =
  | { state: 'newer'; version: string; /** what changed, in markdown */ notes: string; /** the day of the release, or '' */ date: string; /** the author was not told about it before */ isNews: boolean; /** this copy can fetch and install it by itself */ canInstall: boolean }
  | { state: 'newest' }

export type Point = { x: number; y: number }

/**
 * Where the system says dragged files are, in the page's own measure. macOS and Linux report the
 * point in the page's measure already, though Tauri calls it the screen's pixels; only Windows
 * reports those, which a display that is scaled counts more of.
 */
export function pagePoint(reported: Point, system: string = navigator.userAgent, ratio: number = window.devicePixelRatio): Point {
  const scale = /Windows/.test(system) && ratio > 0 ? ratio : 1
  return { x: reported.x / scale, y: reported.y / scale }
}

export const api = {
  getSettings: () => invoke<SettingsView>('get_settings'),
  setSettings: (settings: Settings, apiKey: string | null) => invoke<void>('set_settings', { settings, apiKey }),
  /** Puts a key for one provider into the system's key store, without changing the general settings. */
  setApiKey: (backend: string, apiKey: string) => invoke<void>('set_api_key', { backend, apiKey }),
  /** Asks the provider for its models with settings that are not saved yet. */
  testConnection: (settings: Settings, apiKey: string | null) => invoke<ModelChoice[]>('test_connection', { settings, apiKey }),
  /** Saves the preferences; returns them as the app keeps them, within their limits. */
  setPreferences: (preferences: Preferences) => invoke<Preferences>('set_preferences', { preferences }),
  /** Shows the folder the settings are in, in the system's file manager. */
  showSettingsFolder: () => invoke<void>('show_settings_folder'),
  /** Asks the author for a folder; null when they cancel. */
  pickFolder: async (): Promise<string | null> => {
    const path = await open({ multiple: false, directory: true })
    return typeof path === 'string' ? path : null
  },
  /** Asks the author for a file, starting in `folder` if one is given; null when they cancel. */
  pickDocument: async (folder = ''): Promise<string | null> => {
    const path = await open({ multiple: false, directory: false, filters: [...documents(), { name: m.app.projectFile, extensions: ['json'] }], ...(folder === '' ? {} : { defaultPath: folder }) })
    return typeof path === 'string' ? path : null
  },
  /** Asks for a document to add to the project, starting in `folder`. */
  pickProjectFile: async (folder: string): Promise<string | null> => {
    const path = await open({ multiple: false, directory: false, filters: documents(), defaultPath: folder })
    return typeof path === 'string' ? path : null
  },
  /** Asks where the file of a new project goes: beside the document, under its name. */
  pickProject: (document: string) => save({ filters: [{ name: m.app.projectFile, extensions: ['json'] }], defaultPath: `${document.replace(/\.(md|markdown|tex)$/i, '')}.queskat.json` }),
  /** The project of several files the open document is one of; null for a document on its own. */
  projectFiles: (documentText: string) => invoke<ProjectOverview | null>('project_files', { documentText }),
  /** Makes a project with the open document as its first file; returns the project's file. The document is to be opened again. */
  makeProject: (path: string) => invoke<string>('make_project', { path }),
  addProjectFile: (path: string) => invoke<void>('add_project_file', { path }),
  removeProjectFile: (path: string) => invoke<void>('remove_project_file', { path }),
  orderProjectFiles: (paths: string[]) => invoke<void>('order_project_files', { paths }),
  /** Renames a file of the project that is not open; returns its new path. */
  renameProjectFile: (path: string, name: string) => invoke<string>('rename_project_file', { path, name }),
  setProjectGoal: (goal: string, words: number | null) => invoke<void>('set_project_goal', { goal, words }),
  /** Whether the AI may read the project's other files when it is asked in one of them. */
  setProjectAiReadsFiles: (may: boolean) => invoke<void>('set_project_ai_reads_files', { may }),
  /** Asks where a new document goes. A name that ends in `.tex` makes a LaTeX document. */
  pickNewDocument: (folder = '') => save({ filters: [...markdown(), ...latex()], defaultPath: folder === '' ? 'untitled.md' : `${folder}${folder.includes('\\') ? '\\' : '/'}untitled.md` }),
  /** Asks before unsaved changes are left behind. */
  confirmLeave: () => confirm(m.dialogs.leaveQuestion, { title: m.dialogs.leaveTitle, kind: 'warning' }),
  /** Whether the window holds unsaved changes: the app then asks before it closes. */
  setUnsaved: (is: boolean) => invoke<void>('set_unsaved', { is }),
  /** The window or the editor is to close while changes are unsaved; the app waits for `quit`. */
  onCloseAsked: (asked: () => void): (() => void) => {
    const listening = listen('close-asked', () => asked())
    return () => void listening.then(stop => stop())
  },
  /** What happens to unsaved changes when the editor closes: saved, thrown away, or the editor stays open. */
  askBeforeClosing: async (): Promise<'save' | 'discard' | 'stay'> => {
    const buttons = { yes: m.dialogs.closeSave, no: m.dialogs.closeDiscard, cancel: m.dialogs.closeStay }
    const chosen = await message(m.dialogs.closeQuestion, { title: m.dialogs.leaveTitle, kind: 'warning', buttons })
    return chosen === buttons.yes || chosen === 'Yes' ? 'save' : chosen === buttons.no || chosen === 'No' ? 'discard' : 'stay'
  },
  openDocument: (path: string) => invoke<Opened>('open_document', { path }),
  newDocument: (path: string) => invoke<Opened>('new_document', { path }),
  /** The author says this document is the renamed one that log was kept for. */
  /** Opens a report as a new issue in the browser or a new mail, filled in; the author sends it. Where it goes is fixed in the app. */
  sendFeedback: (way: 'issue' | 'mail', title: string, text: string) => invoke<void>('send_feedback', { way, title, text }),
  /** What the window saw (commands and how they ended, views, its own errors), for the editor's technical log. */
  recordSeen: (seen: Seen[]) => invoke<void>('record_seen', { seen }),
  /** The technical log's last minutes, as the author can add them to a report. */
  recentDiagnostics: (minutes: number) => invoke<string>('recent_diagnostics', { minutes }),
  clearDiagnostics: () => invoke<void>('clear_diagnostics'),
  /** Asks the author where a file to attach to a report goes; null when they cancel. */
  pickReportFile: () => save({ filters: [{ name: 'Text', extensions: ['txt'] }], defaultPath: 'queskat-report.txt' }),
  /** Writes that file: the log's last minutes and, only if the author agreed, the text given here. */
  writeReportFile: (target: string, minutes: number, documentText: string | null) => invoke<void>('write_report_file', { target, minutes, documentText }),
  /** The terms of use, in the language shown. */
  termsText: (language: string) => invoke<string>('terms_text', { language }),
  /** The author agreed to the terms as they are now. */
  termsAgreed: () => invoke<void>('terms_agreed'),
  /** Closes the editor: the author did not agree. */
  quit: () => invoke<void>('quit'),
  /** The check at start: null when it is switched off, when this version does not check, or when the server could not be asked. */
  updateAtStart: () => invoke<UpdateFound | null>('update_at_start'),
  /** The check the author asks for; it fails with the reason when the server cannot be asked. */
  checkForUpdate: () => invoke<UpdateFound>('check_for_update'),
  /** Fetches and installs the newer version the last check found, then starts the editor again. */
  installUpdate: () => invoke<void>('install_update'),
  /** The author skips this version: the check at start says nothing more about it, until a newer one comes. */
  skipUpdate: (version: string) => invoke<void>('skip_update', { version }),
  /** "Check for Updates…" was chosen in the menu at the top of the screen (macOS). */
  onUpdateAsked: (asked: () => void): (() => void) => {
    const listening = listen('update-asked', () => asked())
    return () => void listening.then(stop => stop())
  },
  /** How far the download of an update is, while `installUpdate` runs. */
  onUpdateProgress: (heard: (progress: UpdateProgress) => void): (() => void) => {
    const listening = listen<UpdateProgress>('update-progress', event => heard(event.payload))
    return () => void listening.then(stop => stop())
  },
  /** The author's answer about usage figures: a sign of use at start, and a session's figures at closing, each a yes or a no. Returns the preferences as kept. */
  usageAnswered: (ping: boolean, figures: boolean) => invoke<Preferences>('usage_answered', { ping, figures }),
  /** The two messages as they would be sent now: the sign of use, and this session's figures so far. */
  usagePreview: () => invoke<[string, string]>('usage_preview'),
  privacyStatement: (language: string) => invoke<string>('privacy_statement', { language }),
  /** Shows a guide in the author's browser. Which pages these are is fixed in the app. */
  openGuide: (which: Page) => invoke<void>('open_guide', { which }),
  /** States AI use outside the editor, or corrects a statement (its `id` given). The log only grows. */
  stateExternal: (stated: ExternalUse) => invoke<void>('state_external', { stated }),
  /** Asks the author for an export, a transcript or another file to keep with a statement; null when they cancel. */
  pickChat: async (): Promise<string | null> => {
    const path = await open({ multiple: false, directory: false })
    return typeof path === 'string' ? path : null
  },
  readChats: (path: string) => invoke<Conversations>('read_chats', { path }),
  /** Takes a statement back: it stays in the log and leaves the disclosure. */
  withdrawExternal: (id: string) => invoke<void>('withdraw_external', { id }),
  /** What belongs to the open project besides text and log: linked files, and its own settings. */
  project: () => invoke<ProjectView>('project'),
  /** Asks the author for a picture, starting in the document's folder; null when they cancel. */
  pickPicture: async (folder = ''): Promise<string | null> => {
    const path = await open({ multiple: false, directory: false, filters: [{ name: m.dialogs.filePicture, extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'pdf'] }], ...(folder === '' ? {} : { defaultPath: folder }) })
    return typeof path === 'string' ? path : null
  },
  /** How the open document would name that picture. */
  picture: (path: string) => invoke<Picture>('picture', { path }),
  /** A picture the text names, by the way it is written, as a `data:` address the view draws; null when it cannot be drawn. */
  pictureShown: (way: string) => invoke<string | null>('picture_shown', { way }),
  /** Copies the picture into `images/` beside the document; the picture itself stays as it is. */
  copyPicture: (path: string, into?: string) => invoke<Picture>('copy_picture', { path, into: into ?? null }),
  /** Saves a picture that came without a file (from the clipboard) into the project's pictures folder. `kind` is its file ending. */
  pastePicture: (kind: string, content: number[]) => invoke<Picture>('paste_picture', { kind, content }),
  /** The folder beside the document that this project's pictures are copied into. */
  picturesFolder: () => invoke<string>('pictures_folder'),
  /**
   * Tells `dropped` when files are dropped on the window: their paths, and where, in the page's own
   * measure. The app's window gets drops from the system, not from the page. `dragged` hears where the
   * files are while they are held over the window, and null once they leave it or are let go.
   * Returns what ends the listening.
   */
  onFilesDropped: (dropped: (paths: string[], x: number, y: number) => void, dragged?: (at: Point | null) => void): (() => void) => {
    const listening = getCurrentWebview().onDragDropEvent(event => {
      const { payload } = event
      if (payload.type === 'leave') return dragged?.(null)
      const at = pagePoint(payload.position)
      if (payload.type !== 'drop') return dragged?.(at)
      dragged?.(null)
      dropped(payload.paths, at.x, at.y)
    })
    return () => void listening.then(stop => stop())
  },
  /** Asks the author for a file to link; null when they cancel. */
  pickLinkedFile: async (): Promise<string | null> => {
    const path = await open({ multiple: false, directory: false })
    return typeof path === 'string' ? path : null
  },
  /** Links a file as background knowledge for these experts (none: for everyone), or changes whom a linked file is for. */
  linkFile: (path: string, personas: string[]) => invoke<ProjectView>('link_file', { path, personas }),
  unlinkFile: (path: string) => invoke<ProjectView>('unlink_file', { path }),
  setProject: (overrides: ProjectOverrides) => invoke<ProjectView>('set_project', { overrides }),
  /** Rewords what an expert is told, in this project; empty brings back the standard for an expert that comes with the editor. */
  setPrompt: (id: string, prompt: string) => invoke<void>('set_prompt', { id, prompt }),
  /** The author answered the editor's asking for support: 'coffee', 'feedback', 'star' or 'later'. */
  supportAnswered: (what: 'coffee' | 'feedback' | 'star' | 'later') => invoke<void>('support_answered', { what }),
  /** The author went through the tour or closed it: it does not start by itself again. */
  tourSeen: () => invoke<void>('tour_seen'),
  adoptLog: (name: string) => invoke<Opened>('adopt_log', { name }),
  /** Asks the author where the document should go; null when they cancel. */
  pickMove: (current: string) => save({ filters: /\.tex$/i.test(current) ? latex() : markdown(), defaultPath: current }),
  /** Moves or renames the open document, with its log. */
  /** The words and characters of the text from `from` to `to` (the editor's positions), counted as the document's are. */
  countSelection: (text: string, from: number, to: number) => invoke<Counted>('count_selection', { text, from, to }),
  /** The detail behind the count of words: the sections with their words, and how many pictures, tables, cited sources and footnotes. */
  figures: (text: string) => invoke<Figures>('figures', { text }),
  picturesToMove: (target: string, text: string) => invoke<PicturesToMove>('pictures_to_move', { target, text }),
  moveDocument: (target: string, text: string, pictures?: 'copy' | 'leave') => invoke<Opened>('move_document', { target, text, pictures: pictures ?? null }),
  /** Saves; returns the AI text found in what changed since the last save, now logged. Writes nothing over a file that was changed outside the editor. */
  saveDocument: (text: string) => invoke<Saved>('save_document', { text }),
  /** Whether the document's file is still what the editor last read or wrote. */
  documentOnDisk: () => invoke<OnDisk>('document_on_disk'),
  /** Takes the file as it is on disk now and returns its text. `unsaved` is the window's text where it has unsaved changes: kept as a saved state first. */
  reloadDocument: (unsaved: string | null) => invoke<string>('reload_document', { unsaved }),
  /** The author keeps the window's text although the file was changed outside: the next save writes over the file. */
  keepDocument: () => invoke<void>('keep_document'),
  /** The repository the open document lies in; null for a document in none. */
  gitState: (documentText: string) => invoke<GitState | null>('git_state', { documentText }),
  gitSetSidecar: (choice: Sidecar) => invoke<void>('git_set_sidecar', { choice }),
  /** Commits these files, named from the repository's folder, and no others. */
  gitCommit: (paths: string[], message: string) => invoke<void>('git_commit', { paths, message }),
  /** Takes build files out of the versioning in a commit of its own; they stay on disk. */
  gitUntrackBuild: (paths: string[], message: string) => invoke<void>('git_untrack_build', { paths, message }),
  /** Fetches, and takes what the server has where the branch only moves forward. */
  gitPull: () => invoke<Synced>('git_pull'),
  gitPush: () => invoke<Synced>('git_push'),
  /** Merges what the last pull fetched; where both sides changed the same lines, the merge waits for the author. */
  gitMerge: () => invoke<Synced>('git_merge'),
  gitConflicts: () => invoke<GitConflict[]>('git_conflicts'),
  /** Solves one file: a text with one answer for each place, another file with one answer (mine or theirs). */
  gitResolve: (path: string, takes: Take[]) => invoke<void>('git_resolve', { path, takes }),
  gitAbortMerge: () => invoke<void>('git_abort_merge'),
  gitFinishMerge: () => invoke<void>('git_finish_merge'),
  gitStop: () => invoke<void>('git_stop'),
  /** Text that was just pasted or dropped: compared with the logged answers; returns what was found, now logged. */
  reportPaste: (pasted: string, line: number, documentText: string) => invoke<AiTextRow[]>('report_paste', { pasted, line, documentText }),
  commentAiText: (id: string, note: string) => invoke<void>('comment_ai_text', { id, note }),
  liveView: () => invoke<LiveView>('live'),
  /** Turns live review on or off and says who watches; only what changes from then on is reviewed. */
  setLive: (isOn: boolean, personas: string[], documentText: string) => invoke<void>('set_live', { isOn, personas, documentText }),
  /** Called when the author has paused: sends the changed paragraphs, if it is time. */
  liveReview: (documentText: string) => invoke<LiveOutcome>('live_review', { documentText }),
  scope: (documentText: string) => invoke<ScopeView>('scope', { documentText }),
  setScope: (text: string, documentText: string) => invoke<void>('set_scope', { text, documentText }),
  /** Saves the plan from its fields; it is written as the markdown an author could have typed. */
  setScopePlan: (plan: ScopePlan, isGerman: boolean, documentText: string) => invoke<void>('set_scope_plan', { plan, isGerman, documentText }),
  /** Sends the plan's points and the document to the model; logged. */
  checkPoints: (documentText: string) => invoke<CheckSummary>('check_points', { documentText }),
  /** What there is to export with, where a PDF and a Word file would go, and how this project's exports were last set (null: never). */
  exportSetup: () => invoke<[ExportTools, string, string, PdfChoice | null, WholeExport | null]>('export_setup'),
  /** Keeps how this project's exports are set, with the project's settings. */
  keepExportChoice: (pdf: PdfChoice) => invoke<void>('keep_export_choice', { pdf }),
  /** The layouts kept under a name on this computer. */
  layouts: () => invoke<KeptLayout[]>('layouts'),
  /** Keeps the paper and the layout of a choice under a name; gives back all that are kept. */
  keepLayout: (name: string, pdf: PdfChoice) => invoke<KeptLayout[]>('keep_layout', { name, pdf }),
  removeLayout: (name: string) => invoke<KeptLayout[]>('remove_layout', { name }),
  /** Asks for a layout's file that somebody passed on and takes it in: the name it is kept under and all that are kept; null when the author cancels. */
  importLayout: async (): Promise<[string, KeptLayout[]] | null> => {
    const picked = await open({ multiple: false, filters: [{ name: 'Layout', extensions: ['json'] }] })
    return typeof picked === 'string' ? invoke<[string, KeptLayout[]]>('import_layout', { path: picked }) : null
  },
  /** Asks where a kept layout goes as a file, and writes it there; the file's path, or null when the author cancels. */
  exportLayout: async (name: string): Promise<string | null> => {
    const target = await save({ filters: [{ name: 'Layout', extensions: ['json'] }], defaultPath: `${name}.json` })
    if (target === null) return null
    await invoke<void>('export_layout', { name, target })
    return target
  },
  /** Asks the author where the export goes; null when they cancel. */
  pickExport: (format: FileFormat, suggested: string) => save({ filters: [{ name: format === 'pdf' ? 'PDF' : 'Word', extensions: [format] }], defaultPath: suggested }),
  /** Makes the export in a temporary file, to look at; nothing is written beside the document. */
  previewDocument: (format: FileFormat, documentText: string, pdf: PdfChoice) => invoke<DocumentExport>('preview_document', { format, documentText, pdf }),
  exportDocument: (format: FileFormat, target: string, documentText: string, pdf: PdfChoice) => invoke<DocumentExport>('export_document', { format, target, documentText, pdf }),
  sources: (documentText: string) => invoke<SourcesView>('sources', { documentText }),
  /** Asks the author for a bibliography file; null when they cancel. */
  pickBibliography: async (): Promise<string | null> => {
    const path = await open({ multiple: false, directory: false, filters: [{ name: m.dialogs.fileBibliography, extensions: ['bib', 'bibtex', 'json', 'ris', 'nbib'] }] })
    return typeof path === 'string' ? path : null
  },
  addBibliography: (path: string, documentText: string) => invoke<void>('add_bibliography', { path, documentText }),
  removeBibliography: (path: string) => invoke<void>('remove_bibliography', { path }),
  /** Asks the author for a reference style file; null when they cancel. */
  /** Asks for a Word file whose styles a Word export takes; null when the author cancels. */
  pickWordTemplate: async (): Promise<string | null> => {
    const picked = await open({ multiple: false, filters: [{ name: 'Word', extensions: ['docx', 'dotx'] }] })
    return typeof picked === 'string' ? picked : null
  },
  pickStyle: async (): Promise<string | null> => {
    const path = await open({ multiple: false, directory: false, filters: [{ name: m.dialogs.fileStyle, extensions: ['csl'] }] })
    return typeof path === 'string' ? path : null
  },
  setStyle: (path: string, documentText: string) => invoke<void>('set_style', { path, documentText }),
  removeStyle: () => invoke<void>('remove_style'),
  searchSources: (query: string, documentText: string) => invoke<SourceHits>('search_sources', { query, documentText }),
  /** One step of the reference check, from the reference with this number on: the result so far, and how many the whole check has. */
  checkReferencesPart: (documentText: string, from: number, citedOnly: boolean) => invoke<{ checked: NonNullable<SourcesView['checked']>; total: number }>('check_references_part', { documentText, from, citedOnly }),
  /** Ends the answer under way; `ask` then comes back with what was read so far. */
  stopAnswer: () => invoke<void>('stop_answer'),
  ask: (input: { text: string; replyTo: string | null; persona: string | null; command?: string | null; documentText: string }, onEvent: (event: AskEvent) => void) => {
    const channel = new Channel<AskEvent>()
    channel.onmessage = onEvent
    return invoke<AskResult>('ask', { input, onEvent: channel })
  },
  logView: (documentText: string) => invoke<LogView>('log_view', { documentText }),
  thread: (id: string) => invoke<ThreadMessage[]>('thread', { id }),
  annotate: (reference: string, use: Use, note: string) => invoke<void>('annotate', { reference, use, note }),
  /** The hints marked as done, by answer: each by its place among the answer's list items and table rows, from 0. */
  savedStates: () => invoke<SavedState[]>('saved_states'),
  savedState: (id: string) => invoke<string>('saved_state', { id }),
  restoreState: (id: string, text: string) => invoke<Restored>('restore_state', { id, text }),
  hintMarks: () => invoke<Record<string, number[]>>('hint_marks'),
  setHintMarks: (turn: string, done: number[]) => invoke<void>('set_hint_marks', { turn, done }),
  /** Shows a file the editor has just written: marked in its folder, or opened with the system's program. */
  showWritten: (path: string, how: 'folder' | 'open') => invoke<void>('show_written', { path, how }),
  exportDisclosure: (options: ExportOptions) => invoke<Exported>('export_disclosure', { options }),
  /** Those of the disclosure's files that are there already. */
  disclosureExisting: (options: ExportOptions) => invoke<string[]>('disclosure_existing', { options }),
  /** Asks before files of the disclosure that are there already are replaced. */
  confirmReplace: (names: string[]) => confirm(m.dialogs.disclosureReplace(names), { title: m.dialogs.disclosureReplaceTitle, kind: 'warning' }),
  party: () => invoke<PartyView>('party'),
  setBrief: (key: string, body: string) => invoke<void>('set_brief', { key, body }),
  setMember: (id: string, isMember: boolean) => invoke<void>('set_member', { id, isMember }),
  /** Makes an expert of the author's own for this document; returns its id. */
  addExpert: (name: string, role: string, looksAt: string) => invoke<string>('add_expert', { name, role, looksAt }),
}

export type Api = typeof api
