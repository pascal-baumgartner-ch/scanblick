# Scanblick

**Briefe und Quittungen mit dem iPhone scannen – privat, kostenlos und gerade.**

Scanblick macht aus einem Foto ein sauberes PDF. Gefaltete, gewölbte und sogar zerknitterte Blätter werden gerade gerichtet, die Schrift wird scharf wie vom Kopierer. Die ganze Bildverarbeitung läuft auf dem iPhone, ohne Konto, ohne Werbung und ohne Cloud.

[**App öffnen**](https://scanblick.ch/app/) · [Website](https://scanblick.ch) · Version 6.2 · Lizenz AGPL-3.0

## Funktionen

- **Blatt erkennen:** Die App findet die Kanten automatisch. Die Ecken lassen sich mit einer Lupe nachziehen.
- **Gerade richten:** Perspektive, Wölbungen, Falze und Knitter werden herausgerechnet. Textzeilen, Tabellen, Karopapier und Formularfelder stehen danach waagrecht und senkrecht.
- **Aufräumen:** Ordnerlöcher entfernt die App automatisch, Schatten und Tischfläche am Rand werden weiss. Flecken oder Notizen malst du mit dem Pinsel weg.
- **Drei Filter:**
  - Schwarzweiss mit 600 dpi und geglätteten Buchstaben, rund 100 KB pro A4-Seite
  - Graustufen für Stempel und Bleistift
  - Farbe mit echten Farben, nur die Schatten werden ausgeglichen
- **Texterkennung:** Deutsch, Englisch, Französisch und Italienisch, direkt auf dem iPhone. Der Text liegt unsichtbar über dem Scan und ist im PDF durchsuchbar und kopierbar.
- **Dokumente:** Pro Dokument entsteht ein PDF. Du kannst mehrere Fotos aus der Mediathek übernehmen, Seiten durch Ziehen umsortieren und Dokumente zusammenführen oder löschen.
- **Teilen:** in die Dateien-App, per Mail, WhatsApp oder an jede andere App.
- **Offline:** Nach dem ersten Start funktioniert alles ohne Internet.
- **Hell und dunkel:** passt sich dem iPhone an.

## Installation

Scanblick ist eine Web-App und braucht keinen App Store.

1. Öffne in **Safari** auf dem iPhone die Adresse [scanblick.ch/app](https://scanblick.ch/app/).
2. Tippe auf **Teilen** (Quadrat mit Pfeil) und dann auf **Zum Home-Bildschirm**.
3. Starte die App einmal mit Internet. Dabei lädt sie die Texterkennung, rund 9 MB. Danach läuft sie auch offline.

Voraussetzung ist ein iPhone oder iPad mit iOS 16.4 oder neuer. In anderen aktuellen Browsern startet die App ebenfalls, dort ist sie aber nicht getestet.

## Datenschutz

- Fotos, Scans und erkannter Text bleiben im Speicher der App auf deinem Gerät und werden nirgends hochgeladen.
- Es gibt keine Konten, keine Cookies, keine Werbung und keine Statistik.
- Eine Sicherheitsregel (Content Security Policy) verhindert technisch, dass die App mit einer anderen Adresse als ihrer eigenen spricht.
- Website und App liegen bei GitHub Pages. Wie jeder Webserver erhält GitHub beim Laden die IP-Adresse des Besuchers.
- Wer in Safari die Websitedaten löscht, löscht auch die Scans. Wichtige Dokumente deshalb vorher als PDF sichern.

## Technik

Scanblick ist in reinem JavaScript geschrieben, ohne Framework und ohne Build-Schritt. Die Bildverarbeitung läuft in einem Web Worker, damit die Bedienung flüssig bleibt.

**So entsteht eine Seite**

1. **Blatterkennung:** Kanten und Linien (Hough-Transformation) finden, die Ecken danach entlang der Blattkante verfeinern.
2. **Entzerren:** Eine Homographie bildet das Blatt auf das passende Format ab: A4, Quittung oder das gemessene Seitenverhältnis.
3. **Begradigen:**
   - Textzeilen, Linien, gestrichelte Linien und Ränder werden vermessen.
   - Daraus entsteht ein B-Spline-Verschiebungsfeld. Eine robuste Gewichtung lässt Knicke an Falzen zu.
   - Danach folgen eine Feinkorrektur pro Zeile und das Ausrichten von Tabellen- und Rasterlinien.
4. **Aufräumen:** Papierhelligkeit und Papierfarbe werden geschätzt, um Schatten auszugleichen. Ordnerlöcher werden erkannt und mit Papierfarbe gefüllt.
5. **Filter:** Schwarzweiss wird entlang der Striche geglättet, entrauscht und als Umriss nachgezeichnet. Danach wird es mit doppelter Auflösung gerastert und mit CCITT G4 (Fax) komprimiert. Graustufen und Farbe werden als JPEG gespeichert.
6. **PDF:** Ein eigener PDF-Writer legt Bild und unsichtbaren Text (Tesseract) zusammen.

**Aufbau**

| Pfad | Inhalt |
| --- | --- |
| `index.html`, `site.js`, `img/` | Website |
| `app/index.html`, `app/app.css`, `app/app.js`, `app/theme.js` | Oberfläche und Bedienung |
| `app/scan.js` | Blatterkennung, Entzerrung, Begradigung, Tabellen, Löcher, Pinsel, Filter |
| `app/worker.js` | führt `scan.js` im Hintergrund aus |
| `app/g4.js` | CCITT-G4-Kompression für Schwarzweiss |
| `app/pdf.js` | PDF mit unsichtbarer Textebene |
| `app/ocr.js` | Steuerung der Texterkennung |
| `app/sw.js`, `app/manifest.webmanifest` | Offline-Betrieb und Home-Bildschirm |
| `app/*.traineddata.gz` | Sprachdaten für die Texterkennung |

Daten liegen in IndexedDB (Seiten und Dokumente) und in localStorage (Einstellungen).

**Verwendete Bibliotheken**

- [Tesseract.js](https://github.com/naptha/tesseract.js) 6.0.1 und [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 6.0.0, Apache-2.0
- [Tesseract-Sprachdaten](https://github.com/tesseract-ocr/tessdata_fast) (tessdata_fast), Apache-2.0

Alles andere ist selbst geschrieben.

**Selbst betreiben:** Wie die Seite veröffentlicht und unter einer eigenen Domain eingerichtet wird, steht in der [Anleitung](ANLEITUNG.md).

## Lizenz

Copyright © 2026 Pascal Baumgartner

Scanblick ist freie Software unter der [GNU Affero General Public License v3.0](LICENSE). Du darfst den Code nutzen, ändern und weitergeben. Wer eine geänderte Version öffentlich anbietet, muss deren Quellcode unter derselben Lizenz zugänglich machen.

Tesseract.js und die Sprachdaten stehen unter der Apache-Lizenz 2.0.
