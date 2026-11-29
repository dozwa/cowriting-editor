import { useState } from 'react'
import type { Expert, LinkedFile, PartyView } from './api'
import { m } from './i18n'
import { More } from './more'
import { Dialog } from './parts'

/** An expert's figure: one square per letter of its sprite, in its own colours or the shared ones. */
export function Sprite({ expert, shared, size = 36 }: { expert: Pick<Expert, 'sprite' | 'palette' | 'name'>; shared: Record<string, string>; size?: number }) {
  const width = expert.sprite[0]?.length ?? 0
  const height = expert.sprite.length
  if (width === 0) return null
  return (
    <svg className="sprite" viewBox={`0 0 ${width} ${height}`} width={size} height={(size * height) / width} shapeRendering="crispEdges" role="img" aria-label={expert.name}>
      {expert.sprite.flatMap((row, y) =>
        [...row].map((letter, x) => {
          const colour = expert.palette[letter] ?? shared[letter]
          return letter === '.' || colour === undefined ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={colour} />
        }),
      )}
    </svg>
  )
}

/** A briefing the author edits and saves. */
function Brief({ label, hint, value, onSave }: { label: string; hint: string; value: string; onSave(body: string): void }) {
  const [text, setText] = useState(value)
  return (
    <div className="brief">
      <textarea aria-label={label} placeholder={hint} rows={3} value={text} onChange={e => setText(e.target.value)} />
      <div className="row">
        <button onClick={() => onSave(text)} disabled={text.trim() === value.trim()}>{m.experts.save}</button>
        {text.trim() !== value.trim() && <span className="muted">{m.experts.notSaved}</span>}
      </div>
    </div>
  )
}

/** What an expert is told, whole, for the author to reword. */
function Prompt({ expert, onSave }: { expert: Expert; onSave(prompt: string): void }) {
  const [text, setText] = useState(expert.prompt)
  return (
    <div className="brief prompt">
      <textarea aria-label={m.experts.promptFor(expert.name)} rows={10} value={text} onChange={e => setText(e.target.value)} />
      <p className="muted">{m.experts.promptNote}</p>
      <div className="row">
        <button onClick={() => onSave(text)} disabled={text.trim() === expert.prompt.trim() || text.trim() === ''}>{m.experts.save}</button>
        {expert.isPromptEdited && <button className="link" onClick={() => onSave('')}>{m.experts.backToStandard}</button>}
        {text.trim() !== expert.prompt.trim() && <span className="muted">{m.experts.notSaved}</span>}
      </div>
    </div>
  )
}

