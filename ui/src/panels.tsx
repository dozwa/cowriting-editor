import { createContext, useContext, useEffect, useRef, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { AiTextRow, Attached, Conversations, ExternalUse, LogView, NewAttachment, PartyView, ThreadMessage, TurnRow, Use } from './api'
import { Dialog } from './dialogs'
import { Sprite } from './experts'
import type { Live } from './App'
import { m } from './i18n'
import { linkLines, USE_LABELS, when } from './text'
import { More } from './more'
import { Confirmed } from './parts'

type Node = { type: string; children?: Node[]; data?: { hProperties?: Record<string, unknown> } }

/** The words of a part of an answer, without its marks. */
const said = (node: Node & { value?: string }): string => node.value ?? (node.children ?? []).map(said).join('')

/** "Questions for the author", as the experts' reviews head that part, in the languages the editor speaks; a number before it does not matter. */
const QUESTIONS = /^\W*(\d+[.)]\s*)?(questions?\s+(for|to)\s+the\s+authors?|(fragen|rückfragen)\s+an\s+(den|die)\s+(autor|verfasser)\w*)/i
/** A paragraph that is one point of several: it begins with its number in bold, as a review writes its main concerns. */
const NUMBERED = /^\d+[.)]\s+\S/

/**
 * Numbers the hints of an answer: every list item and every row of a table below its head, in the order they are
 * written, and after them the paragraphs that begin with a bold number, which is how a review often writes its main
 * concerns. (Counted last, so that the ticks set before paragraphs were counted stay on their hints.)
 * What stands under "Questions for the author" is no hint: a question is answered, not ticked off.
 */
function numberHints() {
  return (tree: Node) => {
    let n = 0
    const numbered: Node[] = []
    const set = (node: Node, name: string, value: unknown) => {
      node.data = { ...node.data, hProperties: { ...node.data?.hProperties, [name]: value } }
    }
    const number = (node: Node) => {
      set(node, 'data-hint', n)
      n += 1
    }
    const isTitle = (node: Node) => (node.type === 'heading' || node.type === 'paragraph') && said(node).length < 90 && QUESTIONS.test(said(node))
    /** A list of questions: its items are marked as such, down through what is nested in them. */
    const asked = (node: Node) => {
      if (node.type === 'listItem') set(node, 'data-question', true)
      node.children?.forEach(asked)
    }
    const walk = (node: Node, isInItem: boolean) => {
      if (node.type === 'table') node.children?.slice(1).forEach(number)
      if (node.type === 'paragraph' && !isInItem && node.children?.[0]?.type === 'strong' && NUMBERED.test(said(node.children[0]))) numbered.push(node)
      // the part of the questions reaches from its title to the next heading
      let isAsking = false
      for (const child of node.children ?? []) {
        if (child.type === 'heading') isAsking = false
        if (isTitle(child)) isAsking = true
        else if (child.type === 'list' && isAsking) asked(child)
        else if (child.type === 'listItem' && child.children?.[0] !== undefined && isTitle(child.children[0])) {
          // "3. Questions for the author" as an item of a list, with the questions nested in it
          child.children.slice(1).forEach(asked)
          child.children.forEach(part => part.type !== 'list' && walk(part, true))
        } else {
          if (child.type === 'listItem') number(child)
          walk(child, isInItem || child.type === 'listItem')
        }
      }
    }
    walk(tree, false)
    numbered.forEach(number)
  }
}

/** Which hints of an answer are done, and what a tick does. */
type Marks = { done: number[]; onChange(done: number[]): void }

/** What the parts of an answer need to know while they are drawn: where a line mention jumps, and the ticks. */
const AnswerContext = createContext<{ onJump(line: number): void; marks?: Marks; answering?: Answering }>({ onJump: () => {} })

/** What an answer to one of the AI's questions is kept with: whose briefing it goes into, and the saving. */
type Answering = { name: string; onAnswer(question: string, answer: string): Promise<boolean> }

/**
 * A question the AI asks the author. It is answered, not ticked off: the answer goes into what this expert is told
 * about the document (its briefing), where the author sees and can change it, and holds from the next review on.
 */
