<!-- @format -->

# Changelog — `clients/mobile`

## 1.14.0

### Minor Changes

- 4b0ed37: ## Live heraansluiting op lopende CreAI-taken en slash-commando's in de mobiele app

    Het CreAI-tabblad in de mobiele app hervat lopende AI-gesprekken voortaan automatisch live en biedt directe slash-commando's tijdens het typen.

    ### Added
    - **Slash-commando's in CreAI-invoerveld**: Typ `/` in het invoerveld om direct te kiezen uit veelgebruikte snelcommando's (`/foto`, `/arei`, `/dossier`, `/duotecno`, `/mail`, `/planning`, `/nas`, `/samenvat`, `/antwoord`, `/vergelijk`).
    - **Live heraansluiting op lopende gesprekken**: Bij het openen van een gesprek waarin CreAI nog actief aan het antwoorden is, sluit de app automatisch weer aan op de live stream inclusief tussentijdse tekst, afbeeldingen en toolstappen.
    - **Lokale QR-code matrixgenerator (`qrMatrix.ts`) & extra iconen (`icons.ts`)**: Pure ISO/IEC 18004 QR-matrixgenerator (`generateQrMatrix`, versies 1–5, ECC niveau L) en aanvullende Lucide-iconen (`Copy`, `Eye`, `EyeOff`, `KeyRound`, `QrCode`, `ScanLine`, `ShieldCheck`, `Smartphone`) toegevoegd voor native QR-weergave en authenticatie-UI in de mobiele app.
    - **QR-koppeling, koppelcode & toestelgoedkeuring**: Nieuw QR-koppelingsvenster (`MobileQrModal`) met live camera-scanner, handmatige 6-tekens koppelcode, 1-tik goedkeuring van gedetecteerde wachtende browser-/desktopschermen op het netwerk, accountwissel via deel-QR, het tonen van een eigen QR-code of deel-QR om andere toestellen direct aan te melden en automatische opening via binnenkomende `crea-accent://`-QR-links (`expo-linking`).

    ### Changed
    - **Vernieuwd aanmeldscherm & directe QR-acties**: Het aanmeldscherm in het Vandaag-tabblad (_Welkom terug!_) heeft voortaan duidelijke veldlabels, een oogicoon om het wachtwoord tijdelijk weer te geven en directe knoppen voor **Scan QR / Code** en **Toon QR**. Ook het accountvenster en **Instellingen → Toestel koppeling** bieden rechtstreekse knoppen om de QR-scanner te openen of een sessie-QR te delen.
    - **Uniforme QR-koppelingsafhandeling & appversie**: De schermen voor toestelkoppeling en instellingen gebruiken nu dezelfde gecentraliseerde QR-challenge lookup en goedkeuring (inclusief fallback naar browser-goedkeuring) en de mobiele appversie is bijgewerkt naar `1.12.2`.
    - **Expo SDK 59 & compatibiliteitsupdate**: De mobiele app is bijgewerkt naar Expo SDK 59 met aangepaste overlay-positionering in de debug-overlay, pennotities en het werkruimte-laadscherm voor stabiele weergave op nieuwere toestellen.

## 1.13.0

### Minor Changes

