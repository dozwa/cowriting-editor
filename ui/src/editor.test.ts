import { EditorView } from '@codemirror/view'
import { waitFor } from '@testing-library/react'
import { afterAll, expect, test } from 'vitest'
import { createEditor, type Format } from './editor'

// this test window lays nothing out: where the editor measures text, it gets "no boxes"
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()

// An editor answers a change of focus a moment later, by a timer. Without this wait the last
// test's timer can run when the test window is gone already, and the run fails on a slow computer.
afterAll(() => new Promise(done => setTimeout(done, 50)))

/** The real editor on a text, with `[` and `]` in it marking what is selected (`[]` is the cursor). */
function editing(marked: string) {
  const parent = document.createElement('div')
  document.body.append(parent)
  const changes: number[] = []
  const editor = createEditor(parent, { onChange: () => void changes.push(1), onPaste: () => {} })
  const [from, to] = [marked.indexOf('['), marked.indexOf(']') - 1]
  editor.setText(marked.replace('[', '').replace(']', ''))
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>('.cm-editor')!)!
  view.dispatch({ selection: { anchor: from, head: to } })
  /** The text after a button, with the selection marked the same way. */
  const after = (kind: Format, picture?: string) => {
    editor.format(kind, picture)
    const { from, to } = view.state.selection.main
    const text = editor.getText()
    return `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`
  }
  return { editor, parent, after, changes, view }
}

test('bold and italic go around what is selected, and come off again', () => {
  const { after, changes } = editing('A [strong] claim.')
  expect(after('bold')).toBe('A **[strong]** claim.')
  expect(changes.length).toBeGreaterThan(1) // the document counts as changed
  expect(after('italic')).toBe('A ***[strong]*** claim.')
  expect(after('italic')).toBe('A **[strong]** claim.')
  // italic does not mistake the stars of bold for its own
  expect(after('italic')).toBe('A ***[strong]*** claim.')
  expect(editing('A [strong] claim.').after('italic')).toBe('A *[strong]* claim.')
  expect(editing('**[strong]**').after('bold')).toBe('[strong]')
})

test('with nothing selected a button writes an example to type over', () => {
  const twice = editing('Then: []')
  expect(twice.after('bold')).toBe('Then: **[bold text]**')
  // pressed again, the example is gone and not left in the text
  expect(twice.after('bold')).toBe('Then: []')
  expect(editing('See []').after('link')).toBe('See [link text]([https://])')
  expect(editing('See [the report]').after('link')).toBe('See [the report]([https://])')
  expect(editing('[]').after('image')).toBe('![description]([picture.png]){width=60%}')
  expect(editing('As shown[].').after('citation')).toBe('As shown[@[]].')
  expect(editing('A claim[].').after('footnote')).toBe('A claim^[[note]].')
})

test('a picture the author chose is written with its path, and the description is what is left to type', () => {
  expect(editing('See: []').after('image', 'figures/plot.png')).toBe('See: ![[description]](figures/plot.png){width=60%}')
  // the size is written out after it, for the author to see and change
  // what was selected is the description; the author goes on after the picture
  expect(editing('[The plot] shows it.').after('image', '<images/my plot.png>')).toBe('![The plot](<images/my plot.png>){width=60%}[] shows it.')
})

test('a heading, list or quotation marks every selected line, replaces the mark that was there, and comes off again', () => {
  expect(editing('Meth[]ods').after('heading')).toBe('## Methods[]')
  expect(editing('# Meth[]ods').after('subheading')).toBe('### Methods[]')
  expect(editing('## Meth[]ods').after('heading')).toBe('Methods[]')
  expect(editing('[one\ntwo\nthree]').after('numbers')).toBe('1. one\n2. two\n3. three[]')
  expect(editing('[1. one\n2. two]').after('bullets')).toBe('- one\n- two[]')
  expect(editing('- o[]ne').after('quote')).toBe('> one[]')
  expect(editing('[]').after('title')).toBe('# []')
})

