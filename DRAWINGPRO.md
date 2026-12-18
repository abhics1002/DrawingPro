# DrawingPro cloud handoff

Base is excalidraw/excalidraw at 9743fa54f920249a594305c9306e8204b6dbeaf7. Use a separate drawingpro branch. Keep modifications to App.tsx small and keep storage integration in excalidraw-app/drive. For future upgrades merge upstream/master into a temporary branch, test, and merge the result with history intact.

## Run the local-only demo

Use Node 24 or newer and the pinned package manager. Allow package registry access for installation.

```sh
npx --yes pnpm@11.28.12 install --frozen-lockfile
cd excalidraw-app
BROWSER=none VITE_APP_ENABLE_TRACKING=false node_modules/.bin/vite --host localhost --port 3001 --strictPort
```

Visit http://localhost:3001, draw a shape and click the cloud at the bottom right. Save a drawing, add a shape and wait five seconds. Reopen from the list. Demo drawings use browser localStorage and are subject to its size limit. Production builds without a Google client ID hide Drive controls.

## Google setup

Enable Drive API in Google Cloud. In Google Auth Platform configure Branding, Audience and test users. Under Data Access select openid, userinfo.email and drive.file. Create a Web application OAuth client with JavaScript origins http://localhost and http://localhost:3001. The popup flow needs no redirect URI. For hosted testing register the exact HTTPS origin of a stable preview.

Set VITE_GOOGLE_CLIENT_ID in the repository root .env.local and restart Vite. Only use the public ID ending in .apps.googleusercontent.com. Never use a client secret. Google tokens live in memory. Choose Sign in with Google in the upper-right corner or main menu, then authorize Google Drive. The side dropdown lists existing DrawingPro drawings with search and scrolling. Save or open a drawing to enable autosave. New files get a UTC timestamp in their name. The side panel and desktop footer show the current filename and save status. The cloud turns solid green with a white check after a successful save and gray while changes are pending. Every five seconds, the app uploads only if the drawing changed. Click the cloud to save immediately. Reconnect and save manually after expiry. Logout leaves the drawing visible in Excalidraw and its normal browser storage. For shared machines use separate browser profiles.

Drive saves overwrite by file ID. Last accepted write wins. No background or durable offline queue. Clearing the scene or replacing all element IDs detaches autosave. Before native imports, log out first, especially if importing a variant with overlapping IDs. Native import detection is heuristic. Export local work before replacing it. This MVP uses single-request uploads, so very large drawings need further testing.

## Test with simulated Google services

From the repository root, run type checks and build with a dummy public client ID. Do not deploy this test build.

```sh
node_modules/.bin/tsc --noEmit
cd excalidraw-app
VITE_GOOGLE_CLIENT_ID=sandbox-test.apps.googleusercontent.com VITE_APP_DISABLE_SENTRY=true VITE_APP_ENABLE_TRACKING=false node_modules/.bin/vite build
BROWSER=none node_modules/.bin/vite preview --host localhost --port 4312 --strictPort
```

In a second terminal at the repository root run the following with installed Google Chrome, or omit CHROME_CHANNEL after installing Playwright Chromium.

```sh
CHROME_CHANNEL=chrome node scripts/drawingpro-smoke.cjs
```

This test intercepts Google Identity Services and Drive traffic, draws two shapes, checks creation and an autosave update, then reads the drawing back. It does not exercise real Google consent or real Drive storage.
