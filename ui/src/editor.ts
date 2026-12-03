// The writing surface: markdown source, styled in place. Headings look like headings and bold
// looks bold; the marks (`#`, `**`, backticks) are hidden except on the line the cursor is in,
// so what is saved is always plain markdown and nothing is hidden from the author for long.
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { Annotation, Compartment, EditorSelection, EditorState, Facet, type Range, StateEffect, StateField, Transaction } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, lineNumbers, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { Writing } from './api'
import { exportCheck, type Finding, mended } from './exportcheck'
import { exportView, exportViewConfig } from './exportview'
import { formatLatex, latexLanguage, latexStyles } from './latex'
import { openSearch, searching } from './search'

const styles = HighlightStyle.define([
  { tag: tags.heading1, class: 'md-h1' },
  { tag: tags.heading2, class: 'md-h2' },
  { tag: tags.heading3, class: 'md-h3' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], class: 'md-h4' },
  { tag: tags.strong, class: 'md-strong' },
  { tag: tags.emphasis, class: 'md-em' },
  { tag: tags.strikethrough, class: 'md-strike' },
  { tag: tags.monospace, class: 'md-code' },
  { tag: tags.link, class: 'md-link' },
  { tag: tags.url, class: 'md-url' },
  { tag: tags.quote, class: 'md-quote' },
  { tag: [tags.processingInstruction, tags.contentSeparator], class: 'md-mark' },
  { tag: tags.comment, class: 'md-comment' },
])

/** Syntax nodes that are only marks; hidden where the cursor is not. */
const MARKS = new Set(['HeaderMark', 'EmphasisMark', 'CodeMark', 'StrikethroughMark'])
const hidden = Decoration.replace({})
/** A line of the YAML block at the top: set apart from the prose. */
const frontLine = Decoration.line({ class: 'md-front' })
/** A line of a table: it stays source, in a face of one width, so that its columns stand under each other. */
const tableLine = Decoration.line({ class: 'md-table' })

function hiddenMarks(view: EditorView): DecorationSet {
  const { state } = view
  const active = new Set<number>()
  for (const range of state.selection.ranges) {
    const [from, to] = [state.doc.lineAt(range.from).number, state.doc.lineAt(range.to).number]
    for (let n = from; n <= to; n++) active.add(n)
  }
  const out: Range<Decoration>[] = []
  for (const visible of view.visibleRanges) {
    syntaxTree(state).iterate({
      from: visible.from,
      to: visible.to,
      enter(node) {
        if (node.name === 'Frontmatter') {
          for (let n = state.doc.lineAt(node.from).number; n <= state.doc.lineAt(node.to).number; n++) out.push(frontLine.range(state.doc.line(n).from))
          return
        }
        if (node.name === 'Table') {
          for (let n = state.doc.lineAt(node.from).number; n <= state.doc.lineAt(node.to).number; n++) out.push(tableLine.range(state.doc.line(n).from))
          return
        }
        if (!MARKS.has(node.name) || active.has(state.doc.lineAt(node.from).number)) return
        // a fenced block keeps its fences: they are lines of their own
        if (node.name === 'CodeMark' && node.node.parent?.name === 'FencedCode') return
        // the space after a heading's hashes goes with them
        const to = node.name === 'HeaderMark' && state.sliceDoc(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to
        if (to > node.from) out.push(hidden.range(node.from, to))
      },
    })
  }
  return Decoration.set(out, true)
}

const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = hiddenMarks(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = hiddenMarks(update.view)
      }
    }
  },
  { decorations: plugin => plugin.decorations },
)

/** What a format button writes into the text. */
export type Format = 'title' | 'heading' | 'subheading' | 'bold' | 'italic' | 'bullets' | 'numbers' | 'quote' | 'link' | 'image' | 'table' | 'citation' | 'footnote' | 'comment'

/** How the text is shown: with line numbers or without; styled in place, or as the markdown source it is. */
/** `language` is the one the text is written in ('en', 'de'): the spelling check goes by it. */
/** `exportMarks`: whether the places the export reads differently are underlined; they are found and counted either way. */
/** `checkLineBreaks`: whether lines that the export runs together are among those places at all. */
/** `joinLines`: whether the styled view runs the lines of a paragraph together, as the export does. */
export type View = { lineNumbers: boolean; source: boolean; spellcheck: boolean; language: string; exportMarks: boolean; checkLineBreaks: boolean; joinLines: boolean }

