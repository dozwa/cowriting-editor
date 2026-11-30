import { useState } from 'react'
import type { LiveView, PartyView, ScopePlan, ScopeProgress, ScopeView, Stage, TurnRow, Use } from './api'
import { Classify } from './panels'
import { Sprite } from './experts'
import { language, m } from './i18n'
import { when } from './text'
import { Dialog, Working } from './parts'

type LiveProps = {
  view: LiveView
  party: PartyView
  status: string
  isReady: boolean
  onChange(isOn: boolean, personas: string[]): void
  onJump(line: number): void
  onOpen(turn: string): void
  /** The log's entries, for what the author already said about a review's hints. */
  turns: TurnRow[]
  onAnnotate(id: string, use: Use, note: string): void
}

/** “minute”, “90 seconds”, “5 minutes”: a time between reviews, in the words that follow “every”. */
export const span = (ms: number) => m.plan.span(ms)

/** Live review: experts leave short hints on what the author just wrote. */
export function LivePanel({ view, party, status, isReady, onChange, onJump, onOpen, turns, onAnnotate }: LiveProps) {
  // the hints of one review belong together: they are one entry of the log, classified with one choice
  const runs: LiveView['hints'][] = []
  for (const hint of view.hints) {
    const last = runs[runs.length - 1]
    if (last !== undefined && last[0]!.turn === hint.turn) last.push(hint)
    else runs.push([hint])
  }
  const members = party.experts.filter(e => e.isMember)
  const seconds = Math.round(view.pauseMs / 1000)
  return (
    <div className="live">
      <section>
        <label className="switch">
          <input type="checkbox" checked={view.isOn} disabled={!isReady && !view.isOn} onChange={e => onChange(e.target.checked, view.personas)} /> {m.plan.liveReview}
        </label>
        <p className="muted">
          {m.plan.liveExplained(seconds, span(view.gapMs), view.perHour)}
        </p>
        {status !== '' && <p className="state" role="status">{status}</p>}
      </section>
      <section>
        <h3>{m.plan.hints}</h3>
        {view.hints.length === 0 ? (
          <p className="muted">{view.isOn ? m.plan.noHintsYet : m.plan.turnOnForHints}</p>
        ) : (
          <ul className="hints">
            {runs.map(run => {
              const turn = turns.find(row => row.id === run[0]!.turn)
              return (
                <li key={run[0]!.turn} className="run">
                  <ul>
                    {run.map((hint, i) => {
                      const expert = party.experts.find(e => e.id === hint.persona)
                      return (
                        <li key={i}>
                          {expert !== undefined && <Sprite expert={expert} shared={party.sharedPalette} size={24} />}
                          <div>
                            <span className="top">
                              <strong>{expert?.name ?? hint.who}</strong>
                              {hint.line > 0 && <button className="link" onClick={() => onJump(hint.line)}>{m.plan.line(hint.line)}</button>}
                              <span className="muted">{when(hint.ts)}</span>
                            </span>
                            <p>{hint.text}</p>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  {/* the same choices as under any other answer of the AI, here where the hints are read */}
                  {turn !== undefined && <Classify key={turn.id + turn.use} turn={turn} onAnnotate={onAnnotate} />}
                  <button className="link reply" onClick={() => onOpen(run[0]!.turn)}>{m.plan.replyToHints(run.length)}</button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      <section>
        <h3>{m.plan.whoWatches}</h3>
        <ul className="watchers">
          {members.map(expert => (
            <li key={expert.id}>
              <label>
                <input
                  type="checkbox"
                  checked={view.personas.includes(expert.id)}
                  onChange={e => onChange(view.isOn, e.target.checked ? [...view.personas, expert.id] : view.personas.filter(id => id !== expert.id))}
                />{' '}
                {expert.name} <span className="muted">{expert.role}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

const percent = (share: number) => `${Math.round(share * 100)} %`

function Meter({ label, done, target }: { label: string; done: number; target?: number }) {
  if (target === undefined) return null
  return (
    <li>
      <span>{label}</span>
      <progress aria-label={label} max={target} value={Math.min(done, target)} />
      <span className="muted">{m.plan.doneOf(done, target)}</span>
    </li>
  )
}

/** The line a check's "file:line" points at. */
const lineOf = (where: string | undefined) => {
  const found = /:(\d+)\s*$/.exec(where ?? '')
  return found === null ? 0 : Number(found[1])
}

function Progress({ progress, onJump }: { progress: ScopeProgress; onJump(line: number): void }) {
  return (
    <>
      <section>
        <p className="overall">
          {m.plan.ofYourPlan(<strong>{percent(progress.overall)}</strong>)}
          {progress.daysLeft !== undefined && <span className="muted"> · {progress.daysLeft >= 0 ? m.plan.daysLeft(progress.daysLeft) : m.plan.daysPast(-progress.daysLeft)}</span>}
          {progress.wordsPerDay !== undefined && progress.wordsPerDay > 0 && <span className="muted"> · {m.plan.wordsPerDay(progress.wordsPerDay)}</span>}
        </p>
        {progress.goal !== '' && <p className="muted">{progress.goal}</p>}
        <ul className="meters">
          <Meter label={m.plan.words} {...progress.words} />
          <Meter label={m.plan.figures} {...progress.figures} />
          <Meter label={m.plan.tables} {...progress.tables} />
          <Meter label={m.plan.references} {...progress.references} />
        </ul>
        {progress.markers > 0 && <p className="muted">{m.plan.openMarkers(progress.markers)}</p>}
      </section>
      {progress.sections.length > 0 && (
        <section>
          <h3>{m.plan.sections}</h3>
          <ul className="sections">
            {progress.sections.map(section => (
              <li key={section.name}>
                <span>{section.name}</span>
                <span className="muted">
                  {section.isFound ? m.plan.sectionWords(section.words, section.target) : m.plan.noHeadingYet}
                  {section.stage !== undefined ? ` · ${section.stage}` : ''}
                  {section.markers > 0 ? ` · ${m.plan.markers(section.markers)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {progress.points.length > 0 && (
        <section>
          <h3>{m.plan.points}</h3>
          <ul className="points">
            {progress.points.map(point => {
              const line = lineOf(point.where)
              return (
                <li key={point.text}>
                  <span className={point.isTicked ? 'point-status covered' : `point-status ${point.status ?? 'open'}`}>{point.isTicked ? m.plan.tickedByYou : point.status === undefined ? m.plan.notChecked : m.plan[point.status]}</span>
                  <span>
                    {point.text}
                    {point.section !== undefined && <span className="muted"> ({point.section})</span>}
                  </span>
                  {(point.note !== undefined || line > 0) && (
                    <span className="muted">
                      {point.note}
                      {line > 0 && <> <button className="link" onClick={() => onJump(line)}>{m.plan.line(line)}</button></>}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {progress.checkedAt !== undefined && <p className="muted">{m.plan.lastChecked(when(progress.checkedAt))}</p>}
        </section>
      )}
    </>
  )
}

type ScopeProps = {
  view: ScopeView
  canCheck: boolean
  isChecking: boolean
  note: string
  onSave(text: string): Promise<boolean>
  /** Saves the plan from its fields. */
  onSavePlan(plan: ScopePlan): Promise<boolean>
  /** The headings of the document that are its sections, for taking them into the plan. */
  onHeadings(): Promise<string[]>
  onCheck(): void
  onJump(line: number): void
}

const STAGES: Stage[] = ['outline', 'draft', 'revised', 'final']
/** A whole number from a field, or nothing: an empty field is a target that is not set. */
const count = (value: string) => (value.trim() === '' || !(Number(value) > 0) ? undefined : Math.round(Number(value)))
/** `list` with the item at `at` moved by `by` places. */
const moved = <T,>(list: T[], at: number, by: number): T[] => {
  const next = [...list]
  const [item] = next.splice(at, 1)
  next.splice(at + by, 0, item!)
  return next
}

/** The four targets that are a number, as the fields name them. */
const TARGETS = ['words', 'figures', 'tables', 'references'] as const

/**
 * Making and changing the plan: a task with a beginning and an end, so a dialog, with a field for each
 * thing the plan says. It is kept as the markdown an author could have typed; a plan that says more than
 * the fields hold is edited as that text, so that nothing of it is lost.
 */
function PlanDialog({ view, onSave, onSavePlan, onHeadings, onClose }: { view: ScopeView; onSave(text: string): Promise<boolean>; onSavePlan(plan: ScopePlan): Promise<boolean>; onHeadings(): Promise<string[]>; onClose(): void }) {
  const t = m.plan
  const [asText, setAsText] = useState(!view.holdsAll)
  const [plan, setPlan] = useState<ScopePlan>(view.plan)
  const [text, setText] = useState(view.text !== '' ? view.text : language === 'de' ? view.templateDe : view.template)
  const isChanged = JSON.stringify(plan) !== JSON.stringify(view.plan)
  /** How many headings of the document were just taken into the sections; null before that was asked for. */
  const [taken, setTaken] = useState<number | null>(null)
  const set = (change: Partial<ScopePlan>) => setPlan({ ...plan, ...change })
  const section = (at: number, change: Partial<ScopePlan['sections'][number]>) => {
    const before = plan.sections[at]!
    const after = { ...before, ...change }
    // a point stays with its section when the section is renamed
    set({ sections: plan.sections.map((other, i) => (i === at ? after : other)), points: change.name === undefined ? plan.points : plan.points.map(point => (point.section === before.name ? { ...point, section: after.name } : point)) })
  }
  const point = (at: number, change: Partial<ScopePlan['points'][number]>) => set({ points: plan.points.map((other, i) => (i === at ? { ...other, ...change } : other)) })
  const names = plan.sections.map(one => one.name.trim()).filter(name => name !== '')
  /** A section's name is what the plan is read by: one of a kind, and without a colon. */
  const nameError = (name: string, at: number) => (name.includes(':') ? t.noColon : name.trim() !== '' && plan.sections.some((other, i) => i !== at && other.name.trim().toLowerCase() === name.trim().toLowerCase()) ? t.nameTwice : '')
  const hasError = plan.sections.some((one, at) => nameError(one.name, at) !== '')

  return (
    <Dialog title={t.yourPlan} onClose={onClose} className="plan-dialog">
      <form
        onSubmit={async e => {
          e.preventDefault()
          if (await (asText ? onSave(text) : onSavePlan({ ...plan, sections: plan.sections.filter(one => one.name.trim() !== ''), points: plan.points.filter(one => one.text.trim() !== '') }))) onClose()
        }}
      >
        <p className="muted">{t.planYours}</p>
        {asText ? (
          <>
            {!view.holdsAll && <p className="hint">{t.onlyAsText}</p>}
            <dl className="how">
              {t.howTo.map(([part, how]) => (
                <div key={part}>
                  <dt>{part}</dt>
                  <dd>{how}</dd>
                </div>
              ))}
            </dl>
            <textarea aria-label={t.planAsText} rows={16} value={text} onChange={e => setText(e.target.value)} spellCheck={false} />
          </>
        ) : (
          <>
            <label>
              {t.goal}
              <textarea rows={2} value={plan.goal} placeholder={t.goalExample} onChange={e => set({ goal: e.target.value })} />
            </label>
            <fieldset className="choices targets">
              <legend>{t.targets}</legend>
              <div className="row">
                {TARGETS.map(target => (
                  <label key={target}>
                    {t[target]}
                    <input type="number" min={0} inputMode="numeric" value={plan[target] ?? ''} onChange={e => set({ [target]: count(e.target.value) })} />
                  </label>
                ))}
                <label>
                  {t.deadline}
                  <input type="date" value={plan.deadline ?? ''} onChange={e => set({ deadline: e.target.value === '' ? undefined : e.target.value })} />
                </label>
              </div>
              <small className="muted">{t.targetsNote}</small>
            </fieldset>
            <fieldset className="choices rows">
              <legend>{t.sections}</legend>
              <small className="muted">{t.sectionsNote}</small>
              {plan.sections.map((one, at) => {
                const error = nameError(one.name, at)
                return (
                  <div key={at} className="plan-row" role="group" aria-label={t.sectionRow(at + 1)}>
                    <input aria-label={t.sectionName} aria-invalid={error !== ''} placeholder={t.sectionNameExample} value={one.name} onChange={e => section(at, { name: e.target.value })} />
                    <input aria-label={t.sectionWordsTarget} type="number" min={0} inputMode="numeric" placeholder={t.words} value={one.target ?? ''} onChange={e => section(at, { target: count(e.target.value) })} />
                    <select aria-label={t.stage} value={one.stage ?? ''} onChange={e => section(at, { stage: STAGES.find(stage => stage === e.target.value) })}>
                      <option value="">{t.noStage}</option>
                      {STAGES.map(stage => <option key={stage} value={stage}>{t.stages[stage]}</option>)}
                    </select>
                    <span className="plan-row-acts">
                      <button type="button" className="link" disabled={at === 0} aria-label={t.moveUp(one.name)} onClick={() => set({ sections: moved(plan.sections, at, -1) })}>↑</button>
                      <button type="button" className="link" disabled={at === plan.sections.length - 1} aria-label={t.moveDown(one.name)} onClick={() => set({ sections: moved(plan.sections, at, 1) })}>↓</button>
                      <button type="button" className="link" aria-label={t.removeRow(one.name)} onClick={() => set({ sections: plan.sections.filter((_, i) => i !== at), points: plan.points.map(other => (other.section === one.name ? { ...other, section: undefined } : other)) })}>{t.remove}</button>
                    </span>
                    {error !== '' && <small className="over" role="alert">{error}</small>}
                  </div>
                )
              })}
              <div className="row">
                <button type="button" onClick={() => set({ sections: [...plan.sections, { name: '' }] })}>{t.addSection}</button>
                <button
                  type="button"
                  className="link"
                  onClick={async () => {
                    // the headings the plan does not name yet, after those it has; empty rows give way
                    const have = plan.sections.map(one => one.name.trim().toLowerCase())
                    const fresh = (await onHeadings()).filter(name => !have.includes(name.trim().toLowerCase()))
                    setTaken(fresh.length)
                    if (fresh.length > 0) set({ sections: [...plan.sections.filter(one => one.name.trim() !== ''), ...fresh.map(name => ({ name: name.replace(/:/g, '') }))] })
                  }}
                >
                  {t.takeHeadings}
                </button>
                {taken !== null && <span className="muted" role="status">{t.headingsTaken(taken)}</span>}
              </div>
            </fieldset>
            <fieldset className="choices rows">
              <legend>{t.points}</legend>
              <small className="muted">{t.pointsNote}</small>
              {plan.points.map((one, at) => (
                <div key={at} className="plan-row point" role="group" aria-label={t.pointRow(at + 1)}>
                  <input aria-label={t.pointText} placeholder={t.pointExample} value={one.text} onChange={e => point(at, { text: e.target.value })} />
                  {names.length > 0 && (
                    <select aria-label={t.pointSection} value={one.section ?? ''} onChange={e => point(at, { section: e.target.value === '' ? undefined : e.target.value })}>
                      <option value="">{t.anySection}</option>
                      {names.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                  )}
                  <label className="check"><input type="checkbox" checked={one.isTicked} onChange={e => point(at, { isTicked: e.target.checked })} /> {t.tickedMyself}</label>
                  <span className="plan-row-acts">
                    <button type="button" className="link" aria-label={t.removeRow(one.text)} onClick={() => set({ points: plan.points.filter((_, i) => i !== at) })}>{t.remove}</button>
                  </span>
                </div>
              ))}
              <button type="button" onClick={() => set({ points: [...plan.points, { text: '', isTicked: false }] })}>{t.addPoint}</button>
            </fieldset>
          </>
        )}
        <div className="actions">
          {view.holdsAll && (
            <button type="button" className="link back" disabled={asText ? text !== view.text && view.text !== '' : isChanged} title={(asText ? text !== view.text && view.text !== '' : isChanged) ? t.saveBeforeSwitch : undefined} onClick={() => setAsText(!asText)}>
              {asText ? t.backToFields : t.editAsText}
            </button>
          )}
          <button type="button" onClick={onClose}>{t.cancel}</button>
          <button className="primary" type="submit" disabled={!asText && hasError}>{t.savePlan}</button>
        </div>
      </form>
    </Dialog>
  )
}

/** The author's plan and how far the text has come. */
export function ScopePanel({ view, canCheck, isChecking, note, onSave, onSavePlan, onHeadings, onCheck, onJump }: ScopeProps) {
  const [isEditing, setEditing] = useState(false)
  const hasPoints = (view.progress?.points.length ?? 0) > 0
  const edit = () => setEditing(true)
  const dialog = isEditing && <PlanDialog view={view} onSave={onSave} onSavePlan={onSavePlan} onHeadings={onHeadings} onClose={() => setEditing(false)} />

  return (
    <div className="scope">
      {dialog}
      {view.progress === null ? (
        <section>
          <p>{m.plan.noPlanYet}</p>
          <button className="primary" onClick={edit}>{view.text === '' ? m.plan.makePlan : m.plan.editPlan}</button>
        </section>
      ) : (
        <>
          <Progress progress={view.progress} onJump={onJump} />
          <section>
            <div className="row">
              <button onClick={edit}>{m.plan.editPlan}</button>
              <button onClick={onCheck} disabled={!canCheck || !hasPoints || isChecking} title={hasPoints ? undefined : m.plan.noPointsYet}>{m.plan.checkPoints}</button>
            </div>
            {isChecking && <Working>{m.plan.checking}</Working>}
            <p className="muted">{m.plan.checkExplained}</p>
            {note !== '' && <p className="state" role="status">{note}</p>}
          </section>
        </>
      )}
    </div>
  )
}