- 4b0ed37: ## Live heraansluiting op lopende CreAI-taken en slash-commando's in de mobiele app

    Het CreAI-tabblad in de mobiele app hervat lopende AI-gesprekken voortaan automatisch live en biedt directe slash-commando's tijdens het typen.

    ### Added
    - **Slash-commando's in CreAI-invoerveld**: Typ `/` in het invoerveld om direct te kiezen uit veelgebruikte snelcommando's (`/foto`, `/arei`, `/dossier`, `/duotecno`, `/mail`, `/planning`, `/nas`, `/samenvat`, `/antwoord`, `/vergelijk`).
    - **Live heraansluiting op lopende gesprekken**: Bij het openen van een gesprek waarin CreAI nog actief aan het antwoorden is, sluit de app automatisch weer aan op de live stream inclusief tussentijdse tekst, afbeeldingen en toolstappen.
    - **Lokale QR-code matrixgenerator (`qrMatrix.ts`) & extra iconen (`icons.ts`)**: Pure ISO/IEC 18004 QR-matrixgenerator (`generateQrMatrix`, versies 1–5, ECC niveau L) en aanvullende Lucide-iconen (`Copy`, `Eye`, `EyeOff`, `KeyRound`, `QrCode`, `ScanLine`, `ShieldCheck`, `Smartphone`) toegevoegd voor native QR-weergave en authenticatie-UI in de mobiele app.
    - **QR-koppeling, koppelcode & toestelgoedkeuring**: Nieuw QR-koppelingsvenster (`MobileQrModal`) met live camera-scanner, handmatige 6-tekens koppelcode, 1-tik goedkeuring van gedetecteerde wachtende browser-/desktopschermen op het netwerk, accountwissel via deel-QR, het tonen van een eigen QR-code of deel-QR om andere toestellen direct aan te melden en automatische opening via binnenkomende `crea-accent://`-QR-links (`expo-linking`).

    ### Changed
    - **Vernieuwd aanmeldscherm & directe QR-acties**: Het aanmeldscherm in het Vandaag-tabblad (_Welkom terug!_) heeft voortaan duidelijke veldlabels, een oogicoon om het wachtwoord tijdelijk weer te geven en directe knoppen voor **Scan QR / Code** en **Toon QR**. Ook het accountvenster en **Instellingen → Toestel koppeling** bieden rechtstreekse knoppen om de QR-scanner te openen of een sessie-QR te delen.
    - **Uniforme QR-koppelingsafhandeling & appversie**: De schermen voor toestelkoppeling en instellingen gebruiken nu dezelfde gecentraliseerde QR-challenge lookup en goedkeuring (inclusief fallback naar browser-goedkeuring) en de mobiele appversie is bijgewerkt naar `1.12.2`.
    - **Expo SDK 59 & compatibiliteitsupdate**: De mobiele app is bijgewerkt naar Expo SDK 59 met aangepaste overlay-positionering in de debug-overlay, pennotities en het werkruimte-laadscherm voor stabiele weergave op nieuwere toestellen.

## 1.12.2

### Patch Changes

- 4b0ed37: ## Achtergrondlocatie zonder permanente melding of indicator

    De achtergrondlocatietracking in de mobiele app draait voortaan stil op de achtergrond zonder een permanente voorgrondmelding op Android of achtergrondlocatie-indicator op iOS.

    ### Changed
    - **Achtergrondlocatie**: De Android-voorgrondservice en -melding voor werftracking en de iOS-indicator voor achtergrondlocatie zijn uitgeschakeld zodat locatietracking onopvallend op de achtergrond blijft werken.

## 1.12.1

### Patch Changes

- e7ab5d8: ## Verbeterde eigenaarherkenning in de mobiele agenda

    Het selecteren van de standaard eigenaar bij agenda-afspraken in de mobiele app houdt nu rekening met gedeelde e-mailadressen.

    ### Changed
    - **Agendamodal**: De standaard geselecteerde medewerker wordt voortaan eerst gezocht op gebruikers-ID, naam en actieve gebruiker voordat er op e-mailadres wordt teruggevallen.

## 1.12.0

### Minor Changes

- e7ab5d8: ## Verbeterde fasefilters en bulk-acties in Werfstatistiek

    Het tabblad Werfstatistiek binnen Dossiers op mobiel gebruikt nu compacte keuzemenu’s om te filteren op hoofdfase en specifieke arbeidsregel, met knoppen om alle bijbehorende regels in één keer af te boeken of weer ongedaan te maken.

    ### Added
    - **Bulk ongedaan maken per fase**: Nieuwe actieknop (`×`) naast het keuzemenu voor hoofdfase en specifieke arbeidsregel om alle bijbehorende voltooide arbeidsregels in één keer terug open te zetten.

    ### Changed
    - **Fasefilters in Werfstatistiek**: De horizontale pill-lijsten voor hoofdfases en specifieke arbeidsregels vervangen door overzichtelijke dropdown-keuzemenu’s met bijbehorende actieknoppen voor afboeken en ongedaan maken.
    - **Gefaseerd laden per offerte**: In Werfstatistiek worden offerteregels nu pas opgehaald zodra een offerte wordt opengeklapt, zodat dossiers met meerdere offertes sneller openen.

