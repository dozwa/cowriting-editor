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
| **Explanation, hidden in the calm mode** | What a newcomer needs once and a practised author does not. The calm mode hides these and nothing else; it stays as it is. | The cases of the row above. |
| **"More"** | The second level of an explanation: detail, reasons, exceptions; at its end, where there is one, the way to the page of the user guide. | Anything one must know to act; anything one agrees to. |
| **Tooltip** | The name of a button that shows only a sign, its keyboard shortcut, the full form of something cut short. | Instructions, warnings, anything that stands nowhere else. |
| **Hint on form at the field** | The form an entry must have (a date, a number): an example in or under the field, and the mark of a wrong entry at that field. | A paragraph that describes a format to type by hand. |

## How each form behaves

- **Dialog.** Laid over the window, which is dimmed and cannot be used meanwhile. A heading that
  names the task. The emphasised button does it and is named after what it does ("Export", "Save
  plan"); "Cancel" beside it leaves everything as it was. A dialog that
  manages a list in which every change holds at once (linking a file, unlinking it) has one
  button instead, "Done". Esc is "Cancel". The keyboard's focus
  goes into the dialog when it opens, stays in it, and returns to where it came from.
- **Small panel at its place.** Opens by a click on the thing it belongs to and closes by a click
  elsewhere or Esc. No "Save": it shows, or what is chosen in it holds at once.
- **Message.** What worked and needs nothing more is a short confirmation that goes by itself
  ("Copied."); one that also says something to read (where a file went) stays.
  What worked and has a next step stays, with that step as a button and "Close" (an export: "Show
  in Finder"). "Close" ends the task with it, unless the dialog behind the
  message still holds something to read (the text of a disclosure): then it closes the message alone. An error always stays, is marked as an error, and says what happened and what to do.
  What waits for the author to choose before the editor can go on (the document's file was
  changed outside the editor while the window holds unsaved changes) is a band like an error's,
  in red, that stays until they have chosen, with the choices as links in it.
  A success and an error never look alike.
- **Sign of work.** A moving mark, not a greyed button alone: grey says "cannot be used". Where
  there is a count, it is shown and rises ("112 of 378"). What runs longer than ten seconds can be
  stopped, and what it found up to then is kept.
- **Explanation.** An explanation of the kind that is always shown is marked as such (`stays`), and
  the calm mode leaves it. A button that cannot be used has its reason in words beside it, not in
  its tooltip; where a click can say the reason itself ("Explain" with nothing typed), the button
  stays usable and says it. One sentence, two at most. What goes beyond is behind "More" (`ui/src/more.tsx`),
  the one way to show further information on request, and closed whenever it is drawn. There is
  no third level in the window: where there is more to say, the opened text ends with a link to
  its page of the user guide (the repository's wiki), which opens in the browser.
- **Tooltip.** A few words. Whatever it says is also reachable without a pointer.

## What each form looks like

The window is drawn in two inks (the head of `ui/src/styles.css` says it in full): what the author
writes and does is in ink, what comes from the AI in proof blue, and blue is used for nothing else.
Red is for what waits for the author or went wrong, green for what is done, highlighter yellow for
AI text in the document and for a note. The forms take their look from that, so that colour means
the same in every one of them:

- **Buttons.** One emphasised button in a dialog, filled with ink: the one that does the task. The
  others are outlined. An action inside a line of text or a second way ("Edit as text", "Export
  once more") is a link, underlined. Chips, fully round, are for a choice among a few.
- **Dialog and small panel** are paper lifted off the desk: the page's colour, the larger radius,
  a shadow. A dialog's title is set in the serif of the text; a small panel has none.
- **Message.** The proofreader's tick in green, drawn once when it appears, beside a title that
  repeats the word of the button that did it ("Export" gives "Exported"). An error is a band in
  red wash where it happened.
- **Sign of work.** A thin line of ink that keeps being drawn while the author's own task runs,
  and grows to the share that is done once there is something to count. Where the AI is at work,
  it is the blue dot that pulses. Neither moves for someone who asked for less motion.
- **Type and shape.** The window's own type has one scale of five sizes (the word on a mark, a
  hint under a thing, what stands beside the main thing, controls and running text, the line a
  place opens with) and titles in the serif of the text; corners have three radii (a mark inside
  a line, a control or box, a dialog). Colours, sizes and radii are named values in one place,
  the head of `ui/src/styles.css`, for the light and the dark look; no rule below it writes a
  value of its own, so a colour scheme (#40) changes that one place.
- **Fields.** The label above in the weight of a name; a hint on form small and grey under it; a
  wrong entry with a red edge and its reason in red under the field.

## The same thing, the same way

- One action looks and works alike wherever it appears: classifying an answer has the same buttons
  under an expert's review, at a hint of the live review and in the log.
- One thing has one name in every tab and in both languages of the interface.
- Where a setting cannot do what its box says, the window says so at the box.
- Each form is one component (`More` for the second level of an explanation; `Dialog`, `Popover`,
  `Done` and `Confirmed` for the two kinds of message, and `Working` in `ui/src/parts.tsx`). A new place uses the component and builds no form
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

The departures found in the feedback on the dev build 0.2.0-dev (November 2026) are mended, and
the rest of the window was gone through with the check afterwards (#60): head of the window,
markdown bar, status bar, the tabs Ask, Project and Log, the dialogs Settings, Disclosure, Report
a bug, the first start with the terms, the messages of the update check. What that found is
mended too. A newly found departure is added here with its issue, and goes when the issue is done.

| Place | Departure | Issue |
|---|---|---|
| | None known. | |