function Question({ className, children }: { className: string; children: React.ReactNode }) {
  const { answering } = useContext(AnswerContext)
  const asked = useRef<HTMLSpanElement>(null)
  const [answer, setAnswer] = useState<string | null>(null)
  const [isKept, setKept] = useState(false)
  if (answering === undefined) return <li className={className}>{children}</li>
  return (
    <li className={className}>
      <span ref={asked}>{children}</span>{' '}
      {answer === null && !isKept && <button className="link" onClick={() => setAnswer('')}>{m.panels.answerQuestion}</button>}
      {isKept && <Confirmed stays>{m.panels.answerKept(answering.name)}</Confirmed>}
      {answer !== null && (
        <form
          className="answer-question"
          onSubmit={async e => {
            e.preventDefault()
            if (answer.trim() === '') return
            if (await answering.onAnswer((asked.current?.textContent ?? '').trim(), answer.trim())) {
              setAnswer(null)
              setKept(true)
            }
          }}
        >
          <textarea aria-label={m.panels.yourAnswer} rows={2} autoFocus value={answer} onChange={e => setAnswer(e.target.value)} />
          <small className="muted">{m.panels.answerGoesTo(answering.name)}</small>
          <div className="row">
            <button type="submit" disabled={answer.trim() === ''}>{m.panels.keepAnswer}</button>
            <button type="button" className="link" onClick={() => setAnswer(null)}>{m.panels.cancelAnswer}</button>
          </div>
        </form>
      )}
    </li>
  )
}

const hintOf = (props: object) => (props as { 'data-hint'?: number })['data-hint']

/** The box that ticks one hint off. */
function HintBox({ hint }: { hint: number }) {
  const { marks } = useContext(AnswerContext)
  if (marks === undefined) return null
  const isDone = marks.done.includes(hint)
  return <input type="checkbox" className="hint-done" aria-label={m.panels.hintDone(hint + 1)} checked={isDone} onChange={() => marks.onChange(isDone ? marks.done.filter(n => n !== hint) : [...marks.done, hint])} />
}

// The parts of an answer that are drawn in the editor's own way. They are made once, not with every
// drawing: otherwise a tick would build the whole answer anew and the box just ticked would lose the cursor.
const ANSWER_PARTS: Components = {
  a({ href, children }) {
    const { onJump } = useContext(AnswerContext)
    const line = /^#line-(\d+)$/.exec(href ?? '')
    if (line !== null) return <button className="link" onClick={() => onJump(Number(line[1]))}>{children}</button>
    // the window opens no web pages: an address is shown, not followed
    return <span className="address" title={href}>{children}</span>
  },
  li({ children, className, ...props }) {
    const { marks } = useContext(AnswerContext)
    const hint = hintOf(props)
    if ((props as { 'data-question'?: boolean })['data-question'] === true) return <Question className={[className, 'question'].filter(Boolean).join(' ')}>{children}</Question>
    if (marks === undefined || hint === undefined) return <li className={className}>{children}</li>
    return <li data-hint={hint} className={[className, 'tick', marks.done.includes(hint) ? 'done' : ''].filter(Boolean).join(' ')}><HintBox hint={hint} />{children}</li>
  },
  p({ children, ...props }) {
    const { marks } = useContext(AnswerContext)
    const hint = hintOf(props)
    if (marks === undefined || hint === undefined) return <p>{children}</p>
    return <p data-hint={hint} className={marks.done.includes(hint) ? 'tick done' : 'tick'}><HintBox hint={hint} />{children}</p>
  },
  tr({ children, ...props }) {
    const { marks } = useContext(AnswerContext)
    const hint = hintOf(props)
    if (marks === undefined) return <tr>{children}</tr>
    // the head of the table gets an empty cell above the boxes
    if (hint === undefined) return <tr><th className="hint-box" />{children}</tr>
    return <tr data-hint={hint} className={marks.done.includes(hint) ? 'done' : undefined}><td className="hint-box"><HintBox hint={hint} /></td>{children}</tr>
  },
}
const ANSWER_PLUGINS = [remarkGfm, numberHints]

/**
 * An AI answer as markdown; mentions of a line jump there in the editor. Raw HTML in an answer is shown as text, never run.
 * With `marks`, every list item and table row has a box to tick it off as done: a help for going through a long answer.
 */
