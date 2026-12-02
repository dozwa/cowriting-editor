// The view sets the text, as far as it can be foreseen, the way the export will (#72): pictures as
// pictures with their caption, tables as tables, comments set apart (they do not reach the export),
// citations and footnotes marked as such, numbered lists numbered as pandoc numbers them, and, when
// the author wants it, the lines of a paragraph run together. Whatever block the cursor is in stays
// the markdown it is, so nothing is hidden from the author for long. Page breaks, the template's
// typefaces and where figures float are not foreseen: this is an approximation.
import { syntaxTree } from '@codemirror/language'
import { type EditorState, Facet, type Range, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import { m } from './i18n'

/** Fetches a picture the text names, by the way it is written, as an address the view can draw; null when it cannot be drawn. */
export type PictureLoader = (way: string) => Promise<string | null>

/** How the view sets the text: whether the lines of a paragraph run together, and where pictures come from. */
export const exportViewConfig = Facet.define<{ joinLines: boolean; loadPicture: PictureLoader | null }, { joinLines: boolean; loadPicture: PictureLoader | null }>({
  combine: values => values[0] ?? { joinLines: false, loadPicture: null },
})

/** A picture on a paragraph of its own: `![caption](way){width=60%}`. */
const FIGURE = /^!\[([^\]]*)\]\(([^)]*)\)(?:\{([^}]*)\})?\s*$/
/** A citation in brackets, `[@key]`, `[see @key, p. 3; @other]`, or one in the running text, `@key`. */
const CITATION = /\[[^\]\n]*?-?@[\w][\w:.#$%&+?<>~/-]*[^\]\n]*\]|(?<![\w@[])-?@[\w][\w:.#$%&+?<>~/-]*/g
/** A footnote's mark, `[^1]` (not its definition), or a footnote written inline, `^[…]`. */
const FOOTNOTE = /\[\^[^\]\s]+\](?!:)|\^\[[^\]\n]*\]/g
const FOOTNOTE_DEFINITION = /^\[\^[^\]\s]+\]:/
/** A size pandoc reads from the attributes: a number with a unit CSS knows as well. */
const SIZE = /^\d+(?:\.\d+)?(?:%|px|cm|mm|in|pt|em)?$/

class FigureWidget extends WidgetType {
  constructor(
    readonly way: string,
    readonly caption: string,
    readonly width: string,
    readonly loadPicture: PictureLoader | null,
  ) {
    super()
  }
  eq(other: FigureWidget) {
    return other.way === this.way && other.caption === this.caption && other.width === this.width && other.loadPicture === this.loadPicture
  }
  toDOM() {
    const figure = document.createElement('figure')
    figure.className = 'cm-figure'
    const named = document.createElement('span')
    named.className = 'cm-figure-missing'
    named.textContent = m.app.pictureNotShown(this.way)
    figure.append(named)
    void this.loadPicture?.(this.way).then(
      address => {
        if (address === null) return
        const picture = document.createElement('img')
        picture.src = address
        picture.alt = this.caption
        if (this.width !== '') picture.style.width = this.width
        named.replaceWith(picture)
      },
      () => {},
    )
    if (this.caption !== '') {
      const caption = document.createElement('figcaption')
      caption.textContent = this.caption
      figure.append(caption)
    }
    return figure
  }
  ignoreEvent() {
    return false
  }
}