test('a comment goes around what is selected or around the line, and comes off again', () => {
  const selected = editing('Keep this. [Not sure about this.] And this.')
  expect(selected.after('comment')).toBe('Keep this. <!-- [Not sure about this.] --> And this.')
  expect(selected.after('comment')).toBe('Keep this. [Not sure about this.] And this.')
  // nothing selected: the line the cursor is in, without the space it is indented by
  const line = editing('One.\n  An old wor[]ding.\nThree.')
  expect(line.after('comment')).toBe('One.\n  <!-- [An old wording.] -->\nThree.')
  expect(line.after('comment')).toBe('One.\n  [An old wording.]\nThree.')
  // the cursor anywhere in a comment takes its marks off, over several lines too
  expect(editing('A <!-- note\nto my[]self --> here.').after('comment')).toBe('A [note\nto myself] here.')
  expect(editing('[<!-- all of it -->]').after('comment')).toBe('[all of it]')
  expect(editing('<!--tight-->[]').after('comment')).toBe('[tight]')
  // an empty line gets an example to type over, which a second press takes away
  const empty = editing('One.\n[]')
  expect(empty.after('comment')).toBe('One.\n<!-- [comment] -->')
  expect(empty.after('comment')).toBe('One.\n[]')
})

test('comments do not lie inside each other: a selection that holds one becomes one comment', () => {
  expect(editing('[One. <!-- two --> Three.]').after('comment')).toBe('<!-- [One. two Three.] -->')
  expect(editing('[One. <!-- two] --> Three.').after('comment')).toBe('<!-- [One. two] --> Three.')
  // a comment that only touches the selection is left alone
  expect(editing('<!-- one -->[ two ]<!-- three -->').after('comment')).toBe('<!-- one --><!-- [ two ] --><!-- three -->')
  expect(editing('One. <!-- two --> Th[]ree.').after('comment')).toBe('<!-- [One. two Three.] -->')
})

test('a table is a block of its own, with a first cell to type over', () => {
  const table = '| [Column] | Column |\n|--------|--------|\n| cell   | cell   |\n| cell   | cell   |\n'
  expect(editing('[]').after('table')).toBe(table)
  expect(editing('Some te[]xt.').after('table')).toBe(`Some text.\n\n${table}`)
  expect(editing('Some text.\n[]').after('table')).toBe(`Some text.\n\n${table}`)
})

test('line numbers and the source view are switched on and off, and neither changes the text', () => {
  const { editor, parent, changes } = editing('# Title\n\nSome **bold** text.[]')
  const before = changes.length
  const shown = () => parent.querySelector('.cm-content')!.textContent
  // styled: the marks of lines the cursor is not in are hidden
  expect(shown()).toContain('Title')
  expect(shown()).not.toContain('# Title')
  expect(parent.querySelector('.cm-lineNumbers')).toBeNull()

  editor.setView({ lineNumbers: true, source: true, spellcheck: false, language: 'de', exportMarks: true, checkLineBreaks: true, joinLines: false })
  expect(parent.querySelector('.cm-content')!.getAttribute('spellcheck')).toBe('false')
  expect(shown()).toContain('# Title')
  expect(parent.querySelector('.cm-lineNumbers')).not.toBeNull()
  expect(parent.querySelector('.cm-editor')!.classList.contains('cm-source')).toBe(true)

  editor.setView({ lineNumbers: false, source: false, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: false })
  expect(parent.querySelector('.cm-content')!.getAttribute('spellcheck')).toBe('true')
  expect(shown()).not.toContain('# Title')
  expect(parent.querySelector('.cm-lineNumbers')).toBeNull()
  expect(editor.getText()).toBe('# Title\n\nSome **bold** text.')
  expect(changes.length).toBe(before)
})

