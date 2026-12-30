# FiiViu – rechtliche Texte und Launch-Vorbereitung

Dieses Verzeichnis enthält die mehrsprachigen Arbeitsfassungen der Rechtstexte. Sie sind strukturell vorbereitet, aber **noch keine anwaltlich geprüfte oder zur Veröffentlichung freigegebene Endfassung**.

## Aktuelles Betriebsmodell (technischer Stand)
- FiiViu ist als Vermittlungsplattform konzipiert; der jeweilige Anbieter erbringt das Erlebnis.
- Im aktuellen 20/80-Modell zahlt der Kunde 20 % des Gesamtpreises online über Stripe an FiiViu.
- Die verbleibenden 80 % zahlt der Kunde direkt an den Anbieter vor Ort. FiiViu zieht diesen Betrag nicht ein.
- Stripe bleibt ausdrücklich im **Testmodus**. Es dürfen keine echten Kundenzahlungen angenommen werden.
- Unterstützte Währungen und konkrete Zahlungsarten richten sich nach dem jeweils aktiven Angebot und der Checkout-Konfiguration.

## Unternehmensdaten – bewusst offene Platzhalter
Die folgenden Angaben dürfen erst nach erfolgter Unternehmensregistrierung anhand offizieller Dokumente eingetragen werden. Bis dahin bleiben sie offen und dürfen nicht geschätzt oder durch Beispieldaten ersetzt werden:

- Vollständiger rechtlicher Unternehmensname einschließlich Rechtsform
- CUI / Steuernummer
- Handelsregisternummer (ONRC)
- Vollständiger eingetragener Sitz (Straße, Hausnummer, Ort, Kreis/Sektor, Postleitzahl, Land)
- Umsatzsteuerstatus und ggf. TVA-/USt.-Identifikationsnummer
- Gesetzlich erforderliche Kontaktangaben (Telefon, E-Mail, ggf. elektronische Zustelladresse)
- Vertretungsberechtigte Person, soweit gesetzlich offenzulegen
- Zuständige Aufsichts-/Beschwerdestellen und weitere Pflichtangaben, soweit für das konkrete Geschäftsmodell erforderlich

## Vor dem kommerziellen Live-Launch
1. Alle Platzhalter in Impressum, Datenschutz, AGB, Anbieterbedingungen, Affiliate-Bedingungen sowie Rückerstattungs-/Stornierungsinformationen anhand der Register- und Steuerunterlagen ausfüllen.
2. Prüfen, dass dieselben Unternehmensdaten konsistent auf allen Sprachversionen, Rechnungs-/E-Mail-Vorlagen, Checkout-Informationen und Anbieter-/Partnerverträgen erscheinen.
3. Das tatsächliche Zahlungs- und Vertragsmodell durch einen in Rumänien qualifizierten Rechtsberater und Steuerberater prüfen lassen. Insbesondere muss die Einordnung der 20-%-Onlinezahlung als Vermittlungsgebühr/Provision mit dem tatsächlichen Vertrags- und Rechnungsfluss übereinstimmen.
4. Verbraucherinformationen, Widerrufsausnahmen, Stornierungen, Erstattungen, Datenschutz/Cookies, Plattformpflichten (einschließlich ggf. DSA/P2B/DAC7/DSA-Transparenzpflichten) und Anbieter-Verifikation für das konkrete Setup prüfen.
5. Stripe-Live-Modus erst nach separater Freigabe aktivieren: Live-Schlüssel, Live-Webhook-Signatur, Stripe-Konto-/Geschäftsprofil, Auszahlungs- und Steuerdaten sowie echte Testbuchung/Erstattungsabläufe kontrollieren. Die Anwendung ist derzeit technisch auf Testmodus begrenzt.

## Wichtiger Hinweis
Diese Texte sind Arbeitsfassungen und keine individuelle Rechts- oder Steuerberatung. Der öffentliche Live-Betrieb darf erst nach Ergänzung der Pflichtangaben und fachlicher Prüfung erfolgen.

## Interne rechtliche Prüfung (30.12.2026)

Die vorläufige Prüfung nach rumänischem Recht und dem aktuellen technischen 20/80-Zahlungsfluss ist in [LEGAL-REVIEW-RO-2026-12-30.md](./LEGAL-REVIEW-RO-2026-12-30.md) dokumentiert. Sie enthält die Launch-Blocker, die offenen Fragen an rumänische Rechts- und Steuerberatung sowie eine NO-GO-Empfehlung bis zur Klärung. Das Dokument ist eine interne Issue-Spotting-Notiz und keine anwaltliche Freigabe.


## Abgleich vom 30.12.2026

- Kunden-AGB, Anbieterbedingungen und Stornierungsregeln bilden FiiViu als Vermittlungsplattform ab: Erlebnisvertrag Kunde–Anbieter; FiiViu erbringt die eigene Plattform-/Vermittlungsleistung.
- 20 % des angezeigten Gesamtpreises werden online an FiiViu für diese Plattformleistung gezahlt; 80 % werden direkt an den Anbieter gezahlt. FiiViu vereinnahmt oder verwahrt die 80 % nicht.
- Die Affiliate-Bedingungen wurden an die technische Berechnung von 5 % des gesamten angezeigten Buchungswerts angepasst. Rückerstattungen der vor Ort gezahlten 80 % müssen FiiViu zur manuellen Provisionskorrektur gemeldet werden.
- Anbieterbedingungen und Datenschutzerklärung enthalten jetzt eine bedingte DAC7-Regelung: erforderliche Anbieter-/Steuerdaten werden erhoben und gemeldet, soweit FiiViu nach den tatsächlichen Aktivitäten gesetzlich meldepflichtig ist.
- Die öffentlichen DPAs von Cloudflare, Resend und Stripe wurden online geprüft; kontospezifische Vertragspartei und Annahmedatum sind nicht öffentlich verifizierbar.

**Wichtig:** Die Rechtstexte sind als Arbeitsfassung inhaltlich abgestimmt, aber noch nicht für einen kommerziellen Livebetrieb freigegeben. Da der Betreiber noch nicht gegründet ist, müssen Firmenname, Rechtsform, CUI, ONRC-Nummer, eingetragener Sitz und Steuerstatus nach Gründung aus den offiziellen Dokumenten eingetragen werden. Bis dahin keine echten Buchungen, Livezahlungen oder Anbieter-Onboardings.


## Provider contract v1.3

New provider registrations use contract version v1.3 (effective 30 December 2026). The same version is rendered in the DE/EN/RO provider terms, captured in the server-generated acceptance snapshot, hashed, logged and emailed as a PDF. Historical v1.2 acceptance records remain unchanged. The legacy `/legal/anbieter-bedingungen.html` URL redirects to the canonical multilingual `/legal/termeni-furnizori.html?lang=de` page.

Provider self-registration remains disabled until the operator's official legal name, registered address, CUI and Trade Register number are configured after incorporation. This avoids collecting new provider acceptances against an unidentified platform operator.