function Answer({ text, onJump, marks, answering }: { text: string; onJump(line: number): void; marks?: Marks; answering?: Answering }) {
  const body = useRef<HTMLDivElement>(null)
  const [total, setTotal] = useState(0)
  // the boxes are there once the answer is in the log; an answer still being written has none
  const hasBoxes = marks !== undefined
  useEffect(() => setTotal(body.current?.querySelectorAll('[data-hint]').length ?? 0), [text, hasBoxes])
  return (
    <div className="answer" ref={body}>
      <AnswerContext.Provider value={{ onJump, marks, answering }}>
        <Markdown remarkPlugins={ANSWER_PLUGINS} components={ANSWER_PARTS}>
          {linkLines(text)}
        </Markdown>
      </AnswerContext.Provider>
      {marks !== undefined && total > 0 && (
        <p className="hints-done muted">
          {m.panels.hintsDone(marks.done.filter(n => n < total).length, total)}{' '}
          {marks.done.length < total && <button className="link" onClick={() => marks.onChange(Array.from({ length: total }, (_, n) => n))}>{m.panels.markAll}</button>}{' '}
          {marks.done.length > 0 && <button className="link" onClick={() => marks.onChange([])}>{m.panels.unmarkAll}</button>}
        </p>
      )}
    </div>
  )
}

/** The four choices under an AI input, or the choice the author made. */
export function Classify({ turn, onAnnotate }: { turn: Pick<TurnRow, 'id' | 'use' | 'note'>; onAnnotate(id: string, use: Use, note: string): void }) {
  const [note, setNote] = useState(turn.note)
  // a choice can be made again: the log keeps both, and the later one counts
  const [isChanging, setChanging] = useState(false)
  if (turn.use !== '' && !isChanging) {
    return (
      <p className="classified">
        {USE_LABELS[turn.use].button} <span className="muted">· {USE_LABELS[turn.use].meaning}{turn.note !== '' ? ` · ${m.panels.quoted(turn.note)}` : ''}</span>{' '}
        <button className="link" aria-label={m.panels.changeChoiceOf(USE_LABELS[turn.use].button)} onClick={() => setChanging(true)}>{m.panels.changeChoice}</button>
      </p>
    )
  }
  return (
    <div className="classify">
      <p className="muted">
        {m.panels.whatDidYouDo} {isChanging && <button className="link" onClick={() => setChanging(false)}>{m.panels.keepChoice}</button>}
      </p>
      <div className="row">
        {(Object.keys(USE_LABELS) as Use[]).map(use => (
          <button key={use} title={USE_LABELS[use].meaning} onClick={() => onAnnotate(turn.id, use, note)}>
            {USE_LABELS[use].button}
          </button>
        ))}
      </div>
      <input aria-label={m.panels.commentOnInput} placeholder={m.panels.commentPlaceholder} value={note} onChange={e => setNote(e.target.value)} />
    </div>
  )
}

type AskProps = {
  thread: ThreadMessage[]
  live: Live | null
  turns: TurnRow[]
  isReady: boolean
  /** Said above the question field: an untested model, a model without tools. */
  notice: string
  party: PartyView | null
  onAsk(text: string, replyTo: string | null, persona: string | null, command?: string): void
  onAnnotate(id: string, use: Use, note: string): void
  /** The hints ticked off as done, by answer, and what a tick does. */
  marks: Record<string, number[]>
  onMark(id: string, done: number[]): void
  /** Keeps the author's answer to a question of this expert ('' for the assistant) in the briefing; says whether it was kept. */
  onAnswerQuestion(persona: string, question: string, answer: string): Promise<boolean>
  onJump(line: number): void
  onNew(): void
  /** Ends the answer that is coming in. */
  onStop(): void
  onSettings(): void
}

/**
 * The ready-made requests; what each tells the AI is in the core (`crates/core/src/actions.rs`).
 * The texts are read when they are used, so they follow the language. Explain has no question of its own.
 */
