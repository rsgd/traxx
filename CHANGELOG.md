# Changelog

## 0.4.4 – 2026-12-26

- Fehler behoben: Während einer Veröffentlichung konnte das Stylesheet als HTML-Seite ausgeliefert und zwischengespeichert werden; die App erschien dann ungestaltet. Unbekannte Adressen liefern jetzt 404, und die App speichert keine HTML-Antwort mehr als Stylesheet oder Skript.

## 0.4.3 – 2026-12-26

- Aufgaben-Karten und Timer haben einen leichten diagonalen Verlauf

## 0.4.2 – 2026-12-26

- Erinnerungen: Ein Gerät mit eingeschalteten Erinnerungen meldet sich bei jedem Start neu an; so bekommt es auch dann Mitteilungen, wenn der Server es nicht (mehr) kennt
- Erinnerungsdienst: Lehnt der Push-Dienst eine Mitteilung ab, steht das samt Grund im Protokoll

## 0.4.1 – 2026-12-26

- Akku: Die Tonausgabe bleibt nur an, solange ein Timer offen ist oder ein Ton spielt, und ruht im Hintergrund

## 0.4.0 – 2026-12-25

- Kinder haben zwei Ansichten mit Umschalter unten: „TRÄXX“ zeigt nur die Aufgaben von heute, „Logbuch“ den Kopf mit dem Menü, den Tageswechsler, eine Übersicht pro Aufgabe (z. B. „3× · ca. 1 ½ Gläser“) und den Verlauf
- Wenige Aufgaben füllen den Bildschirm
- Mehr Abstand zur Statusleiste auf dem iPhone

## 0.3.1 – 2026-12-24

- Medienzeit steht als Streifen über den Aufgaben und zeigt, was heute noch offen ist
- Aufgaben zeigen nur noch „Zuletzt …“, nicht mehr, wann sie wieder gehen
- Neues Symbol: Gamepad

## 0.3.0 – 2026-12-24

- Medienzeit: neue Aufgaben-Art mit Minuten pro Wochentag; der Schalter zeigt, was heute übrig ist. Stoppen und später weiterschauen geht.
- Aufgaben können Medienzeit bringen (z. B. Haushalt mit Auswahl, +10 Min.). Die Zeit zählt, sobald die Eltern den Eintrag unter „Zu bestätigen“ bestätigt haben, bis zur Obergrenze pro Tag.
- Timer: Ticken, Ton am Ende (Glocke, Gong, Piepen, Melodie) und Mitteilung am Ende an Kind, Eltern oder beide
- Der Erinnerungsdienst prüft jede Minute statt alle fünf Minuten
- Neue Symbole: Bildschirm, Haus

## 0.2.1 – 2026-12-24

- Erinnerungen: Uhrzeiten über eigene Uhrzeit-Felder statt über ein Textfeld, das auf dem iPhone nur Ziffern zuließ
- Aufgaben mit Erinnerung tragen in „Kinder & Aufgaben“ eine Glocke

## 0.2.0 – 2026-12-23

- Anmeldung: Kinder mit ihrem Vornamen, Eltern mit Passwort; jedes Kind sieht nur die eigenen Daten
- Mengen-Aufgaben: Antworten sind unterschiedlich hoch gefüllt
- Erinnerungen per Mitteilung, wenn eine Aufgabe zu einer Uhrzeit noch fehlt (Kind, Eltern oder beide)
- Neues Symbol: Pfote

## 0.1.0 – 2026-12-22

Erste Version.

- Kinderansicht: Aufgaben als Buttons in ihrer Farbe, Auswahl-Sheet, Timer, Sperrzeit, Konfetti, Rückgängig, Protokoll, letzte sieben Tage
- Elternansicht: Wochenraster pro Kind, Tagesprotokoll, Einträge nachtragen und löschen, eigene Aufgaben (Windel)
- Kinder und Aufgaben verwalten
- Offline: Einträge werden auf dem Gerät gehalten und später gesendet
- Installierbar auf dem Home-Bildschirm
