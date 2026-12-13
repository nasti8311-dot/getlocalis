# FiiViu – Unternehmensdaten zum späteren Eintragen

Diese Datei ist eine interne Checkliste. **Keine Daten hier ausfüllen, bevor die Gesellschaft offiziell registriert ist.** Anschließend ausschließlich die Angaben aus den offiziellen Register- und Steuerunterlagen übernehmen.

## Stammdaten
- [ ] Rechtlicher Firmenname inkl. Rechtsform:
- [ ] CUI:
- [ ] ONRC-Handelsregisternummer:
- [ ] Eingetragener Sitz – Straße und Hausnummer:
- [ ] Ort / Kreis oder Sektor:
- [ ] Postleitzahl:
- [ ] Land:
- [ ] TVA-/Umsatzsteuerstatus:
- [ ] TVA-/USt.-Identifikationsnummer (falls vorhanden):
- [ ] Offizielle Telefonnummer:
- [ ] Rechtliche Kontakt-E-Mail:
- [ ] Vertretungsberechtigte Person (falls offenzulegen):

## Danach konsistent aktualisieren
- [ ] `legal/impressum.html`
- [ ] `legal/politica-de-confidentialitate.html`
- [ ] `legal/termeni-si-conditii.html`
- [ ] `legal/anulare-si-rambursare.html`
- [ ] `legal/termeni-furnizori.html`
- [ ] `legal/termeni-afiliere.html`
- [ ] Weitere Sprachvarianten und rechtliche Footer-/Checkout-Hinweise
- [ ] Rechnungs-, Buchungs- und E-Mail-Vorlagen
- [ ] Stripe-Geschäftsprofil und steuerliche Angaben

## Freigabe vor Live-Zahlungen
- [ ] Rechtliche und steuerliche Prüfung in Rumänien abgeschlossen
- [ ] Vertrags-/Rechnungsfluss des 20/80-Modells bestätigt
- [ ] Stripe-Live-Konto und Live-Webhook separat geprüft
- [ ] Storno, Erstattung, Buchungsbestätigung und Kapazitätslogik Ende-zu-Ende getestet
- [ ] Explizite Freigabe für Entfernung der Stripe-Testmodus-Sperre erteilt

Stripe-Testmodus bleibt bis zu dieser Freigabe aktiv.