export const ACTIONS: { id: string; label: string; hint: string; request: string }[] = [
  { id: 'feedback', get label() { return m.panels.feedback }, get hint() { return m.panels.feedbackHint }, get request() { return m.panels.feedbackRequest } },
  { id: 'socratic', get label() { return m.panels.socratic }, get hint() { return m.panels.socraticHint }, get request() { return m.panels.socraticRequest } },
  { id: 'structure', get label() { return m.panels.structure }, get hint() { return m.panels.structureHint }, get request() { return m.panels.structureRequest } },
  { id: 'language', get label() { return m.panels.language }, get hint() { return m.panels.languageHint }, get request() { return m.panels.languageRequest } },
  { id: 'explain', get label() { return m.panels.explain }, get hint() { return m.panels.explainHint }, request: '' },
  { id: 'consistency', get label() { return m.panels.consistency }, get hint() { return m.panels.consistencyHint }, get request() { return m.panels.consistencyRequest } },
]

export function AskPanel({ thread, live, turns, isReady, notice, party, onAsk, onAnnotate, marks, onMark, onAnswerQuestion, onJump, onNew, onStop, onSettings }: AskProps) {
  const [text, setText] = useState('')
  /** The ready-made request that was clicked with nothing typed, though it needs something to go on. */
  const [needs, setNeeds] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const byId = new Map(turns.map(t => [t.id, t]))
  const last = thread[thread.length - 1]
  const isReply = thread.length > 0
  const [asked, setAsked] = useState('')
  const expertOf = (id: string) => party?.experts.find(e => e.id === id)
  // a reply goes to whoever spoke last in the thread
  const inThread = [...thread].reverse().find(message => message.role === 'ai')?.persona ?? ''
  const to = isReply ? inThread : asked
  const toName = to === '' ? '' : (expertOf(to)?.name ?? to)

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' })
    // also once the log knows the new turn: its choices appear under the answer
  }, [thread, live?.text, turns.length])

  const send = () => {
    const question = text.trim()
    if (question === '' || live !== null) return
    onAsk(question, isReply && last !== undefined ? last.id : null, to === '' ? null : to)
    setText('')
  }

  /** An action button: what is typed narrows it; with nothing typed it asks its own question. */
  const start = (action: (typeof ACTIONS)[number]) => {
    const typed = text.trim()
    if (live !== null) return
    // nothing to ask with: the reason is said at the field, not left to a greyed button's tooltip
    if (typed === '' && action.request === '') return setNeeds(action.id)
    onAsk(typed === '' ? action.request : typed, null, null, action.id)
    setText('')
  }

  return (
    <div className="ask">
      <div className="messages">
        {thread.length === 0 && live === null && (
          <div className="hint">
            <p>{m.panels.askHint}</p>
            <p className="muted">{m.panels.askRules}</p>
          </div>
        )}
        {thread.map((message, i) => {
          const turn = byId.get(message.id)
          // one turn can be two messages (a reply and its answer): the choices go under the answer
          const isAnswer = message.role === 'ai'
          return (
            <article key={`${message.id}-${i}`} className={message.role}>
              <h3>
                {isAnswer && expertOf(message.persona) !== undefined && party !== null && <Sprite expert={expertOf(message.persona)!} shared={party.sharedPalette} size={20} />}
                {message.role === 'author' ? m.panels.you : message.persona === '' ? m.panels.assistant : (expertOf(message.persona)?.name ?? message.who)} <span className="muted">{when(message.ts)}</span>
                {isAnswer && turn?.isAiText && <span className="flag" title={m.panels.aiTextInAnswer}>{m.panels.aiText}</span>}
              </h3>
              {isAnswer ? <Answer text={message.text} onJump={onJump} marks={turn === undefined ? undefined : { done: marks[message.id] ?? [], onChange: done => onMark(message.id, done) }} answering={turn === undefined ? undefined : { name: message.persona === '' ? m.panels.everyExpert : (expertOf(message.persona)?.name ?? message.who), onAnswer: (question, answer) => onAnswerQuestion(message.persona, question, answer) }} /> : <p className="said">{message.text}</p>}
              {isAnswer && turn !== undefined && <Classify key={turn.id + turn.use} turn={turn} onAnnotate={onAnnotate} />}
            </article>
          )
        })}
        {live !== null && (
          <>
            <article className="author">
              <h3>{m.panels.you}</h3>
              <p className="said">{live.asked}</p>
            </article>
            <article className="ai" aria-busy="true">
              <h3>{live.who}</h3>
              {live.steps.map((step, i) => (
                <p key={i} className="step">{step}</p>
              ))}
              {live.text === '' ? <p className="muted" role="status">{m.panels.thinking}</p> : <Answer text={live.text} onJump={onJump} />}
            </article>
          </>
        )}
        <div ref={end} />
      </div>
      {!isReady ? (
        <p className="hint">
          {m.panels.setUpFirst(<button className="link" onClick={onSettings}>{m.panels.openSettings}</button>)}
        </p>
      ) : (
        <form
          className="composer"
          onSubmit={e => {
            e.preventDefault()
            send()
          }}
        >
          {notice !== '' && <p className="notice" role="note">{notice}</p>}
          <textarea
            aria-label={isReply ? m.panels.replyField : m.panels.askField}
            placeholder={isReply ? m.panels.replyPlaceholder(toName) : m.panels.askPlaceholder(toName)}
            rows={3}
            value={text}
            onChange={e => (setText(e.target.value), setNeeds(''))}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send()
            }}
          />
          {!isReply && to === '' && (
            <div className="actions" role="group" aria-label={m.panels.readyMade}>
              {ACTIONS.map(action => (
                <button key={action.id} type="button" title={action.hint} disabled={live !== null} onClick={() => start(action)}>
                  {action.label}
                </button>
              ))}
            </div>
          )}
          {needs !== '' && <p className="hint" role="status">{m.panels.needsText(ACTIONS.find(action => action.id === needs)?.label ?? '')}</p>}
          <div className="row">
            <button className="primary" type="submit" disabled={live !== null || text.trim() === ''}>
              {live !== null ? m.panels.answering : isReply ? m.panels.reply : m.panels.ask}
            </button>
            {live !== null && <button type="button" onClick={onStop}>{m.panels.stop}</button>}
            {isReply && live === null && <button type="button" onClick={onNew}>{m.panels.newQuestion}</button>}
            {!isReply && party !== null && (
              <select aria-label={m.panels.whoToAsk} value={asked} onChange={e => setAsked(e.target.value)}>
                <option value="">{m.panels.assistant}</option>
                {party.experts.filter(e => e.isMember).map(e => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            )}
            <span className="spacer" />
            <span className="muted">{m.panels.whatIsSent}</span>
          </div>
        </form>
      )}
    </div>
  )
}

