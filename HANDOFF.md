# Vokabelmonster Handoff

- **Project status**: Core study flows, Goethe import/database recovery, and the mockup-led UI pass are implemented. The actual generated A1 JSON was not present in this checkout.
- **UI design skill**: `.claude/skills/frontend-design/SKILL.md` (installed from `anthropics/skills`; follow the user-provided mockups as the visual authority).
- **Live URL**: `https://farzaneh-alimhmmdi.github.io/Vokabelmonster/`
- **App version in this branch**: `1.5.5`
- **Last git tag**: `phase-7-done`

## Completed phases
- Phase 0: Skeleton, manifest, icons, service worker, IndexedDB v1, hash router, Settings diagnostics.
- Phase 1: Manual cards CRUD, duplicate lemma prevention, search & tag filter, default tags, article color-coding.
- Phase 2: Dictionary search (de.wiktionary.org + MyMemory), IndexedDB dictCache, pre-filled Add flow, offline fallback.
- Phase 3: SM-2 spaced repetition (`js/srs.js` + `tests/srs.test.mjs`), flashcard review UI, undo, `reviewLog`.
- Phase 4: German TTS (`js/tts.js`) on cards/search/review + exercise modes (Type, Multiple Choice, Cloze, Article).
- Phase 5: Stats (streak, SVG progress ring, 7-day chart, state counts, difficult words) + monster mascot states in Review.
- Phase 6: Backup/Restore (JSON & CSV), Share my word list (`navigator.share` / download), merge-without-duplicates, Study Settings.
- Phase 7: Paging for 5,000+ cards, SW update toast, in-app error log, Persian README.

## Current phase
Original feature phases (0–7) and all five visual redesign stages are complete: 1 (app shell/navigation), 2 (Words + Library), 3 (Search + word detail), 4 (Review), and 5 (Stats + Settings). Await final iPhone testing/confirmation.

## File map
- `index.html`: App shell, iOS meta tags, header, bottom tab bar.
- `manifest.webmanifest`: PWA manifest with relative `./` paths.
- `sw.js`: Service worker with versioned cache (currently `vokabelmonster-v1.5.5`) and relative precache URLs.
- `css/app.css`: Mobile-first styles, light/dark mode CSS variables, safe-area insets.
- `js/version.js`: Single source of truth for `APP_VERSION`.
- `js/app.js`: Bootstrap, IndexedDB init, SW registration, hash router.
- `js/db.js`: IndexedDB wrapper and schema v2 (`cards`, `reviewLog`, `settings`, `dictCache`, `wordLists`, `wordListItems`, `snapshots`).
- `js/ui/lists.js`, `js/word-lists.js`: imported-list library UI and pure parser/duplicate matching helpers.
- `js/ui/search.js`: Search tab UI and dictionary lookup.
- `js/ui/review.js`: Review queue, flashcard, and exercise modes.
- `js/ui/words.js`: Words CRUD, search/tag filters, and backup UI.
- `js/ui/stats.js`: Streak, daily-goal, state-count, activity-chart, and difficult-word dashboard.
- `js/ui/settings.js`: Settings & diagnostics, daily Calendar reminder setup, and optional due-count badge permission button.
- `js/ics.js`: Pure iCalendar generator with floating local time, recurrence, alarm, escaping, and UTF-8 folding.
- `js/reminders.js`: Daily-limit-aware due count, opportunistic app-badge updates, and study prompt UI.
- `css/screens/reminders.css`: Study prompt, reminder controls, steps, and transient toast styles.
- `icons/*`: Monster placeholder PNGs (192, 512, maskable 512, apple-touch-icon 180).

