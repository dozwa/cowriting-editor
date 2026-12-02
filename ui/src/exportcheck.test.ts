import { expect, test } from 'vitest'
import { exportCheck, type Finding, mended } from './exportcheck'

/** What was found, as "rule at line". */
const found = (text: string) => exportCheck(text).map(finding => `${finding.rule} at ${finding.line}`)
/** The text with every fix that is offered put in, from the end so that the places stay right. */
function fixed(text: string): string {
  const changes = exportCheck(text).flatMap((finding: Finding) => mended(finding)).sort((a, b) => b.from - a.from)
  for (const { from, insert } of changes) text = text.slice(0, from) + insert + text.slice(from)
  return text
}

/** The document of the report that asked for the check. */
const REPORTED = `Das hier ist ein Test Dokument, es ist nur hier um ein wenig Schreiben zu
üben.
- Eine Liste
- besteht aus mehreren Punkten
  - und Unterpunkten
  - das ist toll
  - a
- a
@zwanzigOpenSourceLanguageModels2026 Zitieren Zwanzig, Zahn
sad
![description](images/1745680968607.jpeg)
asd
as
das
d
asd
as
dkjsdlkfjlkasld
1. 23123

2. fsdfsdfs
`

test('a list right under a line of text is found, and an empty line before it mends it', () => {
  expect(found('Some text.\n- one\n- two\n')).toEqual(['listNeedsEmptyLine at 2'])
  expect(fixed('Some text.\n- one\n- two\n')).toBe('Some text.\n\n- one\n- two\n')
  expect(found('Some text.\n1. one\n2. two\n')).toEqual(['listNeedsEmptyLine at 2'])
  // after an empty line or a heading it is a list for the export as well, sub-items included
  expect(found('Some text.\n\n- one\n  - inside\n- two\n')).toEqual([])
  expect(found('## Heading\n- one\n- two\n')).toEqual([])
})

test('a line of text right under a list is found: the export takes it into the last item', () => {
  expect(found('- one\n- two\nAnd on.\n')).toEqual(['textJoinsList at 3'])
  expect(fixed('- one\n- two\nAnd on.\n')).toBe('- one\n- two\n\nAnd on.\n')
  // indented, it is the item's own text carried on
  expect(found('- one\n- two that goes\n  on here\n\nAnd on.\n')).toEqual([])
})

test('a picture on its own line with text right above or below is found, and empty lines around it mend it', () => {
  expect(found('Above.\n![a plot](plot.png)\nBelow.\n')).toEqual(['pictureInText at 2'])
  expect(fixed('Above.\n![a plot](plot.png)\nBelow.\n')).toBe('Above.\n\n![a plot](plot.png)\n\nBelow.\n')
  expect(fixed('Above.\n\n![a plot](plot.png){width=60%}\nBelow.\n')).toBe('Above.\n\n![a plot](plot.png){width=60%}\n\nBelow.\n')
  expect(found('Above.\n\n![a plot](plot.png)\n\nBelow.\n')).toEqual([])
})

test('lines right under each other are found once for a paragraph, with how many run together, and no fix is offered', () => {
  const [finding] = exportCheck('A first paragraph that is long enough to say how wide the lines are.\n\nasd\nas\ndas\n\nNext.\n')
  expect(finding).toMatchObject({ rule: 'linesRunTogether', line: 3, count: 3 })
  expect(finding?.fix).toBeUndefined()
  // a break that is meant and written as one is none of them
  expect(found('A first paragraph that is long enough to say how wide the lines are.\n\nasd  \nas\\\ndas\n')).toEqual([])
})

test('a text written one sentence to a line is left alone: there the export running the lines together is what is wanted (#72)', () => {
  const sentences = 'A first paragraph that is long enough to say how wide the lines are.\n\nWe asked them.\nThey said no!\nWhy?\nNobody knows: \u201eso it is.\u201c\nThe end (for now).\n'
  expect(found(sentences)).toEqual([])
  // a line in the middle of a sentence is still found, even among sentences
  expect(exportCheck('A first paragraph that is long enough to say how wide the lines are.\n\nWe asked them.\nThey said\nno.\n')).toMatchObject([{ rule: 'linesRunTogether', line: 4, count: 2 }])
})

test('a text whose lines are wrapped by hand is left alone: a line ends where the next word had no room', () => {
  const wrapped = 'The quick brown fox jumps over the lazy dog and runs on through the\nmeadow until the evening comes, and nothing here is meant as a line\nbreak of its own.\n'
  expect(found(wrapped)).toEqual([])
})

test('a numbered list that begins later is found, with its number', () => {
  expect(exportCheck('Text.\n\n3. three\n4. four\n')).toMatchObject([{ rule: 'listBeginsLater', line: 3, count: 3 }])
  expect(found('Text.\n\n1. one\n2. two\n')).toEqual([])
})

test('code, comments, tables, quotes and the YAML block at the top are not read as text', () => {
  expect(found('---\ntitle: A\nauthor: B\n---\n\n```\na\n- b\nc\n```\n\n<!-- a\n- b\nc -->\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> a\n> b\n')).toEqual([])
})

test('the reported document: each difference is found at its place, and the fixes leave only the line breaks to the author', () => {
  expect(found(REPORTED)).toEqual(['listNeedsEmptyLine at 3', 'textJoinsList at 9', 'pictureInText at 11', 'linesRunTogether at 12', 'listNeedsEmptyLine at 19'])
  const after = fixed(REPORTED)
  expect(after).toContain('üben.\n\n- Eine Liste')
  expect(after).toContain('- a\n\n@zwanzig')
  expect(after).toContain('sad\n\n![description](images/1745680968607.jpeg)\n\nasd')
  expect(after).toContain('dkjsdlkfjlkasld\n\n1. 23123')
  // what the fixes set free is read anew: the line under the citation is text of its own now
  expect(found(after)).toEqual(['linesRunTogether at 11', 'linesRunTogether at 16'])
})
