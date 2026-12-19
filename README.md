# Scanblick

Web-App fürs iPhone: Dokumente und Quittungen fotografieren, zuschneiden, gerade richten und als PDF teilen.
Ohne Konto, ohne Werbung. Die Scans bleiben auf dem Gerät.

Website: <https://scanblick.ch> · App: <https://scanblick.ch/app/>

Version 6.2 vom 19.12.2026 · Pascal Baumgartner · Lizenz AGPL-3.0

## Aufbau

- `index.html`, `site.js`, `img/`: Website (Onepager)
- `404.html`: Seite für Adressen, die es nicht gibt
- `app/`: die App selbst
- `CNAME`: eigene Domain scanblick.ch für GitHub Pages
- `sw.js`: entfernt den alten Offline-Speicher von Version 1 bis 5.0, als die App noch direkt im Hauptordner lag

## Auf GitHub Pages veröffentlichen

1. Repository auf github.com, öffentlich, Name `scanblick`.
2. **Add file > Upload files** wählen und den Inhalt dieses Ordners hineinziehen (die Dateien und Unterordner, nicht den Ordner selbst). Mit **Commit changes** bestätigen.
3. Unter **Settings > Pages** bei **Source** «Deploy from a branch» wählen, darunter Branch `main` und Ordner `/ (root)`. Speichern.

## Eigene Domain scanblick.ch

1. Domain bei einem Schweizer Anbieter kaufen (z.B. Infomaniak oder Hostpoint).
2. Auf GitHub unter **Profilbild > Settings > Pages** die Domain `scanblick.ch` hinzufügen und mit dem angezeigten TXT-Eintrag bestätigen (schützt vor Übernahme durch andere).
3. Im Repository unter **Settings > Pages > Custom domain** `scanblick.ch` eintragen und speichern. Die Datei `CNAME` liegt schon bei.
4. Beim Domain-Anbieter in der DNS-Verwaltung vorhandene Standard-Einträge für `@` und `www` löschen und eintragen:
   - 4 × **A** für `@`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - 4 × **AAAA** für `@`: `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
   - 1 × **CNAME** für `www`: `pascal-baumgartner-ch.github.io`
   - keine Platzhalter-Einträge wie `*`
5. Warten, bis GitHub die Domain als gültig anzeigt (bis 24 Stunden), dann **Enforce HTTPS** einschalten.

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

1. `scanblick.ch/app` in Safari öffnen.
2. **Teilen > Zum Home-Bildschirm**.
3. Die App einmal mit Internet starten. Danach läuft sie auch offline.

Benötigt iOS 16.4 oder neuer. Die Scans gehören zur Adresse: Nach einem Wechsel der Adresse startet die App mit leerem Speicher.

## Aktualisieren

Geänderte Dateien im Repository ersetzen. Die App lädt die neue Version beim nächsten Start mit Internet.

## Dateien der App

Alle Dateien der App liegen im Ordner `app/`.

| Datei | Aufgabe |
| --- | --- |
| `index.html`, `app.css`, `app.js`, `theme.js` | Oberfläche, Bedienung, Einstellungen |
| `scan.js` | Blatterkennung, Entzerrung, Begradigung mit Tabellen-Ausrichtung, Löcher entfernen, Pinsel, Filter |
| `worker.js` | Führt `scan.js` im Hintergrund aus |
| `g4.js` | Komprimiert Schwarzweiss-Seiten verlustfrei |
| `pdf.js` | Erstellt das PDF mit unsichtbarer Textebene |
| `ocr.js` | Steuert die Texterkennung |
| `*.traineddata.gz` | Sprachdaten von Tesseract (tessdata_fast, Apache-Lizenz 2.0) |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | Offline-Betrieb und App-Symbol |

Dokumente und Seiten liegen im Speicher von Safari auf dem iPhone (IndexedDB). Wer in Safari die Websitedaten löscht, löscht auch die Scans.

## Verwendete Bibliotheken

- [Tesseract.js](https://github.com/naptha/tesseract.js) 6.0.1 und [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 6.0.0, Apache-2.0
- [Tesseract-Sprachdaten](https://github.com/tesseract-ocr/tessdata_fast) (Deutsch, Englisch, Französisch, Italienisch), Apache-2.0

Alles andere (Blatterkennung, Begradigung, Filter, Fax-Kompression, PDF) ist ohne fremde Bibliotheken geschrieben.