test('a table is drawn as a table, and while the cursor is in it its lines are set in one width, and only those', () => {
  const { parent, view } = editing('Before.\n\n| Group | n |\n|---|--:|\n| **A** | 24 |\n\nAfter.[]')
  const table = parent.querySelector('table.cm-table-view')!
  expect([...table.querySelectorAll('th')].map(cell => cell.textContent)).toEqual(['Group', 'n'])
  expect([...table.querySelectorAll('td')].map(cell => [cell.textContent, (cell as HTMLElement).style.textAlign])).toEqual([['A', 'left'], ['24', 'right']])
  view.dispatch({ selection: { anchor: 12 } })
  expect(parent.querySelector('table.cm-table-view')).toBeNull()
  const lines = [...parent.querySelectorAll('.cm-line')].map(line => [line.textContent, line.classList.contains('md-table')])
  expect(lines).toEqual([['Before.', false], ['', false], ['| Group | n |', true], ['|---|--:|', true], ['| A | 24 |', true], ['', false], ['After.', false]])
})

test('the view sets the text as the export will: a picture with its caption, comments as a hint, citations and footnotes marked, lists numbered as the export numbers them (#72)', async () => {
  const parent = document.createElement('div')
  document.body.append(parent)
  const asked: string[] = []
  const editor = createEditor(parent, { onChange: () => {}, onPaste: () => {}, loadPicture: async way => (asked.push(way), way === 'images/cat.png' ? 'data:image/png;base64,iVBORw==' : null) })
  editor.setText('Start.\n\n![A cat](images/cat.png){width=60%}\n\n![](plan.pdf)\n\nAs [@smith2020, p. 3] says, @doe2019 agrees.[^1] Mail me@example.org.\n\n<!-- to do:\ncheck this -->\n\nInline <!-- later --> here.\n\n3. three\n1. four\n1. five\n\n[^1]: The note.\n')
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>('.cm-editor')!)!
  view.dispatch({ selection: { anchor: 0 } })
  const figures = [...parent.querySelectorAll('figure.cm-figure')]
  expect(figures.map(figure => figure.querySelector('figcaption')?.textContent ?? null)).toEqual(['A cat', null])
  await waitFor(() => expect(figures[0]!.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,iVBORw=='))
  expect(figures[0]!.querySelector('img')!.style.width).toBe('60%')
  // what cannot be drawn is named
  expect(figures[1]!.textContent).toContain('plan.pdf')
  expect(asked.sort()).toEqual(['images/cat.png', 'plan.pdf'])
  expect([...parent.querySelectorAll('.md-cite')].map(mark => mark.textContent)).toEqual(['[@smith2020, p. 3]', '@doe2019'])
  expect([...parent.querySelectorAll('.md-footref')].map(mark => mark.textContent)).toEqual(['[^1]'])
  expect(parent.querySelector('.cm-line.md-footdef')?.textContent).toBe('[^1]: The note.')
  expect([...parent.querySelectorAll('.cm-comment-block, .cm-comment-chip')].map(mark => [mark.className, (mark as HTMLElement).title])).toEqual([['cm-comment-block', 'to do:\ncheck this'], ['cm-comment-chip', 'later']])
  expect([...parent.querySelectorAll('.cm-list-number')].map(mark => mark.textContent)).toEqual(['4.', '5.'])
  // the cursor in a block brings its markdown back, and nothing of the text is changed by the view
  view.dispatch({ selection: { anchor: editor.getText().indexOf('cat.png') } })
  expect(parent.querySelectorAll('figure.cm-figure').length).toBe(1)
  expect(parent.textContent).toContain('![A cat](images/cat.png){width=60%}')
  expect(editor.getText()).toContain('![A cat](images/cat.png){width=60%}')
})

test('the lines of a paragraph run together in the view only when the author wants it, and a break written as one stays (#72)', () => {
  const parent = document.createElement('div')
  document.body.append(parent)
  const editor = createEditor(parent, { onChange: () => {}, onPaste: () => {} })
  editor.setText('Start.\n\nOne sentence.\nAnother one.  \nA third.\n')
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>('.cm-editor')!)!
  view.dispatch({ selection: { anchor: 0 } })
  const lines = () => [...parent.querySelectorAll('.cm-line')].map(line => line.textContent)
  expect(lines()).toEqual(['Start.', '', 'One sentence.', 'Another one.  ', 'A third.', ''])
  editor.setView({ lineNumbers: false, source: false, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: true })
  expect(lines()).toEqual(['Start.', '', 'One sentence. Another one.  ', 'A third.', ''])
  expect(editor.getText()).toBe('Start.\n\nOne sentence.\nAnother one.  \nA third.\n')
  // where the cursor is, the lines are as written
  view.dispatch({ selection: { anchor: 10 } })
  expect(lines()).toEqual(['Start.', '', 'One sentence.', 'Another one.  ', 'A third.', ''])
})

