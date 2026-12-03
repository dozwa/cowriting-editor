import { useEffect, useMemo, useState } from 'react'
import type { Api, Restored, SavedState } from './api'
import { m } from './i18n'
import { Dialog, Done } from './parts'
import { whenInFull } from './text'

/** One paragraph in which a saved state and the present text differ: it would come back, or it would go. */
export type Difference = { kind: 'back' | 'gone'; text: string }

const paragraphsOf = (text: string) => text.split(/\n[ \t]*\n/).map(part => part.trim()).filter(part => part !== '')

/**
 * What going back to `state` would change in `present`, paragraph by paragraph and in the order of
 * the text: the paragraphs only the state has would come back, those only the present text has
 * would go. A paragraph that was changed is one that goes and one that comes back.
 */
export function differences(present: string, state: string): Difference[] {
  let [now, then] = [paragraphsOf(present), paragraphsOf(state)]
  // what both begin and end with is the same and is left out of the comparison
  let head = 0
  while (head < now.length && head < then.length && now[head] === then[head]) head += 1
  let tail = 0
  while (tail < now.length - head && tail < then.length - head && now[now.length - 1 - tail] === then[then.length - 1 - tail]) tail += 1
  now = now.slice(head, now.length - tail)
  then = then.slice(head, then.length - tail)
  // the longest run of paragraphs both have, in order: what is not in it differs
  const width = then.length + 1
  const common = new Uint32Array((now.length + 1) * width)
  for (let i = now.length - 1; i >= 0; i -= 1) {
    for (let j = then.length - 1; j >= 0; j -= 1) {
      common[i * width + j] = now[i] === then[j] ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!)
    }
  }
  const out: Difference[] = []
  let [i, j] = [0, 0]
  while (i < now.length || j < then.length) {
    if (i < now.length && j < then.length && now[i] === then[j]) {
      i += 1
      j += 1
    } else if (i < now.length && (j === then.length || common[(i + 1) * width + j]! >= common[i * width + j + 1]!)) {
      out.push({ kind: 'gone', text: now[i]! })
      i += 1
    } else {
      out.push({ kind: 'back', text: then[j]! })
      j += 1
    }
  }
  return out
}

/** The paragraphs in which two texts differ, each under the word for what would happen to it. */
export function Changes({ differs, back, gone }: { differs: Difference[]; back: string; gone: string }) {
  return (
    <>
      {differs.map((difference, at) =>
        difference.kind === 'back' ? (
          <ins key={at}><span className="state-mark">{back}</span><span className="state-text">{difference.text}</span></ins>
        ) : (
          <del key={at}><span className="state-mark">{gone}</span><span className="state-text">{difference.text}</span></del>
        ),
      )}
    </>
  )
}

/**
 * The document's file was changed outside the editor while the window holds unsaved changes: what
 * taking the file's text would change, before the author chooses between the two.
 */
export function OutsideDialog({ present, theirs, onTake, onKeep, onClose }: { /** The window's text. */ present: string; /** The file's text. */ theirs: string; onTake(): void; onKeep(): void; onClose(): void }) {
  const t = m.dialogs
  const differs = useMemo(() => differences(present, theirs), [present, theirs])
  return (
    <Dialog title={t.outsideTitle} onClose={onClose} className="states-dialog">
      <p>{t.outsideWhat}</p>
      <div className="state-changes" role="group" aria-label={t.outsideChanges}>
        {differs.length === 0 && <p className="state-none">{t.outsideWithin}</p>}
        {differs.length > 0 && (
          <>
            <p className="state-sum">{t.outsideDiffers(differs.filter(d => d.kind === 'back').length, differs.filter(d => d.kind === 'gone').length)}</p>
            <Changes differs={differs} back={t.outsideTheirs} gone={t.outsideMine} />
          </>
        )}
      </div>
      <p className="muted stays">{t.outsideKept}</p>
      <div className="actions">
        <button onClick={onClose}>{t.pictureCancel}</button>
        <button onClick={onKeep}>{t.outsideKeep}</button>
        <button className="primary" onClick={onTake}>{t.outsideTake}</button>
      </div>
    </Dialog>
  )
}

/**
 * Going back to the document as it was at an earlier save. The dialog lists the states, shows what
 * the chosen one would change, and says what going back does to the record of AI use before it is
 * done: that is never left to a tooltip or to the calm mode.
 */
export function StatesDialog({ api, getText, isKeeping, onRestored, onClose }: { api: Api; getText(): string; /** Whether saves keep states now. */ isKeeping: boolean; /** The document was set back: this is its text now. */ onRestored(text: string): void; onClose(): void }) {
  const t = m.dialogs
  const [states, setStates] = useState<SavedState[] | null>(null)
  const [chosen, setChosen] = useState<SavedState | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [done, setDone] = useState<{ state: SavedState; restored: Restored } | null>(null)
  const [error, setError] = useState('')
  const present = useMemo(getText, [])

  useEffect(() => {
    api.savedStates().then(setStates, e => (setStates([]), setError(String(e))))
  }, [api])

  const choose = (state: SavedState) => {
    setChosen(state)
    setText(null)
    setError('')
    api.savedState(state.id).then(setText, e => setError(String(e)))
  }
  const differs = useMemo(() => (text === null ? [] : differences(present, text)), [present, text])
  const isSame = text !== null && text === present

  const restore = async () => {
    if (chosen === null) return
    try {
      const restored = await api.restoreState(chosen.id, getText())
      onRestored(restored.text)
      setDone({ state: chosen, restored })
    } catch (e) {
      setError(String(e))
    }
  }

  if (done !== null) {
    return (
      <Done title={t.restored} onClose={onClose}>
        <p>{t.restoredTo(whenInFull(done.state.ts))}</p>
        {done.restored.setAside > 0 && <p>{t.restoredAside(done.restored.setAside)}</p>}
        <p>{t.restoredKept}</p>
      </Done>
    )
  }
  return (
    <Dialog title={t.statesTitle} onClose={onClose} className="states-dialog">
      {states !== null && states.length === 0 && error === '' && <p>{t.statesNone}</p>}
      {states !== null && states.length > 0 && (
        <>
          <p>{t.statesWhat}</p>
          {!isKeeping && <p className="hint">{t.statesOff}</p>}
          <div className="states">
            <div className="choice" role="radiogroup" aria-label={t.statesList}>
              {states.map(state => (
                <label key={state.id}>
                  <input type="radio" name="state" checked={chosen?.id === state.id} onChange={() => choose(state)} />
                  <span className="state-when">{whenInFull(state.ts)}</span>
                  <span className="muted">{t.stateWords(state.words)}</span>
                </label>
              ))}
            </div>
            <div className="state-changes" role="group" aria-label={t.stateChanges}>
              {chosen === null && <p className="state-none">{t.statesChoose}</p>}
              {text !== null && isSame && <p className="state-none">{t.stateSame}</p>}
              {text !== null && !isSame && (
                <>
                  <p className="state-sum">{t.stateDiffers(differs.filter(d => d.kind === 'back').length, differs.filter(d => d.kind === 'gone').length)}</p>
                  <Changes differs={differs} back={t.stateBack} gone={t.stateGone} />
                </>
              )}
            </div>
          </div>
        </>
      )}
      {error !== '' && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button onClick={onClose}>{t.pictureCancel}</button>
        <button className="primary" disabled={text === null || isSame} onClick={() => void restore()}>{t.restore}</button>
      </div>
    </Dialog>
  )
}