/** One passage of AI text in the document, with the author's comment on it. */
function AiTextItem({ row, onOpen, onJump, onComment }: { row: AiTextRow; onOpen(id: string): void; onJump(line: number): void; onComment(id: string, note: string): void }) {
  const [note, setNote] = useState(row.note)
  return (
    <li>
      <span className="top">
        <span className="flag">{row.kind === 'correction' ? m.panels.languageCorrection : m.panels.aiText}</span>
        <span>
          {row.source === 'paste' ? m.panels.pasted : m.panels.typed} · {m.panels.words(row.words)} · {row.match === 'exact' ? m.panels.wordForWord : m.panels.closeToAnswer}
        </span>
        <span className="muted">{when(row.ts)}</span>
      </span>
      <span className="quote">{m.panels.quoted(row.excerpt)}</span>
      <span className="muted">
        {row.stillInText ? m.panels.stillInText : m.panels.noLongerInText}
        {row.stillInText && row.line > 0 && (
          <>
            {' · '}
            <button className="link" onClick={() => onJump(row.line)}>{m.panels.line(row.line)}</button>
          </>
        )}
        {' · '}
        {row.outside !== '' ? m.panels.fromKeptChat(row.outside, m.panels.quoted(row.asked)) : m.panels.fromAnswerTo(<button className="link" onClick={() => onOpen(row.turn)}>{m.panels.quoted(row.asked)}</button>)}
      </span>
      <span className="row">
        <input aria-label={m.panels.commentOnPassage(row.excerpt.slice(0, 40))} placeholder={m.panels.commentForDisclosure} value={note} onChange={e => setNote(e.target.value)} />
        <button onClick={() => onComment(row.id, note)} disabled={note.trim() === row.note.trim()}>{m.panels.save}</button>
      </span>
    </li>
  )
}

const NOTHING_STATED: ExternalUse = { id: '', tool: '', model: '', date: '', purpose: '', material: '', result: '', checked: '', attachments: [], add: [] }

