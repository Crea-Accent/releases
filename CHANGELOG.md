<!-- @format -->

# Changelog

## 0.7.1

### Patch Changes

- e7ab5d8: ## Voorraad zoeken in Desktop Spotlight hersteld

    Het zoeken naar voorraadartikelen vanuit de desktop Spotlight-zoekbalk werkt opnieuw zonder foutmeldingen.

    ### Changed
    - **Spotlight-zoekfunctie**: Voorraadopvraging bijgewerkt naar het juiste overzichtseindpunt zodat artikelen en aantallen weer correct in de zoekresultaten verschijnen.

## 0.7.0

### Minor Changes

- e7ab5d8: ## Globale Spotlight Launcher toegevoegd

    De Electron Desktop-app beschikt nu over een zwevende OS-brede Spotlight-zoekbalk (`Ctrl + Shift + Space`) waarmee je vanuit elke applicatie direct kunt zoeken en navigeren binnen Crea-Accent Studio.

    ### Added
    - **Spotlight Launcher**: Nieuw zwevend zoekvenster (`Ctrl + Shift + Space`) met directe live zoekresultaten voor dossiers, projecten, Cafca-bestelbonnen, magazijnvoorraad, richtlijnen en Studio-apps. Na selectie wordt het hoofdvenster automatisch geopend of naar voren gehaald op de gekozen bestemming.

    ### Changed
    - **Snelstart-zoekbalk (`Ctrl + Shift + Space`)**: De globale sneltoets is voortaan standaard ingeschakeld en opent het nieuwe zelfstandige Spotlight-venster in plaats van de interne zoekbalk.

## 0.6.0

### Minor Changes

- e7ab5d8: ## Lokale Windows-schijven beschikbaar in Bestanden

    De Electron Desktop-app biedt nu directe toegang tot lokale Windows-schijven op je eigen pc vanuit de Bestanden-app, inclusief voorvertoning, zoeken en veilig bestandsbeheer.

    ### Added
    - **Lokale schijven & bestandsbeheer**: Beschikbare Windows-stations (met volumenaam en opslagstatistieken) worden uitgelezen en ondersteunen bladeren, voorvertonen tot 15 MB, schrijven, mappen aanmaken, hernoemen, kopiëren, verwijderen en recursief zoeken.
    - **Veilige afscherming**: Windows-systeemmappen (zoals `Windows`, `Program Files`, `ProgramData`, `System Volume Information` en `$RECYCLE.BIN`) en het verwijderen van volledige schijven zijn geblokkeerd.

## 0.5.0

### Minor Changes

- e7ab5d8: ## Desktop-ondersteuning voor Bestanden, Rechten & Opschoning

    De Desktop-app sluit aan op de vernieuwde Bestandsverkenner en rechtenstructuur, en overbodige Discord-koppeling is verwijderd.

    ### Changed
    - **Bestanden, Documentatie & Verkenner-koppeling**: Bijgewerkte navigatie, metadata (`files` op poort `4010` en `docs` op poort `4011`) en directe koppeling met Windows Verkenner vanuit de Bestandsverkenner.
    - **Venster-, bijlage- & OAuth-afhandeling**: Interne Studio-links openen voortaan betrouwbaar in een eigen companion-venster en `blob:`/`data:`-bijlagen (zoals e-mailbijlagen) en OAuth-popups behouden hun native sessiecontext zonder vast te lopen op `chromewebdata`.

    ### Deleted
    - **Discord Rich Presence (RPC)**: Discord-activiteitsstatus en bijbehorende taakbalk-/systeemvakoptie verwijderd uit de Desktop-app.

## 0.4.7

### Patch Changes

- Split dedicated `mail` (`mail.crea-accent.app`), `events` (`events.crea-accent.app`), and `stock` (`stock.crea-accent.app`) applications out of `app`, add stock management & werkbon timer features across web and mobile, and align `ai.crea-accent.app` MCP/Gemini gateway.

## 0.4.6

### Patch Changes