/** The find bar of an editor, opened, and what a test does in it. */
function finding(marked: string) {
  const pasted: string[] = []
  const parent = document.createElement('div')
  document.body.append(parent)
  const editor = createEditor(parent, { onChange: () => {}, onPaste: text => void pasted.push(text) })
  const [from, to] = [marked.indexOf('['), marked.indexOf(']') - 1]
  editor.setText(marked.replace('[', '').replace(']', ''))
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>('.cm-editor')!)!
  view.dispatch({ selection: { anchor: from, head: to } })
  editor.find()
  const bar = parent.querySelector<HTMLElement>('.search')!
  const field = (name: string) => bar.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
  const type = (name: string, text: string) => {
    field(name).value = text
    field(name).dispatchEvent(new Event('input', { bubbles: true }))
  }
  const press = (label: RegExp) => [...bar.querySelectorAll('button')].find(button => label.test(button.getAttribute('aria-label') ?? ''))!.click()
  const key = (name: string, key: string, shiftKey = false) => field(name).dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }))
  const selected = () => {
    const { from, to } = view.state.selection.main
    const text = editor.getText()
    return `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`
  }
  const count = () => bar.querySelector('.count')!.textContent
  return { editor, view, parent, bar, field, type, press, key, selected, count, pasted }
}

test('finding goes from match to match, says how many there are, and takes a selected word as what is looked for', () => {
  const { field, type, press, key, selected, count, parent, view } = finding('The [sample] was small. A Sample of 48. Resampled twice.')
  expect(field('search').value).toBe('sample')
  expect(document.activeElement).toBe(field('search'))
  expect(count()).toBe('1 of 3')
  key('search', 'Enter')
  expect(selected()).toBe('The sample was small. A [Sample] of 48. Resampled twice.')
  expect(count()).toBe('2 of 3')
  key('search', 'Enter', true)
  expect(selected()).toBe('The [sample] was small. A Sample of 48. Resampled twice.')

  // the options narrow it: the case, whole words, a pattern
  press(/upper and lower case/)
  expect(count()).toBe('1 of 2')
  press(/Whole words/)
  expect(count()).toBe('1 of 1')
  press(/upper and lower case/)
  press(/Whole words/)
  press(/Regular expression/)
  type('search', '\\d+')
  expect(selected()).toBe('The sample was small. A Sample of [48]. Resampled twice.')
  type('search', '(')
  expect([count(), field('search').getAttribute('aria-invalid')]).toEqual(['Not a valid expression', 'true'])
  press(/Regular expression/)
  type('search', 'nowhere')
  expect(count()).toBe('No matches')

  // Escape closes the bar and gives the text the cursor back
  key('search', 'Escape')
  expect(parent.querySelector('.search')).toBeNull()
  expect(view.hasFocus).toBe(true)
})

test('replacing one match or all of them is the author\'s own edit: one step to undo, and never taken for a paste', async () => {
  const { undo } = await import('@codemirror/commands')
  const { editor, view, field, type, press, key, selected, count, pasted } = finding('[]Subjects were recruited. The subjects agreed. Each subject signed.')
  type('search', 'subject')
  type('replace', 'participant')
  expect(selected()).toBe('[Subject]s were recruited. The subjects agreed. Each subject signed.')
  key('replace', 'Enter')
  expect(editor.getText()).toBe('participants were recruited. The subjects agreed. Each subject signed.')
  expect(count()).toBe('1 of 2')
  press(/^Replace all$/)
  expect(editor.getText()).toBe('participants were recruited. The participants agreed. Each participant signed.')
  expect(count()).toBe('No matches')
  // the button is switched off now; the cursor is in its field, so Escape still closes the bar
  expect(document.activeElement).toBe(field('replace'))
  undo(view)
  expect(editor.getText()).toBe('participants were recruited. The subjects agreed. Each subject signed.')
  expect(pasted).toEqual([])
})