const INLINE: Partial<Record<Format, [mark: string, placeholder: string]>> = { bold: ['**', 'bold text'], italic: ['*', 'italic text'] }
const BLOCK: Partial<Record<Format, (n: number) => string>> = { title: () => '# ', heading: () => '## ', subheading: () => '### ', bullets: () => '- ', numbers: n => `${n}. `, quote: () => '> ' }
/** What a line can start with as a block: heading hashes, a list mark, a quote mark. */
const BLOCK_MARK = /^(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/
/** The size a picture is put in with, written out so that the author sees what to change: a share of the text's width, which every export reads alike. */
export const PICTURE_SIZE = '{width=60%}'
const TABLE = '| Column | Column |\n|--------|--------|\n| cell   | cell   |\n| cell   | cell   |'

/** Marks around what is selected, or around a placeholder that is then selected; a second time takes them off. */
function wrap(view: EditorView, mark: string, placeholder: string) {
  const { state } = view
  view.dispatch(
    state.changeByRange(range => {
      const n = mark.length
      const [before, after] = [state.sliceDoc(range.from - n, range.from), state.sliceDoc(range.to, range.to + n)]
      // one star inside two is bold, not italic
      const isOther = mark === '*' && state.sliceDoc(range.from - 2, range.from) === '**' && state.sliceDoc(range.from - 3, range.from) !== '***'
      if (before === mark && after === mark && !isOther) {
        // the example a first press wrote goes with its marks: nothing is left behind
        if (state.sliceDoc(range.from, range.to) === placeholder) return { changes: { from: range.from - n, to: range.to + n }, range: EditorSelection.cursor(range.from - n) }
        return { changes: [{ from: range.from - n, to: range.from }, { from: range.to, to: range.to + n }], range: EditorSelection.range(range.from - n, range.to - n) }
      }
      const inner = range.empty ? placeholder : state.sliceDoc(range.from, range.to)
      return { changes: { from: range.from, to: range.to, insert: mark + inner + mark }, range: EditorSelection.range(range.from + n, range.from + n + inner.length) }
    }),
    { userEvent: 'input.format', scrollIntoView: true },
  )
}

/** Every selected line starts with this mark, in place of the block mark it had; a second time takes it off. */
function prefix(view: EditorView, markOf: (n: number) => string) {
  const { state } = view
  const { from, to } = state.selection.main
  const lines = []
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) lines.push(state.doc.line(n))
  const isOn = lines.every((line, i) => line.text.startsWith(markOf(i + 1)))
  const changes = lines.map((line, i) => ({ from: line.from, to: line.from + (BLOCK_MARK.exec(line.text)?.[0].length ?? 0), insert: isOn ? '' : markOf(i + 1) }))
  const mapped = state.changes(changes)
  // the cursor ends after the last line, where the author goes on writing
  view.dispatch({ changes: mapped, selection: { anchor: mapped.mapPos(lines[lines.length - 1]!.to, 1) }, userEvent: 'input.format', scrollIntoView: true })
}

/** Text in place of the selection, with one part of it selected for the author to type over. */
function put(view: EditorView, text: string, select: string) {
  const { from, to } = view.state.selection.main
  const at = from + text.indexOf(select)
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: at, head: at + select.length }, userEvent: 'input.format', scrollIntoView: true })
}

/** The marks of a comment, which is in the file and in no export. */
const [COMMENT_OPEN, COMMENT_CLOSE, COMMENT_EXAMPLE] = ['<!--', '-->', 'comment']

/**
 * A comment around what is selected, or around the line the cursor is in; a second time takes the marks off.
 * Comments cannot lie inside each other (the first `-->` ends them all), so marks inside the selection go: it becomes one comment.
 */
