import { useEffect, useRef, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import type { Api, UpdateFound, UpdateProgress, SettingsView, ExportOptions, Exported, DocumentExport, ExportTools, FileFormat, KeptLayout, PageNumbers, PdfChoice, PdfLayout, WholeExport } from './api'
import { language, m } from './i18n'
import type { Preferences } from './preferences'
import { More } from './more'
import { Confirmed, Dialog, Done, Working } from './parts'

export { Dialog }

/** The last part of a path: the file's own name. */
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** "Show in Finder", in the word of the system the editor runs on. */
export const showInFolder = () => (/Mac/i.test(navigator.platform) ? m.dialogs.showInFinder : /Win/i.test(navigator.platform) ? m.dialogs.showInExplorer : m.dialogs.showInFolder)

/** A chosen picture lies outside the document's folder: copy it beside the document, or name it where it is. */
export function PictureDialog({ name, linkedAs, folder, onCopy, onLink, onClose }: { name: string; linkedAs: string; /** The project's folder for copies. */ folder: string; onCopy(into: string): void; onLink(): void; onClose(): void }) {
  const t = m.dialogs
  const [into, setInto] = useState(folder)
  return (
    <Dialog title={t.pictureTitle} onClose={onClose}>
      <p>{t.pictureOutside(name)}</p>
      <p className="muted stays">{t.pictureChoice(linkedAs)}</p>
      <label>
        {t.pictureFolder}
        <input value={into} onChange={e => setInto(e.target.value)} spellCheck={false} />
      </label>
      <div className="actions">
        <button onClick={onClose}>{t.pictureCancel}</button>
        <button onClick={onLink}>{t.pictureLink}</button>
        <button className="primary" disabled={into.trim() === ''} onClick={() => onCopy(into.trim())}>{t.pictureCopy}</button>
      </div>
    </Dialog>
  )
}

/** Before a document moves to another folder: what becomes of the pictures it names from its own. */
export function MovePicturesDialog({ inside, outside, onCopy, onLeave, onClose }: { inside: string[]; outside: string[]; onCopy(): void; onLeave(): void; onClose(): void }) {
  const t = m.dialogs
  const all = [...inside, ...outside]
  return (
    <Dialog title={t.movePicturesTitle} onClose={onClose}>
      <p>{t.movePicturesFound(all.length)}</p>
      <ul className="ways">
        {all.slice(0, 6).map(way => <li key={way}><code>{way}</code></li>)}
        {all.length > 6 && <li>{t.movePicturesMore(all.length - 6)}</li>}
      </ul>
      <p className="muted stays">{inside.length > 0 ? t.movePicturesChoice(outside.length > 0) : t.movePicturesOutsideOnly}</p>
      <div className="actions">
        <button onClick={onClose}>{t.pictureCancel}</button>
        <button className={inside.length > 0 ? undefined : 'primary'} onClick={onLeave}>{t.movePicturesLeave}</button>
        {inside.length > 0 && <button className="primary" onClick={onCopy}>{t.movePicturesCopy}</button>}
      </div>
    </Dialog>
  )
}


export function DisclosureDialog({ api, language, open, hasOutside, project, nothing = '', onClose }: { api: Api; language: 'en' | 'de'; open: number; hasOutside: boolean; /** Why there is nothing to write yet; empty when there is. */ nothing?: string; /** The project this document is a file of. */ project?: { name: string; files: number } | null; onClose(): void }) {
  const [options, setOptions] = useState<ExportOptions>({ language, format: 'md', withPrompts: false, withAnswers: false, withOutside: false })
  const [exported, setExported] = useState<Exported | null>(null)
  const [error, setError] = useState('')
  /** The message that the disclosure was written is up; closed, its text stays in the dialog behind it. */
  const [isTold, setTold] = useState(false)
  const [isCopied, setCopied] = useState(false)
  const set = (change: Partial<ExportOptions>) => (setOptions({ ...options, ...change }), setExported(null), setCopied(false))
  const preview = useRef<HTMLPreElement>(null)
  const copy = async () => {
    if (exported === null) return
    try {
      await navigator.clipboard.writeText(exported.register)
      setCopied(true)
    } catch {
      // a web view that keeps the clipboard to itself: the text is selected, and the author copies it
      if (preview.current !== null) window.getSelection()?.selectAllChildren(preview.current)
    }
  }

  // Word and PDF are made with pandoc, a PDF with a program that sets it: the dialog says when they are missing
  const [tools, setTools] = useState<ExportTools | undefined>(undefined)
  useEffect(() => {
    api.exportSetup().then(([found]) => setTools(found), () => {})
  }, [api])
  const cannot = tools === undefined || (options.format !== 'docx' && options.format !== 'pdf') ? '' : !tools.hasPandoc ? m.dialogs.disclosureNoPandoc : options.format === 'pdf' && tools.pdfEngines.length === 0 ? m.dialogs.disclosureNoPdfEngine : ''

  const write = async () => {
    try {
      // beside the document: what is there already is replaced only when the author says so
      const existing = await api.disclosureExisting(options)
      if (existing.length > 0 && !(await api.confirmReplace(existing.map(fileName)))) return
      setExported(await api.exportDisclosure(options))
      setTold(true)
      setError('')
    } catch (e) {
      setError(String(e))
    }
  }

  const t = m.dialogs
  return (
    <Dialog title={t.disclosureTitle} onClose={onClose}>
      <p>{t.disclosureIntro}</p>
      {nothing !== '' && <p className="hint">{nothing}</p>}
      {open > 0 && <p className="hint">{t.notClassified(open)}</p>}
      {project != null && (
        <label>
          {t.madeOf}
          <select value={options.wholeProject === true ? 'project' : 'document'} onChange={e => set({ wholeProject: e.target.value === 'project' })}>
            <option value="document">{t.thisDocument}</option>
            <option value="project">{t.wholeProject(project.name, project.files)}</option>
          </select>
        </label>
      )}
      <div className="row">
        <label>
          {t.language}
          <select value={options.language} onChange={e => set({ language: e.target.value as 'en' | 'de' })}>
            <option value="en">English</option>
            <option value="de">Deutsch</option>
          </select>
        </label>
        <label>
          {t.format}
          <select value={options.format} onChange={e => set({ format: e.target.value as ExportOptions['format'] })}>
            <option value="md">Markdown</option>
            <option value="tex">LaTeX</option>
            <option value="docx">{t.disclosureWord}</option>
            <option value="pdf">{t.disclosurePdf}</option>
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={options.withPrompts} onChange={e => set({ withPrompts: e.target.checked })} /> {t.withPrompts}
      </label>
      <label className="check">
        <input type="checkbox" checked={options.withAnswers} disabled={!options.withPrompts} onChange={e => set({ withAnswers: e.target.checked })} /> {t.withAnswers}
      </label>
      {/* another file of the project may have kept chats where this one has none */}
      {(hasOutside || options.wholeProject === true) && (
        <label className="check">
          <input type="checkbox" checked={options.withOutside} onChange={e => set({ withOutside: e.target.checked })} /> {t.withOutside}
        </label>
      )}
      {cannot !== '' && <p className="hint">{cannot}</p>}
      {error !== '' && <p className="error" role="alert">{error}</p>}
      {exported !== null && isTold && (
        <Done title={t.disclosureWritten} onClose={() => setTold(false)} actions={<button onClick={() => void api.showWritten(exported.paths[0]!, 'folder').catch(e => setError(String(e)))}>{showInFolder()}</button>}>
          {exported.paths.map(path => <p key={path} className="done-file">{fileName(path)}</p>)}
          <p className="muted">{t.disclosureWrittenTo(<code>{exported.paths[0]!.slice(0, exported.paths[0]!.length - fileName(exported.paths[0]!).length)}</code>)}</p>
          <p className="muted">{t.disclosureTextBehind}</p>
        </Done>
      )}
      {exported !== null && (
        <>
          <p className="muted">{t.writtenTo}</p>
          <ul className="paths">
            {exported.paths.map(path => (
              <li key={path}><code>{path}</code></li>
            ))}
          </ul>
          <div className="row written">
            <button onClick={() => void api.showWritten(exported.paths[0]!, 'folder').catch(e => setError(String(e)))}>{showInFolder()}</button>
            <button onClick={() => void copy()}>{t.copyText}</button>
            {isCopied && <Confirmed onGone={() => setCopied(false)}>{t.copied}</Confirmed>}
          </div>
          <pre className="preview" ref={preview}>{exported.register}</pre>
        </>
      )}
      <div className="row end">
        <button onClick={onClose}>{exported === null ? t.pictureCancel : t.close}</button>
        <button className="primary" disabled={nothing !== '' || cannot !== ''} onClick={() => void write()}>{exported === null ? t.writeDisclosure : t.writeAgain}</button>
      </div>
    </Dialog>
  )
}

/** The typesetting programs by the names authors know; read when drawn, for the language shown now. */
const engineNames = (): Record<string, string> => ({ typst: m.dialogs.typstEngine, xelatex: 'LaTeX (XeLaTeX)', lualatex: 'LaTeX (LuaLaTeX)', pdflatex: 'LaTeX (pdfLaTeX)', tectonic: 'LaTeX (Tectonic)' })

const PAGE_NUMBERS: PageNumbers[] = ['off', 'bottom-centre', 'bottom-outer', 'top-outer']

/** A kept choice, read with care: whatever is missing or of the wrong kind is the standard. The paper is a guess from the system's language when none is kept. */
export function pdfChoiceFrom(kept: unknown): PdfChoice {
  const choice = (typeof kept === 'object' && kept !== null ? kept : {}) as Partial<PdfChoice>
  const layout = (typeof choice.layout === 'object' && choice.layout !== null ? choice.layout : {}) as Partial<PdfLayout>
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  const name = (value: unknown) => (typeof value === 'string' ? value : '')
  return {
    engine: typeof choice.engine === 'string' ? choice.engine : null,
    paper: choice.paper === 'letter' || choice.paper === 'a4' ? choice.paper : /^en-(US|CA)\b/.test(navigator.language) ? 'letter' : 'a4',
    wordTemplate: name(choice.wordTemplate),
    layout: {
      font: name(layout.font),
      headingFont: name(layout.headingFont),
      codeFont: name(layout.codeFont),
      fontSize: number(layout.fontSize),
      marginCm: number(layout.marginCm),
      marginTopCm: number(layout.marginTopCm),
      marginBottomCm: number(layout.marginBottomCm),
      marginLeftCm: number(layout.marginLeftCm),
      marginRightCm: number(layout.marginRightCm),
      twoSided: layout.twoSided === true,
      lineSpacing: number(layout.lineSpacing),
      twoColumns: layout.twoColumns === true,
      pageNumbers: PAGE_NUMBERS.find(place => place === layout.pageNumbers) ?? null,
      noNumberOnFirstPage: layout.noNumberOnFirstPage === true,
      indent: layout.indent === true,
      ragged: layout.ragged === true,
      numbered: layout.numbered === true,
    },
  }
}

/**
 * What was chosen last on this computer, in whatever project: where a project starts from that has
 * no choice of its own yet. Kept in this window's storage.
 */
function lastPdfChoice(): PdfChoice {
  try {
    return pdfChoiceFrom(JSON.parse(localStorage.getItem('queskat.pdf') ?? 'null'))
  } catch {
    return pdfChoiceFrom(null)
  }
}

/** The four sides a margin of its own can be set for, in the order they are shown. */
const SIDES = ['marginTopCm', 'marginBottomCm', 'marginLeftCm', 'marginRightCm'] as const

/** The layout pandoc's template gives a PDF when nothing is chosen. */
const STANDARD_LAYOUT: PdfLayout = { font: '', headingFont: '', codeFont: '', fontSize: null, marginCm: null, marginTopCm: null, marginBottomCm: null, marginLeftCm: null, marginRightCm: null, twoSided: false, lineSpacing: null, twoColumns: false, pageNumbers: null, noNumberOnFirstPage: false, indent: false, ragged: false, numbered: false }

/** The layout fields a document's front matter sets itself, by the name it uses: those come first, whatever the dialog says. */
const FRONT_MATTER_LAYOUT: Record<string, keyof PdfLayout> = {
  mainfont: 'font',
  monofont: 'codeFont',
  codefont: 'codeFont',
  fontsize: 'fontSize',
  margin: 'marginCm',
  geometry: 'marginCm',
  linestretch: 'lineSpacing',
  indent: 'indent',
  'section-numbering': 'numbered',
  numbersections: 'numbered',
  columns: 'twoColumns',
  // two columns and two-sided pages are options of LaTeX's class: a document that sets its own leaves these out
  classoption: 'twoColumns',
  'page-numbering': 'pageNumbers',
  // the headings' typeface, the page numbers' place and sizes beyond LaTeX's own are said there
  'header-includes': 'pageNumbers',
  'include-before': 'indent',
}

/** The names among them that the text's front matter holds. */
export function layoutInFrontMatter(text: string): string[] {
  const front = /^---\r?\n([\s\S]*?)\r?\n(---|\.\.\.)\s*(\r?\n|$)/.exec(text)?.[1] ?? ''
  return front.split(/\r?\n/).map(line => /^([A-Za-z-]+)\s*:/.exec(line)?.[1] ?? '').filter(name => name in FRONT_MATTER_LAYOUT)
}

/** The document as a PDF or a Word file, made by pandoc, with the references behind its citekeys. */
export function ExportDialog({ api, getText, differs = 0, onShowDiffers, onClose }: { api: Api; getText(): string; /** How many places the export will read differently from the view, and what leads to them. */ differs?: number; onShowDiffers?(): void; onClose(): void }) {
  const [setup, setSetup] = useState<{ tools: ExportTools; targets: Record<FileFormat, string>; whole: WholeExport | null } | null>(null)
  /** All files of the project as one. Chosen each time: it is not kept with the layout. */
  const [isWhole, setWhole] = useState(false)
  const [format, setFormat] = useState<FileFormat>('pdf')
  const [pdf, setPdf] = useState<PdfChoice>(lastPdfChoice)
  const [made, setMade] = useState<DocumentExport | null>(null)
  const [kept, setKept] = useState<KeptLayout[]>([])
  /** The kept layout that was used or kept last here, by name; '' for none. */
  const [keptName, setKeptName] = useState('')
  /** The name being typed for a layout to keep; null while none is asked for. */
  const [naming, setNaming] = useState<string | null>(null)
  const [savedTo, setSavedTo] = useState('')
  /** The last preview, while nothing was changed or exported since. */
  const [previewed, setPreviewed] = useState<DocumentExport | null>(null)
  const [isWorking, setWorking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.exportSetup().then(([tools, pdf, docx, kept, whole]) => {
      setSetup({ tools, targets: { pdf, docx }, whole: whole ?? null })
      // the project's own choice comes before what was chosen last on this computer
      if (kept !== null) setPdf(pdfChoiceFrom(kept))
    }, e => setError(String(e)))
    // a list that cannot be read leaves the dialog as it is without it
    api.layouts().then(setKept, () => {})
  }, [api])

  /** Does something with the kept layouts and shows what went wrong. */
  const withKept = (work: () => Promise<void>) => {
    setSavedTo('')
    void work().then(() => setError(''), e => setError(String(e)))
  }

  const write = async () => {
    if (setup === null) return
    try {
      const target = await api.pickExport(format, isWhole && setup.whole !== null ? setup.whole[format] : setup.targets[format])
      if (target === null) return
      setWorking(true)
      setMade(null)
      setPreviewed(null)
      keep(pdf)
      setMade(await api.exportDocument(format, target, getText(), { ...pdf, engine, ...(isWhole ? { wholeProject: true } : {}) }))
      setError('')
    } catch (e) {
      setError(String(e))
    } finally {
      setWorking(false)
    }
  }

  /** Sets the document as the export would, in a temporary file, and opens that with the system's program for it. */
  const preview = async () => {
    try {
      setWorking(true)
      setMade(null)
      setPreviewed(null)
      const shown = await api.previewDocument(format, getText(), { ...pdf, engine, ...(isWhole ? { wholeProject: true } : {}) })
      await api.showWritten(shown.path, 'open')
      // said only once it is open: a preview nobody sees is none
      setPreviewed(shown)
      setError('')
    } catch (e) {
      setError(String(e))
    } finally {
      setWorking(false)
    }
  }

  const tools = setup?.tools
  const engines = tools?.pdfEngines ?? []
  // a remembered engine that is gone falls back to the standard one
  const engine = pdf.engine !== null && engines.includes(pdf.engine) ? pdf.engine : (engines[0] ?? null)
  /** Keeps a choice with the project, and as the one a new project starts from. A choice that cannot be kept still holds for this export. */
  const keep = (choice: PdfChoice) => {
    void api.keepExportChoice(choice).catch(() => {})
    try {
      localStorage.setItem('queskat.pdf', JSON.stringify(choice))
    } catch {
      // not remembered, then
    }
  }
  const choose = (change: Partial<PdfChoice>) => {
    const next = { ...pdf, ...change }
    setPdf(next)
    setMade(null)
    setPreviewed(null)
    keep(next)
  }
  const layout = pdf.layout
  const lay = (change: Partial<PdfLayout>) => choose({ layout: { ...layout, ...change } })
  const isOwnLayout = JSON.stringify(layout) !== JSON.stringify(STANDARD_LAYOUT)
  const inDocument = layoutInFrontMatter(getText())
  const fonts = tools?.fonts ?? []
  /** The typefaces the layout names, each once. */
  const namedFonts = [layout.font, layout.headingFont, layout.codeFont].map(font => font.trim()).filter((font, at, all) => font !== '' && all.findIndex(other => other.toLowerCase() === font.toLowerCase()) === at)
  const hasPlacedNumbers = layout.pageNumbers !== null && layout.pageNumbers !== 'off'
  const numberOrNull = (value: string) => (value === '' ? null : Number(value))
  const t = m.dialogs
  const cannot = tools === undefined ? '' : !tools.hasPandoc ? t.noPandoc : format === 'pdf' && engines.length === 0 ? t.noPdfEngine : ''
  return (
    <Dialog title={t.exportTitle} onClose={onClose}>
      <More className="" guide="Exporting-to-PDF-and-Word" more={t.exportIntroMore(<code>[@smith2020]</code>)}>{t.exportIntro}</More>
      {differs > 0 && (
        <p className="export-differs">
          {t.exportDiffers(differs)} <button className="link" onClick={onShowDiffers}>{t.exportDiffersShow}</button>
        </p>
      )}
      {setup != null && setup.whole !== null && (
        <label>
          {t.madeOf}
          <select value={isWhole ? 'project' : 'document'} onChange={e => (setWhole(e.target.value === 'project'), setMade(null), setPreviewed(null))}>
            <option value="document">{t.thisDocument}</option>
            <option value="project">{t.wholeProject(setup.whole.name, setup.whole.files)}</option>
          </select>
        </label>
      )}
      {isWhole && <p className="muted">{t.wholeProjectNote}</p>}
      <label>
        {t.format}
        <select value={format} onChange={e => (setFormat(e.target.value as FileFormat), setMade(null))}>
          <option value="pdf">PDF</option>
          <option value="docx">Word (.docx)</option>
        </select>
      </label>
      {(format === 'docx' || engines.length > 0) && (
        <div className="row">
          <label>
            {t.paper}
            <select value={pdf.paper} onChange={e => choose({ paper: e.target.value as PdfChoice['paper'] })}>
              <option value="a4">A4</option>
              <option value="letter">US Letter</option>
            </select>
          </label>
          {format === 'pdf' && engines.length > 1 && (
            <label>
              {t.typesetWith}
              <select value={engine ?? ''} onChange={e => choose({ engine: e.target.value })}>
                {engines.map(name => <option key={name} value={name}>{engineNames()[name] ?? name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {format === 'docx' && (
        <>
          <div className="row">
            <span>{pdf.wordTemplate === '' ? t.wordNoTemplate : t.wordTemplate(<code title={pdf.wordTemplate}>{pdf.wordTemplate.split(/[\\/]/).pop()}</code>)}</span>
            <button onClick={() => void api.pickWordTemplate().then(picked => picked !== null && choose({ wordTemplate: picked }), e => setError(String(e)))}>{t.wordChooseTemplate}</button>
            {pdf.wordTemplate !== '' && <button className="link" onClick={() => choose({ wordTemplate: '' })}>{t.wordRemoveTemplate}</button>}
          </div>
          {pdf.wordTemplate === '' ? <More guide="Exporting-to-PDF-and-Word" more={t.wordNoteMore}>{t.wordNote}</More> : <p className="muted">{t.wordTemplateNote}</p>}
        </>
      )}
      {(format === 'pdf' ? engines.length > 0 : pdf.wordTemplate === '') && (
        <details className="layout" open={isOwnLayout}>
          <summary>{t.layout}{isOwnLayout ? ` · ${t.layoutOwn}` : ''}</summary>
          <div className="row kept-layouts">
            <label>
              {t.keptLayouts}
              <select
                value={keptName}
                onChange={e => {
                  const chosen = kept.find(one => one.name === e.target.value)
                  setKeptName(chosen?.name ?? '')
                  setSavedTo('')
                  if (chosen !== undefined) choose({ paper: chosen.paper, layout: chosen.layout })
                }}
              >
                <option value="">{kept.length === 0 ? t.keptNone : t.keptChoose}</option>
                {kept.map(one => <option key={one.name} value={one.name}>{one.name}</option>)}
              </select>
            </label>
            <button onClick={() => setNaming(keptName)}>{t.keptKeep}</button>
            <button onClick={() => withKept(async () => {
              const taken = await api.importLayout()
              if (taken === null) return
              setKept(taken[1])
              setKeptName(taken[0])
              const chosen = taken[1].find(one => one.name === taken[0])
              if (chosen !== undefined) choose({ paper: chosen.paper, layout: chosen.layout })
            })}>{t.keptFromFile}</button>
          </div>
          {naming !== null && (
            <form className="row" onSubmit={e => {
              e.preventDefault()
              withKept(async () => {
                setKept(await api.keepLayout(naming.trim(), pdf))
                setKeptName(naming.trim())
                setNaming(null)
              })
            }}>
              <label>
                {t.keptName}
                <input autoFocus value={naming} maxLength={60} onChange={e => setNaming(e.target.value)} />
              </label>
              <button type="submit" disabled={naming.trim() === ''}>{kept.some(one => one.name === naming.trim()) ? t.keptReplace : t.keptKeepNow}</button>
              <button type="button" className="link" onClick={() => setNaming(null)}>{t.keptCancel}</button>
            </form>
          )}
          {keptName !== '' && naming === null && (
            <div className="row">
              <button className="link" onClick={() => withKept(async () => {
                const target = await api.exportLayout(keptName)
                if (target !== null) setSavedTo(target)
              })}>{t.keptToFile(keptName)}</button>
              <button className="link" onClick={() => withKept(async () => {
                setKept(await api.removeLayout(keptName))
                setKeptName('')
              })}>{t.keptRemove(keptName)}</button>
            </div>
          )}
          {savedTo !== '' && <p><Confirmed stays>{t.keptSavedTo(<code>{savedTo}</code>)}</Confirmed></p>}
          <div className="row">
            <label>
              {t.layoutFont}
              <input list="pdf-fonts" value={layout.font} placeholder={t.layoutStandard} onChange={e => lay({ font: e.target.value })} />
              <datalist id="pdf-fonts">{fonts.map(name => <option key={name} value={name} />)}</datalist>
            </label>
            <label>
              {t.layoutSize}
              <select value={layout.fontSize ?? ''} onChange={e => lay({ fontSize: numberOrNull(e.target.value) })}>
                <option value="">{t.layoutStandard}</option>
                {[9, 10, 11, 12, 13, 14].map(size => <option key={size} value={size}>{size} pt</option>)}
              </select>
            </label>
          </div>
          <div className="row">
            <label>
              {t.layoutHeadingFont}
              <input list="pdf-fonts" value={layout.headingFont} placeholder={t.layoutAsText} onChange={e => lay({ headingFont: e.target.value })} />
            </label>
            <label>
              {t.layoutCodeFont}
              <input list="pdf-fonts" value={layout.codeFont} placeholder={t.layoutStandard} onChange={e => lay({ codeFont: e.target.value })} />
            </label>
          </div>
          <div className="row">
            <label>
              {t.layoutMargins}
              <select value={layout.marginCm ?? ''} onChange={e => lay({ marginCm: numberOrNull(e.target.value) })}>
                <option value="">{t.layoutStandard}</option>
                {[1.5, 2, 2.5, 3, 3.5, 4].map(margin => <option key={margin} value={margin}>{t.layoutCm(margin)}</option>)}
              </select>
            </label>
            <label>
              {t.layoutSpacing}
              <select value={layout.lineSpacing ?? ''} onChange={e => lay({ lineSpacing: numberOrNull(e.target.value) })}>
                <option value="">{t.layoutStandard}</option>
                {[1, 1.15, 1.5, 2].map(spacing => <option key={spacing} value={spacing}>{t.layoutLines(spacing)}</option>)}
              </select>
            </label>
          </div>
          <details className="sides" open={SIDES.some(side => layout[side] !== null)}>
            <summary>{t.layoutSides}</summary>
            <div className="row">
              {SIDES.map(side => (
                <label key={side}>
                  {t.layoutSide(side, layout.twoSided)}
                  <input type="number" min={0.5} max={6} step={0.1} value={layout[side] ?? ''} placeholder={layout.marginCm === null ? t.layoutStandard : String(layout.marginCm)} onChange={e => lay({ [side]: numberOrNull(e.target.value) })} />
                </label>
              ))}
            </div>
          </details>
          <div className="row">
            <label>
              {t.layoutPageNumbers}
              <select value={layout.pageNumbers ?? ''} onChange={e => lay({ pageNumbers: PAGE_NUMBERS.find(place => place === e.target.value) ?? null })}>
                <option value="">{t.layoutPageNumbersStandard}</option>
                {PAGE_NUMBERS.map(place => <option key={place} value={place}>{t.layoutPageNumbersAt(place, layout.twoSided)}</option>)}
              </select>
            </label>
          </div>
          <label className="check"><input type="checkbox" disabled={!hasPlacedNumbers} checked={hasPlacedNumbers && layout.noNumberOnFirstPage} onChange={e => lay({ noNumberOnFirstPage: e.target.checked })} /> {t.layoutNoFirstNumber}</label>
          <label className="check"><input type="checkbox" checked={layout.twoColumns} onChange={e => lay({ twoColumns: e.target.checked })} /> {t.layoutTwoColumns}</label>
          <label className="check"><input type="checkbox" checked={layout.twoSided} onChange={e => lay({ twoSided: e.target.checked })} /> {t.layoutTwoSided}</label>
          <label className="check"><input type="checkbox" checked={layout.indent} onChange={e => lay({ indent: e.target.checked })} /> {t.layoutIndent}</label>
          {format === 'pdf' && <label className="check"><input type="checkbox" checked={layout.ragged} onChange={e => lay({ ragged: e.target.checked })} /> {t.layoutRagged}</label>}
          <label className="check"><input type="checkbox" checked={layout.numbered} onChange={e => lay({ numbered: e.target.checked })} /> {t.layoutNumbered}</label>
          {fonts.length > 0 && namedFonts.filter(font => !fonts.some(name => name.toLowerCase() === font.toLowerCase())).map(font => <p key={font} className="hint">{t.layoutFontMissing(font)}</p>)}
          {format === 'pdf' && namedFonts.length > 0 && engine === 'pdflatex' && <p className="hint">{t.layoutFontPdflatex}</p>}
          {format === 'pdf' && engine !== null && engine !== 'typst' && layout.fontSize !== null && (layout.fontSize < 10 || layout.fontSize > 12) && <p className="muted">{t.layoutSizeLatex}</p>}
          {format === 'pdf' && inDocument.length > 0 && <p className="muted stays">{t.layoutInDocument(inDocument.join(', '))}</p>}
          {isOwnLayout && <button className="link" onClick={() => lay(STANDARD_LAYOUT)}>{t.layoutReset}</button>}
        </details>
      )}
      {tools !== undefined && (
        <p className="muted stays">{tools.hasZotero ? t.fromZotero : t.zoteroNotRunning}</p>
      )}
      {cannot !== '' && <p className="hint">{cannot}</p>}
      {error !== '' && <p className="error" role="alert">{error}</p>}
      {made !== null && (
        <Done
          title={t.exported}
          onClose={onClose}
          actions={
            <>
              <button onClick={() => void api.showWritten(made.path, 'open').catch(e => setError(String(e)))}>{t.openFile}</button>
              <button onClick={() => void api.showWritten(made.path, 'folder').catch(e => setError(String(e)))}>{showInFolder()}</button>
            </>
          }
        >
          <p className="done-file">{fileName(made.path)}</p>
          <p className="muted">{t.exportedTo(<code>{made.path}</code>)}</p>
          {made.missingFonts.length > 0 && <p className="hint">{t.fontsNotHere(made.missingFonts.map(font => `“${font}”`).join(', '))}</p>}
          <p className="muted">
            {made.cited === 0 ? t.citedNothing : t.citedSummary(made.cited, made.fromZotero)}
            {made.missing.length > 0 && ` ${t.notFound(made.missing.map(key => `@${key}`).join(', '))}`}
          </p>
          <button className="link again" onClick={() => setMade(null)}>{t.exportAgain}</button>
          {error !== '' && <p className="error" role="alert">{error}</p>}
        </Done>
      )}
      {previewed !== null && (
        <div role="status">
          <p className="muted">{t.previewShown}</p>
          {previewed.missingFonts.length > 0 && <p className="hint">{t.fontsNotHere(previewed.missingFonts.map(font => `“${font}”`).join(', '))}</p>}
        </div>
      )}
      {isWorking && <Working>{t.exporting}</Working>}
      <div className="actions">
        <button onClick={onClose}>{previewed === null ? t.pictureCancel : t.close}</button>
        <button disabled={setup === null || cannot !== '' || isWorking} onClick={() => void preview()}>{t.previewButton}</button>
        <button className="primary" disabled={setup === null || cannot !== '' || isWorking} onClick={() => void write()}>{t.exportButton}</button>
      </div>
    </Dialog>
  )
}

/** The longest report the app hands over; it says no to more. */
const LONGEST_TITLE = 150
const LONGEST_TEXT = 4000

export type FeedbackKind = 'bug' | 'idea' | 'other'

/**
 * What the editor adds about itself when the author wants that. In English whatever the window
 * shows, since it is read by whoever maintains the editor. The provider's address is left out:
 * it can be a private one.
 */
function technicalDetails(settings: SettingsView): string {
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(settings.baseUrl)
  const ai = settings.backend.startsWith('fake:') ? 'scripted' : settings.backend === 'openai-compatible' ? `${isLocal ? 'a model on this computer' : 'an OpenAI-compatible provider'}, model ${settings.model}` : `${settings.backend}, model ${settings.model}`
  return `QuesKat ${settings.version}, ${settings.system}\nShown in: ${language}\nAI: ${ai}`
}

/**
 * Feedback or a bug report to whoever maintains the editor. A bug is asked for in three parts, so
 * that it can be found again. The author sees every character that goes out, and sends it themselves.
 */
/** How far back the technical log goes in a report. */
const LOG_MINUTES = 10

/**
 * The technical log's newest lines, as many as fit into `room` characters; the day is left out of
 * each time. A report is handed over as an address, so the whole log often does not fit.
 */
function fitted(log: string, room: number): string {
  const lines = log.split('\n').filter(line => line !== '').map(line => line.replace(/^\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d)\.\d+Z/, '$1'))
  if (lines.length === 0) return '(nothing was recorded)'
  const note = (cut: number) => `(${cut} earlier lines left out)`
  const kept: string[] = []
  let used = 0
  for (const line of [...lines].reverse()) {
    const isLast = kept.length === lines.length - 1
    if (used + line.length + 1 + (isLast ? 0 : note(lines.length).length + 1) > room) break
    kept.unshift(line)
    used += line.length + 1
  }
  return kept.length === lines.length ? kept.join('\n') : [note(lines.length - kept.length), ...kept].join('\n')
}

/**
 * `getText` gives the open document's text; it is asked only when the author ticked that the text
 * goes into the file they save.
 */
export function FeedbackDialog({ api, settings, kind: startsAs = 'idea', getText, onClose }: { api: Api; settings: SettingsView; kind?: FeedbackKind; getText?: () => string; onClose(): void }) {
  const [kind, setKind] = useState<FeedbackKind>(startsAs)
  const [subject, setSubject] = useState('')
  const [text, setText] = useState('')
  const [did, setDid] = useState('')
  const [expected, setExpected] = useState('')
  const [withDetails, setWithDetails] = useState(true)
  // the technical log and the document's text go only when the author says so here
  const [log, setLog] = useState<string | null>(null)
  const [withText, setWithText] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const preview = useRef<HTMLTextAreaElement>(null)
  const t = m.dialogs
  const isBug = kind === 'bug'

  const title = `${isBug ? 'Bug: ' : kind === 'idea' ? 'Idea: ' : 'Feedback: '}${subject.trim()}`
  // the parts of a bug report are named in English: they are read by whoever maintains the editor
  const said = isBug ? [`What I did:\n${did.trim() || '-'}`, `What happened:\n${text.trim()}`, `What I expected:\n${expected.trim() || '-'}`].join('\n\n') : text.trim()
  const own = `${said}${withDetails ? `\n\n---\n${technicalDetails(settings)}` : ''}`
  const logHeading = `\n\n--- Technical log, last ${LOG_MINUTES} minutes ---\n`
  const report = log === null ? own : `${own}${logHeading}${fitted(log, LONGEST_TEXT - own.length - logHeading.length)}`
  const keepsLog = settings.preferences.diagnostics
  const left = LONGEST_TEXT - report.length
  const canSend = subject.trim() !== '' && text.trim() !== '' && left >= 0

  const send = async (way: 'issue' | 'mail') => {
    setStatus('')
    try {
      await api.sendFeedback(way, title, report)
      setError('')
      setStatus(t.feedbackOpened(way))
    } catch (e) {
      setError(String(e))
    }
  }
  const addLog = async (isWanted: boolean) => {
    setLog(null)
    if (!isWanted) return
    try {
      setLog(await api.recentDiagnostics(LOG_MINUTES))
    } catch (e) {
      setError(String(e))
    }
  }
  const saveFile = async () => {
    setStatus('')
    try {
      const target = await api.pickReportFile()
      if (target === null) return
      const text = withText && getText !== undefined ? getText() : null
      await api.writeReportFile(target, LOG_MINUTES, text)
      setError('')
      setStatus(t.reportFileSaved(text !== null))
    } catch (e) {
      setError(String(e))
    }
  }
  const copy = async () => {
    const whole = `${title}\n\n${report}`
    try {
      await navigator.clipboard.writeText(whole)
      setStatus(t.feedbackCopied)
    } catch {
      // a web view that keeps the clipboard to itself: the report is selected, and the author copies it
      preview.current?.focus()
      preview.current?.select()
      setStatus(t.feedbackSelected)
    }
  }

  return (
    <Dialog title={startsAs === 'bug' ? t.bugTitle : t.feedbackTitle} onClose={onClose}>
      <p>{t.feedbackIntro(settings.feedbackByMail)}</p>
      <label>
        {t.feedbackKind}
        <select value={kind} onChange={e => setKind(e.target.value as FeedbackKind)}>
          <option value="bug">{t.feedbackKinds.bug}</option>
          <option value="idea">{t.feedbackKinds.idea}</option>
          <option value="other">{t.feedbackKinds.other}</option>
        </select>
      </label>
      <label>
        {t.feedbackSubject}
        <input value={subject} maxLength={LONGEST_TITLE - 10} onChange={e => setSubject(e.target.value)} />
      </label>
      {isBug && (
        <label>
          {t.bugDid}
          <textarea rows={3} value={did} onChange={e => setDid(e.target.value)} />
          <small>{t.bugDidHint}</small>
        </label>
      )}
      <label>
        {isBug ? t.bugHappened : t.feedbackText}
        <textarea rows={isBug ? 3 : 5} value={text} onChange={e => setText(e.target.value)} aria-invalid={left < 0} />
        {(left < 400 || !isBug) && <small className={left < 0 ? 'over' : undefined}>{t.feedbackLeft(left)}</small>}
      </label>
      {isBug && (
        <label>
          {t.bugExpected}
          <textarea rows={2} value={expected} onChange={e => setExpected(e.target.value)} />
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={withDetails} onChange={e => setWithDetails(e.target.checked)} /> {t.feedbackDetails}
      </label>
      {isBug && (
        <>
          <label className="check">
            <input type="checkbox" checked={log !== null} disabled={!keepsLog} onChange={e => void addLog(e.target.checked)} /> {t.feedbackLog(LOG_MINUTES)}
          </label>
          {keepsLog ? <More stays guide="Privacy-and-what-is-sent-where" more={t.feedbackLogHintMore}>{t.feedbackLogHint}</More> : <p className="muted stays">{t.feedbackLogOff}</p>}
        </>
      )}
      <label>
        {t.feedbackPreview}
        <textarea ref={preview} className="outgoing" readOnly rows={7} value={`${title}\n\n${report}`} />
        <small className="stays">{t.feedbackNothingElse}</small>
      </label>
      <button className="link" onClick={() => void copy()} disabled={!canSend}>{t.feedbackCopy}</button>
      {isBug && keepsLog && (
        <>
          <More guide="Troubleshooting-and-bug-reports" more={t.reportFileAboutMore(LOG_MINUTES)}>{t.reportFileAbout}</More>
          {getText !== undefined && (
            <label className="check">
              <input type="checkbox" checked={withText} onChange={e => setWithText(e.target.checked)} /> {t.reportFileWithText}
            </label>
          )}
          {withText && <p className="hint">{t.reportFileTextNote}</p>}
          <div className="row">
            <button onClick={() => void saveFile()}>{t.reportFileSave}</button>
          </div>
        </>
      )}
      {error !== '' && <p className="error" role="alert">{error}</p>}
      {status !== '' && <p><Confirmed stays>{status}</Confirmed></p>}
      <p className="muted stays">{t.feedbackIssueNote}</p>
      {!canSend && <p className="muted stays">{left < 0 ? t.feedbackTooLong : t.feedbackNeeds(isBug)}</p>}
      <div className="row end">
        <button onClick={onClose}>{status === '' ? t.pictureCancel : t.close}</button>
        <button className={settings.feedbackByMail ? undefined : 'primary'} onClick={() => void send('issue')} disabled={!canSend}>{t.feedbackIssue}</button>
        {settings.feedbackByMail && <button className="primary" onClick={() => void send('mail')} disabled={!canSend}>{t.feedbackMail}</button>}
      </div>
    </Dialog>
  )
}

/**
 * The two consents to usage figures, each its own tick, with what would be sent and the privacy
 * statement to read on the spot. Used where the editor asks once, and in the settings.
 */
export function UsageChoice({ api, ping, figures, onChange }: { api: Api; ping: boolean; figures: boolean; onChange(ping: boolean, figures: boolean): void }) {
  const t = m.dialogs
  const [preview, setPreview] = useState<[string, string] | null>(null)
  const [statement, setStatement] = useState<string | null>(null)
  const [error, setError] = useState('')
  const show = <T,>(shown: T | null, load: () => Promise<T>, set: (value: T | null) => void) => (shown !== null ? set(null) : void load().then(set, e => setError(String(e))))
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={ping} onChange={e => onChange(e.target.checked, figures)} /> {t.usagePing}
      </label>
      <p className="muted stays">{t.usagePingWhat}</p>
      <label className="check">
        <input type="checkbox" checked={figures} onChange={e => onChange(ping, e.target.checked)} /> {t.usageFigures}
      </label>
      <p className="muted stays">{t.usageFiguresWhat}</p>
      <div className="row">
        <button className="link" aria-expanded={preview !== null} onClick={() => show(preview, api.usagePreview, setPreview)}>{t.usageShowSent}</button>
        <button className="link" aria-expanded={statement !== null} onClick={() => show(statement, () => api.privacyStatement(language), setStatement)}>{t.usageShowStatement}</button>
      </div>
      {preview !== null && (
        <>
          <label>
            {t.usageSentAtStart}
            <textarea className="outgoing" readOnly rows={6} value={preview[0]} />
          </label>
          <label>
            {t.usageSentAtClosing}
            <textarea className="outgoing" readOnly rows={10} value={preview[1]} />
          </label>
        </>
      )}
      {statement !== null && (
        <label>
          {t.usageStatement}
          <textarea className="outgoing" readOnly rows={14} value={statement} />
        </label>
      )}
      {error !== '' && <p className="error" role="alert">{error}</p>}
    </>
  )
}

/** Asked once: may the editor tell its maker that it is used? Nothing is ticked, and closing the dialog is a no. */
export function UsageDialog({ api, onAnswered }: { api: Api; onAnswered(saved: Preferences | null): void }) {
  const t = m.dialogs
  const [ping, setPing] = useState(false)
  const [figures, setFigures] = useState(false)
  const [error, setError] = useState('')
  const answer = (withPing: boolean, withFigures: boolean) => void api.usageAnswered(withPing, withFigures).then(onAnswered, e => (setError(String(e)), onAnswered(null)))
  return (
    <Dialog title={t.usageTitle} onClose={() => answer(false, false)}>
      <p>{t.usageIntro}</p>
      <UsageChoice api={api} ping={ping} figures={figures} onChange={(p, f) => (setPing(p), setFigures(f))} />
      <p className="muted stays">{t.usageChange}</p>
      {error !== '' && <p className="error" role="alert">{error}</p>}
      <div className="row end">
        <button onClick={() => answer(false, false)}>{t.usageNo}</button>
        <button className="primary" disabled={!ping && !figures} onClick={() => answer(ping, figures)}>{t.usageYes}</button>
      </div>
    </Dialog>
  )
}

/**
 * The terms of use, at the first start and again when they or the privacy statement changed with a
 * new version. The editor goes on only with an agreement; the other way out closes it. This is not
 * the consent to usage figures, which is asked separately and can be a no.
 */
export function TermsDialog({ api, isChange, onAgreed }: { api: Api; isChange: boolean; onAgreed(): void }) {
  const t = m.dialogs
  const [terms, setTerms] = useState<string | null>(null)
  const [statement, setStatement] = useState<string | null>(null)
  const [reading, setReading] = useState<'terms' | 'privacy'>('terms')
  const [error, setError] = useState('')
  const [isBusy, setBusy] = useState(false)
  useEffect(() => {
    api.termsText(language).then(setTerms, e => setError(String(e)))
    api.privacyStatement(language).then(setStatement, e => setError(String(e)))
  }, [api])
  const agree = () => {
    setBusy(true)
    api.termsAgreed().then(onAgreed, e => (setError(String(e)), setBusy(false)))
  }
  const text = reading === 'terms' ? terms : statement
  return (
    <Dialog title={t.termsTitle} onClose={() => {}} mayClose={() => false}>
      <p>{isChange ? t.termsChanged : t.termsIntro}</p>
      <div className="row" role="tablist">
        <button role="tab" aria-selected={reading === 'terms'} onClick={() => setReading('terms')}>{t.termsTerms}</button>
        <button role="tab" aria-selected={reading === 'privacy'} onClick={() => setReading('privacy')}>{t.termsPrivacy}</button>
      </div>
      <div className="notes terms" role="tabpanel" aria-label={reading === 'terms' ? t.termsTerms : t.termsPrivacy} tabIndex={0}>
        {text === null ? <p className="muted">…</p> : <Markdown components={NOTES_PARTS}>{text}</Markdown>}
      </div>
      <p className="muted stays">{t.termsNotUsage}</p>
      {error !== '' && <p className="error" role="alert">{error}</p>}
      <div className="row end">
        <button onClick={() => void api.quit().catch(e => setError(String(e)))}>{t.termsQuit}</button>
        <span className="spacer" />
        <button className="primary" disabled={isBusy || terms === null} onClick={agree}>{t.termsAgree}</button>
      </div>
    </Dialog>
  )
}

/** A release's notes are shown as text only: no link in them leads anywhere and no picture is fetched. */
const NOTES_PARTS: Components = { a: ({ children }) => <span>{children}</span>, img: () => null }

/**
 * A newer version, or the check for one. With `found` the dialog shows that version; without it,
 * it asks the server itself and says what it found: a newer version, that this is the newest, or
 * why it could not ask. Nothing is fetched until the author says so here.
 */
export function UpdateDialog({ api, version, found, beforeInstall, onFound, onSkipped, onClose }: { api: Api; version: string; found: UpdateFound | null; /** What has to be safe before the editor starts again: the open document is saved. */ beforeInstall(): Promise<void>; onFound?(found: UpdateFound): void; /** The author skipped the version shown: the window forgets it. */ onSkipped?(): void; onClose(): void }) {
  const t = m.dialogs
  const [now, setNow] = useState<UpdateFound | null>(found)
  const [error, setError] = useState('')
  const [isInstalling, setInstalling] = useState(false)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  useEffect(() => (isInstalling ? api.onUpdateProgress(setProgress) : undefined), [api, isInstalling])
  const foundRef = useRef(onFound)
  foundRef.current = onFound
  useEffect(() => {
    if (found !== null) return
    let isOpen = true
    api.checkForUpdate().then(
      next => isOpen && (setNow(next), foundRef.current?.(next)),
      e => isOpen && setError(t.updateNotChecked(String(e))),
    )
    return () => {
      isOpen = false
    }
  }, [api, found, t])
  const install = async () => {
    setError('')
    setProgress(null)
    setInstalling(true)
    try {
      await beforeInstall()
      await api.installUpdate()
    } catch (e) {
      setError(String(e))
    }
    setInstalling(false)
  }
  const skip = (skipped: string) =>
    api.skipUpdate(skipped).then(
      () => (onSkipped?.(), onClose()),
      e => setError(String(e)),
    )
  const releases = <button onClick={() => void api.openGuide('releases').catch(e => setError(String(e)))}>{t.updateReleases}</button>
  return (
    <Dialog title={t.updateTitle} onClose={onClose} mayClose={() => !isInstalling}>
      {now === null && error === '' && <p role="status">{t.updateChecking}</p>}
      {now?.state === 'newest' && <p role="status">{t.updateNewest(version)}</p>}
      {now?.state === 'newer' && (
        <>
          <p>{t.updateNewer(now.version, version, now.date)}</p>
          {now.notes !== '' && (
            <div className="notes" aria-label={t.updateNotes}>
              <Markdown components={NOTES_PARTS}>{now.notes}</Markdown>
            </div>
          )}
          {now.canInstall ? <More stays more={t.updateHowMore}>{t.updateHow}</More> : <p className="muted stays">{t.updateByHand}</p>}
        </>
      )}
      {isInstalling &&
        (progress === null ? (
          <Working>{t.updateInstalling}</Working>
        ) : progress.isFetched ? (
          <Working>{t.updateUnpacking}</Working>
        ) : (
          <Working done={progress.done} total={progress.total ?? undefined} count={t.updateProgress(progress.done, progress.total)}>
            {t.updateFetching}
          </Working>
        ))}
      {error !== '' && <p className="error" role="alert">{error}</p>}
      <div className="row end">
        {(now?.state === 'newer' || error !== '') && releases}
        <span className="spacer" />
        {now?.state === 'newer' && <button onClick={() => void skip(now.version)} disabled={isInstalling} title={t.updateSkipTitle}>{t.updateSkip}</button>}
        <button onClick={onClose} disabled={isInstalling}>{now?.state === 'newer' ? t.updateLater : t.updateClose}</button>
        {now?.state === 'newer' && now.canInstall && <button className="primary" disabled={isInstalling} onClick={() => void install()}>{t.updateInstall}</button>}
      </div>
    </Dialog>
  )
}

/** Every tenth start the editor asks for a coffee, a word of feedback or a star. Whatever is chosen, it is quiet again for a while. */
export function SupportDialog({ api, withStar, onFeedback, onClose }: { api: Api; withStar: boolean; onFeedback(): void; onClose(): void }) {
  const t = m.dialogs
  const answer = (what: 'coffee' | 'feedback' | 'star' | 'later') => {
    void api.supportAnswered(what).catch(() => {})
    if (what === 'coffee') void api.openGuide('coffee').catch(() => {})
    if (what === 'star') void api.openGuide('repository').catch(() => {})
    if (what === 'feedback') onFeedback()
    else onClose()
  }
  return (
    <Dialog title={t.supportTitle} onClose={() => answer('later')}>
      <p>{t.supportIntro}</p>
      <div className="support">
        <button className="primary" onClick={() => answer('coffee')}>{t.supportCoffee}</button>
        <button onClick={() => answer('feedback')}>{t.supportFeedback}</button>
        {withStar && <button onClick={() => answer('star')}>{t.supportStar}</button>}
      </div>
      <p className="muted stays">{t.supportNote}</p>
      <div className="row end">
        <button onClick={() => answer('later')}>{t.supportLater}</button>
      </div>
    </Dialog>
  )
}