## 1.11.0

### Minor Changes

- e7ab5d8: ## Verbeterde fasefilters en bulk-acties in Werfstatistiek

    Het tabblad Werfstatistiek binnen Dossiers op mobiel gebruikt nu compacte keuzemenu’s om te filteren op hoofdfase en specifieke arbeidsregel, met knoppen om alle bijbehorende regels in één keer af te boeken of weer ongedaan te maken.

    ### Added
    - **Bulk ongedaan maken per fase**: Nieuwe actieknop (`×`) naast het keuzemenu voor hoofdfase en specifieke arbeidsregel om alle bijbehorende voltooide arbeidsregels in één keer terug open te zetten.

    ### Changed
    - **Fasefilters in Werfstatistiek**: De horizontale pill-lijsten voor hoofdfases en specifieke arbeidsregels vervangen door overzichtelijke dropdown-keuzemenu’s met bijbehorende actieknoppen voor afboeken en ongedaan maken.
    - **Gefaseerd laden per offerte**: In Werfstatistiek worden offerteregels nu pas opgehaald zodra een offerte wordt opengeklapt, zodat dossiers met meerdere offertes sneller openen.

## 1.10.0

### Minor Changes

- e7ab5d8: ## Filteren en bulk-afboeken op uurcode of fase in Werfstatistiek

    In de mobiele app kun je bij de werfstatistiek van een dossier nu sneller filteren en afboeken op basis van uurcodes en arbeidsfases.

    ### Added
    - **Uurcode- en fasefilter**: Nieuwe filterbalk bovenaan Werfstatistiek om offerteregels te filteren op een specifieke uurcode/fase (`availablePhases`), inclusief weergave van het aantal bijbehorende regels.
    - **Bulk-afboeken per fase**: Nieuwe actieknop om alle offerteregels binnen een geselecteerde uurcode/fase in één keer als voltooid af te boeken.

    ### Changed
    - **Gewogen regelvoortgang**: De voortgangsberekening per regel en hoofdstuk houdt naast geplaatste aantallen nu ook rekening met voltooide arbeidsfases (`completedPhases` / `phaseRatio`).

## 1.9.0

### Minor Changes

- e7ab5d8: ## Filteren en bulk-afboeken op uurcode of fase in Werfstatistiek

    In de mobiele app kun je bij de werfstatistiek van een dossier nu sneller filteren en afboeken op basis van uurcodes en arbeidsfases.

    ### Added
    - **Uurcode- en fasefilter**: Nieuwe filterbalk bovenaan Werfstatistiek om offerteregels te filteren op een specifieke uurcode/fase (`availablePhases`), inclusief weergave van het aantal bijbehorende regels.
    - **Bulk-afboeken per fase**: Nieuwe actieknop om alle offerteregels binnen een geselecteerde uurcode/fase in één keer als voltooid af te boeken.

    ### Changed
    - **Gewogen regelvoortgang**: De voortgangsberekening per regel en hoofdstuk houdt naast geplaatste aantallen nu ook rekening met voltooide arbeidsfases (`completedPhases` / `phaseRatio`).

## 1.8.1

### Patch Changes

- e7ab5d8: ## Mobiele update-installatie betrouwbaarder gemaakt

    Het openen van de mobiele update-installatiepagina werkt nu betrouwbaarder, zowel in productie als bij lokaal testen.

    ### Changed
    - **Update-installatielink**: Hoofddomeinen verwijzen voortaan correct naar de downloadpagina in plaats van naar de hoofdapp, met automatische terugval naar de live downloadomgeving wanneer een lokale server niet bereikbaar is.

