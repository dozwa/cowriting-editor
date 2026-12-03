// The repository a document lies in: the question about the editor's own files, and the dialog
// in which the author commits what they chose, pulls and pushes. The app does the work through
// the git installed on the computer; this is what the author sees of it.
import { type ReactNode, useEffect, useState } from 'react'
import type { Api, GitState, Sidecar, Synced } from './api'
import { m } from './i18n'
import { Dialog, Working } from './parts'

const text = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))
const CHOICES: Sidecar[] = ['exclude', 'ignore', 'commit']

/** The three answers about the editor's own files, each with what it means said beside it. */
function SidecarChoices({ chosen, onChoose }: { chosen: Sidecar; onChoose(choice: Sidecar): void }) {
  const t = m.git
  return (
    <fieldset className="git-choices">
      <legend>{t.sidecarChoice}</legend>
      {CHOICES.map(choice => (
        <label key={choice}>
          <input type="radio" name="git-sidecar" checked={chosen === choice} onChange={() => onChoose(choice)} />
          <span>
            <strong>{t.sidecarOptions[choice]!.name}</strong>
            <span className="muted stays">{t.sidecarOptions[choice]!.what}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/**
 * Asked when a document in a repository is opened and the author has not answered yet: what
 * happens to the editor's own files there. Nothing is done before they answer.
 */
export function SidecarDialog({ api, was, onAnswered, onClose }: { api: Api; /** The answer so far, when the author changes it. */ was?: Sidecar | null; onAnswered(): void; onClose(): void }) {
  const t = m.git
  const [chosen, setChosen] = useState<Sidecar>(was ?? 'exclude')
  const [error, setError] = useState('')
  const keep = async () => {
    try {
      await api.gitSetSidecar(chosen)
      onAnswered()
    } catch (e) {
      setError(text(e))
    }
  }
  return (
    <Dialog title={t.sidecarTitle} onClose={onClose} className="git-dialog">
      <p>{t.sidecarWhat(<><code>.queskat/</code>, <code>*.queskat.json</code></>)}</p>
      <SidecarChoices chosen={chosen} onChoose={setChosen} />
      {error !== '' && <p className="error" role="alert">{error}</p>}
      {(was ?? null) === null && <p className="muted stays">{t.sidecarLaterNote}</p>}
      <div className="actions">
        <button onClick={onClose}>{t.sidecarLater}</button>
        <button className="primary" onClick={() => void keep()}>{t.sidecarKeep}</button>
      </div>
    </Dialog>
  )
}

/** What a pull or push came to, in words. */
function outcome(done: Synced, was: 'pull' | 'push'): ReactNode {
  const t = m.git
  if (done.outcome === 'upToDate') return t.upToDate
  if (done.outcome === 'done') return was === 'pull' ? t.pulled(done.commits) : <>{t.pushed(done.commits)} {t.pushedOverleaf}</>
  if (done.outcome === 'diverged') return t.diverged(done.ahead, done.behind)
  if (done.outcome === 'rejected') return t.rejected
  return <>{t.noSignIn} <code>{done.said}</code></>
}

/**
 * Commit, pull and push. `beforeWork` saves the document first, and throws where it cannot (the
 * file was changed outside and the author has not chosen); `onPulled` loads what a pull brought.
 */
export function SyncDialog({ api, name, getText, beforeWork, onPulled, onSidecar, onClose }: { api: Api; /** The open document's name. */ name: string; getText(): string; beforeWork(): Promise<void>; onPulled(): Promise<void>; /** The author wants to change their answer about the editor's own files. */ onSidecar(was: Sidecar | null): void; onClose(): void }) {
  const t = m.git
  const [state, setState] = useState<GitState | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState(t.messageStart(name))
  const [working, setWorking] = useState<'commit' | 'pull' | 'push' | 'build' | null>(null)
  const [said, setSaid] = useState<ReactNode>(null)
  const [error, setError] = useState('')

  /** Looks at the repository again; the ticks start as the editor suggests them. */
  const look = async (keepTicks = false) => {
    const found = await api.gitState(getText())
    setState(found)
    if (found !== null && !keepTicks) setTicked(new Set(found.changed.filter(file => file.isTicked).map(file => file.path)))
    return found
  }
  useEffect(() => {
    // the document is saved first: what is committed is what the author sees
    void beforeWork().then(() => look(), e => (setError(text(e)), look())).catch(e => setError(text(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const work = async (what: 'commit' | 'pull' | 'push' | 'build', run: () => Promise<ReactNode>) => {
    setWorking(what)
    setError('')
    setSaid(null)
    try {
      await beforeWork()
      setSaid(await run())
    } catch (e) {
      setError(text(e))
    }
    setWorking(null)
    await look(what === 'pull' || what === 'push').catch(e => setError(text(e)))
  }
  const aiLine = state !== null && state.aiTurns > 0 ? t.aiLine(state.aiTurns) : ''
  const chosen = state?.changed.filter(file => ticked.has(file.path)) ?? []
  const commit = () =>
    work('commit', async () => {
      await api.gitCommit(chosen.map(file => file.path), aiLine === '' ? message.trim() : `${message.trim()}\n\n${aiLine}`)
      setMessage(t.messageStart(name))
      return t.committed
    })
  const sync = (what: 'pull' | 'push') =>
    work(what, async () => {
      const done = await (what === 'pull' ? api.gitPull() : api.gitPush())
      if (what === 'pull' && done.outcome === 'done') await onPulled()
      return outcome(done, what)
    })
  const untrack = () =>
    work('build', async () => {
      await api.gitUntrackBuild(state!.trackedBuild, t.buildMessage)
      return t.buildDone
    })
  const tick = (path: string, is: boolean) =>
    setTicked(was => {
      const now = new Set(was)
      if (is) now.add(path)
      else now.delete(path)
      return now
    })
  const isIdle = working === null
  const canSync = state !== null && state.refused === undefined && state.hasRemote && state.upstream !== null

  return (
    <Dialog title={t.title} onClose={onClose} mayClose={() => isIdle} className="git-dialog">
      {state !== null && (
        <>
          <p>
            {state.branch !== null && t.where(state.branch, state.upstream)} {!state.hasRemote ? t.noRemote : state.upstream !== null && t.standing(state.ahead, state.behind)}
          </p>
          {state.refused !== undefined && <p className="error" role="alert">{t.refused} {state.refused}</p>}
          <section>
            <h3>{t.changedHeading}</h3>
            {state.changed.length === 0 && <p className="muted stays">{t.nothingChanged}</p>}
            {state.changed.length > 0 && (
              <ul className="git-files" aria-label={t.files}>
                {state.changed.map(file => (
                  <li key={file.path}>
                    <label>
                      <input type="checkbox" checked={ticked.has(file.path)} disabled={file.what === 'conflict' || !isIdle} onChange={e => tick(file.path, e.target.checked)} />
                      <code>{file.path}</code>
                    </label>
                    <span className="muted stays">{[t.what[file.what], t.kind[file.kind]].filter(part => part !== '' && part !== undefined).join(', ')}</span>
                  </li>
                ))}
              </ul>
            )}
            {state.buildFiles > 0 && <p className="muted stays">{t.buildLeftOut(state.buildFiles)}</p>}
            {state.stagedElsewhere > 0 && <p className="muted stays">{t.stagedElsewhere(state.stagedElsewhere)}</p>}
            {state.changed.length > 0 && state.refused === undefined && (
              <>
                <label className="git-message">
                  {t.message}
                  <textarea rows={2} value={message} disabled={!isIdle} onChange={e => setMessage(e.target.value)} />
                </label>
                {aiLine !== '' && (
                  <p className="muted stays">
                    {t.aiLineWhy} <q>{aiLine}</q>
                  </p>
                )}
                <div className="actions">
                  <button className="primary" disabled={!isIdle || chosen.length === 0 || message.trim() === ''} onClick={() => void commit()}>{t.commit(chosen.length)}</button>
                </div>
              </>
            )}
          </section>
          {state.trackedBuild.length > 0 && state.refused === undefined && (
            <section>
              <h3>{t.buildHeading}</h3>
              <p>{t.buildWhat(state.trackedBuild.length)} <span className="muted stays">{state.trackedBuild.join(', ')}</span></p>
              <p className="muted stays">{t.buildOfferMore}</p>
              <div className="actions">
                <button disabled={!isIdle} onClick={() => void untrack()}>{t.buildOffer}</button>
              </div>
            </section>
          )}
          <p className="muted stays">
            {state.sidecar !== null && t.sidecarNow(t.sidecarOptions[state.sidecar]!.name)} <button className="link" disabled={!isIdle} onClick={() => onSidecar(state.sidecar)}>{t.sidecarChange}</button>
          </p>
        </>
      )}
      {working === 'commit' || working === 'build' ? <Working>{t.committing}</Working> : working !== null && <Working onStop={() => void api.gitStop()}>{working === 'pull' ? t.pulling : t.pushing}</Working>}
      {said !== null && <p className="found" role="status">{said}</p>}
      {error !== '' && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button onClick={onClose} disabled={!isIdle}>{t.close}</button>
        <button disabled={!isIdle || !canSync} title={t.pullTitle} onClick={() => void sync('pull')}>{t.pull}</button>
        <button disabled={!isIdle || !canSync || (state?.ahead ?? 0) === 0} onClick={() => void sync('push')}>{t.push(state?.ahead ?? 0)}</button>
      </div>
    </Dialog>
  )
}