## Data model & DB version
- Current DB version: `3` (`vokabelmonster`); v3 repairs missing list stores/indexes after snapshotting existing learning data.
- Stores: `cards` (indexes: `lemmaNorm` unique, `srsDue`, `tags` multiEntry), `reviewLog` (indexes: `cardId`, `ts`), `settings`, `dictCache`, `wordLists`, `wordListItems` (`listId` index), and `snapshots`.
- DB v2 adds lists without altering card or SRS records. Migration takes an automatic one-time `before-db-v2` snapshot of the v1 stores inside the upgrade transaction.
- List rows are stored separately from cards; list deletion never removes imported cards. Full JSON backup includes lists/items, and each list can be shared as JSON.

## External APIs
- `de.wiktionary.org/w/api.php` (`origin=*`): German noun article/plural, POS, verb forms, examples.
- `api.mymemory.translated.net/get`: `de|fa` and `de|en` translations (no key, rate-limited for heavy use; cached in `dictCache`).

## Decisions made
- Kept `APP_VERSION` in `js/version.js` and mirrored `CACHE_VERSION` in `sw.js` (classic SW script) for maximum iOS Safari compatibility.
- Used `lemmaNorm` as the unique index name on `cards` for lowercase-normalized lemma duplicate prevention.

## Reminder limits / iPhone verification
- iOS PWAs cannot schedule their own local notifications; Notification Triggers and Periodic Background Sync are unavailable. The daily reminder is an imported recurring Calendar event with a Calendar alert, not a notification scheduled by this app. Web Push requires a server and is not implemented.
- App-icon badges are best-effort and only run when `navigator.setAppBadge` is supported and permitted. Permission is requested only after the Settings button is tapped; unsupported/denied APIs fail silently.
- Verify on an installed Home Screen PWA: create the Calendar event, confirm the daily repeat/alert and tappable app link, import the same `.ics` again and confirm it updates rather than duplicates, and test badge count/clear after answering due cards. This iPhone verification is still pending.

## Known bugs
- None confirmed; iPhone Calendar import behavior and iOS badge behavior still need device verification.

## Backlog
- Phase 1: Manual cards CRUD, default tags, search & tag filter.
- Phase 2: Dictionary search adapters (Wiktionary, MyMemory, OpenThesaurus).
- Phase 3: SM-2 spaced repetition & review UI.
- Phase 4: TTS & exercise modes.
- Phase 5: Stats & monster mascot states.
- Phase 6: Backup, CSV/JSON import/export, sharing between phones.
- Phase 7: Performance, error log, SW update toast, Persian README.
- Web Push with a server: future-only; requires HTTPS, an installed Home Screen app, iOS 16.4+, VAPID keys, and a server.

## How to run/test
```bash
python3 -m http.server 8000
# Open http://localhost:8000
```

## NEXT STEP
Verify Stage 5 on iPhone at 375px and 430px in light and dark mode: Stats summary/ring/chart/state rows/difficult words, plus Settings forms, dictionary-mode rows, backup/import controls, and diagnostics. No visual redesign stages remain.

## SHARING & CONVENIENCE (HIGH PRIORITY)
- Full-database Export/Import JSON (backup) and "Share list" (cards only, no SRS progress). Import merges by normalized lemma, never overwrites, and shows a preview ("12 new, 3 already exist").
- One-tap "Backup now" button on the Words screen using `navigator.share({files})` with download fallback.
- All primary actions reachable with one thumb at the bottom of the screen.
- Adding a word from search takes at most 2 taps.

## FEATURE: AUTO ARTICLE + VERB CONJUGATION (BACKLOG / NEXT)
- Offline-first data source order (adapter pattern):
  1. Bundled `/data/de-dict.json` (built with `/tools/build-dict.mjs` from kaikki.org German JSONL, loaded into IndexedDB `dictLocal`).
  2. Online fallback: German Wiktionary MediaWiki API (`origin=*`), 6s timeout + `AbortController`, cached in `dictCache`.
  3. Rule-based generator `/js/morphology.js` (pure functions, node-tested) for regular verbs only (`confidence: "guess"`, "please verify" badge; never guess irregular verbs).
