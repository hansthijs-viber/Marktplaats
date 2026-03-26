# Marktplaats Scout

Een Playwright-gebaseerde scout voor terugkerende zoektochten op `marktplaats.nl` naar accessoires en onderdelen voor een `VW T5 California`.

## Huidige scope

- Doorzoekt Marktplaats met meerdere zoekqueries per profiel
- Scoort advertenties op relevantie voor je bus
- Houdt rekening met:
  - `VW T5 California`
  - gewenste termen zoals `2 fietsen` en `trekhaak`
  - maximale prijs
  - blokkerende termen
- Schrijft een shortlist weg naar `output/latest-results.json`

## Projectstructuur

- [config/scout.config.json](/Users/hansthijs/Projects/Marktplaats/config/scout.config.json): zoekprofielen en marktinstellingen
- [scripts/run-scout.js](/Users/hansthijs/Projects/Marktplaats/scripts/run-scout.js): Playwright-runner
- [package.json](/Users/hansthijs/Projects/Marktplaats/package.json): npm-scripts en dependencies

## Installeren

```bash
npm install
```

De configuratie gebruikt standaard je lokale Chrome via Playwright `channel: "chrome"`, zodat je niet eerst losse Playwright browser binaries hoeft te installeren.

## Scout draaien

Headless:

```bash
npm run scout
```

Met zichtbare browser:

```bash
npm run scout:headed
```

## Configuratie

Pas [config/scout.config.json](/Users/hansthijs/Projects/Marktplaats/config/scout.config.json) aan om:

- nieuwe zoekprofielen toe te voegen
- budgetten te wijzigen
- gewenste of blokkerende termen aan te passen
- meer of minder resultaten te bewaren

## Lokale UI

Start de lokale shortlist-UI met:

```bash
npm run ui
```

Open daarna:

```text
http://localhost:4311
```

In de UI kun je:

- de shortlist bekijken
- filteren op status en montagetype
- kandidaten bewaren of afwijzen
- notities opslaan

Beslissingen worden bewaard in:

- [output/decisions.json](/Users/hansthijs/Projects/Marktplaats/output/decisions.json)

## Volgende stap

- Output uitbreiden met CSV of Markdown
- Meerdere onderdelenprofielen toevoegen
- Onderhandelingsteksten genereren voor shortlist-items
- Runs plannen via cron of een lokale scheduler
