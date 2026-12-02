// Where the export will read the markdown differently from what the editor's view shows. The view is
// lenient (it colours a list as a list wherever a line starts with a mark, and shows every line on
// a line of its own); pandoc, which makes the export, is not. These rules are the editor's own
// reading, line by line, of the few cases an author runs into; they do not replace pandoc's.

export type Rule =
  /** A list right under a line of text: pandoc takes a list only after an empty line. */
  | 'listNeedsEmptyLine'
  /** A line of text right under a list: pandoc takes it into the last item. */
  | 'textJoinsList'
  /** A picture on a line of its own, but with text right above or below: it is set inside the running text. */
  | 'pictureInText'
  /** Lines of text right under each other: a single line break is a space. */
  | 'linesRunTogether'
  /** A numbered list that begins with another number than 1: it is numbered from there. */
  | 'listBeginsLater'

export type Finding = {
  rule: Rule
  /** The line the finding is at, 1-based, and what of the text is marked. */
  line: number
  from: number
  to: number
  /** For 'linesRunTogether' the lines that run together; for 'listBeginsLater' the number it begins with. */
  count?: number
  /** Where empty lines are put in, when that mends it beyond doubt. */
  fix?: number[]
}

type Kind = 'empty' | 'text' | 'picture' | 'item' | 'other'

const ITEM = /^ {0,3}(?:[-*+]|(\d{1,9})[.)])(?: +|$)/
const PICTURE = /^\s*!\[[^\]]*\]\([^)]*\)(?:\{[^}]*\})?\s*$/
/** Lines that are a block by themselves or belong to one that the rules leave alone: headings, quotes, tables, rules, HTML. */
const OTHER = /^\s*(?:#{1,6}(?:\s|$)|>|\||<|(?:[-*_]\s*){3,}$|:{3,}|\[\^[^\]]+\]:|\[[^\]]+\]:\s)/
const FENCE = /^\s*(`{3,}|~{3,})/

/** A line that ends a sentence: who writes one sentence to a line wants the export to run them together (#72). */
const ENDS_SENTENCE = /[.!?…:;][\]"'”“’‘»«)*_]*\s*$/

/** The first word of a line, as what a writer who wraps by hand would have had room for or not. */
const firstWord = (line: string) => (/^\s*(\S*)/.exec(line)?.[1] ?? '').length

export function exportCheck(text: string): Finding[] {
  const lines = text.split('\n').map(line => line.replace(/\r$/, ''))
  const starts: number[] = []
  let offset = 0
  for (const raw of text.split('\n')) {
    starts.push(offset)
    offset += raw.length + 1
  }
  const line = (n: number) => lines[n] ?? ''
  const start = (n: number) => starts[n] ?? text.length
  const kinds: Kind[] = []
  const kind = (n: number): Kind => (n < 0 ? 'empty' : (kinds[n] ?? 'empty'))
  let fence: string | null = null
  let isComment = false
  let i = 0
  // a YAML block at the top is no text
  if (/^---\s*$/.test(line(0))) {
    const end = lines.findIndex((other, n) => n > 0 && /^(---|\.\.\.)\s*$/.test(other))
    if (end > 0) for (; i <= end; i++) kinds.push('other')
  }
  for (; i < lines.length; i++) {
    const here = line(i)
    if (fence !== null) {
      if (here.trim().startsWith(fence) && here.trim().replace(/[`~]/g, '') === '') fence = null
      kinds.push('other')
    } else if (isComment) {
      if (here.includes('-->')) isComment = false
      kinds.push('other')
    } else if (FENCE.test(here)) {
      fence = FENCE.exec(here)?.[1] ?? '```'
      kinds.push('other')
    } else if (/^\s*<!--/.test(here)) {
      isComment = !here.includes('-->')
      kinds.push('other')
    } else if (here.trim() === '') kinds.push('empty')
    else if (/^(?: {4}|\t)/.test(here)) kinds.push(kind(i - 1) === 'empty' ? 'other' : 'text')
    else if (ITEM.test(here)) kinds.push('item')
    else if (OTHER.test(here)) kinds.push('other')
    else kinds.push(PICTURE.test(here) ? 'picture' : 'text')
  }

  // the longest line of text: who wraps lines by hand breaks where the next word no longer fits beside it
  let longest = 0
  kinds.forEach((its, n) => {
    if (its === 'text') longest = Math.max(longest, line(n).trimEnd().length)
  })

  const found: Finding[] = []
  const at = (rule: Rule, n: number, more: Partial<Finding> = {}) => found.push({ rule, line: n + 1, from: start(n), to: start(n) + line(n).length, ...more })
  /** Inside a list, or what would be one with an empty line before it. */
  let isList = false
  /** The lines of the paragraph being read whose break the view shows and the export does not. */
  let breaks: number[] = []
  const endParagraph = () => {
    const [first, last] = [breaks[0], breaks[breaks.length - 1]]
    if (first !== undefined && last !== undefined) found.push({ rule: 'linesRunTogether', line: first + 1, from: start(first), to: start(last + 1) + line(last + 1).length, count: breaks.length + 1 })
    breaks = []
  }
  const isIndented = (n: number) => /^(?: {2,}|\t)/.test(line(n))
  for (let n = 0; n < lines.length; n++) {
    const its = kind(n)
    const before = kind(n - 1)
    if (its === 'item') {
      endParagraph()
      if (!isList && (before === 'text' || before === 'picture')) at('listNeedsEmptyLine', n, { fix: [start(n)] })
      else if (!isList) {
        const first = Number(ITEM.exec(line(n))?.[1] ?? '1')
        if (first !== 1) at('listBeginsLater', n, { count: first })
      }
      isList = true
    } else if (its === 'empty') endParagraph()
    else if (its === 'other') {
      endParagraph()
      isList = false
    } else if (isList && before !== 'empty' && !isIndented(n)) {
      // right under an item and not indented: the export takes the line into that item
      at('textJoinsList', n, { fix: [start(n)] })
      isList = false
    } else if (isList && isIndented(n)) {
      // the text of an item, carried on
    } else {
      isList = false
      if (its === 'picture') {
        const after = kind(n + 1)
        const isBelowText = before === 'text' || before === 'picture'
        const isAboveText = after === 'text' || after === 'picture'
        endParagraph()
        if (isBelowText || isAboveText) at('pictureInText', n, { fix: [...(isBelowText ? [start(n)] : []), ...(isAboveText ? [start(n + 1)] : [])] })
      } else if (kind(n + 1) === 'text' && !isIndented(n + 1) && !/( {2}|\\)$/.test(line(n)) && !ENDS_SENTENCE.test(line(n)) && line(n).trimEnd().length + 1 + firstWord(line(n + 1)) <= longest) breaks.push(n)
    }
  }
  endParagraph()
  return found.sort((a, b) => a.from - b.from)
}

/** The text with a finding mended: an empty line at each place its fix names. */
export function mended(finding: Finding): { from: number; insert: string }[] {
  return (finding.fix ?? []).map(from => ({ from, insert: '\n' }))
}
