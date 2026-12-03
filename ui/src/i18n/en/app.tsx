import type { ReactNode } from 'react'

export const app = {
  // the welcome screen
  welcomeTitle: 'You write.',
  welcomeMargin: 'The AI reads along and answers here, in the margin: feedback, questions, explanations. It cannot change your text.',
  welcomePromise: 'Everything it says is logged, and the log becomes your disclosure of AI use.',
  openFile: 'Open a document…',
  newDocument: 'New document…',
  notSetUp: (link: ReactNode) => <>The AI is not set up yet. {link}</>,
  setItUp: 'Set it up',
  takeTour: 'Take the tour',

  // the top bar
  open: 'Open…',
  new: 'New…',
  save: 'Save',
  move: 'Move…',
  moveTitle: 'Rename or move this document. Its AI log goes with it.',
  states: 'States…',
  statesTitle: 'The document as it was at earlier saves, to go back to.',
  saved: 'saved',
  notSaved: 'not saved',
  words: (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'word' : 'words'}`,
  notAPicture: (kind: string) => `A picture of the kind “${kind}” cannot be used by the export. It takes PNG, JPEG, GIF, SVG, WebP and PDF.`,
  chars: (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'character' : 'characters'}`,
  // while text is selected: its count in place of the document's, which the tooltip still names
  selectedCount: (words: number, chars: number) => `Selected: ${words.toLocaleString('en')} ${words === 1 ? 'word' : 'words'} · ${chars.toLocaleString('en')} ${chars === 1 ? 'character' : 'characters'}`,
  /** The detail behind the count: a small panel that opens under it. */
  exportDiffers: (n: number) => `${n} ${n === 1 ? 'place' : 'places'} the export reads differently`,
  exportDiffersTitle: 'Shows where the export will set the text differently from this view',
  exportDiffersLabel: 'What the export reads differently',
  exportDiffersIntro: 'The export reads markdown more strictly than this view does.',
  exportDiffersLine: (line: number) => `Line ${line}`,
  exportDiffersMend: (lines: number): string => (lines === 1 ? 'Insert the empty line' : 'Insert the empty lines'),
  exportDiffersRule: {
    listNeedsEmptyLine: () => 'An empty line is missing before this list: the export sets it as running text.',
    textJoinsList: () => 'An empty line is missing after the list: the export takes this line into the last item.',
    pictureInText: () => 'Text stands right above or below this picture: the export sets it inside that text, not as a figure of its own.',
    linesRunTogether: (n: number) => `These ${n} lines become one in the export, where a single line break is a space. An empty line makes a new paragraph, a backslash at the end of a line a line break.`,
    listBeginsLater: (n: number) => `This list begins with ${n}, and the export numbers it from there.`,
  },
  countDetail: 'The count in detail',
  countDetailTitle: 'Shows the count in detail: by section, and what is left out',
  detailDocument: 'Document',
  detailSelected: 'Selected',
  detailWords: 'Words',
  detailChars: 'Characters with spaces',
  detailCharsBare: 'Characters without spaces',
  detailSections: 'Words by section',
  detailBeforeHeadings: 'Before the first heading',
  detailPictures: (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'}`,
  detailTables: (n: number) => `${n} ${n === 1 ? 'table' : 'tables'}`,
  detailCited: (n: number) => `${n} ${n === 1 ? 'source' : 'sources'} cited`,
  detailFootnotes: (n: number) => `${n} ${n === 1 ? 'footnote' : 'footnotes'}`,
  detailLeftOut: 'Not counted: front matter, code, comments, citation keys, markdown’s marks, the addresses of links and the paths of pictures. A picture’s description and a link’s text count.',
  detailCopy: 'Copy the figures',
  detailCopied: 'Copied.',
  /** How an answered question stands in a briefing. */
  answeredQuestion: (question: string, answer: string) => `Asked: ${question}\nMy answer: ${answer}`,
  export: 'Export…',
  disclosure: 'Disclosure…',
  nothingToDisclose: 'Nothing to disclose yet: the AI has not been asked, and no use of other AI tools is stated.',
  settings: 'Settings…',

  // notices
  orphan: (name: ReactNode, questions: number, isSameText: boolean, document: string) => (
    <>
      This folder holds an AI log for {name} ({questions} {questions === 1 ? 'question' : 'questions'}), and that file is gone.{' '}
      {isSameText ? 'Its last saved text is exactly this document.' : 'Its last saved text differs from this document.'} Is {document} that document, renamed?
    </>
  ),
  storedSetAside: (file: string, keptAs: string) =>
    `${file} could not be read. It was not written over: it is kept as ${keptAs} in the same folder, and the editor goes on with its standard for it.`,
  storedNewer: (file: string) => `A newer version of the editor wrote ${file}. This version uses what it understands of it and does not change it; what it holds cannot be changed here until the editor is updated.`,
  continueLog: 'Yes, continue its log',
  newDocumentHere: 'No, this is a new document',
  found: (words: number, isPasted: boolean, isCorrection: boolean) =>
    `Logged: ${words} words ${isPasted ? 'you pasted' : 'in your document'} match ${isCorrection ? 'a language correction from an AI answer' : 'text from an AI answer'}. Nothing was changed; the passage will be listed in your disclosure.`,
  outsideChanged: 'This document’s file was changed outside the editor, and your changes here are not saved. Nothing is saved until you choose which text stays; if you take the file’s, yours is kept as a saved state.',
  outsideCompare: 'Compare…',
  outsideTake: 'Take the file’s text',
  outsideKeep: 'Keep mine',
  outsideChoose: 'The document was not saved: its file was changed outside the editor. Choose first which text stays.',
  latexNoExport: 'A LaTeX document is not exported here: its PDF is made by LaTeX itself, from the document’s own class and packages. Build it in Overleaf, or with the LaTeX on this computer.',
  latexNoPicture: 'A picture is not placed for you in a LaTeX document: how it is set depends on the packages your document loads. Put the file beside the document and name it with \\includegraphics{…}.',
  outsideReloaded: 'This document’s file was changed outside the editor. You had no unsaved changes, so it was loaded again.',
  showInLog: 'Show in the log',
  dismiss: 'Dismiss',
  withoutTools: 'This model cannot use tools: your document is sent along with each question, and it cannot write notes.',

  // the side panel
  panelWidth: 'Width of the side panel',
  panelWidthTitle: 'Width of the side panel (arrow keys; double-click or Home for the standard)',
  tabAsk: 'Ask',
  tabAskTitle: 'What you ask the AI about your text, and what it answers',
  tabExperts: 'Experts',
  tabExpertsTitle: 'Reviewers with a point of view, and what you tell them about this document',
  /** In the status bar while live review is on, whatever tabs are shown. */
  liveOn: 'Live review on',
  liveOnTitle: 'Experts read along while you write. Opens Live review, where it is turned off',
  tabLive: 'Live review',
  tabLiveTitle: 'Short hints from the experts while you write. Off until you turn it on',
  newHints: (n: number) => `${n} ${n === 1 ? 'new hint' : 'new hints'}`,
  tabPlan: 'Plan',
  tabPlanTitle: 'Your plan for this text, and how far it is',
  tabProject: 'Project',
  tabProjectTitle: 'The files of this project, their words and how far each is',
  projectFile: 'Project',
  tabSources: 'Sources',
  tabSourcesTitle: 'Your references: find, cite and check them',
  tabLog: 'Log',
  tabLogTitle: 'Everything the AI was asked and answered, and what you did with it',
  toClassify: (n: number) => `${n} ${n === 1 ? 'answer' : 'answers'} to classify`,

  // asking
  assistant: 'Assistant',
  reviewRequest: 'Please review my document.',
  toolSteps: {
    read_document: 'reading your document',
    search_document: 'searching your document',
    list_notes: 'looking at its notes',
    search_bibliography: 'searching your references',
    read_note: 'reading a note',
    write_note: 'writing a note',
  },
  askingFor: (tool: string) => `asking for “${tool}”`,
  refusedWrite: (where: string) => `tried to write where it may not (${where}): refused and logged`,

  // live review, as it goes. `every` is the gap in words, `ms` the same in milliseconds.
  reviewing: 'reviewing…',
  writing: 'you are writing…',
  waiting: (every: string, _ms: number) => `waiting: at most one review every ${every}`,
  hintsAt: (n: number, time: string) => `${n} ${n === 1 ? 'hint' : 'hints'} at ${time}`,
  nothingToAdd: (time: string) => `looked at ${time}: nothing to add, keep writing`,
  paused: (perHour: number) => `paused: ${perHour} reviews in the last hour`,
  reviewFailed: 'the last live review failed; it will try again after your next change',

  // the plan's check
  pointsFound: (covered: number, partial: number, missing: number) => `${covered} covered, ${partial} partly, ${missing} missing`,

  // the status bar
  scripted: 'Scripted answers (no model)',
  failedModel: 'failed the rule test',
  untestedModel: 'untested model',
  looks: 'How the text is shown',
  markdownButtons: 'Markdown buttons',
  markdownButtonsTitle: 'Buttons above the text that write markdown for you',
  latexButtons: 'LaTeX buttons',
  latexButtonsTitle: 'Buttons above the text that write LaTeX for you',
  lineNumbers: 'Line numbers',
  lineNumbersTitle: "Number the lines, as the AI's answers name them",
  source: 'Source',
  sourceTitle: 'Show the text as the markdown it is saved as, with every mark',
  exportMarks: 'Export hints',
  pictureNotShown: (way: string) => `Picture: ${way} (cannot be shown here)`,
  commentShown: 'Comment',
  exportMarksTitle: 'Underline the places the export reads differently from how the editor shows them. Switched off, only the count in the status bar stays.',
  logged: (inputs: number, open: number, refused: number) =>
    `${inputs} ${inputs === 1 ? 'AI input' : 'AI inputs'} logged${open > 0 ? ` · ${open} to classify` : ''}${refused > 0 ? ` · ${refused} ${refused === 1 ? 'refused write' : 'refused writes'}` : ''}`,
  // the bug button and the version in the footer
  reportBug: 'Report a bug',
  reportBugTitle: 'Something went wrong? Tell it here: a short form, sent by you as a mail',
  alpha: (version: string) => `alpha ${version}`,
  updateAvailable: (version: string) => `${version} is available`,
  updateAvailableTitle: 'A newer version of the editor exists. Shows what changed and how to get it.',
  alphaTitle: 'An early version: things are missing and can break. Reports help.',
  calm: 'Calm',
  calmTitle: 'Hide the explanations and hints around the controls',
}