test('a picture that is pasted or dropped is handed on and not typed in, and text that brings a picture of itself stays text', () => {
  const pictures: File[] = []
  const pasted: string[] = []
  const parent = document.createElement('div')
  document.body.append(parent)
  const editor = createEditor(parent, { onChange: () => {}, onPaste: text => void pasted.push(text), onPicture: file => void pictures.push(file) })
  editor.setText('One line.\nAnother line.')
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>('.cm-editor')!)!
  const picture = new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' })
  /** An event as a browser sends it: what it carries is read from `clipboardData` or `dataTransfer`. */
  const carrying = (kind: 'paste' | 'drop', files: File[], text: string) => {
    const event = new Event(kind, { bubbles: true, cancelable: true })
    const carried = { files, getData: (type: string) => (type === 'text/plain' ? text : ''), types: text === '' ? ['Files'] : ['text/plain', 'Files'] }
    Object.defineProperty(event, kind === 'paste' ? 'clipboardData' : 'dataTransfer', { value: carried })
    Object.defineProperties(event, { clientX: { value: 0 }, clientY: { value: 0 } })
    view.contentDOM.dispatchEvent(event)
    return event
  }
  expect(carrying('paste', [picture], '').defaultPrevented).toBe(true)
  expect(carrying('drop', [picture], '').defaultPrevented).toBe(true)
  expect(pictures).toEqual([picture, picture])
  expect([editor.getText(), pasted]).toEqual(['One line.\nAnother line.', []])
  // a table copied from a spreadsheet comes as text and as a picture of it: the text is meant
  carrying('paste', [picture], 'a\tb')
  // a file that is no picture is not the editor's to place
  carrying('drop', [new File(['x'], 'notes.txt', { type: 'text/plain' })], '')
  expect(pictures.length).toBe(2)
})

test('files held over the window show a mark where they would go, at the cursor when they are outside the text, and it goes when they leave', () => {
  const { editor, parent } = editing('One line.\nAnother[] line.')
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>('.cm-editor')!)!
  expect(parent.querySelector('.cm-drop-mark')).toBeNull()
  // a point outside the text (this test window lays nothing out, so the answer is given here): the mark stands at the cursor
  view.posAtCoords = (() => null) as unknown as typeof view.posAtCoords
  editor.dropAt({ x: 5, y: 5 })
  const mark = parent.querySelector('.cm-drop-mark')!
  expect(view.posAtDOM(mark)).toBe(17)
  // a point inside the text is where the mark goes
  view.posAtCoords = (() => 3) as typeof view.posAtCoords
  editor.dropAt({ x: 40, y: 12 })
  expect(view.posAtDOM(parent.querySelector('.cm-drop-mark')!)).toBe(3)
  // the mark is no text: nothing is written and nothing selected
  expect(editor.getText()).toBe('One line.\nAnother line.')
  expect(view.state.selection.main.head).toBe(17)
  editor.dropAt(null)
  expect(parent.querySelector('.cm-drop-mark')).toBeNull()
})

test('what the export will read differently is marked in the text and told whenever the text changes, and mending it is the author\'s own edit', () => {
  const told: string[][] = []
  const pasted: string[] = []
  const parent = document.createElement('div')
  document.body.append(parent)
  const editor = createEditor(parent, { onChange: () => {}, onPaste: text => void pasted.push(text), onChecked: found => void told.push(found.map(finding => finding.rule)) })
  expect(told).toEqual([[]])
  editor.setText('Some text.\n- one\n- two\n')
  expect(told[told.length - 1]).toEqual(['listNeedsEmptyLine'])
  expect(parent.querySelector('.cm-export-differs')!.textContent).toBe('- one')
  // the author switched the underlines off: the place is still found and told, only not marked (#72)
  editor.setView({ lineNumbers: false, source: false, spellcheck: true, language: 'en', exportMarks: false, checkLineBreaks: true, joinLines: false })
  expect(parent.querySelector('.cm-export-differs')).toBeNull()
  editor.setText('Some text.\n- one\n- two\n')
  expect(told[told.length - 1]).toEqual(['listNeedsEmptyLine'])
  expect(parent.querySelector('.cm-export-differs')).toBeNull()
  editor.setView({ lineNumbers: false, source: false, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: false })
  expect(parent.querySelector('.cm-export-differs')!.textContent).toBe('- one')
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>('.cm-editor')!)!
  editor.mend({ rule: 'listNeedsEmptyLine', line: 2, from: 11, to: 16, fix: [11] })
  expect(editor.getText()).toBe('Some text.\n\n- one\n- two\n')
  expect(told[told.length - 1]).toEqual([])
  expect(parent.querySelector('.cm-export-differs')).toBeNull()
  expect(pasted).toEqual([])
  expect(view.state.doc.lines).toBe(5)
})