## 1.8.0

### Minor Changes

- e7ab5d8: ## Verbeterde CreAI-assistent met Markdown, actieknoppen en levendige avatar

    De CreAI-assistent in de mobiele app is uitgebreid met opgemaakte antwoorden, directe actieknoppen, snelle toegang tot recente gesprekken en een interactieve avatar.

    ### Added
    - **Markdown-opmaak in antwoorden**: Antwoorden van CreAI worden nu overzichtelijk weergegeven met koppen, vetgedrukte en cursieve tekst, codeblokken, citaten, lijsten en aanklikbare links.
    - **Interactieve actieknoppen**: Suggesties van CreAI verschijnen als klikbare knoppen onder het bericht om direct een taak aan de agenda-wachtrij toe te voegen (met automatische verversing van de planning), door te schakelen naar Planning of Dossiers, of rechtstreeks een specifiek dossier te openen.
    - **Verder gaan met recente gesprekken**: Op het startscherm van CreAI staan nu je meest recente gesprekken klaar om met één tik te hervatten, naast automatische synchronisatie op de achtergrond.
    - **Interactieve slaap- en verlegen-animaties**: De CreAI-avatar valt na vijf minuten inactiviteit in slaap (en wordt wakker wanneer je tikt of typt) en reageert verlegen met een blosje bij complimenten of bedankjes.
    - **Tijdelijke diagnose-weergave bij werfopvolging**: Tijdens het ophalen van de offerteboom in de werfopvolging wordt tijdelijk een compact diagnosepaneel getoond om laad- en verbindingsstappen te kunnen opvolgen.
    - **Developer mode & live netwerkoverlay**: In de app-instellingen kan nu _Developer mode_ worden ingeschakeld. Dit toont een ontwikkelaarsknop (`</>`-icoon met statusstip) in de header van de schermen (inclusief Magazijn en Richtlijnen) waarmee je live alle API-verzoeken kunt inspecteren (LAN vs. Cloud, HTTP-status, responstijd en foutdetails).

    ### Changed
    - **Uitgebreide modelkeuze**: De modelkiezer ondersteunt nu extra Gemini-, Gemma- en Nano Banana-modellen in een scrollbare lijst.
    - **Betrouwbaardere lokale netwerkdetectie**: De automatische detectie van het lokale LAN-IP-adres controleert nu meerdere Expo- en verbindingsbronnen voor een stabielere verbinding met lokale diensten.

## 1.7.0

### Minor Changes

- e7ab5d8: ## CreAI-assistent en werfstatistiek in de mobiele app

    Techniekers kunnen voortaan rechtstreeks in de mobiele app vragen stellen aan CreAI en de werfvoortgang per goedgekeurde offerte bijhouden en synchroniseren met Cafca.

    ### Added
    - **CreAI-assistent (`AI`-tabblad)**: Nieuw tabblad in de navigatiebalk om onderweg rechtstreeks vragen te stellen over dossiers, planning, Cafca-bestellingen, NAS-bestanden of de kennisbank, inclusief startprompts, modelkeuze, live streaming van antwoorden en tool-stappen, stopknop, gespreksgeschiedenis en de statusgevoelige geanimeerde CreAI-avatar (rustend, denkend, lezend, typend, fout of offline).
    - **Tabblad Werfstatistiek in Dossiers**: Nieuw tabblad naast Overzicht waarmee de volledige goedgekeurde offerteboom per hoofdstuk en offerteregel wordt geladen, inclusief totaalpercentage op prijsbasis, voortgangsbalk en directe koppeling met het geselecteerde project.
    - **Offerteregels & deelaantallen afvinken**: Ondersteuning voor het volledig afvinken van geplaatste lijnen of het aanpassen van deelaantallen via plus-/minknoppen, met een live zoekfilter op zone of omschrijving en directe opslag naar Cafca.

    ### Changed
    - **Dossiers & Werkbonnen**: Werkbonnen binnen een dossier worden nu gefilterd op het geselecteerde project en bij een laadfout verschijnt een melding met een **Opnieuw proberen**-knop.
    - **API-routering**: Mobiele API-verzoeken verwijzen nu rechtstreeks naar `api.crea-accent.app` in plaats van te worden omgeleid via `account.crea-accent.app` (enkel authenticatie blijft naar `account.crea-accent.app` wijzen).

