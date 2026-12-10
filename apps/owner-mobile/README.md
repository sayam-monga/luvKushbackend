# WholesaleOS Owner (mobile)

Owner app for iPhone and Android. One Expo (SDK 58) / React Native / TypeScript codebase, expo-router navigation,
TanStack Query, React Hook Form + Zod. It talks to the same API as `apps/owner-web` and follows the same screens and rules.

Bottom tabs: Home, Bills, Customers, Stock, More.

## Run it

```bash
# once, from the repo root
pnpm install
pnpm --filter @wholesaleos/contracts build     # the app imports schemas and types from here

# API must be running (see root README): http://localhost:4000/api/v1/health
cd apps/owner-mobile
pnpm start                                      # shows a QR code
```

Demo login (after seeding the API): `demo-owner@wholesaleos.local` / `demo-password-123`.

### API address (`EXPO_PUBLIC_API_URL`)

The default is `http://localhost:4000/api/v1`. That works in a simulator or emulator running on this Mac.
On a **real phone `localhost` is the phone itself**, so point the app at the Mac's LAN address
(phone and Mac on the same Wi-Fi):

```bash
ipconfig getifaddr en0                          # e.g. 192.168.1.20
EXPO_PUBLIC_API_URL=http://192.168.1.20:4000/api/v1 pnpm start
```

or copy `.env.example` to `.env` and edit it. Expo inlines `EXPO_PUBLIC_*` values at bundle time, so restart
`pnpm start` (add `-c` to clear the cache) after changing it. Plain `http` to a LAN address is allowed in
development builds and Expo Go. A production build must use `https`.
Android emulator: use `http://10.0.2.2:4000/api/v1` for the host machine.

### iPhone or Android phone with Expo Go

1. Install **Expo Go** from the App Store or Play Store. The app uses only modules that ship inside Expo Go.
2. `pnpm start`, then scan the QR code (iPhone: Camera app; Android: the Expo Go scanner).
3. Set `EXPO_PUBLIC_API_URL` to the Mac's LAN IP as above.

### Simulator / emulator

```bash
pnpm ios          # needs Xcode and an iOS simulator (xcrun simctl list devices)
pnpm android      # needs Android Studio and a running emulator
```

### Browser preview (visual checks only)

```bash
pnpm web          # http://localhost:8082 via react-native-web
```

The browser build exists for quick visual review and screenshots. Camera, biometrics, secure storage and the
share sheet are native features and behave differently (or not at all) in the browser.

## Checks

```bash
pnpm typecheck                              # tsc --noEmit
pnpm test                                   # jest-expo: formatter, amount in words, estimates, error mapping, documents
npx expo-doctor
npx expo export --platform ios              # bundling proves it compiles for each platform
npx expo export --platform android
```

## How it is built

- `app/` expo-router screens. `(tabs)/` holds the five tabs; everything else is pushed on a stack.
- `lib/api/` fetch client ported from the web app: bearer token, `X-Client-Platform` (`owner-android` on Android,
  `other` on iOS; `web` is never sent), single-flight refresh on 401 with the rotating refresh token, logout when
  refresh fails, `Idempotency-Key` (one uuid per submission, reused on retry) on bills, payments and stock adjustments.
- Tokens: the refresh token lives only in the OS keychain/keystore (`expo-secure-store`); the access token is
  memory-only. Nothing is stored in AsyncStorage. User, permissions and feature flags are re-read from the
  server on every launch.
- `lib/format.ts` hand-written Indian rupee formatter (`₹1,23,456.00`), dates in India time, amount in words.
  No `Intl` and no `BigInt`, because Hermes support varies. Money is a decimal string end to end; totals shown
  before saving are labelled "estimate" and the server's figures always win.
- GST is a tenant flag (`features.gst`, from login and `/auth/me`). When off, all GST, HSN and GSTIN UI and tax
  rows are hidden, except on an old bill that itself carries tax.
- There is no credit limit and no allocation UI: payments are amount-only ("Currently owes" and
  "After this payment (estimate)").
- Actions the user lacks permission for are hidden; the server stays the authority.
- Biometric unlock (More > Security) re-locks after 1 minute in the background.

### Monorepo and Metro

pnpm keeps each workspace's dependencies in isolated `node_modules` with symlinks. Expo SDK 54 and later (this app
is SDK 58) supports that layout, so **no `node-linker=hoisted` is needed and no other workspace's install is
affected.** `metro.config.js` sets `watchFolders` to the repo root (so Metro follows the
`node_modules/@wholesaleos/contracts` symlink into `packages/contracts`), relies on Expo's automatic monorepo detection
`node_modules` in `nodeModulesPaths`, and turns off hierarchical lookup so a second copy of React can never be picked
up. `@wholesaleos/contracts` resolves to its compiled `dist/`, so build it first.

## Building for the stores (EAS)

Not run from this repo; these are the steps when you are ready.

```bash
npm i -g eas-cli
eas login
cd apps/owner-mobile
eas build:configure                          # creates eas.json
```

Suggested `eas.json`:

```json
{
  "build": {
    "preview":    { "distribution": "internal", "env": { "EXPO_PUBLIC_API_URL": "https://api.example.com/api/v1" } },
    "production": { "autoIncrement": true,     "env": { "EXPO_PUBLIC_API_URL": "https://api.example.com/api/v1" } }
  },
  "submit": { "production": {} }
}
```

- Set `EXPO_PUBLIC_API_URL` to the real **https** API in the build profile (the LAN address only works in development).
- Bundle id / package are `com.wholesaleos.owner` (`app.json`). Change them to your own before the first store build.
- iOS: needs an Apple Developer account. `eas build -p ios --profile production`, then `eas submit -p ios`.
  Face ID usage text and the camera text are already in `app.json` plugins. `ITSAppUsesNonExemptEncryption` is false.
- Android: `eas build -p android --profile production` produces an `.aab`; first upload to Play Console is manual
  (or use a service account with `eas submit -p android`). Permissions declared: camera, biometric.
- Replace the placeholder `assets/icon.png`, `adaptive-icon.png` and `splash.png` with real artwork.
- App review needs a demo account for the reviewers; use a separate test tenant, never a real business.
- `eas update` (OTA) works for JS-only changes; changes to native modules need a new build.

## Orders, notifications and push

- Orders (More tab, Home quick action): create an order and send it to the warehouse (Idempotency-Key), list with status filters, detail with history. "Pack it myself" (needs `warehouse.pick`) starts packing, counts per line by scan or +/-, reports a line short, and marks the order ready. "Create bill" on a READY order calls `POST /orders/:id/invoice`.
- Notifications inbox: `app/notifications.tsx`. Live updates use Socket.IO (`lib/realtime.tsx`, authenticated with the access token) and only invalidate cached queries.
- Push: `lib/push.ts` registers the Expo push token with `POST /devices` after sign-in and removes it on sign-out. It needs a real device and an EAS project id (`eas init`); on web, simulators and Expo Go Android it quietly does nothing.
- The browser preview needs CORS: the API only allows `CORS_ORIGINS` (default http://localhost:3000). `scripts/screenshots.mjs` adds the headers itself; for manual web use set `CORS_ORIGINS` to include http://localhost:8082.
