# The window's rules: which form a thing takes

Every part of the window takes one of the forms below, chosen by this rule and not anew each time,
so that an author who has learnt one dialog, one message and one explanation knows them all.

A change to the interface is checked against this file before it is committed. A change that needs
a form the rule does not allow changes the rule here first, in the same commit, with the reason.

## Three questions for a case in doubt

1. **Must the author know it to act rightly?** Then it is shown where they act: not in a tooltip,
   not behind "More", not hidden by the calm mode.
2. **Is it used while writing, with the text in view?** Then it is inline in the side panel.
3. **Is it a task with a beginning and an end that needs room?** Then it is a dialog.

## The forms

| Form | Used when | Not for |
|---|---|---|
| **Inline in the side panel** | The thing is used while writing, again and again, with the text in view: asking, hints, classifying, the list of sources. Two fields at most. | Setting something up; anything with more than two fields; a list that pushes what the tab is for out of sight. |
| **Dialog over the window** | A task with a beginning and an end that needs room or several fields, done now and then: settings, export, managing files, making the plan. | Things looked at while writing; a mere message. |
| **Small panel at its place** | Detail about one thing on the screen, looked at and closed: the figures behind a count, the choices of one entry. | Anything that must not be missed; anything that is saved. |
| **Message** | The outcome of something the author started. | Explaining how something works. |
| **Sign of work** | Everything that takes longer than a second. | |
| **Label** | Always: a field or button says what it is by its own words. | |
| **Explanation, always shown** | What is sent to whom, what cannot be undone, what the author agrees to, and why something does not do what was asked. | How-to and background. |
| **Explanation, hidden in the calm mode** | What a newcomer needs once and a practised author does not. | The cases of the row above. |
| **"More"** | The second level of an explanation: detail, reasons, exceptions. | Anything one must know to act; anything one agrees to. |
| **Tooltip** | The name of a button that shows only a sign, its keyboard shortcut, the full form of something cut short. | Instructions, warnings, anything that stands nowhere else. |
| **Hint on form at the field** | The form an entry must have (a date, a number): an example in or under the field, and the mark of a wrong entry at that field. | A paragraph that describes a format to type by hand. |

## How each form behaves

- **Dialog.** Laid over the window, which is dimmed and cannot be used meanwhile. A heading that
  names the task. The emphasised button does it and is named after what it does ("Export", "Save
  plan"); "Cancel" beside it leaves everything as it was. Esc is "Cancel". The keyboard's focus
  goes into the dialog when it opens, stays in it, and returns to where it came from.
- **Small panel at its place.** Opens by a click on the thing it belongs to and closes by a click
  elsewhere or Esc. No "Save": it shows, or what is chosen in it holds at once.
- **Message.** What worked and needs nothing more is a short confirmation that goes by itself.
  What worked and has a next step stays, with that step as a button and "Close" (an export: "Show
  in Finder"). An error always stays, is marked as an error, and says what happened and what to do.
  A success and an error never look alike.
- **Sign of work.** A moving mark, not a greyed button alone: grey says "cannot be used". Where
  there is a count, it is shown and rises ("112 of 378"). What runs longer than ten seconds can be
  stopped, and what it found up to then is kept.
- **Explanation.** One sentence, two at most. What goes beyond is behind "More" (`ui/src/more.tsx`),
  the one way to show further information on request. There is no third level: beyond "More" is
  the README.
- **Tooltip.** A few words. Whatever it says is also reachable without a pointer.

## The same thing, the same way

- One action looks and works alike wherever it appears: classifying an answer has the same buttons
  under an expert's review, at a hint of the live review and in the log.
- One thing has one name in every tab and in both languages of the interface.
- Where a setting cannot do what its box says, the window says so at the box.
- Each form is one component (`More` for the second level of an explanation; a dialog, a small
  panel, a message and a sign of work likewise). A new place uses the component and builds no form
  of its own.

## What it rests on

No single standard decides these questions. The rule follows progressive disclosure (Nielsen Norman
Group: what most need most of the time is shown, the rest is one step away, never more than two
levels deep), the platform guidelines where they agree (Apple's Human Interface Guidelines,
Microsoft's Fluent, Google's Material Design), the WAI-ARIA Authoring Practices of the W3C for how a
dialog, a tooltip and a disclosure behave for keyboard and screen reader, WCAG 2.2 (1.4.13 content
on hover or focus, 3.3.2 labels or instructions), and the aims of ISO 9241-110:
self-descriptiveness, conformity with expectations, learnability.

## Where the window departs from the rule today

Written down in November 2026 from the feedback on the dev build 0.2.0-dev. An entry goes
when its issue is done; a newly found departure is added with its issue.

| Place | Departure | Issue |
|---|---|---|
| Export | Success is a paragraph inside the form, not a message | #47 |
| Check of references | A greyed button is the only sign of work; no count, no stop | #50 |
| Live review | Classifying is behind a link, unlike under an expert's review | #51 |
| Tab "Experts" | The linked files are a growing list inline; they need a dialog | #52 |
| Plan | A format typed by hand, described in paragraphs above a text field | #53 |
| Settings, tabs of the side panel | Why a tab stays is behind "More" and hidden in the calm mode | #54 |
| Hits in "Sources" | The action "Cite" is a word inside a line of text | #56 |
| Count in the head | Its detail is a tooltip only | #58 |

The components for dialog, small panel, message and sign of work, and going through the rest of
the window, are #59.
