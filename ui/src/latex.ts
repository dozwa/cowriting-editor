// LaTeX in the writing surface. The source is shown as it is, with its commands, comments and
// mathematics set back a little so that the prose stands out; nothing is hidden and nothing is
// rewritten. The author also works on this file elsewhere (Overleaf, a shared repository), so
// the buttons write only what LaTeX itself knows, with no package the document may not load.
import { HighlightStyle, StreamLanguage } from '@codemirror/language'
import { stex } from '@codemirror/legacy-modes/mode/stex'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

export const latexLanguage = StreamLanguage.define(stex)

export const latexStyles = HighlightStyle.define([
  { tag: [tags.tagName, tags.keyword, tags.special(tags.variableName), tags.standard(tags.variableName)], class: 'tex-command' },
  { tag: [tags.bracket, tags.atom, tags.number, tags.string, tags.meta], class: 'tex-mark' },
  { tag: tags.comment, class: 'md-comment' },
  { tag: tags.invalid, class: 'tex-mark' },
])

/** What the format buttons write in a LaTeX document: fewer than in markdown, see `LATEX_FORMATS`. */
export type LatexFormat = 'heading' | 'subheading' | 'bold' | 'italic' | 'bullets' | 'numbers' | 'citation' | 'footnote' | 'comment'
export const LATEX_FORMATS: LatexFormat[] = ['heading', 'subheading', 'bold', 'italic', 'bullets', 'numbers', 'citation', 'footnote', 'comment']

/** A command around what is selected, with the text it takes: `\emph{…}`. */
const AROUND: Partial<Record<LatexFormat, [command: string, placeholder: string]>> = {
  heading: ['\\section', 'Heading'],
  subheading: ['\\subsection', 'Heading'],
  bold: ['\\textbf', 'bold text'],
  italic: ['\\emph', 'emphasised text'],
  footnote: ['\\footnote', 'note'],
}
const LIST: Partial<Record<LatexFormat, string>> = { bullets: 'itemize', numbers: 'enumerate' }

/** A command around what is selected, or around a placeholder that is then selected; a second time takes it off. */
function around(view: EditorView, command: string, placeholder: string) {
  const { state } = view
  const open = `${command}{`
  view.dispatch(
    state.changeByRange(range => {
      const [before, after] = [state.sliceDoc(range.from - open.length, range.from), state.sliceDoc(range.to, range.to + 1)]
      if (before === open && after === '}') {
        // the example a first press wrote goes with its command: nothing is left behind
        if (state.sliceDoc(range.from, range.to) === placeholder) return { changes: { from: range.from - open.length, to: range.to + 1 }, range: EditorSelection.cursor(range.from - open.length) }
        return { changes: [{ from: range.from - open.length, to: range.from }, { from: range.to, to: range.to + 1 }], range: EditorSelection.range(range.from - open.length, range.to - open.length) }
      }
      const inner = range.empty ? placeholder : state.sliceDoc(range.from, range.to)
      return { changes: { from: range.from, to: range.to, insert: `${open}${inner}}` }, range: EditorSelection.range(range.from + open.length, range.from + open.length + inner.length) }
    }),
    { userEvent: 'input.format', scrollIntoView: true },
  )
}

/** The selected lines as the items of a list, or a list with one item to type. */
function list(view: EditorView, environment: string) {
  const { state } = view
  const { from, to, empty } = state.selection.main
  const [first, last] = [state.doc.lineAt(from), state.doc.lineAt(to)]
  const [begin, end] = [`\\begin{${environment}}\n`, `\n\\end{${environment}}`]
  if (empty && first.text.trim() !== '') {
    // in a line of text: the list goes after it, on lines of its own
    const text = `\n${begin}\\item ${end}`
    return view.dispatch({ changes: { from: first.to, insert: text }, selection: { anchor: first.to + 1 + begin.length + '\\item '.length }, userEvent: 'input.format', scrollIntoView: true })
  }
  const lines = []
  for (let n = first.number; n <= last.number; n++) lines.push(state.doc.line(n).text)
  const items = lines.filter(line => line.trim() !== '').map(line => `\\item ${line.trim()}`)
  const inner = items.length === 0 ? '\\item ' : items.join('\n')
  // the cursor ends after the last item, where the author goes on writing
  view.dispatch({ changes: { from: first.from, to: last.to, insert: `${begin}${inner}${end}` }, selection: { anchor: first.from + begin.length + inner.length }, userEvent: 'input.format', scrollIntoView: true })
}

/** A `%` before every selected line, which takes it out of what LaTeX sets; a second time takes the marks off. */
function comment(view: EditorView) {
  const { state } = view
  const { from, to } = state.selection.main
  const lines = []
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) lines.push(state.doc.line(n))
  const written = lines.filter(line => line.text.trim() !== '')
  if (written.length === 0) return view.dispatch({ changes: { from, insert: '% ' }, selection: { anchor: from + 2 }, userEvent: 'input.format', scrollIntoView: true })
  const isOn = written.every(line => /^\s*%/.test(line.text))
  const changes = written.map(line => {
    const indent = line.text.length - line.text.trimStart().length
    const mark = /^\s*(% ?)/.exec(line.text)?.[1]?.length ?? 0
    return isOn ? { from: line.from + indent, to: line.from + indent + mark, insert: '' } : { from: line.from + indent, to: line.from + indent, insert: '% ' }
  })
  view.dispatch({ changes, userEvent: 'input.format', scrollIntoView: true })
}

/** What a button writes into a LaTeX document; a button markdown has and LaTeX does not writes nothing. */
export function formatLatex(view: EditorView, kind: string) {
  const { from, to } = view.state.selection.main
  const wraps = AROUND[kind as LatexFormat]
  const environment = LIST[kind as LatexFormat]
  if (wraps !== undefined) around(view, wraps[0], wraps[1])
  else if (environment !== undefined) list(view, environment)
  else if (kind === 'citation') view.dispatch({ changes: { from, to, insert: '\\cite{}' }, selection: { anchor: from + '\\cite{'.length }, userEvent: 'input.format', scrollIntoView: true })
  else if (kind === 'comment') comment(view)
  view.focus()
}