/** How the author gets at the files of other tools: choose one, and see what it holds. */
export type ChatFiles = { pick(): Promise<string | null>; read(path: string): Promise<Conversations> }

/** A kept chat or file in a few words. */
function attachedName(kept: Attached): string {
  const t = m.panels
  if (kept.kind === 'chat') return t.keptChat(kept.title, t.chatForms[kept.from] ?? kept.from, kept.turns)
  return kept.kind === 'text' ? t.keptText : t.keptFile(kept.title === '' ? kept.file : kept.title)
}

/** A new chat or file, before the statement is saved. */
function addedName(added: NewAttachment, files: Record<string, Conversations>): string {
  const t = m.panels
  if (added.kind === 'text') return t.keptText
  const name = files[added.path]?.name ?? added.path
  return added.kind === 'file' ? t.keptFile(name) : t.chatsFrom(added.conversations.length, name)
}

/** The form for AI use outside the editor: the tool and what it was for, and the rest only where it matters. */
function ExternalDialog({ start, chats, onSave, onClose }: { start: ExternalUse; chats: ChatFiles; onSave(stated: ExternalUse): Promise<boolean>; onClose(): void }) {
  const [stated, setStated] = useState(start)
  /** The file the author is choosing conversations from, and the ones ticked. */
  const [offered, setOffered] = useState<{ path: string; found: Conversations; chosen: number[] } | null>(null)
  const [seen, setSeen] = useState<Record<string, Conversations>>({})
  const [pasted, setPasted] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const t = m.panels
  const field = (key: 'tool' | 'model' | 'purpose' | 'material' | 'result' | 'checked', label: string, example = '', rows = 0) => (
    <label>
      {label}
      {rows > 0 ? <textarea rows={rows} value={stated[key]} placeholder={example} onChange={e => setStated({ ...stated, [key]: e.target.value })} /> : <input value={stated[key]} placeholder={example} onChange={e => setStated({ ...stated, [key]: e.target.value })} />}
    </label>
  )
  const add = (added: NewAttachment) => setStated(now => ({ ...now, add: [...now.add, added] }))
  const choose = async () => {
    try {
      const path = await chats.pick()
      if (path === null) return
      const found = await chats.read(path)
      setSeen(now => ({ ...now, [path]: found }))
      setProblem('')
      if (found.form !== '') setOffered({ path, found, chosen: found.list.length === 1 ? [0] : [] })
      else if (found.canKeepAsFile) add({ kind: 'file', path })
      else setProblem(t.tooLargeToKeep(found.name))
    } catch (e) {
      setProblem(String(e))
    }
  }
  return (
    <Dialog title={start.id === '' ? t.externalTitle : t.externalEditTitle} onClose={onClose}>
      <p>{t.externalIntro}</p>
      <div className="row">
        {field('tool', t.externalTool, t.externalToolExample)}
        {field('model', t.externalModel)}
      </div>
      {field('purpose', t.externalPurpose, t.externalPurposeExample, 2)}
      <label>
        {t.externalDate}
        <input value={stated.date} placeholder="2026-11-24" onChange={e => setStated({ ...stated, date: e.target.value })} />
        <small>{t.externalDateHint}</small>
      </label>
      {field('material', t.externalMaterial, t.externalMaterialExample, 2)}
      {field('result', t.externalResult, '', 2)}
      {field('checked', t.externalChecked, '', 2)}
      <section className="kept" aria-label={t.keptHeading}>
        <h3>{t.keptHeading}</h3>
        <More stays guide="The-AI-log" more={t.keptExplainedMore}>{t.keptExplained}</More>
        {(stated.attachments.length > 0 || stated.add.length > 0) && (
          <ul>
            {stated.attachments.map(kept => (
              <li key={kept.file}>
                <span>{attachedName(kept)}{kept.state !== 'intact' && <em className="warn"> {kept.state === 'changed' ? t.keptChanged : t.keptMissing}</em>}</span>
                <button className="link" aria-label={t.takeAwayThis(attachedName(kept))} onClick={() => setStated({ ...stated, attachments: stated.attachments.filter(other => other.file !== kept.file) })}>{t.takeAway}</button>
              </li>
            ))}
            {stated.add.map((added, at) => (
              <li key={`new-${at}`}>
                <span>{addedName(added, seen)} <span className="muted">{t.keptOnSave}</span></span>
                <button className="link" aria-label={t.takeAwayThis(addedName(added, seen))} onClick={() => setStated({ ...stated, add: stated.add.filter((_, other) => other !== at) })}>{t.takeAway}</button>
              </li>
            ))}
          </ul>
        )}
        {offered !== null && (
          <fieldset className="choices">
            <legend>{t.chooseChats(offered.found.name, t.chatForms[offered.found.form] ?? offered.found.form)}</legend>
            <div className="list">
              {offered.found.list.map(chat => (
                <label className="check" key={chat.index}>
                  <input type="checkbox" checked={offered.chosen.includes(chat.index)} onChange={e => setOffered({ ...offered, chosen: e.target.checked ? [...offered.chosen, chat.index].sort((a, b) => a - b) : offered.chosen.filter(other => other !== chat.index) })} />{' '}
                  {t.chatOffered(chat.title, chat.date, chat.turns)}
                </label>
              ))}
            </div>
            <div className="row">
              <button disabled={offered.chosen.length === 0} onClick={() => (add({ kind: 'chats', path: offered.path, conversations: offered.chosen }), setOffered(null))}>{t.keepChosen(offered.chosen.length)}</button>
              <button onClick={() => setOffered(null)}>{t.keepNone}</button>
            </div>
          </fieldset>
        )}
        {pasted !== null && (
          <>
            <label>
              {t.pasteChat}
              <textarea rows={6} value={pasted} placeholder={t.pasteChatExample} onChange={e => setPasted(e.target.value)} />
              <small>{t.pasteChatHint}</small>
            </label>
            <div className="row">
              <button disabled={pasted.trim() === ''} onClick={() => (add({ kind: 'text', text: pasted }), setPasted(null))}>{t.keepPasted}</button>
              <button onClick={() => setPasted(null)}>{t.keepNone}</button>
            </div>
          </>
        )}
        {offered === null && pasted === null && (
          <div className="row">
            <button onClick={() => void choose()}>{t.addFile}</button>
            <button onClick={() => setPasted('')}>{t.addPasted}</button>
          </div>
        )}
        {problem !== '' && <p className="error" role="alert">{problem}</p>}
      </section>
      <div className="row end">
        <button onClick={onClose}>{m.dialogs.pictureCancel}</button>
        <button className="primary" disabled={stated.tool.trim() === '' || stated.purpose.trim() === '' || offered !== null || pasted !== null} onClick={async () => (await onSave(stated)) && onClose()}>{start.id === '' ? t.externalSave : t.externalSaveEdit}</button>
      </div>
    </Dialog>
  )
}