function comment(view: EditorView) {
  const { state } = view
  const text = state.doc.toString()
  let { from, to } = state.selection.main
  /** The comment these two places both lie in, marks included. */
  const around = (from: number, to: number): [number, number] | null => {
    const open = text.lastIndexOf(COMMENT_OPEN, from)
    const close = open === -1 ? -1 : text.indexOf(COMMENT_CLOSE, open + COMMENT_OPEN.length)
    return close !== -1 && to <= close + COMMENT_CLOSE.length ? [open, close + COMMENT_CLOSE.length] : null
  }
  let found = around(from, to)
  if (found === null && from === to) {
    // nothing selected: the line, without the space around it
    const line = state.doc.lineAt(from)
    from = line.from + (line.text.length - line.text.trimStart().length)
    to = Math.max(from, line.from + line.text.trimEnd().length)
    found = from === to ? null : around(from, to)
  }
  const dispatch = (at: number, until: number, insert: string, selectFrom: number, selectTo: number) =>
    view.dispatch({ changes: { from: at, to: until, insert }, selection: { anchor: selectFrom, head: selectTo }, userEvent: 'input.format', scrollIntoView: true })
  if (found !== null) {
    const inner = text.slice(found[0] + COMMENT_OPEN.length, found[1] - COMMENT_CLOSE.length).replace(/^ /, '').replace(/ $/, '')
    // the example a first press wrote goes with its marks
    if (inner === COMMENT_EXAMPLE) dispatch(found[0], found[1], '', found[0], found[0])
    else dispatch(found[0], found[1], inner, found[0], found[0] + inner.length)
    return
  }
  // a comment the selection cuts through is taken whole, or half of its marks would be left behind
  if (from !== to) {
    const [first, last] = [around(from, from), around(to, to)]
    if (first !== null && from < first[1]) from = first[0]
    if (last !== null && to > last[0]) to = last[1]
  }
  const inner = from === to ? COMMENT_EXAMPLE : text.slice(from, to).replace(/<!-- ?| ?-->/g, '')
  dispatch(from, to, `${COMMENT_OPEN} ${inner} ${COMMENT_CLOSE}`, from + COMMENT_OPEN.length + 1, from + COMMENT_OPEN.length + 1 + inner.length)
}

/** `picture` is the path of a picture the author chose, as the document names it. */
function format(view: EditorView, kind: Format, picture?: string) {
  const { state } = view
  const { from, to, empty } = state.selection.main
  const chosen = state.sliceDoc(from, to)
  const [inline, block] = [INLINE[kind], BLOCK[kind]]
  if (inline !== undefined) wrap(view, inline[0], inline[1])
  else if (block !== undefined) prefix(view, block)
  else if (kind === 'link') put(view, `[${empty ? 'link text' : chosen}](https://)`, 'https://')
  else if (kind === 'image' && picture === undefined) put(view, `![${empty ? 'description' : chosen}](picture.png)${PICTURE_SIZE}`, 'picture.png')
  else if (kind === 'image') {
    // the path is there already: what is left to write is the description, and with one selected the author goes on after the picture
    const text = `![${empty ? 'description' : chosen}](${picture})${PICTURE_SIZE}`
    view.dispatch({ changes: { from, to, insert: text }, selection: empty ? { anchor: from + 2, head: from + 2 + 'description'.length } : { anchor: from + text.length }, userEvent: 'input.format', scrollIntoView: true })
  }
  else if (kind === 'footnote') put(view, `^[${empty ? 'note' : chosen}]`, empty ? 'note' : chosen)
  else if (kind === 'comment') comment(view)
  else if (kind === 'citation') {
    view.dispatch({ changes: { from, to, insert: '[@]' }, selection: { anchor: from + 2 }, userEvent: 'input.format', scrollIntoView: true })
  } else if (kind === 'table') {
    // a table is a block of its own: an empty line before and after
    const line = state.doc.lineAt(from)
    const before = line.text.trim() === '' ? (line.number > 1 && state.doc.line(line.number - 1).text.trim() !== '' ? '\n' : '') : '\n\n'
    const at = line.text.trim() === '' ? from : line.to
    view.dispatch({ changes: { from: at, to: at, insert: `${before}${TABLE}\n` }, selection: { anchor: at + before.length + 2, head: at + before.length + 8 }, userEvent: 'input.format', scrollIntoView: true })
  }
  view.focus()
}

