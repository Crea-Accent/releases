<!-- @format -->

# Changelog — `clients/mobile`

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