## 1.6.2

### Patch Changes

- e7ab5d8: ## Mobiele Poort-, Documentatie- & Icoonafstemming

    De mobiele app is bijgewerkt voor de vernieuwde Bestandsverkenner, de nieuwe Documentatiehub en bijgewerkte icoon-imports.

    ### Changed
    - **Serviceroutering**: Bestandsverkenner-koppeling bijgewerkt van poort `5001` naar `4010`, ondersteuning toegevoegd voor `docs` op poort `4011` en API-rechtenondersteuning aangevuld.
    - **Iconen**: Icoon-imports bijgewerkt naar de nieuwe `lucide-react-native/icons/*`-paden en bijbehorende TypeScript-declaraties.

## 1.6.1

### Patch Changes

- 2fb2470: Add MS Project-style Dossier Planner with WBS hierarchy, Gantt timeline, hours allocation, and cross-dossier/calendar double-booking conflict detection, plus mobile StockScreen and AGENTS.md updates.

## 1.6.0

### Minor Changes

- f618336: Add Cafca order deactivation with memo reason, split mobile Stock orders into internal (Crea-Accent) and external tiles, add mobile download hub in www and mobile downloads API route, add mobile update notes modal and updater/screen updates, update DossierOfferteCard, update localized dictionaries, and update workspace dependencies.

## 1.5.14

### Patch Changes

- 09b9195: Refine Cafca SQL order/client handling and stock order views across web and mobile.

## 1.5.13

### Patch Changes

- 776eecd: Fix HomeView DB tasks disappearing due to stale teamMembers localStorage cache and empty teamMembers fallback in doesEventMatchSelectedPeople; add automatic retry, error surfacing, and cache protection for Cafca order lines across api, stock, and mobile.

## 1.5.12

### Patch Changes

- a447e38: Add mobile Richtlijnen tab with in-app PDF.js viewer matching Dossiers UI, clean up legacy account secure routes, and update guidelines/appearance syncing.

## 1.5.11

### Patch Changes

- 9c478c1: Add Cafca project completion status prompt when booking the last open order (`02 TE PLANNEN` default / `03 a klant te bellen voor afhaling` for GPL) and exclude orders whose lines are already fully delivered from open order counts.

## 1.5.10

### Patch Changes

- 03e490c: Compact 1-line stage metro bar and horizontal project chips in mobile DossiersScreen header

## 1.5.9

### Patch Changes

- 66e5675: Add dossier overview screen, details editor, type selector, projects roadmap, photo upload, relations API, mail dossier timeline panel, mobile DossiersScreen improvements, DirtyStateProvider, and December snowfall overlay.

## 1.5.8

### Patch Changes

- 4a06179: - **Mobile Stock:** Voorkom dat andere projectbestellingen verdwijnen uit de dropdown wanneer `projectOrders` nog leeg terugkomt; val terug op de lokale lijst zolang `length === 0`.
- d3c3416: - **Mobile & PC Stock — Caching & Background Sync:** `StockScreen` blijft nu gemonteerd bij het wisselen tussen Planning en Stock, hydrateert direct vanuit `AsyncStorage` (inclusief artikelen, dossiers, Cafca-bestellingen en eerder geopende orderregels) en synchroniseert stil op de achtergrond (elke 60s en bij terugkeer naar de app). Ook `StockOrdersView` (PC) cached Cafca-bestellingen in `sessionStorage` met stille achtergrondverversing.

## 1.5.7

