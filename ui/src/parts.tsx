import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { m } from './i18n'

/*
 * The forms a thing in the window takes, each built once (docs/INTERFACE.md): the dialog for a task
 * with a beginning and an end, the message for the outcome of something the author started, the sign
 * of work for whatever takes longer than a second, the short confirmation for what worked and needs nothing more. `More` (more.tsx) is the second level of an
 * explanation. A place in the window uses these and builds no form of its own.
 */

/** `mayClose` is asked when Escape is pressed; saying no keeps the dialog open. */
export function Dialog({ title, onClose, mayClose, className, children }: { title: string; onClose(): void; mayClose?: () => boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    // jsdom has no showModal; the dialog is then simply shown
    if (ref.current !== null && !ref.current.open) ref.current.showModal?.()
    // opening puts the focus on the first control; in a dialog longer than the window that may be
    // at its end, so there the title takes the focus and the dialog is read from the top
    const dialog = ref.current
    if (dialog !== null && dialog.scrollHeight > dialog.clientHeight) {
      dialog.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
      dialog.scrollTop = 0
    }
  }, [])
  // Escape closes, unless the dialog says no. The key is handled here as well as by the web view's own
  // dialog, so that it does not depend on the web view; both ways end here, and one press counts once.
  const pressed = useRef(0)
  const escape = (e: { preventDefault(): void; timeStamp: number }) => {
    e.preventDefault()
    if (e.timeStamp - pressed.current < 100) return
    pressed.current = e.timeStamp
    if (mayClose === undefined || mayClose()) onClose()
  }
  // drawn at the window's own level: a dialog opened from the side panel is not styled or sized as a part of it
  return createPortal(
    <dialog ref={ref} className={className} open={typeof HTMLDialogElement.prototype.showModal !== 'function' ? true : undefined} onClose={onClose} onCancel={escape} onKeyDown={e => e.key === 'Escape' && !e.defaultPrevented && escape(e)} aria-label={title}>
      <h2 tabIndex={-1}>{title}</h2>
      {children}
    </dialog>,
    document.body,
  )
}

/**
 * The message for something that worked and has a next step: it stays until it is closed, says in its
 * title what was done, in the words of the button that did it, and offers the next step as buttons.
 * An error is never shown this way: it stays where it happened, marked as an error.
 */
export function Done({ title, actions, onClose, children }: { title: string; /** The next steps, as buttons; "Close" is added after them. */ actions?: ReactNode; onClose(): void; children: ReactNode }) {
  return (
    <Dialog title={title} onClose={onClose} className="done">
      <svg className="done-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.2 5.2L20 6.5" /></svg>
      <div role="status">{children}</div>
      <div className="actions">
        {actions}
        <button className="primary" onClick={onClose}>{m.shared.close}</button>
      </div>
    </Dialog>
  )
}

/**
 * The short confirmation for something that worked and needs nothing more ("Copied."): the tick in
 * green beside a few words, said to a screen reader, and gone by itself after a moment. With `stays`
 * it is kept, for a confirmation that also says something to read (where a file went, what was found).
 * An error is never shown this way.
 */
export function Confirmed({ children, onGone, stays = false }: { children: ReactNode; /** Takes it away again; called after a moment. */ onGone?: () => void; stays?: boolean }) {
  const gone = useRef(onGone)
  gone.current = onGone
  useEffect(() => {
    if (stays) return
    const waiting = window.setTimeout(() => gone.current?.(), 4000)
    return () => window.clearTimeout(waiting)
  }, [stays])
  return (
    <span className="confirmed" role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.2 5.2L20 6.5" /></svg>
      {children}
    </span>
  )
}

/**
 * The sign that something is at work: a moving line, what is being done in words, how far it is where
 * that can be counted, and a way to stop it where it may take long. A greyed button alone says
 * "cannot be used", not "at work".
 */
export function Working({ children, done, total, count, onStop }: { children: ReactNode; done?: number; total?: number; /** The count in words, in place of "3 of 10". */ count?: string; onStop?: () => void }) {
  const isCounted = done !== undefined && total !== undefined && total > 0
  return (
    <div className="working" role="status">
      <span className="working-text">
        {children}
        {(count !== undefined || isCounted) && <span className="working-count"> {count ?? m.shared.doneOf(done!, total!)}</span>}
      </span>
      {onStop !== undefined && <button className="link" onClick={onStop}>{m.shared.stop}</button>}
      {/* until the first of it is done the line keeps moving: a bar that stands at nothing would say "stuck" */}
      {isCounted && done > 0 ? <progress value={done} max={total} aria-label={count ?? m.shared.doneOf(done, total)} /> : <span className="working-line" aria-hidden="true" />}
    </div>
  )
}

/**
 * The small panel at its place: detail about one thing on the screen, looked at and closed again. It opens by a
 * click on that thing and closes by a click elsewhere or Escape; nothing in it is saved, and nothing that must
 * not be missed is put here.
 */
export function Popover({ opener, label, title, className, onOpen, opened, children }: { /** Counts up to open the panel from elsewhere (a link that leads to it). */ opened?: number; /** What the button shows: the thing the detail is about. */ opener: ReactNode; /** The panel's name, for a screen reader. */ label: string; title?: string; className?: string; onOpen?: () => void; children: ReactNode }) {
  const [isOpen, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const id = useId()
  const seen = useRef(opened)
  useEffect(() => {
    if (opened !== seen.current) setOpen(true)
    seen.current = opened
  }, [opened])
  useEffect(() => {
    if (!isOpen) return
    const away = (e: MouseEvent) => {
      if (root.current !== null && e.target instanceof Node && !root.current.contains(e.target)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      root.current?.querySelector('button')?.focus()
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', escape, true)
    }
  }, [isOpen])
  return (
    <span ref={root} className={['popover', className].filter(Boolean).join(' ')}>
      <button className="popover-opener" title={isOpen ? undefined : title} aria-expanded={isOpen} aria-controls={isOpen ? id : undefined} onClick={() => (!isOpen && onOpen?.(), setOpen(!isOpen))}>
        {opener}
      </button>
      {isOpen && <div id={id} className="popover-panel" role="group" aria-label={label}>{children}</div>}
    </span>
  )
}
