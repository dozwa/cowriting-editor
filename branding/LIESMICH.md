# QuesKat – Logo-Paket

Stand: 30.11.2026. Alle Dateien sind PNG (außer `favicon.ico`, `site.webmanifest`, `einbinden.html`).

## Ordner

| Ordner | Inhalt | Wofür |
|---|---|---|
| `01_Logo-gross_Illustration` | Detaillierte Erdmännchen-Illustration (Variante 1), Schriftzug mit Serifen, Logo horizontal und gestapelt | Website-Header, Präsentationen, Plakate, Projektseite |
| `02_Logo-kompakt_Zeichen` | Low-Poly-Zeichen (Variante 5) in 64–1024 px, kompakte Logos mit serifenlosem Schriftzug | Kleine Flächen, Navigationsleiste, Dokumentation, Fußzeilen |
| `03_App-Icons` | Quadratische App-Icons, hell und dunkel, plus „maskable“ mit extra Rand | Desktop-App, Stores, PWA |
| `04_Favicon_Web` | `favicon.ico`, PNG-Favicons, Apple-/Android-Icons, `site.webmanifest`, HTML-Snippet | Website |
| `05_Social-Media` | Vorschaubild 1200×630, Profilbilder, Banner 1500×500 | GitHub, Mastodon, LinkedIn usw. |

Dateinamen: `_hell` = für hellen Hintergrund, `_dunkel` = für dunklen Hintergrund, `_transparent` = ohne Hintergrund, `_weiss`/`_navy` = mit festem Hintergrund.

## Farben

| Name | Hex | Verwendung |
|---|---|---|
| Navy | `#11283B` | Schriftzug, dunkler Hintergrund |
| Petrol | `#3B757C` | „ASSISTED EDITOR“, Akzent |
| Hellblau | `#9AB8BF` | Unterzeile auf dunklem Grund |
| Papier | `#F6F5F1` | Hintergrund der App-Icons |

## Regeln

- Die große Illustration (Variante 1) nur auf hellem Grund verwenden. Auf dunklem Grund die Version `_im-kreis_fuer-dunklen-grund` bzw. `logo-horizontal_dunkel` nehmen – das Weiß im Gesicht ist zum Rand hin offen.
- Das helle App-Icon ist die Hauptversion. Beim dunklen verschwimmen die dunklen Flächen am Hinterkopf mit dem Hintergrund.
- Logo nicht verzerren, nicht umfärben, Mindestabstand rundherum etwa die Höhe des „Q“.

## Bekannte Einschränkungen

- **Pixel, keine Vektoren.** Alles stammt aus einem KI-generierten JPG (Gemini). Für Druck, große Formate und ein SVG-Favicon ist eine Reinzeichnung als Vektor nötig. Die größte sinnvolle Größe ist die mitgelieferte – Hochskalieren macht es nicht schärfer.
- **Favicon 16 px** ist unscharf; ab 32 px gut. Eine vereinfachte 16-px-Version gehört zur Reinzeichnung.
- **Schriften:** Die Schriftzüge sind aus dem Bild ausgeschnitten, nicht gesetzt. Welche Schrift das ist, ist unbekannt; für neuen Text eine ähnliche wählen (z. B. eine kräftige Serifenschrift bzw. Noto Sans Bold).
- **Rechte:** KI-generiert. Nach Googles Nutzungsbedingungen nutzbar; urheberrechtlicher Schutz für rein KI-erzeugte Bilder ist nach herrschender Meinung kaum gegeben. Keine Rechtsberatung.

## Wo es im Projekt verwendet wird

- **App-Icon:** `src-tauri/icons/` ist aus `03_App-Icons/app-icon_hell_1024px.png` erzeugt (`cd ui && npx tauri icon ../branding/03_App-Icons/app-icon_hell_1024px.png -o ../src-tauri/icons`; die Vorlage liegt zusätzlich als `src-tauri/icons/source.png`).
- **Im Fenster:** `ui/src/assets/queskat-sign.png` ist eine Kopie von `02_Logo-kompakt_Zeichen/queskat-zeichen_256px_transparent.png` (Willkommensseite, Einstellungen › Über).
- **README:** `02_Logo-kompakt_Zeichen/queskat-logo-kompakt-horizontal_{hell,dunkel}_transparent.png`, je nach hellem oder dunklem GitHub-Design.
