# Duel Synapse: KodeX by MEIOCG

> **© 2023–2026 Meta Insider OCG (MEIOCG). All rights reserved. Not open source.**
> This repository is public to read, not to reuse. Copying, forking for reuse, modifying, redistributing or republishing any part of KodeX needs written permission first: **metainsiderocg@gmail.com** (subject "KodeX permission request").
> Full terms: [LICENSE.md](LICENSE.md) · https://kodex.meiocg.org/license

Private, centralized card-data and ruling repository powering Duel Synapse and related MEIOCG applications.

## Repository status

**Visibility:** Private  
**Primary project:** Duel Synapse  
**Database name:** KodeX  
**Owner/brand:** MEIOCG

KodeX is intended to remain a private source repository. Public applications must not depend on unauthenticated access to this GitHub repository or expose repository credentials in browser-side code.

## Planned consumers

- Duel Synapse
- MEIOCG card-search tools
- Future authorized MEIOCG applications

## Architecture

The repository is designed around static, versioned data so authorized application infrastructure can retrieve data efficiently without repeatedly querying an external card API.

```text
Duel-Synapse-KodeX
├── data/
│   ├── cards.json
│   ├── cards.min.json
│   ├── metadata.json
│   └── rulings/
├── indexes/
│   ├── name.json
│   ├── id.json
│   ├── archetype.json
│   ├── type.json
│   └── search.json
├── images/
│   ├── thumbnails/
│   └── cards/
└── index.html
```

## Security model

- Keep this repository **private**.
- Never place GitHub tokens, server credentials, API keys, private keys, or deployment secrets in tracked files.
- Never ship GitHub credentials to client-side JavaScript.
- Public frontends should consume only intentionally public application/API responses.
- Sensitive database files and administration endpoints should remain behind server-side authentication/authorization.
- Do not create unrestricted endpoints that mirror or download the entire KodeX dataset.
- Use environment variables or the deployment platform's secret store for credentials.
- Rotate any credential immediately if it has ever been committed to Git history.
- Treat GitHub repository access and production-server access as separate security boundaries.

## Data source

The initial Yu-Gi-Oh! dataset is intended to be imported from YGOPRODeck and stored locally, following its API guidance to cache/store pulled data and avoid unnecessary API calls.

Source: https://ygoprodeck.com/api-guide/

## Important

Do not treat the database as complete until `metadata.json` reports a populated dataset. Changes to the schema or indexes should preserve compatibility with existing Duel Synapse consumers unless deliberately versioned.

MEIOCG is an independent project and is not affiliated with or endorsed by Konami or YGOPRODeck.

## MEIOCG Perfect Rulebook

Castel Noleal's rulebook, read at `kodex.meiocg.org/rulebook/`. `rulebook/ui.html` is the reader (home, search, chapters, A–Z, ruling cases, saved, sources, print/PDF, share sheet); `rulebook/index.html` is that page with the data put in. Each ruling has its own link, `kodex.meiocg.org/rulebook/KD-007`, which the worker serves with that ruling's title and text for link previews (picture: `assets/og/rulebook.png`). A new edition from the rulebook editor goes in with `python3 scripts/build_rulebook.py --import KodeX_Rulebook_vX.html` (it also rebuilds `data/rulebook.json` for the website and the KodeX app's offline copy). **Adding a ruling yourself:** KodeX Control (`kodex.meiocg.org/control/`) › **Rulebook** › **New ruling** (or Edit / Remove any ruling), then **Publish**. It saves `data/rulebook.json` and `rulebook/index.html` in one commit; the KodeX app (10.5.7 and later), the website and the Rulebook page pick it up within minutes, with no app update. Rulings added there are marked `addedBy: "control"`, and `--import` of a new edition keeps them. Test: `node tests/server/rulebook-route.test.mjs`.

## KodeX app

The Android app's source is in `app/`. See `app/README.md`.

## Card scanner data

The card scanner is part of the KodeX app (not the website). It downloads `scan/cards.json` from this site: passcodes, names, set codes and alternate artworks of every card. `scripts/build_scan_index.py` builds that file from `data/cards.min.json`, and the *Update MEIOCG Database* and *Build Kodex Search Index* workflows rebuild it. `scan/match.js` is the matching code that the app embeds. `node --test tests/scan/match.test.cjs` tests it.