### Patch Changes

- 7f05d2a: - **Cafca Bestellingen:** Haal alle andere bestellingen van hetzelfde project rechtstreeks uit Cafca op (`fetchCafcaProjectOrders`) zonder de top-100 limiet, zodat ook oudere reeds doorgeboekte projectbonnen zichtbaar zijn met hun status in de dropdown.

## 1.5.6

### Patch Changes

- 7f05d2a: - **Cafca Bestellingen:** Haal alle andere bestellingen van hetzelfde project rechtstreeks uit Cafca op (`fetchCafcaProjectOrders`) zonder de top-100 limiet, zodat ook oudere reeds doorgeboekte projectbonnen zichtbaar zijn met hun status in de dropdown.

## 1.5.5

### Patch Changes

- 6c3d9ff: - **Cafca Bestellingen & Backorders:** Zet `fl_checked_with_delivery` en `fl_transfered` pas op `1` wanneer de volledige bon geleverd is (`@complete = 1`), en markeer bonnen met `fl_backorder = 1` of `fl_partial_delivery = 1` nooit als voltooid in het overzicht.
    - **Mobile Stock:** Verberg volledig geleverde bestellingen in de mobile Bestellingen-lijst en geef de lijst als platte, randloze lijst weer.

## 1.5.4

### Patch Changes

- 6c3d9ff: - **Cafca Bestellingen & Backorders:** Zet `fl_checked_with_delivery` en `fl_transfered` pas op `1` wanneer de volledige bon geleverd is (`@complete = 1`), en markeer bonnen met `fl_backorder = 1` of `fl_partial_delivery = 1` nooit als voltooid in het overzicht.
    - **Mobile Stock:** Verberg volledig geleverde bestellingen in de mobile Bestellingen-lijst en geef de lijst als platte, randloze lijst weer.

## 1.5.3

### Patch Changes

- 5108e66: Filter Cafca orders in mobile StockScreen to show only open orders in a flat list layout.

## 1.5.2

### Patch Changes

- fef073f: - **Cafca Bestellingen & Backorders (PC & Mobile):** Bestelbonnen kunnen nu rechtstreeks vanuit Stock & Magazijn (PC en Mobile) worden doorgeboekt naar **Project** (`followup_cost`) of **Voorraad** (`stock_history` + Studio-stock), inclusief automatische invulling van _gesproken met_ (`order_contact`), status _materiaal ontvangen_ (`status = 5`), _klant te bellen_ (`project.state = 29` bij GPL) en automatische backorder-registratie en -afhandeling (`fl_backorder` / `order_line.backorder`).
    - **Mobile Stock UX:** Permanente top-header met zoekbalk en account-avatar rechtsboven, apart detail-scherm voor Cafca-bestelbonnen met project-dropdown + checkmarks, en Robaws-stijl aantallen invoer (start op `0`, typen, long-press `-`/`+` voor min/max en groene markering bij complete regels).
    - **Admin — Kantoorserver & Servicebeheer:** Nieuw `SystemControlPanel` onder _Settings_ voor live status, Git/pnpm-updates met logs, herstarten van achtergrondservices (`restart.bat`) en toestelherstart (`reboot.bat`).

## 1.5.1

### Patch Changes

- fef073f: - **Cafca Bestellingen & Backorders (PC & Mobile):** Bestelbonnen kunnen nu rechtstreeks vanuit Stock & Magazijn (PC en Mobile) worden doorgeboekt naar **Project** (`followup_cost`) of **Voorraad** (`stock_history` + Studio-stock), inclusief automatische invulling van _gesproken met_ (`order_contact`), status _materiaal ontvangen_ (`status = 5`), _klant te bellen_ (`project.state = 29` bij GPL) en automatische backorder-registratie en -afhandeling (`fl_backorder` / `order_line.backorder`).
    - **Mobile Stock UX:** Permanente top-header met zoekbalk en account-avatar rechtsboven, apart detail-scherm voor Cafca-bestelbonnen met project-dropdown + checkmarks, en Robaws-stijl aantallen invoer (start op `0`, typen, long-press `-`/`+` voor min/max en groene markering bij complete regels).
    - **Admin — Kantoorserver & Servicebeheer:** Nieuw `SystemControlPanel` onder _Settings_ voor live status, Git/pnpm-updates met logs, herstarten van achtergrondservices (`restart.bat`) en toestelherstart (`reboot.bat`).

