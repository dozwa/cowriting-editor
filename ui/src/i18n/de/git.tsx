import type { git as pattern } from '../en/git'

export const git: typeof pattern = {
  open: 'Sync…',
  openTitle: (branch, changed, ahead, behind) => `Zweig ${branch}: ${changed} ${changed === 1 ? 'Datei' : 'Dateien'} geändert, ${ahead} zu pushen, ${behind} zu pullen (Stand der letzten Abfrage beim Server)`,
  marks: (changed, ahead, behind) => [changed > 0 ? `${changed} geändert` : '', ahead > 0 ? `↑${ahead}` : '', behind > 0 ? `↓${behind}` : ''].filter(part => part !== '').join(' · '),
  title: 'Committen und synchronisieren',
  where: (branch, upstream) => (
    <>
      Zweig <strong>{branch}</strong>
      {upstream === null ? ', der keinem Zweig auf einem Server folgt.' : <>, der <strong>{upstream}</strong> folgt.</>}
    </>
  ),
  standing: (ahead, behind) =>
    ahead === 0 && behind === 0 ? 'Stand der letzten Abfrage beim Server: Beide haben dieselben Commits.' : `Stand der letzten Abfrage beim Server: ${ahead} ${ahead === 1 ? 'Commit' : 'Commits'} hier zu pushen, ${behind} dort zu pullen.`,
  noRemote: 'Dieses Repository ist mit keinem Server verbunden, Commits bleiben also auf diesem Rechner.',
  refused: 'Der Editor unternimmt in diesem Repository vorerst nichts:',
  changedHeading: 'Was Sie geändert haben',
  nothingChanged: 'Nichts weicht vom letzten Commit ab.',
  files: 'Dateien für den Commit',
  what: { new: 'neu', changed: 'geändert', deleted: 'gelöscht', conflict: 'Konflikt' },
  kind: { document: 'dieses Dokument', named: 'im Dokument genannt', sidecar: 'vom Editor', other: '', disclosure: 'Offenlegung' },
  buildLeftOut: n => `${n} ${n === 1 ? 'Datei, die' : 'Dateien, die'} LaTeX beim Bauen erzeugt hat, ${n === 1 ? 'wird' : 'werden'} nicht angeboten.`,
  stagedElsewhere: n => `${n} ${n === 1 ? 'Änderung ist' : 'Änderungen sind'} in diesem Repository außerhalb des Editors vorgemerkt. Ein Commit von hier lässt ${n === 1 ? 'sie' : 'sie'} unberührt.`,
  message: 'Was Sie geändert haben, für die Commit-Nachricht',
  messageStart: name => `Edit ${name}`,
  aiLine: n => `KI-Nutzung: ${n} ${n === 1 ? 'Anfrage' : 'Anfragen'} an die KI zu diesem Dokument seit seinem letzten Commit, festgehalten im QuesKat-Protokoll.`,
  aiLineWhy: 'Der Editor hängt diese Zeile an die Nachricht an, weil das KI-Protokoll des Dokuments seit dessen letztem Commit Einträge hat:',
  commit: n => `${n} ${n === 1 ? 'Datei' : 'Dateien'} committen`,
  committing: 'Commit wird angelegt…',
  committed: 'Auf diesem Rechner committet. Mit Push geht es an den Server.',
  pull: 'Pull',
  pullTitle: 'Holen, was der Server hat, und es übernehmen, wo Ihr Zweig dadurch nur vorrückt',
  pulling: 'Server wird gefragt…',
  push: n => (n > 0 ? `${n} ${n === 1 ? 'Commit' : 'Commits'} pushen` : 'Push'),
  pushing: 'Wird an den Server gesendet…',
  upToDate: 'Nichts zu tun: Beide haben dieselben Commits.',
  pulled: n => `${n} ${n === 1 ? 'Commit' : 'Commits'} vom Server übernommen. Das Dokument wurde neu geladen.`,
  pushed: n => `${n} ${n === 1 ? 'Commit' : 'Commits'} an den Server gesendet.`,
  pushedOverleaf: 'Falls dieses Repository mit Overleaf verbunden ist: Overleaf übernimmt den Push nicht von selbst. Holen Sie die Änderungen dort von Hand aus GitHub (Menü, GitHub), bevor Sie in Overleaf weiterschreiben.',
  diverged: (ahead, behind) =>
    `Beide Seiten haben Commits, die der anderen fehlen (${ahead} hier, ${behind} auf dem Server); sie müssen zusammengeführt werden. Das kann der Editor noch nicht, und er hat nichts verändert. Bis dahin: Führen Sie in einem Terminal in diesem Ordner \`git pull\` aus; wo beide dieselben Zeilen geändert haben, lässt git Sie den Konflikt dort lösen.`,
  rejected: 'Der Server hat Commits, die diesem Rechner fehlen, und hat den Push deshalb nicht angenommen; erzwungen wurde nichts. Erst pullen, dann noch einmal pushen.',
  noSignIn: 'Der Server hat die Anmeldung nicht angenommen, die git auf diesem Rechner hat. Der Editor bewahrt keine Passwörter oder Tokens auf: Führen Sie einmal `git push` in einem Terminal in diesem Ordner aus und melden Sie sich dort an; danach geht es auch von hier. Was git gesagt hat:',
  buildHeading: 'Build-Dateien im Repository',
  buildWhat: n => `${n} ${n === 1 ? 'Datei, die' : 'Dateien, die'} LaTeX beim Bauen erzeugt, ${n === 1 ? 'ist' : 'sind'} hier versioniert. Sie ändern sich bei jedem Bau und führen zu Konflikten, die nichts bedeuten.`,
  buildOffer: 'Aus der Versionierung nehmen',
  buildOfferMore: 'Die Dateien bleiben auf diesem Rechner. Ihre Arten werden in .gitignore genannt, und das ist ein eigener Commit, der mit Ihrem nächsten Push den Server erreicht, und damit Ihre Mitautoren und Overleaf, falls das Repository damit verbunden ist. Wer das Dokument baut, bekommt diese Dateien neu; Overleaf baut sein eigenes PDF.',
  buildMessage: 'Stop versioning LaTeX build files',
  buildDone: 'Die Build-Dateien sind aus der Versionierung; der Commit ist angelegt. Mit Push geht er an den Server.',
  close: 'Schließen',
  sidecarTitle: 'Dieses Dokument liegt in einem Git-Repository',
  sidecarWhat: folders => (
    <>
      Der Editor legt eigene Dateien neben Ihr Dokument, in {folders}: das KI-Protokoll, die Chats, gespeicherte Stände, den Plan. Was soll in diesem Repository mit ihnen geschehen? Was committet und gepusht wird, erreicht den Server, alle mit Zugriff
      darauf und Overleaf, falls das Repository damit verbunden ist.
    </>
  ),
  sidecarChoice: 'Die eigenen Dateien des Editors',
  sidecarOptions: {
    exclude: { name: 'Auslassen, nur auf diesem Rechner', what: 'Im Repository ändert sich nichts (die Regel steht in .git/info/exclude). Die Dateien bleiben hier und erreichen niemanden. Auf einem anderen Rechner wird wieder gefragt.' },
    ignore: { name: 'Auslassen, für alle', what: 'Drei Zeilen kommen in die .gitignore des Repositorys. Diese Datei ist dann geändert und von Ihnen zu committen; Mitautoren und Overleaf bekommen die Regel, nie die Dateien.' },
    commit: {
      name: 'Mit dem Dokument committen',
      what: 'Der ganze Ordner wird bei jedem Commit angeboten: das KI-Protokoll mit Ihren Fragen und den Antworten, die Chats und die gespeicherten Stände Ihres Textes. Alle mit Zugriff auf das Repository können sie lesen, auch in Overleaf. Auf zwei Rechnern kann das Protokoll dann in Konflikt geraten.',
    },
  },
  sidecarLater: 'Nicht jetzt',
  sidecarLaterNote: 'Bis Sie antworten, werden die Dateien des Editors für keinen Commit angeboten, und die Frage kommt beim Öffnen des Dokuments wieder.',
  sidecarKeep: 'Antwort behalten',
  sidecarChange: 'Ändern…',
  sidecarNow: name => `Die eigenen Dateien des Editors: ${name.charAt(0).toLowerCase()}${name.slice(1)}.`,
}