/** The author's files the AI is given as background, and whom each is for. */
function Files({ files, experts, onLink, onFor, onUnlink }: { files: LinkedFile[]; experts: Expert[]; onLink(): void; onFor(path: string, personas: string[]): void; onUnlink(path: string): void }) {
  const [open, setOpen] = useState<string | null>(null)
  const nameOf = (id: string) => experts.find(e => e.id === id)?.name ?? id
  return (
    <div className="files">
      {files.length === 0 ? (
        <p className="muted">{m.experts.noFiles}</p>
      ) : (
        <ul>
          {files.map(file => (
            <li key={file.path}>
              <div className="row">
                <strong title={file.path}>{file.name}</strong>
                {file.isMissing && <span className="flag">{m.experts.fileMissing}</span>}
                {file.isCut && <span className="flag">{m.experts.fileCut}</span>}
                {file.isConverted && !file.isMissing && <span className="muted">{m.experts.fileConverted}</span>}
                <span className="spacer" />
                <button className="link" aria-expanded={open === file.path} aria-label={m.experts.fileFor(file.name)} onClick={() => setOpen(open === file.path ? null : file.path)}>
                  {file.personas.length === 0 ? m.experts.forEveryone : m.experts.forThese(file.personas.map(nameOf).join(', '))}
                </button>
                <button className="link" aria-label={m.experts.unlinkFile(file.name)} onClick={() => onUnlink(file.path)}>{m.experts.unlink}</button>
              </div>
              {open === file.path && (
                <div className="for" role="group" aria-label={m.experts.fileFor(file.name)}>
                  {experts.map(expert => (
                    <label key={expert.id}>
                      <input type="checkbox" checked={file.personas.includes(expert.id)} onChange={e => onFor(file.path, e.target.checked ? [...file.personas, expert.id] : file.personas.filter(id => id !== expert.id))} /> {expert.name}
                    </label>
                  ))}
                  <p className="muted">{m.experts.forEveryoneHint}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <button onClick={onLink}>{m.experts.linkFile}</button>
    </div>
  )
}

/** The background files one expert gets: its own, and those everyone gets. Linking here links for this expert. */
function OwnFiles({ expert, files, onLink, onFor, onUnlink }: { expert: Expert; files: LinkedFile[]; onLink(): void; onFor(path: string, personas: string[]): void; onUnlink(path: string): void }) {
  const own = files.filter(file => file.personas.includes(expert.id))
  const shared = files.filter(file => file.personas.length === 0)
  // taken from the last expert it was for, a file would be for everyone: it is unlinked instead
  const take = (file: LinkedFile) => (file.personas.length === 1 ? onUnlink(file.path) : onFor(file.path, file.personas.filter(id => id !== expert.id)))
  return (
    <div className="brief own-files" role="group" aria-label={m.experts.filesOf(expert.name)}>
      {own.length === 0 && <p className="muted">{m.experts.noOwnFiles(expert.name)}</p>}
      {own.length > 0 && (
        <ul>
          {own.map(file => (
            <li key={file.path}>
              <span title={file.path}>{file.name}</span>
              {file.isMissing && <span className="flag">{m.experts.fileMissing}</span>}
              <span className="spacer" />
              <button className="link" aria-label={m.experts.takeFileFrom(file.name, expert.name)} onClick={() => take(file)}>{m.experts.takeFile}</button>
            </li>
          ))}
        </ul>
      )}
      {shared.length > 0 && <p className="muted">{m.experts.sharedFiles(shared.map(file => file.name).join(', '))}</p>}
      <div className="row">
        <button onClick={onLink}>{m.experts.linkFileFor(expert.name)}</button>
      </div>
    </div>
  )
}

/**
 * Managing the background files: a task of its own, so a dialog and not a list that pushes the experts down their tab.
 * It shows all files and whom each is for, or the files of one expert; a change holds at once.
 */
function FilesDialog({ whose, onWhose, party, files, onLink, onLinkFor, onFor, onUnlink, onClose }: { /** '' for all files, or the id of the expert whose files are shown. */ whose: string; onWhose(whose: string): void; party: PartyView; files: LinkedFile[]; onLink(): void; onLinkFor(expertId: string): void; onFor(path: string, personas: string[]): void; onUnlink(path: string): void; onClose(): void }) {
  const offered = party.experts.filter(e => e.isMember || files.some(file => file.personas.includes(e.id)))
  const expert = party.experts.find(e => e.id === whose)
  return (
    <Dialog title={m.experts.files} onClose={onClose} className="files-dialog">
      <More className="" guide="Background-files" more={m.experts.filesHintMore}>{m.experts.filesHint}</More>
      <label>
        {m.experts.filesShown}
        <select value={expert === undefined ? '' : whose} onChange={e => onWhose(e.target.value)}>
          <option value="">{m.experts.filesOfAll(files.length)}</option>
          {party.experts.map(e => (
            <option key={e.id} value={e.id}>{m.experts.filesOfOne(e.name, files.filter(file => file.personas.includes(e.id)).length)}</option>
          ))}
        </select>
      </label>
      {expert === undefined ? <Files files={files} experts={offered} onLink={onLink} onFor={onFor} onUnlink={onUnlink} /> : <OwnFiles expert={expert} files={files} onLink={() => onLinkFor(expert.id)} onFor={onFor} onUnlink={onUnlink} />}
      <div className="actions">
        <button className="primary" onClick={onClose}>{m.experts.filesDone}</button>
      </div>
    </Dialog>
  )
}

type Props = {
  party: PartyView
  files: LinkedFile[]
  onLink(): void
  /** Asks for a file and links it for this expert alone. */
  onLinkFor(expertId: string): void
  onFileFor(path: string, personas: string[]): void
  onUnlink(path: string): void
  onPrompt(id: string, prompt: string): void
  canAsk: boolean
  onReview(expertId: string): void
  onBrief(key: string, body: string): void
  onMember(id: string, isMember: boolean): void
  onAdd(name: string, role: string, looksAt: string): Promise<boolean>
}

export function ExpertsPanel({ party, files, canAsk, onReview, onBrief, onMember, onAdd, onLink, onLinkFor, onFileFor, onUnlink, onPrompt }: Props) {
  /** Whose background files are managed in the dialog: '' for all, an expert's id, null while it is closed. */
  const [managing, setManaging] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [prompting, setPrompting] = useState<string | null>(null)
  const [isAdding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ name: '', role: '', looksAt: '' })
  // the party first, in its order; the experts not in it after
  const experts = [...party.experts.filter(e => e.isMember), ...party.experts.filter(e => !e.isMember)]

  return (
    <div className="experts">
      <section>
        <h3>{m.experts.aboutDocument}</h3>
        <p className="muted">{m.experts.aboutDocumentHint}</p>
        <Brief key={party.everyone} label={m.experts.briefingForAll} hint={m.experts.briefingForAllExample} value={party.everyone} onSave={body => onBrief('everyone', body)} />
      </section>
      <section className="files-line">
        <div className="row">
          <span>{m.experts.filesLinked(files.length)}</span>
          <span className="spacer" />
          <button onClick={() => setManaging('')}>{m.experts.manageFiles}</button>
        </div>
      </section>
      {managing !== null && <FilesDialog whose={managing} onWhose={setManaging} party={party} files={files} onLink={onLink} onLinkFor={onLinkFor} onFor={onFileFor} onUnlink={onUnlink} onClose={() => setManaging(null)} />}
      <ul>
        {experts.map(expert => (
          <li key={expert.id} className={expert.isMember ? 'expert' : 'expert out'}>
            <Sprite expert={expert} shared={party.sharedPalette} />
            <div className="who">
              <div className="head">
                <strong>{expert.name}</strong>
                <label className="member">
                  <input type="checkbox" checked={expert.isMember} onChange={e => onMember(expert.id, e.target.checked)} aria-label={m.experts.isInParty(expert.name)} /> {m.experts.inParty}
                </label>
              </div>
              <span className="muted">{expert.role}</span>
              <div className="row">
                <button onClick={() => onReview(expert.id)} disabled={!canAsk} title={canAsk ? undefined : m.experts.cannotAskNow}>{m.experts.askForReview}</button>
                <button className="link" aria-expanded={open === expert.id} onClick={() => (setOpen(open === expert.id ? null : expert.id), setPrompting(null))}>
                  {expert.brief === '' ? m.experts.brief : m.experts.briefed}
                </button>
                <button className="link" aria-expanded={prompting === expert.id} onClick={() => (setPrompting(prompting === expert.id ? null : expert.id), setOpen(null))}>
                  {expert.isPromptEdited ? m.experts.promptEdited : m.experts.prompt}
                </button>
                <button className="link" aria-haspopup="dialog" aria-label={m.experts.filesOf(expert.name)} onClick={() => setManaging(expert.id)}>
                  {m.experts.ownFiles(files.filter(file => file.personas.includes(expert.id)).length)}
                </button>
              </div>
              {open === expert.id && (
                <Brief key={expert.brief} label={m.experts.briefingFor(expert.name)} hint={m.experts.briefingForHint(expert.name)} value={expert.brief} onSave={body => onBrief(expert.id, body)} />
              )}
              {prompting === expert.id && <Prompt key={expert.prompt} expert={expert} onSave={prompt => onPrompt(expert.id, prompt)} />}
            </div>
          </li>
        ))}
      </ul>
      <section>
        {!isAdding ? (
          <button onClick={() => setAdding(true)}>{m.experts.newExpert}</button>
        ) : (
          <form
            className="new-expert"
            onSubmit={async e => {
              e.preventDefault()
              if (await onAdd(draft.name, draft.role, draft.looksAt)) {
                setDraft({ name: '', role: '', looksAt: '' })
                setAdding(false)
              }
            }}
          >
            <h3>{m.experts.newExpertHeading}</h3>
            <input aria-label={m.experts.name} placeholder={m.experts.nameExample} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
            <input aria-label={m.experts.field} placeholder={m.experts.fieldExample} value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value })} />
            <textarea aria-label={m.experts.looksAt} rows={4} placeholder={m.experts.looksAtExample} value={draft.looksAt} onChange={e => setDraft({ ...draft, looksAt: e.target.value })} />
            <p className="muted">{m.experts.sameRules}</p>
            <div className="row">
              <button className="primary" type="submit" disabled={draft.name.trim() === '' || draft.role.trim() === '' || draft.looksAt.trim() === ''}>{m.experts.add}</button>
              <button type="button" onClick={() => setAdding(false)}>{m.experts.cancel}</button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