- Port the Xernerx desktop update cycle: `wscript.exe` VBScript + PowerShell silent installer handoff, per-machine UAC elevation, startup loop guard, `AbortSignal.timeout()` network calls, user-data metadata persistence across updates, local desktop HTTP bridge detection in `Header`, and tag-triggered `macos-latest` CI release builds.
- Synchronize CAFCA SQL & BOAPI SOAP integration, CreAI (Google Gemini) & MCP gateway (`mcp.crea-accent.app`, port 5004), fast NAS dossier indexing without synchronous N+1 SMB stalls, remote database `RegExp` query serialization, and unified `ServerDummi` host environment & NSSM service supervision.

## 0.4.5

### Patch Changes

- Fix standalone desktop release build script and remove deprecated pnpm.onlyBuiltDependencies field.

## 0.4.4

### Patch Changes

- Add official Crea-Accent Outlook HTML signatures with inline CID image delivery, extract embedded predecessor messages on CC/forwarded mails, highlight unread mails with accent border, fix mail forward delivery and sidebar folder tree DnD, and refine planning event typography and side-by-side column alignment.

## 0.4.3

### Patch Changes

- Add the Admin Cameras tab (`?tab=cameras`), camera stream tunneling (`GET /cameras/:id/stream` & `/snapshot`, `PUT /cameras`), HTTP Basic/Digest upstream camera authentication, NextAuth JWE session & credential verification in `serviceServer.ts`, pre-seeded office cameras (`videofoon` & `appartement`), and silent desktop auto-updates.

## 0.4.2

### Patch Changes

- Lay out overlapping timed agenda events side-by-side in `AgendaGrid` and `AgendaMonthAndListViews`, and add a direct GitHub Releases API fallback to `desktop` and `VersionTracker` when `/core/downloads/app` is unreachable.

## 0.4.1

### Patch Changes

- Add 2-way Microsoft Outlook Categories sync across Planning and Mail with grouped category sections, large colored category banners, and custom category display names (keeping uncategorized incoming emails at the top), support crossing off completed Calls & Taken, ensure deadline-only tasks/calls sync as true all-day events in Outlook, widen Dossier/Project link selectors, and fix `apps/api` build + desktop updater fallbacks.

## 0.4.0

### Minor Changes

- fixed issues

### Patch Changes

- Include `pnpm-workspace.yaml` (`allowBuilds` for `electron` and `electron-winstaller`) when syncing desktop releases to `Crea-Accent/releases` so CI dependency installation succeeds and publishes release assets.

## 0.3.0

### Minor Changes

- fixed issues

### Patch Changes

- Include `pnpm-workspace.yaml` (`allowBuilds` for `electron` and `electron-winstaller`) when syncing desktop releases to `Crea-Accent/releases` so CI dependency installation succeeds and publishes release assets.

## 0.2.7

### Patch Changes

- Sync desktop release builds directly to public `Crea-Accent/releases` repository during `pnpm studio ship` so GitHub Actions builds on public runners with native `GITHUB_TOKEN` (no cross-repo PAT secret needed).

## 0.2.6

### Patch Changes

- Publish desktop installer assets per-OS immediately on completion, add workflow concurrency deduplication, and use macos-14 arm64 builds so macOS runner queues never stall or block Windows/Linux releases.

## 0.2.5

### Patch Changes

- Fix duplicate `--publish never` CLI flag in GitHub Actions desktop packaging workflow so `electron-builder` does not attempt to publish during the build step.

## 0.2.4

### Patch Changes

- Fix build error

## 0.2.3

### Patch Changes

- Changed update and download behavior

## 0.2.2

### Patch Changes

- Fix cross-subdomain production session cookies on Vercel, prevent login redirect loops, and fix `clients/desktop/release/*` artifact paths in GitHub Actions.

## 0.2.1

### Patch Changes

- Align GitHub Actions desktop release workflow, `/core/downloads/app` endpoint, desktop auto-updater, and download page with Xernerx Suite.

## 0.2.0

### Minor Changes

- d880337: Add Startpagina daily program view, two-way Outlook calendar & shared colleague calendar sync, custom Outlook category tags mapping, and interactive task queue drag-and-drop.

## 1.0.0

- Initial release of Crea-Accent Studio.
