import { useRef, useState } from 'react'
import { type CheckedRef, GUIDES, type SourceHits, type SourcesView, type Writing } from './api'
import { m } from './i18n'
import { when } from './text'
import { More } from './more'
import { Working } from './parts'

type Props = {
  view: SourcesView
  /** What the document is written in: a LaTeX document cites with `\\cite` and sets its references itself. */
  writing?: Writing
  onAdd(): Promise<void>
  onRemove(path: string): Promise<void>
  /** Asks the author for a .csl file and makes it this document's reference style. */
  onStyle(): Promise<void>
  onNoStyle(): Promise<void>
  /** Shows where styles can be downloaded, in the browser. */
  onStyles(): void
  onSearch(query: string): Promise<SourceHits | null>
  /** Checks the references the document cites, or all; says how far it is after each step and asks whether to go on. */
  onCheck(citedOnly: boolean, progress: (done: number, total: number) => void, isStopped: () => boolean): Promise<void>
  /** Puts a citation of this key into the document, where the cursor is. */
  onCite(key: string): void
}

/** Worst first: what the author has to look at is on top. */
const ORDER: CheckedRef['status'][] = ['mismatch', 'not_found', 'error', 'no_doi', 'ok']

/** The author's references: their files, a search, and a check against Crossref. */
export function SourcesPanel({ view, writing = 'markdown', onAdd, onRemove, onStyle, onNoStyle, onStyles, onSearch, onCheck, onCite }: Props) {
  const style = view.style
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<SourceHits | null>(null)
  /** How far a running check is; null while none runs. */
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null)
  /** Where the last check was stopped before its end. */
  const [stoppedAt, setStoppedAt] = useState<{ done: number; total: number } | null>(null)
  const isStopped = useRef(false)
  const [isSearching, setSearching] = useState(false)
  /** The citekey just copied, for a moment. */
  const [copied, setCopied] = useState<string | null>(null)
  const copyKey = async (key: string) => {
    try {
      await navigator.clipboard.writeText(`@${key}`)
      setCopied(key)
      window.setTimeout(() => setCopied(now => (now === key ? null : now)), 1600)
    } catch {
      // a web view that keeps the clipboard to itself: the key can still be selected by hand, and only the key
    }
  }
  /** The references the document cites that a bibliography file holds: the ones a check is usually about. */
  const citedHere = view.files.length === 0 ? 0 : view.cited - view.missing.length
  const check = async (citedOnly: boolean) => {
    isStopped.current = false
    setStoppedAt(null)
    let far = { done: 0, total: citedOnly ? citedHere : view.entries }
    setChecking(far)
    await onCheck(citedOnly, (done, total) => setChecking((far = { done, total })), () => isStopped.current)
    setChecking(null)
    if (far.done < far.total && isStopped.current) setStoppedAt(far)
  }
  const rows = view.checked === null ? [] : [...view.checked.rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
  const t = m.sources
  const count = (status: CheckedRef['status']) => rows.filter(row => row.status === status).length

  return (
    <div className="sources">
      <section>
        <h3>{t.bibliographyHeading}</h3>
        {view.files.length === 0 ? (
          <More guide="Sources-and-citations" more={t.noBibliographyMore(<code>bibliography: refs.bib</code>)}>{t.noBibliography}</More>
        ) : (
          <ul className="bibfiles">
            {view.files.map(file => (
              <li key={file.path} title={file.path}>
                <strong>{file.name}</strong>
                {file.error !== undefined ? <span className="warn">{file.error}</span> : <span className="muted">{t.fileSummary(file.format, file.entries)}</span>}
                {file.isFromDocument ? <span className="muted">{t.namedInDocument}</span> : <button className="link" onClick={() => void onRemove(file.path)}>{t.takeOffList}</button>}
              </li>
            ))}
          </ul>
        )}
        {view.files.length === 0 && view.cited > 0 && <p className="hint" role="note">{t.citesWithoutFile(view.cited)}</p>}
        <button onClick={() => void onAdd()}>{t.addFile}</button>
        {view.files.length > 0 && (
          <p className="muted">
            {t.cites(view.cited)}
            {view.missing.length > 0 && <> {t.notInBibliography(view.missing.map(key => <code key={key}>{writing === 'latex' ? '' : '@'}{key} </code>))}</>}
          </p>
        )}
      </section>
      <section>
        <h3>{t.styleHeading}</h3>
        {writing === 'latex' ? (
          <p className="muted">{t.latexStyle}</p>
        ) : style === null ? (
          <More guide="Sources-and-citations" more={t.noStyleMore(<code>csl: apa.csl</code>)}>{t.noStyle}</More>
        ) : (
          <ul className="bibfiles">
            <li title={style.path}>
              <strong>{style.title !== '' ? style.title : style.name}</strong>
              {style.error !== undefined ? <span className="warn">{style.name} {style.error}</span> : style.title !== '' && <span className="muted">{style.name}</span>}
              {style.isFromDocument ? <span className="muted">{t.namedInDocument}</span> : <button className="link" onClick={() => void onNoStyle()}>{t.takeOffStyle}</button>}
            </li>
          </ul>
        )}
        {writing !== 'latex' && style?.isFromDocument !== true && <button onClick={() => void onStyle()}>{style === null ? t.chooseStyle : t.chooseOtherStyle}</button>}
        {writing !== 'latex' && <More guide="Sources-and-citations" more={t.styleNoteMore}>{t.styleNote(<button className="link" onClick={onStyles}>{GUIDES.styles.name}</button>)}</More>}
      </section>
      <section>
        <h3>{t.findHeading}</h3>
        <form
          onSubmit={async e => {
            e.preventDefault()
            setSearching(true)
            setFound(await onSearch(query))
            setSearching(false)
          }}
        >
          <input aria-label={t.searchLabel} value={query} onChange={e => setQuery(e.target.value)} placeholder={t.searchPlaceholder} />
          <button type="submit">{t.searchButton}</button>
        </form>
        {isSearching && <Working>{t.searching}</Working>}
        {found !== null && (
          <>
            <p className="muted">{t.found(found.from, found.hits.length)}</p>
            <ul className="refs">
              {found.hits.map((hit, i) => (
                <li key={i} className="hit">
                  {/* what one reads, and apart from it what one takes: the key by a click, the citation by the button */}
                  <span className="hit-who">{hit.authors}{hit.year !== '' && ` (${hit.year})`}</span>
                  <span>{hit.title}</span>
                  {hit.doi !== '' && <span className="muted">doi:{hit.doi}</span>}
                  {hit.citekey !== null ? (
                    <span className="hit-take">
                      <button className="key" title={t.copyKey} onClick={() => void copyKey(hit.citekey!)}><code>@{hit.citekey}</code></button>
                      {copied === hit.citekey && <span className="muted" role="status">{t.keyCopied}</span>}
                      <button title={t.citeTitle} onClick={() => onCite(hit.citekey!)}>{t.cite}</button>
                    </span>
                  ) : (
                    <span className="muted">{t.noCitekey}</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section>
        <h3>{t.checkHeading}</h3>
        <More stays guide="Sources-and-citations" more={t.checkNoteMore}>{t.checkNote}</More>
        {checking !== null ? (
          <Working done={checking.done} total={checking.total} onStop={() => (isStopped.current = true)}>{t.checking}</Working>
        ) : (
          <div className="row">
            {citedHere > 0 && <button onClick={() => void check(true)}>{t.checkCited(citedHere)}</button>}
            {(citedHere === 0 || view.entries > citedHere) && (
              <button className={citedHere > 0 ? 'link' : undefined} disabled={view.entries === 0} onClick={() => void check(false)}>
                {view.entries === 0 ? t.checkNothing : citedHere > 0 ? t.checkAll(view.entries) : t.checkButton(view.entries)}
              </button>
            )}
          </div>
        )}
        {stoppedAt !== null && <p className="muted" role="status">{t.checkStopped(stoppedAt.done, stoppedAt.total)}</p>}
        {view.entries === 0 && <p className="muted">{t.checkNeedsFile}</p>}
        {view.checked !== null && (
          <>
            <p role="status">{t.checked(when(view.checked.ts), count('ok'), count('mismatch') + count('not_found'), count('no_doi'), count('error'))}</p>
            <ul className="refs">
              {rows.map((row, i) => (
                <li key={i} className={row.status}>
                  <span>
                    {row.derived ? <span className="muted">{row.file}</span> : <code>@{row.key}</code>} <span className={`verdict ${row.status}`}>{t.verdict[row.status]}</span>
                  </span>
                  <span>{row.title}{row.year !== '' && ` (${row.year})`}</span>
                  {row.found !== undefined && <span className="muted">{t.crossrefHas(row.found.title, row.found.year)}</span>}
                  {row.suggestion !== undefined && <span className="muted">{t.suggestion(row.suggestion)}</span>}
                  {row.detail !== undefined && <span className="muted">{row.detail}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