/** The line that shows where files held over the window would be put. */
class DropMark extends WidgetType {
  toDOM(): HTMLElement {
    const mark = document.createElement('span')
    mark.className = 'cm-drop-mark'
    mark.setAttribute('aria-hidden', 'true')
    return mark
  }
}
const dropMark = Decoration.widget({ widget: new DropMark(), side: 1 })
const setDrop = StateEffect.define<number | null>()
/** Where a drop would go while files are held over the window; null when none are. */
const dropPlace = StateField.define<number | null>({
  create: () => null,
  update(place, transaction) {
    for (const effect of transaction.effects) if (effect.is(setDrop)) return effect.value
    return place === null ? null : transaction.changes.mapPos(place)
  },
  provide: field => EditorView.decorations.from(field, place => (place === null ? Decoration.none : Decoration.set([dropMark.range(place)]))),
})

/** Whether the text is LaTeX: then nothing of what holds for markdown alone is looked for in it. */
const inLatex = Facet.define<boolean, boolean>({ combine: values => values[0] ?? false })

/** A place the export will read differently from what this view shows: marked, and said in the status bar. */
const differs = Decoration.mark({ class: 'cm-export-differs' })
/** Whether lines that run together are checked; an author who breaks lines on purpose switches that off. */
const linesChecked = Facet.define<boolean, boolean>({ combine: values => values[0] ?? true })
// the export is of markdown: a LaTeX document has no such places
const checked = (state: EditorState) => (state.facet(inLatex) ? [] : exportCheck(state.doc.toString()).filter(finding => state.facet(linesChecked) || finding.rule !== 'linesRunTogether'))
const exportDifferences = StateField.define<Finding[]>({
  create: checked,
  update: (found, transaction) =>
    transaction.docChanged || transaction.startState.facet(linesChecked) !== transaction.state.facet(linesChecked) || transaction.startState.facet(inLatex) !== transaction.state.facet(inLatex) ? checked(transaction.state) : found,
})
/** The underlines of those places; the author can switch them off (#72). */
const differsMarked = EditorView.decorations.from(exportDifferences, found => Decoration.set(found.filter(finding => finding.to > finding.from).map(finding => differs.range(finding.from, finding.to)), true))

/** The picture in what was pasted or dropped, when that is a picture and not text that happens to come with one. */
function pictureIn(carried: DataTransfer | null): File | null {
  const picture = [...(carried?.files ?? [])].find(file => file.type.startsWith('image/') || file.type === 'application/pdf')
  // text copied from a word processor comes with a picture of itself: there the text is what is meant
  return picture === undefined || (carried?.getData('text/plain') ?? '') !== '' ? null : picture
}

/**
 * The changes that make `now` into `text`, line by line: the lines both have, in order, are left
 * alone, so a cursor in one of them stays where it is whatever was written above or below.
 */
export function changesTo(now: string, text: string): { from: number; to: number; insert: string }[] {
  if (now === text) return []
  const [was, will] = [now.split('\n'), text.split('\n')]
  let head = 0
  while (head < was.length && head < will.length && was[head] === will[head]) head += 1
  let tail = 0
  while (tail < was.length - head && tail < will.length - head && was[was.length - 1 - tail] === will[will.length - 1 - tail]) tail += 1
  const [rows, columns] = [was.length - head - tail, will.length - head - tail]
  // where each line begins, each counted with a line break after it; the last has none, which `change` sets right
  const starts = [0]
  for (const line of was) starts.push(starts[starts.length - 1]! + line.length + 1)
  const change = (fromLine: number, toLine: number, lines: string[]) => {
    let [from, to, insert] = [starts[fromLine]!, starts[toLine]!, lines.map(line => `${line}\n`).join('')]
    if (to > now.length) {
      // up to the end of the text: there the line break stands before the lines, not after them
      if (from > 0 && (insert === '' || from > now.length)) [from, insert] = [from - 1, insert === '' ? '' : `\n${insert.slice(0, -1)}`]
      else insert = insert.slice(0, -1)
      to = now.length
    }
    return { from, to, insert }
  }
  // a text changed beyond comparing line by line in reasonable time: what lies between the common ends goes as one
  if (rows * columns > 4_000_000) return [change(head, head + rows, will.slice(head, head + columns))]
  // the longest run of lines both have, in order
  const width = columns + 1
  const common = new Uint32Array((rows + 1) * width)
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      common[i * width + j] = was[head + i] === will[head + j] ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!)
    }
  }
  const out: { from: number; to: number; insert: string }[] = []
  let [i, j, fromI, fromJ] = [0, 0, 0, 0]
  const flush = () => {
    if (i > fromI || j > fromJ) out.push(change(head + fromI, head + i, will.slice(head + fromJ, head + j)))
  }
  while (i < rows || j < columns) {
    if (i < rows && j < columns && was[head + i] === will[head + j]) {
      flush()
      i += 1
      j += 1
      ;[fromI, fromJ] = [i, j]
    } else if (i < rows && (j === columns || common[(i + 1) * width + j]! >= common[i * width + j + 1]!)) i += 1
    else j += 1
  }
  flush()
  return out
}