/** What the author stated about other AI tools, and the way to state more. */
function External({ rows, chats, onSave, onWithdraw, onAnnotate }: { rows: ExternalUse[]; chats: ChatFiles; onSave(stated: ExternalUse): Promise<boolean>; onWithdraw(id: string): void; onAnnotate(id: string, use: Use, note: string): void }) {
  const [editing, setEditing] = useState<ExternalUse | null>(null)
  const t = m.panels
  return (
    <section className="external">
      <h3>{t.externalHeading}</h3>
      <More guide="The-AI-log" more={t.externalExplainedMore}>{t.externalExplained}</More>
      {rows.length > 0 && (
        <ul>
          {rows.map(row => (
            <li key={row.id}>
              <div className="top">
                <strong>{row.tool}</strong>
                {row.model !== '' && <span className="muted">{row.model}</span>}
                {row.date !== '' && <span className="muted">{row.date}</span>}
              </div>
              <p>{row.purpose}</p>
              {row.material !== '' && <p className="muted">{t.externalMaterialLabel} {row.material}</p>}
              {row.result !== '' && <p className="muted">{t.externalResultLabel} {row.result}</p>}
              {row.checked !== '' && <p className="muted">{t.externalCheckedLabel} {row.checked}</p>}
              {row.attachments.length > 0 && (
                <p className="attached">
                  {t.keptLabel} {row.attachments.map(attachedName).join('; ')}
                  {row.attachments.some(kept => kept.state !== 'intact') && <em className="warn"> {t.keptNotAsLogged}</em>}
                </p>
              )}
              {/* a kept chat is classified like an answer of the editor's own AI, as one whole; a file that is no chat is not */}
              {row.attachments.filter(kept => kept.kind !== 'file').map(kept => (
                <div className="kept-use" key={kept.file} role="group" aria-label={attachedName(kept)}>
                  <p className="muted">{attachedName(kept)}</p>
                  <Classify key={kept.file + kept.use} turn={{ id: `external:${kept.file}`, use: kept.use, note: kept.note }} onAnnotate={onAnnotate} />
                </div>
              ))}
              <div className="row">
                <button className="link" aria-label={t.externalEditFor(row.tool)} onClick={() => setEditing({ ...row, add: [] })}>{t.externalEdit}</button>
                <button className="link" aria-label={t.externalWithdrawFor(row.tool)} onClick={() => onWithdraw(row.id)}>{t.externalWithdraw}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => setEditing(NOTHING_STATED)}>{t.externalAdd}</button>
      {rows.length > 0 && <More stays guide="The-AI-log" more={t.externalKeptMore}>{t.externalKept}</More>}
      {editing !== null && <ExternalDialog start={editing} chats={chats} onSave={onSave} onClose={() => setEditing(null)} />}
    </section>
  )
}

type LogProps = { log: LogView; onOpen(id: string): void; onJump(line: number): void; onComment(id: string, note: string): void; chats: ChatFiles; onExternal(stated: ExternalUse): Promise<boolean>; onWithdraw(id: string): void; onAnnotate(id: string, use: Use, note: string): void }

export function LogPanel({ log, onOpen, onJump, onComment, chats, onExternal, onWithdraw, onAnnotate }: LogProps) {
  const { stats } = log
  const external = <External rows={log.external} chats={chats} onSave={onExternal} onWithdraw={onWithdraw} onAnnotate={onAnnotate} />
  // text from a chat the author kept can be found in the document before anything was asked here
  if (log.turns.length === 0 && log.guard.length === 0 && log.aiText.length === 0) {
    return (
      <div className="log">
        <p className="hint">{m.panels.nothingLogged}</p>
        {external}
      </div>
    )
  }
  // what waits for the author comes first
  const turns = [...log.turns.filter(t => t.isOpen), ...log.turns.filter(t => !t.isOpen)]
  return (
    <div className="log">
      <p className="summary">
        {m.panels.summary(stats.turns, stats.unannotated, stats.aiText, log.aiText.length)}
      </p>
      <ul>
        {turns.map(turn => (
          <li key={turn.id}>
            <button className="turn" onClick={() => onOpen(turn.id)}>
              <span className="top">
                <span className={turn.isOpen ? 'use open' : 'use'}>{turn.use === '' ? (turn.isOpen ? m.panels.toClassify : m.panels.noChoiceNeeded) : USE_LABELS[turn.use].button}</span>
                {turn.isAiText && <span className="flag">{m.panels.aiText}</span>}
                {turn.who !== '' && <span className="by">{turn.who}</span>}
                <span className="muted">{when(turn.ts)}</span>
              </span>
              <span className="asked">{turn.replyTo !== null ? '↳ ' : ''}{turn.asked}</span>
              <span className="muted excerpt">{turn.excerpt}</span>
            </button>
          </li>
        ))}
      </ul>
      {log.aiText.length > 0 && (
        <>
          <h3>{m.panels.aiTextHeading}</h3>
          <More guide="AI-text-in-your-document" more={m.panels.aiTextExplainedMore}>{m.panels.aiTextExplained}</More>
          <ul className="ai-text">
            {log.aiText.map(row => (
              <AiTextItem key={`${row.id}-${row.note}`} row={row} onOpen={onOpen} onJump={onJump} onComment={onComment} />
            ))}
          </ul>
        </>
      )}
      {log.guard.length > 0 && (
        <>
          <h3>{m.panels.refusedHeading}</h3>
          <ul className="guard">
            {log.guard.map((row, i) => (
              <li key={i}>
                <span className="muted">{when(row.ts)}</span> {row.refused ? row.input : `${row.tool}: ${row.files.join(', ')}`}
              </li>
            ))}
          </ul>
          <p className="muted stays">{m.panels.nothingChanged}</p>
        </>
      )}
      {external}
    </div>
  )
}
