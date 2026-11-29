import { type ReactNode, useId, useState } from 'react'
import type { GuidePage } from './api'
import { m } from './i18n'

/** How a page of the user guide is opened; the window says so once, when it has its way to the app. */
let openGuide: ((page: GuidePage) => void) | null = null
export function guideOpensWith(open: ((page: GuidePage) => void) | null) {
  openGuide = open
}

/**
 * An explanation with more to it: the one way the window shows further information on request.
 *
 * The first line is always there. The rest opens in place when "More" is asked for and closes
 * again with "Less"; it is a button, so the keyboard and a screen reader reach it like any other.
 * It is closed whenever it is drawn: an explanation that stood open would be the long text again.
 *
 * What goes where: the first line holds what someone needs to act safely (what is sent to whom,
 * what cannot be undone, what a choice costs) and is one sentence, two at most. `more` holds what
 * is good to know once and what is there to look up. What someone agrees to is never put behind it.
 *
 * `stays` marks a first line of that kind: the calm mode, which hides explanations, leaves it.
 *
 * `guide` names the page of the user guide that goes on from here. The opened text then ends with
 * a link to it, which opens the author's browser: there is no third level in the window itself.
 */
export function More({ children, more, as: Tag = 'p', className = 'muted', stays = false, guide }: { children: ReactNode; more: ReactNode; as?: 'p' | 'small'; className?: string; stays?: boolean; guide?: GuidePage }) {
  const [isOpen, setOpen] = useState(false)
  const id = useId()
  return (
    <Tag className={[className, 'more', stays ? 'stays' : ''].filter(Boolean).join(' ')}>
      {children}{' '}
      <button type="button" className="link more-toggle" aria-expanded={isOpen} aria-controls={id} onClick={() => setOpen(!isOpen)}>
        {isOpen ? m.shared.less : m.shared.more}
      </button>
      <span id={id} className="more-text" hidden={!isOpen}>
        {more}
        {guide !== undefined && openGuide !== null && (
          <>
            {' '}
            <button type="button" className="link more-guide" title={m.shared.inGuideTitle} onClick={() => openGuide?.(guide)}>{m.shared.inGuide}</button>
          </>
        )}
      </span>
    </Tag>
  )
}