/** A change that is not the author's: the file's text, taken after someone else wrote it. */
const fromOutside = Annotation.define<boolean>()

export type Editor = {
  getText(): string
  setText(text: string): void
  /** Says what the document is written in. A LaTeX document is shown as its source, and the buttons write LaTeX. */
  setFormat(writing: Writing): void
  /** Puts another text in place of the present one where the two differ, and nowhere else: the cursor, the place on the screen and what can be undone stay. Not a change of the author's, so `onChange` is not called. */
  replaceText(text: string): void
  /** Puts text where the cursor is, in place of what is selected. */
  insert(text: string): void
  /** Puts the cursor on a 1-based line and scrolls it into view. */
  jumpToLine(line: number): void
  /** Writes a markdown element at the cursor or around what is selected. `picture` is the path of a chosen picture, for 'image'. */
  format(kind: Format, picture?: string): void
  /** Opens the bar for finding and replacing, with the cursor in it. */
  find(): void
  setView(view: View): void
  /** Puts the cursor at a point of the window, for what is dropped there. Outside the text it stays where it is. */
  cursorAt(x: number, y: number): void
  /** Shows where files held over that point of the window would be put: there, or at the cursor when the point is outside the text. Null takes the mark away. */
  dropAt(point: { x: number; y: number } | null): void
  /** Mends a place the export reads differently, where one click can: writes the empty lines it lacks. The author's own edit. */
  mend(finding: Finding): void
  focus(): void
  destroy(): void
}

export type EditorHandlers = {
  onChange(): void
  /** Text was pasted or dropped into the document; `line` is where it starts now, 1-based. */
  onPaste(pasted: string, line: number): void
  /** The places the export will read differently from the view, whenever the text changed. */
  onChecked?(found: Finding[]): void
  /** A picture was pasted from the clipboard, or dropped where a browser hands the page the file itself. The cursor is where it belongs. */
  onPicture?(file: File): void
  /** What is selected changed: from where to where, in the editor's positions; the same twice for a bare cursor. */
  onSelect?(from: number, to: number): void
  /** A picture the text names, by the way it is written, as an address the view can draw; null when it cannot be drawn. */
  loadPicture?(way: string): Promise<string | null>
}