- Nouns: always return article (`der/die/das`) + plural; support multiple genders (e.g. `der/das Joghurt`); leave `null` if unknown.
- Data model change (requires DB v2 migration + automatic snapshot):
  - Extend `verbForms` to `{ praesens: {ich,du,er,wir,ihr,sie}, praeteritum, partizip2, hilfsverb, separable, prefix, imperativ: {du,ihr,Sie} }`.
  - Add `comparative`, `superlative`, `genitive` to cards.
- UI: compact conjugation table (tap to expand), colored article badge, "verify" badge on guessed data, all fields editable before saving, `< 100ms` offline local search.
- Tests: node tests for `morphology.js` (`machen`, `arbeiten`, `lernen`, `öffnen`, etc.).

## FEATURE: IMPORT / EXPORT / BULK ADD / SHARING (BACKLOG / ENHANCEMENTS)
1. **Export** (`navigator.share({files})` with download fallback):
   - Full backup JSON (`cards`, `reviewLog`, `settings`, schema version, app version, `exportedAt`).
   - Share word list JSON (`vokabelmonster-words-YYYY-MM-DD.json`, cards only, optional tag/level filter).
   - CSV export (UTF-8 with BOM for Excel ä/ö/ü & Persian: `lemma, article, pos, plural, meaningFa, meaningEn, example, tags, level`).
2. **Import** (file picker + paste text):
   - Validate schema/format with clear error messages; preview (`"12 new, 3 already exist, 1 invalid"`); merge by normalized lemma (+ article for nouns) with skip or fill-empty-fields option; full-backup restore asks confirmation + takes automatic snapshot first.
   - Robust CSV parser in `js/csv.js` (quoted fields, `;`/`,`/tab delimiters, optional header) with node tests.
3. **Bulk Add** ("Add many words" screen):
   - Textarea (one entry per line) with optional dictionary enrichment.

## FEATURE: WORD LIST LIBRARY (implemented on this branch)
- New **Lists** tab: create a named/sourced list from pasted one-entry-per-line text or CSV/JSON, preview before save, maximum 2,000 items, and chunked IndexedDB writes.
- List details support in-memory search, “not added yet” filtering, single-word add, multi-select/add-selected, add-all confirmation, inline item edits, list edits/deletion, and JSON share/export/import.
- List items are separate from cards. Adding creates a fresh `new` SRS card, adds list and inferred A1–C2 source/name tags, enriches missing fields through the dictionary cache/online adapter, and tags enrichment failures `needs-review`. Existing cards are not overwritten; duplicates are detected by normalized lemma with article-aware noun matching.
- Full backup JSON now contains `wordLists` and `wordListItems`; import restores them and makes a pre-import automatic snapshot. The migration also preserves v1 data in `snapshots` before adding v2 stores.
- Tests: `node --test tests/*.test.mjs` (CSV, SRS, morphology, line parsing, and duplicate matching).
- iPhone smoke test: install/update the Home Screen app, create a 30-line list, add words individually and via multi-select, close/reopen and confirm marks/progress persist, then export/import a full backup.

## FEATURE: GOETHE LEVEL LISTS & LOCAL PDF CONVERTER
- Lists displays Goethe A1/A2/B1 level cards with import/replace, word totals and deck progress. The JSON file format is `{name, source, level, words:[{lemma, article?, plural?, pos?, example?, topic?}]}`. Re-import confirms replacement of list items only; existing cards remain untouched.
- Large level lists are stored in 100-item chunks, rendered 50 rows at a time, and can be added in batches of 20. Detail views include search, added/not-added/topic filters, TTS, multi-select and undo toast. Cards receive fresh SRS and level/list tags; missing data is tagged `needs-review`.
- Dev-only converter: `tools/pdf-to-list.mjs`; parser tests: `tests/goethe-list-parser.test.mjs`. It uses Poppler's `pdftotext -layout` executable (macOS: `brew install poppler`; Debian/Ubuntu: `sudo apt install poppler-utils`), not a deployed-app dependency.
- First inspect: `node tools/pdf-to-list.mjs /path/to/Goethe-A1.pdf A1 --inspect` prints 30 raw extracted lines and exits before parsing. After approving the sample, convert with `node tools/pdf-to-list.mjs /path/to/Goethe-A1.pdf A1 imports/goethe-a1.json`. Conversion reports entry/POS/article/failure counts and 30 random parsed entries, stops above 3% parse failures, and only writes beneath ignored `imports/`. It deliberately retains ambiguous umlaut plural notation as a note instead of guessing.
- No Goethe PDF was present in the repository/workspace during this implementation, so no vocabulary JSON was generated or verified against an official PDF. Request the source PDFs and inspect their 30-line extraction before accepting a conversion.
- No DB version bump was needed: IndexedDB records are schemaless and the added `level`, `pos`, `topic`, and notes values are additive fields. Existing card/SRS records are untouched.