test('lines that run together are no export hint for an author who switched that off: neither marked nor told, and the other hints stay (#72)', () => {
  const told: string[][] = []
  const parent = document.createElement('div')
  document.body.append(parent)
  const editor = createEditor(parent, { onChange: () => {}, onPaste: () => {}, onChecked: found => void told.push(found.map(finding => finding.rule)) })
  editor.setText('A first paragraph that is long enough to say how wide the lines are.\n\nHere the line\nbreaks.\nSome text.\n- one\n')
  expect(told.at(-1)).toEqual(['linesRunTogether', 'listNeedsEmptyLine'])
  editor.setView({ lineNumbers: false, source: false, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: false, joinLines: false })
  expect(told.at(-1)).toEqual(['listNeedsEmptyLine'])
  expect([...parent.querySelectorAll('.cm-export-differs')].map(mark => mark.textContent)).toEqual(['- one'])
  editor.setView({ lineNumbers: false, source: false, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: false })
  expect(told.at(-1)).toEqual(['linesRunTogether', 'listNeedsEmptyLine'])
})

test('the file\'s text, taken after it was changed outside, replaces only what differs: the cursor stays in its line, it is no change of the author\'s, and their own edits can still be undone', async () => {
  const { undo } = await import('@codemirror/commands')
  const { editor, view, changes } = editing('one\ntwo\nthr[]ee\n')
  // the author's own edit, which can be undone
  editor.insert('E')
  expect(editor.getText()).toBe('one\ntwo\nthrEee\n')
  const before = changes.length

  // a colleague added a line above and one below
  editor.replaceText('zero\none\ntwo\nthrEee\nfour\n')
  expect(editor.getText()).toBe('zero\none\ntwo\nthrEee\nfour\n')
  expect(changes.length).toBe(before)
  // the cursor is where it was in the text, five characters further down in the file
  const head = view.state.selection.main.head
  expect(view.state.doc.lineAt(head).text).toBe('thrEee')
  expect(view.state.doc.sliceString(head - 4, head)).toBe('thrE')

  // undoing takes back the author's edit, not the colleague's lines
  undo(view)
  expect(editor.getText()).toBe('zero\none\ntwo\nthree\nfour\n')

  // the same text again changes nothing; a shorter one works too
  editor.replaceText('zero\none\ntwo\nthree\nfour\n')
  editor.replaceText('zero\nfour\n')
  expect(editor.getText()).toBe('zero\nfour\n')
  expect(changes.length).toBe(before + 1) // only the undo was the author's
})