/** A table's cells, split at the bars that are not escaped. */
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map(cell => cell.trim().replace(/\\\|/g, '|'))
/** A cell's text without the marks of bold, italic and code, as the table shows it. */
const plain = (cell: string) => cell.replace(/(\*\*|__|\*|_|`)(.+?)\1/g, '$2')

class TableWidget extends WidgetType {
  constructor(readonly source: string) {
    super()
  }
  eq(other: TableWidget) {
    return other.source === this.source
  }
  toDOM() {
    const [head = '', delimiter = '', ...rows] = this.source.split('\n')
    const align = cells(delimiter).map(part => (part.startsWith(':') && part.endsWith(':') ? 'center' : part.endsWith(':') ? 'right' : 'left'))
    const table = document.createElement('table')
    table.className = 'cm-table-view'
    const row = (texts: string[], tag: 'th' | 'td') => {
      const tr = document.createElement('tr')
      texts.forEach((text, i) => {
        const cell = document.createElement(tag)
        cell.textContent = plain(text)
        cell.style.textAlign = align[i] ?? 'left'
        tr.append(cell)
      })
      return tr
    }
    const thead = document.createElement('thead')
    thead.append(row(cells(head), 'th'))
    const tbody = document.createElement('tbody')
    for (const line of rows) if (line.trim() !== '') tbody.append(row(cells(line), 'td'))
    table.append(thead, tbody)
    const frame = document.createElement('div')
    frame.className = 'cm-table-frame'
    frame.append(table)
    return frame
  }
  ignoreEvent() {
    return false
  }
}

/** A comment: it does not reach the export, so the view only says that one is there. */
class CommentWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly isBlock: boolean,
  ) {
    super()
  }
  eq(other: CommentWidget) {
    return other.text === this.text && other.isBlock === this.isBlock
  }
  toDOM() {
    const mark = document.createElement(this.isBlock ? 'div' : 'span')
    mark.className = this.isBlock ? 'cm-comment-block' : 'cm-comment-chip'
    mark.textContent = m.app.commentShown
    mark.title = this.text.replace(/^<!--\s*|\s*-->$/g, '')
    return mark
  }
  ignoreEvent() {
    return false
  }
}

/** The number the export gives an item, where the text writes another. */
class NumberWidget extends WidgetType {
  constructor(readonly shown: string) {
    super()
  }
  eq(other: NumberWidget) {
    return other.shown === this.shown
  }
  toDOM() {
    const mark = document.createElement('span')
    mark.className = 'cm-list-number'
    mark.textContent = this.shown
    return mark
  }
}

/** The space a line break inside a paragraph becomes. */
class SpaceWidget extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const space = document.createElement('span')
    space.textContent = ' '
    return space
  }
}
const space = new SpaceWidget()

const citation = Decoration.mark({ class: 'md-cite' })
const footnote = Decoration.mark({ class: 'md-footref' })
const footnoteLine = Decoration.line({ class: 'md-footdef' })

function exportDecorations(state: EditorState): DecorationSet {
  const { joinLines, loadPicture } = state.facet(exportViewConfig)
  const { doc } = state
  /** Whether the cursor or the selection is in the lines from `from` to `to`: there the markdown stays. */
  const isActive = (from: number, to: number) => {
    const [first, last] = [doc.lineAt(from).from, doc.lineAt(to).to]
    return state.selection.ranges.some(range => range.to >= first && range.from <= last)
  }
  const out: Range<Decoration>[] = []
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === 'Table') {
        const [first, last] = [doc.lineAt(node.from), doc.lineAt(node.to)]
        if (!isActive(node.from, node.to)) out.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(first.from, last.to)), block: true }).range(first.from, last.to))
        return false
      }
      if (node.name === 'CommentBlock') {
        const [first, last] = [doc.lineAt(node.from), doc.lineAt(node.to)]
        if (!isActive(node.from, node.to)) out.push(Decoration.replace({ widget: new CommentWidget(doc.sliceString(node.from, node.to), true), block: true }).range(first.from, last.to))
        return false
      }
      if (node.name === 'Comment') {
        if (!isActive(node.from, node.to)) out.push(Decoration.replace({ widget: new CommentWidget(doc.sliceString(node.from, node.to), false) }).range(node.from, node.to))
        return false
      }
      if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'Frontmatter' || node.name === 'HTMLBlock') return false
      if (node.name === 'OrderedList') {
        const marks = node.node.getChildren('ListItem').map(item => item.getChild('ListMark'))
        const first = marks[0]
        const start = first === null || first === undefined ? 1 : Number(/\d+/.exec(doc.sliceString(first.from, first.to))?.[0] ?? '1')
        marks.forEach((mark, i) => {
          if (mark === null || i === 0) return
          const written = doc.sliceString(mark.from, mark.to)
          const shown = `${start + i}${written.slice(-1)}`
          if (written !== shown && !isActive(mark.from, mark.to)) out.push(Decoration.replace({ widget: new NumberWidget(shown) }).range(mark.from, mark.to))
        })
        return
      }
      if (node.name !== 'Paragraph') return
      const text = doc.sliceString(node.from, node.to)
      const isOwnParagraph = node.node.parent?.name === 'Document'
      const figure = isOwnParagraph && !text.includes('\n') ? FIGURE.exec(text) : null
      if (figure !== null) {
        if (isActive(node.from, node.to)) return false
        const width = /(?:^|\s)width=("?)([^\s"]+)\1/.exec(figure[3] ?? '')?.[2] ?? ''
        const line = doc.lineAt(node.from)
        out.push(Decoration.replace({ widget: new FigureWidget(figure[2] ?? '', figure[1] ?? '', SIZE.test(width) ? width : '', loadPicture), block: true }).range(line.from, line.to))
        return false
      }
      if (FOOTNOTE_DEFINITION.test(text)) out.push(footnoteLine.range(doc.lineAt(node.from).from))
      for (const found of text.matchAll(CITATION)) out.push(citation.range(node.from + found.index, node.from + found.index + found[0].length))
      for (const found of text.matchAll(FOOTNOTE)) out.push(footnote.range(node.from + found.index, node.from + found.index + found[0].length))
      // the lines of a paragraph run together, as the export sets them; a break written as one stays
      if (joinLines && text.includes('\n') && !isActive(node.from, node.to)) {
        for (let n = doc.lineAt(node.from).number; n < doc.lineAt(node.to).number; n++) {
          const [line, next] = [doc.line(n), doc.line(n + 1)]
          if (/( {2}|\\)$/.test(line.text)) continue
          out.push(Decoration.replace({ widget: space }).range(line.to, next.from + (/^\s*/.exec(next.text)?.[0].length ?? 0)))
        }
      }
    },
  })
  return Decoration.set(out, true)
}

/** The view as the export will set the text; only where the text is styled, not in the source view. */
export const exportView = StateField.define<DecorationSet>({
  create: exportDecorations,
  update: (shown, transaction) =>
    transaction.docChanged || transaction.selection !== undefined || syntaxTree(transaction.startState) !== syntaxTree(transaction.state) || transaction.startState.facet(exportViewConfig) !== transaction.state.facet(exportViewConfig)
      ? exportDecorations(transaction.state)
      : shown,
  provide: field => EditorView.decorations.from(field),
})