## 1.5.0

### Minor Changes

- 3234e65: - **3D Magazijn (`apps/stock`)**: 3D-vulbalken en capaciteitskaders buiten de decoratieve bakken met kleurstatus (groen/oranje/rood) en voortgangsbalk in de inspector.
    - **Mobile Stock (`clients/mobile`)**: compacte Stock Lookup-zoekbalk met interactieve Three.js 3D Magazijn-weergave (`MobileWarehouse3DView`) en schap-/vak-indicator (`A1a`).
    - **Remote Cafca Bridge (`packages/lib`, `services/websocket`, `apps/api`)**: `openOrderLines` bridge-actie toegevoegd zodat _Besteld_ en _Gereserveerd_ ook in productie via `database.crea-accent.app/query` doorkomen.

## 1.4.6

### Patch Changes

- 4f8edd9: Accumulate werkbon worked hours across restarts in Studio & Cafca and leave secondary Van-Tot time fields NULL

## 1.4.5

### Patch Changes

-   - **Voorraad & Master Artikels (`CA-<CAT>-<00000n>`)**:
        - Volledige ondersteuning voor eigen `CA-<CAT>-<00000n>` artikelen met meerdere leveranciers/EAN-varianten, merk (`brand`), eenheid (`unit`), verpakkingshoeveelheid (`packQty`), min/max-drempels en live zoeken in Cafca (`/secure/stock/cafca-search`).
        - Admin-tabbladen onder _Instellingen_ voor **Locaties**, **Catalogus** (boomstructuur met groepen) en **Artikels**, vormgegeven volgens `DESIGN.md`.
        - **Voorraad** toont nu direct de echte artikelen met locatie, rek/schap/vak (`A1a`), eenheid/verpakking, **Besteld**, **Gereserveerd** (klikbaar met overzicht van Cafca-bestelbonnen) en **Trends** per artikel (met dagelijkse voorraadgrafiek).
    - **Bestellingen & Cafca-integratie**:
        - Nieuwe **Bestellingen**-tab direct onder _Voorraad_ met Cafca-bestelbonnen (`[CAFCA].[order]` / `[CAFCA].[order_line]`), projectfilter (_Voorraad `P202210500`_ vs _Project / Gereserveerd_), detailmodal per bon en directe product-check om ontbrekende artikelen meteen aan te maken of te koppelen.
    - **3D Magazijn & Locatiecodering (`A1a`)**:
        - Interactief 3D-keldermagazijn + 2D-plattegrond met rekken **A–W** en karren **1–8**, live 3D-voorvertoning in de artikelmodal en 3D-artikeldosen op het exacte rek, schap en vak (`A1a`).
    - **QR-label printen (Brady i5300)**:
        - Direct printen naar printer-IP (poort `9100`, 300 dpi ZPL met `^GFA` QR-bitmap, instelbare donkerte `~SD`, standaardformaat `100 × 20 mm`) en browser-print.
    - **Agenda, Mobile & Services**:
        - Locatie-/kaartweergave en checklistverbeteringen in `app`, `admin`, `mobile` en `services/files` (`zpl-print`), plus bijgewerkte meertalige woordenboeken (`en-GB`, `nl`, `fr`).

## 1.4.4

### Patch Changes

- daf4a6a: Load multi-owner fields (ownerIds, ownerNames, ownerEmails) in mobile CalendarEventModal for non-werkbon events so all assigned team members are preserved and visible.

## 1.4.3

### Patch Changes