export function createEditor(parent: HTMLElement, handlers: EditorHandlers): Editor {
  const [numbering, styling, spelling, marking, lining, setting, speaking] = [new Compartment(), new Compartment(), new Compartment(), new Compartment(), new Compartment(), new Compartment(), new Compartment()]
  // what the document is written in, and whether the author asked for the plain source: together they say how the text is styled
  let [isLatex, isSource] = [false, false]
  // a YAML block at the top of a markdown document is front matter, not a heading
  const spoken = () => (isLatex ? [latexLanguage, syntaxHighlighting(latexStyles), inLatex.of(true)] : [yamlFrontmatter({ content: markdown({ base: markdownLanguage }) }), syntaxHighlighting(styles)])
  // each picture is fetched once while the document is open; a changed file shows after it is opened again
  const pictures = new Map<string, Promise<string | null>>()
  const loadPicture =
    handlers.loadPicture === undefined
      ? null
      : (way: string) => {
          const known = pictures.get(way) ?? handlers.loadPicture!(way).catch(() => null)
          pictures.set(way, known)
          return known
        }
  const viewSetting = (joinLines: boolean) => exportViewConfig.of({ joinLines, loadPicture })
  const styled = [livePreview, exportView]
  // LaTeX is shown as it is written, in the text's own type; markdown's source on request, in the type of code
  const styledNow = () => (isLatex ? EditorView.editorAttributes.of({ class: 'cm-latex' }) : isSource ? EditorView.editorAttributes.of({ class: 'cm-source' }) : styled)
  const attributes = (spellcheck: boolean, language: string) => EditorView.contentAttributes.of({ spellcheck: String(spellcheck), lang: language, 'aria-label': 'Document' })
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: '',
      extensions: [
        history(),
        searching(),
        keymap.of([
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        speaking.of(spoken()),
        numbering.of([]),
        styling.of(styled),
        setting.of(viewSetting(false)),
        EditorView.lineWrapping,
        dropPlace,
        lining.of(linesChecked.of(true)),
        exportDifferences,
        marking.of(differsMarked),
        // a picture from the clipboard or dropped as a file is no text: it is handed on, and nothing is typed here
        EditorView.domEventHandlers({
          paste(event) {
            const picture = pictureIn(event.clipboardData)
            // a picture is put into markdown with one line; in LaTeX it is the author's to place, with the packages their document has
            if (picture === null || handlers.onPicture === undefined || isLatex) return false
            event.preventDefault()
            handlers.onPicture(picture)
            return true
          },
          drop(event, view) {
            const picture = pictureIn(event.dataTransfer)
            if (picture === null || handlers.onPicture === undefined || isLatex) return false
            event.preventDefault()
            const at = view.posAtCoords({ x: event.clientX, y: event.clientY })
            if (at !== null) view.dispatch({ selection: { anchor: at } })
            handlers.onPicture(picture)
            return true
          },
        }),
        spelling.of(attributes(true, 'en')),
        EditorView.updateListener.of(update => {
          if (update.selectionSet || update.docChanged) handlers.onSelect?.(update.state.selection.main.from, update.state.selection.main.to)
          if (update.startState.field(exportDifferences) !== update.state.field(exportDifferences)) handlers.onChecked?.(update.state.field(exportDifferences))
          if (!update.docChanged) return
          // the file's text, taken as it is: nothing the author changed
          if (update.transactions.every(transaction => !transaction.docChanged || transaction.annotation(fromOutside) === true)) return
          handlers.onChange()
          for (const transaction of update.transactions) {
            if (!transaction.isUserEvent('input.paste') && !transaction.isUserEvent('input.drop')) continue
            transaction.changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
              if (inserted.length > 0) handlers.onPaste(inserted.toString(), transaction.newDoc.lineAt(fromB).number)
            })
          }
        }),
      ],
    }),
  })
  // a new text starts with what is found in it, which may be nothing
  handlers.onChecked?.(view.state.field(exportDifferences))
  return {
    getText: () => view.state.doc.toString(),
    setText: text => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } }),
    setFormat: writing => {
      if ((writing === 'latex') === isLatex) return
      isLatex = writing === 'latex'
      view.dispatch({ effects: [speaking.reconfigure(spoken()), styling.reconfigure(styledNow())] })
    },
    replaceText: text => {
      const changes = changesTo(view.state.doc.toString(), text)
      if (changes.length > 0) view.dispatch({ changes, annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)] })
    },
    insert: text => {
      view.dispatch(view.state.replaceSelection(text))
      view.focus()
    },
    jumpToLine: line => {
      const target = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines))
      view.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: 'center' }) })
      view.focus()
    },
    format: (kind, picture) => (isLatex ? formatLatex(view, kind) : format(view, kind, picture)),
    find: () => openSearch(view),
    setView: ({ lineNumbers: isNumbered, source, spellcheck, language, exportMarks, checkLineBreaks, joinLines }) => {
      isSource = source
      view.dispatch({
        effects: [numbering.reconfigure(isNumbered ? lineNumbers() : []), styling.reconfigure(styledNow()), spelling.reconfigure(attributes(spellcheck, language)), marking.reconfigure(exportMarks ? differsMarked : []), lining.reconfigure(linesChecked.of(checkLineBreaks)), setting.reconfigure(viewSetting(joinLines))],
      })
    },
    cursorAt: (x, y) => {
      const at = view.posAtCoords({ x, y })
      if (at !== null) view.dispatch({ selection: { anchor: at } })
    },
    dropAt: point => {
      const place = point === null ? null : (view.posAtCoords(point) ?? view.state.selection.main.head)
      if (place !== view.state.field(dropPlace)) view.dispatch({ effects: setDrop.of(place) })
    },
    mend: finding => {
      view.dispatch({ changes: mended(finding), userEvent: 'input.format' })
      view.focus()
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  }
}
