# Scanner

Web-App fürs iPhone: Dokumente und Quittungen fotografieren, zuschneiden, gerade richten und als PDF teilen.
Ohne Konto, ohne Werbung. Die Scans bleiben auf dem Gerät.

Version 5.1 vom 18.12.2026 · Pascal Baumgartner, Solothurn · Lizenz AGPL-3.0

## Aufbau

- `index.html`, `img/`: Website (Onepager)
- `app/`: die App selbst
- `sw.js`: entfernt den alten Offline-Speicher von Version 1 bis 5.0, als die App noch direkt im Hauptordner lag

## Auf GitHub Pages veröffentlichen

1. Auf github.com ein neues, öffentliches Repository anlegen, z.B. `scanner`.
2. **Add file > Upload files** wählen und alle Dateien aus diesem Ordner hineinziehen (die Dateien selbst, nicht den Ordner). Mit **Commit changes** bestätigen.
3. Unter **Settings > Pages** bei **Source** «Deploy from a branch» wählen, darunter Branch `main` und Ordner `/ (root)`. Speichern.
4. Nach ein bis zwei Minuten ist die Website unter `https://pascal-baumgartner-ch.github.io/scanner/` erreichbar, die App unter `…/scanner/app/`.

## Texterkennung einrichten (einmalig)

Die Sprachdateien (Deutsch, Englisch, Französisch, Italienisch) liegen schon bei. Es fehlen drei Dateien des Programms Tesseract.js:

1. Jeden Link öffnen und die Seite mit **Ctrl + S** speichern. Der Dateiname muss genau so bleiben.
   - <https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js>
   - <https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js>
   - <https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0/tesseract-core-simd-lstm.wasm.js> (rund 4 MB)
2. Die drei Dateien in den Ordner `app/` im Repository hochladen.

Ohne diese Dateien läuft die App normal weiter, nur ohne durchsuchbaren Text.

## Lizenz einmalig hinzufügen

Im Repository **Add file > Create new file** wählen und als Namen `LICENSE` eingeben. Rechts erscheint **Choose a license template**: dort «GNU Affero General Public License v3.0» wählen, **Review and submit** und dann **Commit changes**.

## Auf dem iPhone einrichten

1. Die Adresse `…/scanner/app/` in Safari öffnen.
2. **Teilen > Zum Home-Bildschirm**.
3. Die App einmal mit Internet starten. Danach läuft sie auch offline.

Benötigt iOS 16.4 oder neuer.

## Aktualisieren

Geänderte Dateien im Repository ersetzen. Die App lädt die neue Version beim nächsten Start mit Internet.

## Dateien

Alle Dateien der App liegen im Ordner `app/`.

| Datei | Aufgabe |
| --- | --- |
| `index.html`, `app.css`, `app.js`, `theme.js` | Oberfläche, Bedienung, Einstellungen |
| `scan.js` | Blatterkennung, Entzerrung, Begradigung, Filter |
| `worker.js` | Führt `scan.js` im Hintergrund aus |
| `g4.js` | Komprimiert Schwarzweiss-Seiten verlustfrei |
| `pdf.js` | Erstellt das PDF mit unsichtbarer Textebene |
| `ocr.js` | Steuert die Texterkennung |
| `pdfjs/` | PDF.js von Mozilla: öffnet importierte PDFs (Apache-2.0, Lizenz liegt bei) |
| `*.traineddata.gz` | Sprachdaten von Tesseract (tessdata_fast, Apache-Lizenz 2.0) |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | Offline-Betrieb und App-Symbol |

Dokumente und Seiten liegen im Speicher von Safari auf dem iPhone (IndexedDB). Wer in Safari die Websitedaten löscht, löscht auch die Scans.

## Verwendete Bibliotheken

- [Tesseract.js](https://github.com/naptha/tesseract.js) 6.0.1 und [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 6.0.0, Apache-2.0
- [PDF.js](https://github.com/mozilla/pdf.js) 6.2.108 (legacy-Build), Apache-2.0, nur für den PDF-Import
- [Tesseract-Sprachdaten](https://github.com/tesseract-ocr/tessdata_fast) (Deutsch, Englisch, Französisch, Italienisch), Apache-2.0

Alles andere (Blatterkennung, Begradigung, Filter, Fax-Kompression, PDF) ist ohne fremde Bibliotheken geschrieben.