test('the changes from one text to another leave the lines both have alone, at the ends of the text too', async () => {
  const { changesTo } = await import('./editor')
  /** Applies changes as the editor does: each at its place in the text as it was. */
  const applied = (now: string, text: string) => {
    let [out, at] = ['', 0]
    for (const change of changesTo(now, text)) {
      expect(change.from).toBeGreaterThanOrEqual(at)
      expect(change.to).toBeLessThanOrEqual(now.length)
      out += now.slice(at, change.from) + change.insert
      at = change.to
    }
    return out + now.slice(at)
  }
  const texts = ['', 'a', 'a\n', 'a\nb', 'a\nb\n', 'b', 'b\n', '\n', '\n\n', 'a\n\nb', 'x\na\nb\ny', 'a\nc\nb\n', 'c\na', 'a\nb\nc\nd\ne', 'e\nd\nc\nb\na\n', 'a\nb\nc\nd\ne\n\n']
  for (const now of texts) for (const text of texts) expect(applied(now, text), `${JSON.stringify(now)} to ${JSON.stringify(text)}`).toBe(text)
  // lines above and below a line that stays are two changes, and the line between them is in neither
  expect(changesTo('one\ntwo\nthree\n', 'zero\none\ntwo\nthree\nfour\n')).toEqual([{ from: 0, to: 0, insert: 'zero\n' }, { from: 14, to: 14, insert: 'four\n' }])
  expect(changesTo('same', 'same')).toEqual([])
})

/** The same on a LaTeX document. */
function editingLatex(marked: string) {
  const made = editing(marked)
  made.editor.setFormat('latex')
  return made
}

test('in a LaTeX document the buttons write LaTeX, and a second press takes it off again', () => {
  const { after, parent } = editingLatex('A [strong] claim.')
  expect(after('bold')).toBe('A \\textbf{[strong]} claim.')
  expect(after('bold')).toBe('A [strong] claim.')
  expect(after('italic')).toBe('A \\emph{[strong]} claim.')
  expect(after('footnote')).toBe('A \\emph{\\footnote{[strong]}} claim.')
  // the source is shown as it is: nothing styled away, no markdown view
  expect(parent.querySelector('.cm-latex')).not.toBeNull()
  expect(parent.querySelector('.tex-command')!.textContent).toBe('\\emph')

  expect(editingLatex('Text.\n[]\n').after('heading')).toBe('Text.\n\\section{[Heading]}\n')
  // the example goes with its command
  const section = editingLatex('[]')
  section.after('subheading')
  expect(section.after('subheading')).toBe('[]')
  expect(editingLatex('See[].').after('citation')).toBe('See\\cite{[]}.')
  // what markdown has and LaTeX does not writes nothing
  expect(editingLatex('A [word].').after('table')).toBe('A [word].')
  expect(editingLatex('A [word].').after('title')).toBe('A [word].')
})

test('in a LaTeX document lists are environments and a comment is a % before each line', () => {
  expect(editingLatex('[one\ntwo]\n').after('bullets')).toBe('\\begin{itemize}\n\\item one\n\\item two[]\n\\end{itemize}\n')
  expect(editingLatex('Some text.[]\n').after('numbers')).toBe('Some text.\n\\begin{enumerate}\n\\item []\n\\end{enumerate}\n')
  const lines = editingLatex('keep\n[  one\n\ntwo]\n')
  lines.after('comment')
  expect(lines.editor.getText()).toBe('keep\n  % one\n\n% two\n')
  lines.after('comment')
  expect(lines.editor.getText()).toBe('keep\n  one\n\ntwo\n')
})

test('a LaTeX document has no places the export reads differently, and a markdown one has them again', () => {
  const told: string[][] = []
  const parent = document.createElement('div')
  document.body.append(parent)
  const editor = createEditor(parent, { onChange: () => {}, onPaste: () => {}, onChecked: found => void told.push(found.map(finding => finding.rule)) })
  editor.setText('Some text.\n- one\n- two\n')
  expect(told[told.length - 1]).toEqual(['listNeedsEmptyLine'])
  editor.setFormat('latex')
  expect(told[told.length - 1]).toEqual([])
  expect(parent.querySelector('.cm-export-differs')).toBeNull()
  // the author's choice of the source view does not style LaTeX as markdown's source
  editor.setView({ lineNumbers: false, source: true, spellcheck: true, language: 'en', exportMarks: true, checkLineBreaks: true, joinLines: false })
  expect(parent.querySelector('.cm-source')).toBeNull()
  expect(parent.querySelector('.cm-latex')).not.toBeNull()
  editor.setFormat('markdown')
  expect(told[told.length - 1]).toEqual(['listNeedsEmptyLine'])
  expect(parent.querySelector('.cm-source')).not.toBeNull()
})