## UI REDESIGN — STAGE 1 COMPLETE
- Replaced the edge-to-edge navigation with the floating six-tab pill in the agreed order: Search, Review, Words, Lists, Stats, Settings. Preserved every route and existing screen behavior; added `aria-current`, inline SVG icons, a due-review dot, and a scroll-collapsing sticky app header.
- Added tokenized light/dark styling in `css/tokens.css`, `css/base.css`, `css/components.css`, and screen styles under `css/screens/`; `css/app.css` imports tokens first. No new network font or UI dependency.
- APP_VERSION and service-worker cache version were `1.4.0` at Stage 1. All new CSS assets were precached. DB/SRS schemas and data were not changed by this visual stage.

## UI REDESIGN — STAGE 2 COMPLETE
- Redesigned Words with article/POS labels, clearer German and Persian/English meaning hierarchy, pronunciation and SRS-state indicators, tag chips, improved list rows, search affordance, and a thumb-reachable floating Add Word action. Existing CRUD, backup, search, and tag-filter behavior remains intact.
- Redesigned Library and list details with Goethe-level cards (including Persian level labels and progress), a sticky list-detail heading/progress indicator, clearer list-word rows, and responsive controls. Existing list import, add, share, edit/delete, and selection flows remain available.
- Added modular screen styles in `css/screens/words.css` and `css/screens/lists.css`; both are under 300 lines and use design tokens. No DB/SRS/routing changes or external dependencies. Version and SW cache are `1.4.1`.
- Validation: `node --test tests/*.test.mjs` (23/23), JavaScript syntax checks, and `git diff --check` passed. No physical iPhone rendering has been verified yet.
- Stages 3 (Search + word detail), 4 (Review), and 5 (Stats + Settings) are complete.
- Backlog only: **Merge Lists into Words**. Keep all six tabs, routing, and the Lists screen as-is; do not implement this backlog item as part of visual redesign.

## REVIEW FLASHCARD ALIGNMENT HOTFIX
- Default flashcard article and lemma share a centered flex line; the article is plain, color-coded text while article badges remain 24px pills in row/result contexts.
- Long German lemmas can wrap/hyphenate; Persian meaning remains a separate centered RTL block below the word line.
- Review is limited to presentation markup/styles; SRS/review behavior and other screen logic are unchanged. APP_VERSION and SW cache version are `1.4.2`.
- Requested iPhone cases: `das Haus`, `die Anmeldung`, `der Führerschein`, `die Aufenthaltserlaubnis`, `gehen`, and `die Straße`, at 375px/430px in light/dark mode. Physical iPhone validation is pending.

## UI REDESIGN — STAGE 3 COMPLETE
- Refreshed Dictionary Search with a token-styled search panel, clear loading/error/empty/suggestion states, responsive result header, structured meanings/verb forms/examples, and a prominent add action.
- Preserved dictionary lookup, debounce, caching, suggestions, TTS, existing-card detection, and add-to-Words flow; no data, dictionary, or routing behavior changed.
- Added `css/screens/search.css` to the app stylesheet and service-worker precache. APP_VERSION and cache version are `1.4.3`.
- Validation: `node --test tests/*.test.mjs`, JavaScript syntax checks, and `git diff --check` passed. iPhone validation is pending.
- Next: Stage 4 Review, now implemented below.

