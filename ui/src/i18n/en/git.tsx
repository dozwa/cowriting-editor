import type { ReactNode } from 'react'

// The repository a document lies in: what the window says about commits, the server and Overleaf.
export const git = {
  open: 'Sync…',
  openTitle: (branch: string, changed: number, ahead: number, behind: number) =>
    `Branch ${branch}: ${changed} ${changed === 1 ? 'file' : 'files'} changed, ${ahead} to push, ${behind} to pull (as of the last look at the server)`,
  marks: (changed: number, ahead: number, behind: number, isMerging = false) => [isMerging ? 'merge under way' : '', changed > 0 ? `${changed} changed` : '', ahead > 0 ? `↑${ahead}` : '', behind > 0 ? `↓${behind}` : ''].filter(part => part !== '').join(' · '),
  title: 'Commit and sync',
  where: (branch: string, upstream: string | null): ReactNode => (
    <>
      Branch <strong>{branch}</strong>
      {upstream === null ? ', which follows no branch on a server.' : <>, which follows <strong>{upstream}</strong>.</>}
    </>
  ),
  standing: (ahead: number, behind: number) =>
    ahead === 0 && behind === 0 ? 'As of the last look at the server, both hold the same commits.' : `As of the last look at the server: ${ahead} ${ahead === 1 ? 'commit' : 'commits'} here to push, ${behind} there to pull.`,
  noRemote: 'This repository is connected to no server, so commits stay on this computer.',
  refused: 'The editor does nothing in this repository for now:',
  changedHeading: 'What you changed',
  nothingChanged: 'Nothing differs from the last commit.',
  files: 'Files to commit',
  what: { new: 'new', changed: 'changed', deleted: 'deleted', conflict: 'conflict' } as Record<string, string>,
  kind: { document: 'this document', named: 'named in the document', sidecar: 'the editor’s own', other: '', disclosure: 'disclosure' } as Record<string, string>,
  buildLeftOut: (n: number) => `${n} ${n === 1 ? 'file' : 'files'} that LaTeX made while building ${n === 1 ? 'is' : 'are'} not offered.`,
  stagedElsewhere: (n: number) => `${n} ${n === 1 ? 'change is' : 'changes are'} staged in this repository outside the editor. A commit here leaves ${n === 1 ? 'it' : 'them'} as ${n === 1 ? 'it is' : 'they are'}.`,
  message: 'What you changed, for the commit’s message',
  messageStart: (name: string) => `Edit ${name}`,
  aiLine: (n: number) => `AI use: ${n} ${n === 1 ? 'request' : 'requests'} to the AI about this document since its last commit, recorded in the QuesKat log.`,
  aiLineWhy: 'The editor adds this line to the message, because the document’s AI log has entries since its last commit:',
  commit: (n: number) => `Commit ${n} ${n === 1 ? 'file' : 'files'}`,
  committing: 'Committing…',
  committed: 'Committed on this computer. Push sends it to the server.',
  pull: 'Pull',
  pullTitle: 'Fetch what the server has and take it, where that only moves your branch forward',
  pulling: 'Asking the server…',
  push: (n: number) => (n > 0 ? `Push ${n} ${n === 1 ? 'commit' : 'commits'}` : 'Push'),
  pushing: 'Sending to the server…',
  upToDate: { pull: 'Nothing to pull: this computer has every commit the server has.', push: 'Nothing to push: the server has every commit of this computer.', merge: 'Nothing to merge: this computer has every commit the server has.' } as Record<string, string>,
  pulled: (n: number) => `${n} ${n === 1 ? 'commit' : 'commits'} taken from the server. The document was loaded again.`,
  pushed: (n: number) => `${n} ${n === 1 ? 'commit' : 'commits'} sent to the server.`,
  pushedOverleaf: 'If this repository is connected to Overleaf: Overleaf does not take the push by itself. Pull the changes from GitHub there by hand (Menu, GitHub) before you go on writing in Overleaf.',
  diverged: (ahead: number, behind: number) => `Both sides have commits the other lacks (${ahead} here, ${behind} on the server), so they have to be merged. Nothing was changed yet; “Merge” below puts them together.`,
  mergeHeading: 'Both sides have commits',
  mergeWhat: (ahead: number, behind: number) =>
    `${ahead} here, ${behind} on the server, as of the last pull. Merging puts them together in one more commit on this computer. Where both changed the same lines, you say which side holds, and until the merge is finished you can stop it and have everything as it was.`,
  merge: 'Merge',
  merging: 'Merging…',
  merged: (n: number) => `${n} ${n === 1 ? 'commit' : 'commits'} from the server merged with yours. The document was loaded again. Push sends the result.`,
  conflictsFound: (n: number) => `${n} ${n === 1 ? 'file was' : 'files were'} changed on both sides in the same place. Nothing is lost: choose below, or stop the merge.`,
  mergeUnderWay: 'A merge is under way',
  mergeUnderWayWhat:
    'Until it is finished or stopped, the editor does not commit, pull or push. A text that is not solved yet holds both versions between git’s marks (<<<<<<<, =======, >>>>>>>); if this document is one, the window shows it so.',
  conflicts: 'Files with conflicts',
  noConflicts: 'Every conflict is solved. Finishing makes the commit that joins both sides.',
  conflictWhat: { both: 'changed on both sides', deletedHere: 'deleted here, changed on the server', deletedThere: 'changed here, deleted on the server', deletedBoth: 'deleted on both sides' } as Record<string, string>,
  place: (line: number, path: string) => `${path}, from line ${line}`,
  take: { mine: 'Mine', theirs: 'Theirs', both: 'Both, mine first' } as Record<string, string>,
  sideMine: 'Mine',
  sideTheirs: 'Theirs (the server’s)',
  nothingThere: '(no lines)',
  wholeFile: 'This file is taken whole:',
  takeMine: 'Keep mine',
  takeTheirs: 'Take theirs',
  solve: 'Solve this file so',
  solveTitle: 'Writes the file as you chose and marks it as solved',
  solved: (path: string) => `${path} is solved.`,
  finish: 'Finish the merge',
  finished: 'The merge is finished and committed on this computer. Push sends it to the server.',
  abort: 'Stop the merge',
  abortTitle: 'Everything is again as it was before the merge; the commits from the server stay to be merged',
  aborted: 'The merge was stopped. Everything is as it was before it; the commits from the server are still to be merged.',
  markMerging: 'merge under way',
  rejected: 'The server has commits this computer lacks, so it did not take the push, and nothing was forced. Pull first, then push again.',
  noSignIn: 'The server did not accept the sign-in git has on this computer. The editor keeps no passwords or tokens: run `git push` once in a terminal in this folder and sign in there; after that it works from here too. What git said:',
  buildHeading: 'Build files in the repository',
  buildWhat: (n: number) =>
    `${n} ${n === 1 ? 'file' : 'files'} that LaTeX makes while building ${n === 1 ? 'is' : 'are'} versioned here. They change with every build and cause conflicts that mean nothing.`,
  buildOffer: 'Take them out of the versioning',
  buildOfferMore: 'The files stay on this computer. Their kinds are named in .gitignore, and that is one commit of its own, which reaches the server with your next push, and with it your co-authors and Overleaf if the repository is connected to it. Whoever builds the document gets these files anew; Overleaf builds its own PDF.',
  buildMessage: 'Stop versioning LaTeX build files',
  buildDone: 'The build files are out of the versioning; the commit is made. Push sends it.',
  close: 'Close',
  sidecarTitle: 'This document lies in a git repository',
  sidecarWhat: (folders: ReactNode): ReactNode => (
    <>
      The editor keeps its own files beside your document, in {folders}: the AI log, the chats, saved states, the plan. What should happen to them in this repository? What is committed and pushed reaches the server, everyone with access to it, and
      Overleaf if the repository is connected to it.
    </>
  ),
  sidecarChoice: 'The editor’s own files',
  sidecarOptions: {
    exclude: { name: 'Leave them out, on this computer only', what: 'Nothing in the repository changes (the rule goes into .git/info/exclude). The files stay here and reach nobody. On another computer the question is asked again.' },
    ignore: { name: 'Leave them out, for everyone', what: 'Three lines go into the repository’s .gitignore. That file is then changed and yours to commit; co-authors and Overleaf get the rule, never the files.' },
    commit: {
      name: 'Commit them along with the document',
      what: 'The whole folder is offered with every commit: the AI log with your questions and the answers, the chats and the saved states of your text. Everyone with access to the repository can read them, in Overleaf too. On two computers the log can then conflict.',
    },
  } as Record<string, { name: string; what: string }>,
  sidecarLater: 'Not now',
  sidecarLaterNote: 'Until you answer, the editor’s files are not offered for a commit, and the question comes back when the document is opened.',
  sidecarKeep: 'Keep this answer',
  sidecarChange: 'Change…',
  sidecarNow: (name: string) => `The editor’s own files: ${name.toLowerCase()}.`,
}