- 14b0259: Add mobile-inspired session timer widget across all subdomains in Sidebar, add per-todo photo and sketch attachments, and fix timer/agenda synchronization across devices and accounts.

## 1.4.2

### Patch Changes

- e071a4e: Strip foojay-resolver-convention from @react-native/gradle-plugin/settings.gradle.kts in Android CI builds (Java 17 is already provisioned by actions/setup-java).

## 1.4.1

### Patch Changes

- b702e67: Add color picker, stroke width picker, precision eraser, straight line tool with snap, full undo/redo history, PDF/image background loader, and prevent background poll resets on the mobile sketch canvas.

## 1.4.0

### Minor Changes

- 874524d: Add werftickets (site issues with photos, checklists, and infinite fullscreen pen sketching), persistent offline calendar sync queue, agenda type colors, and calm flat mobile user settings.

## 1.2.8

### Patch Changes

- Align mobile modal UI with desktop (DESIGN.md), scope active timers per user, sync mobile version with package.json, load full dossier list, add Google Places autocomplete, navigation app preference & picker modal, full month/week pill header, and cleaner active session overview.

## 1.2.7

### Patch Changes

- e9eab35: Keep planned werkbon hours in Algemeen separate from clocked workedHours, start timer from 0 on open werkbonnen, and anchor Cafca labor lines to clock start time per technician.

## 1.2.6

### Patch Changes

- Enable to-do checklists on Programmatie events in Desktop and Mobile, clear hardcoded default mobile metadata, and sync user verification/cafca updates.

## 1.2.5

### Patch Changes

- Mobile GPS-locatie via expo-location, fuzzy search en strakke dossier-projectfiltering op mobiel & desktop, takenlijst in actieve sessie & stop-popup, en automatische macOS/iOS GitHub runner retry in release-workflows.

## 1.2.4

### Patch Changes

- Mobile GPS-locatie via expo-location, fuzzy search en strakke dossier-projectfiltering op mobiel & desktop, takenlijst in actieve sessie & stop-popup, en automatische macOS/iOS GitHub runner retry in release-workflows.

## 1.2.3

### Patch Changes

- 4544d3d: Restructure `AgendaEventModal` into a 30/70 layout with ghost title input, inline field validation, interactive to-do checklist (syncing `isCompleted`), editable side-view notes/checklist, Google Places modal fix, Cafca dossier/project & 3-line (Heenrit/Werkuren/Terugrit) per-employee hour sync, mobile intervention chaining, and dossier list TTL caching without upfront NAS scan.

## 1.2.2

### Patch Changes

- Split dedicated `mail` (`mail.crea-accent.app`), `events` (`events.crea-accent.app`), and `stock` (`stock.crea-accent.app`) applications out of `app`, add stock management & werkbon timer features across web and mobile, and align `ai.crea-accent.app` MCP/Gemini gateway.

## 1.2.1

### Patch Changes

- Synchronize CAFCA SQL & BOAPI SOAP integration, CreAI (Google Gemini) & MCP gateway (`mcp.crea-accent.app`, port 5004), fast NAS dossier indexing without synchronous N+1 SMB stalls, remote database `RegExp` query serialization, and unified `ServerDummi` host environment & NSSM service supervision.

## 1.2.0

### Minor Changes

- fixed issues

## 1.1.0

### Minor Changes

- fixed issues

## 1.0.0

### Major Changes

- Initial release of **Crea-Accent Studio Mobile** (`clients/mobile`) for **Android** and **iOS** using React Native.
- Added native **Vandaag (Schedule, Tasks, Calls & Werkbonnen)** screen, **Dossiers & Projects** explorer, **6-Digit / QR Device Pairing**, **Biometric Privacy Shield** (Face ID / Touch ID / Android Biometrics), and **Studio Workspace WebView** with the `window.creaMobile` bridge.
- Configured dedicated `.github/workflows/release-mobile.yml` (`mobile@*` tags) and `/secure/downloads/mobile` API endpoint so desktop and mobile releases are completely decoupled.