## UI REDESIGN — STAGE 4 COMPLETE
- Refreshed Review's progress toolbar, mascot status, mode selector, flashcard surface, prompts, choice buttons, feedback, and SRS rating controls with responsive, token-based styles.
- Preserved queue generation, all review modes, answer evaluation, SRS scheduling, undo/refresh, and card/review-log persistence. No data or review logic changed.
- Added `css/screens/review.css` to the app stylesheet and service-worker precache. APP_VERSION and cache version are `1.4.4`.
- Validation: `node --test tests/*.test.mjs`, JavaScript syntax checks, and `git diff --check` passed. Physical iPhone validation is pending.
- Stage 5 Stats + Settings is complete (see below).

## UI REDESIGN — STAGE 5 COMPLETE
- Refreshed Stats with a clearer daily-goal summary/ring, streak metrics, state indicators, responsive 7-day chart, and difficult-word rows. Settings now uses consistent cards, study-limit fields, dictionary-mode selectors, backup/import actions, diagnostics, and readable debug details.
- Preserved calculations, IndexedDB reads/writes, dictionary-mode selection, backup/share/import handlers, and diagnostics logic. No SRS/data/routing behavior changed.
- Added tokenized modular `css/screens/stats.css` and `css/screens/settings.css`, both under 300 lines, and precached them. APP_VERSION and cache version are `1.4.5`.
- Validation: `node --test tests/*.test.mjs`, JavaScript syntax checks, and `git diff --check` passed. Physical iPhone validation is pending.
- All five visual redesign stages are implemented; no stages remain after final device verification.

## GOETHE A1 BLANK-SCREEN / DATABASE RECOVERY FIX
- The repository did not contain `/imports/` or an A1 JSON file during reproduction; the local server returned 404 for `/imports/goethe-a1.json`. The generated envelope in `tools/goethe-list-parser.mjs` is `{name, source, level, words}` and the app expects entries with `lemma` and optional `article`, `plural`, `pos`, `example`, `topic` (plus supported optional notes/meanings).
- Reproduced the legacy IndexedDB failure scenario: a v2 database without the list stores throws `NotFoundError: No objectStore named wordLists in this database` when `getAllWordLists()` opens a transaction (`js/db.js`, previously around line 307; current code creates stores during v3 migration). The earlier upgrade branch only ran when `oldVersion < 2`, so a v2 database missing those stores never repaired them.
- Bumped DB_VERSION to 3. Upgrade snapshots existing cards/review logs/settings/dictionary cache in the upgrade transaction, then safely creates only missing `wordLists`/`wordListItems` stores or the missing listId index; it does not delete/replace stores or card/SRS data.
- Added explicit Goethe JSON shape validation with field-specific in-app import errors, catches list-progress lookup failures, pages list rows by 50, and saves imports in 200-item IndexedDB transaction chunks with yields between chunks. Added a visible render error card with Back and in-app Settings error logging for route, global, and unhandled-promise failures.
- New app/cache version is `1.4.6`. Validation includes a generated-shape 500-item fixture, 25 synthetic adds (first 5 + next 20), reopening IndexedDB and checking persistence, a v2-to-v3 migration snapshot/preservation test, 26 Node tests, syntax checks, and `git diff --check`. The user's actual A1 file and its original browser-console error remain unverified until that ignored `/imports` JSON is supplied.

## UI POLISH / FRONTEND-DESIGN SKILL
- Installed Anthropic's `frontend-design` skill in `.claude/skills/frontend-design/` with its Apache 2.0 license, sourced from `anthropics/skills` on GitHub.
- Refined the UI as a crisp German-study workbook: forest-green and warm-orange palette, subtle paper texture, sticky chrome, a stronger active tab and search hierarchy, explicit keyboard focus, and responsive light/dark tokens. App/cache version is `1.4.7`.
- No app logic, routes, card data, or SRS behavior changed.
