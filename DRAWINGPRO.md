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

Set VITE_GOOGLE_CLIENT_ID in the repository root .env.local and restart Vite. Only use the public ID ending in .apps.googleusercontent.com. Never use a client secret. DrawingPro keeps the short-lived Google access token in this tab's sessionStorage so refreshing preserves sign-in. If storage is blocked, the token stays in memory. Logout clears the tab session. Google typically grants an hour of access. After expiry, reconnect using the cloud button. This client has no refresh token. Reloading does not automatically reattach a Drive file for overwrites. Choose Sign in with Google in the upper-right corner or main menu, then authorize Google Drive. The left sidebar lists DrawingPro drawings by creation time, newest first. Search or scroll to find a drawing. While signed in, start drawing on a blank canvas or choose New drawing. The first shape or completed text starts an automatic save after about a second. Blank canvases do not create files. Collapse the sidebar with « and reopen it using the cloud. Use Save now for an existing local canvas you want to copy to Drive. New files use the most prominent text or frame name, falling back to a description of the shapes, plus a UTC timestamp. This runs locally. Text in filenames is visible to anyone with access to the file listing. The side panel and desktop footer show the current filename and save status. The cloud turns solid green with a white check after a successful save and gray while changes are pending. Every five seconds, the app uploads only if the drawing changed. Save now also lets you save immediately. Reconnect and save manually after expiry. Logout leaves the drawing visible in Excalidraw and its normal browser storage. For shared machines use separate browser profiles.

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

## Host on Cloudflare Pages

The cloud workspace branch is local. Use these instructions in its terminal or in a copy of the updated checkout. No GitHub push is required. A normal Pages deployment makes the application publicly accessible. To limit access, configure Cloudflare Access for the production hostname and any preview hostnames. Keep Google Drive permissions separate from site access.

1. In the repository root, use Node 24 and pnpm 11.28.12. Set the public VITE_GOOGLE_CLIENT_ID in the build environment. The cloud workspace already provides it. Never include a Google client secret or a refresh token in Vite variables.
2. Build from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm test:typecheck
cd excalidraw-app
VITE_APP_DISABLE_SENTRY=true VITE_APP_ENABLE_TRACKING=false node_modules/.bin/vite build
```

3. In Cloudflare Workers & Pages, create a Pages project using Direct Upload. Choose a unique project name. Upload only the contents of excalidraw-app/build with index.html at the root. If using the dashboard, zip the contents first. To deploy directly from the workspace instead, authenticate Wrangler with your Cloudflare account and run the following from excalidraw-app. Substitute your unique project name. Choose drawingpro as the production branch when creating the project.

```sh
npx wrangler login
npx wrangler pages project create your-drawingpro --production-branch drawingpro
npx wrangler pages deploy build --project-name your-drawingpro --branch drawingpro
```

4. In Google Auth Platform → Clients, edit the Web application client used for the build. Add https://drawingpro.app to Authorized JavaScript origins. Use no path or trailing slash. Keep the private preview origin if still needed. Enable Google Drive API and add test users under Audience while in testing.
5. Open the production URL in a normal browser tab. Sign in, save a drawing, reload the tab and open the drawing from Drive. Browser-local drawings from the private preview do not transfer across origins. Export them first or save them to Drive.
6. For later releases, rebuild and deploy to the same project. Skip project creation. The site hosts static files only. Hosting does not provision a collaboration server or a Google token renewal backend.

## Connect drawingpro.app to Cloudflare Pages

1. Deploy the current build to your Pages project using the steps above. For a new Pages deployment, confirm index.html is at the upload root.
2. Add drawingpro.app as a website in the same Cloudflare account as the Pages project. If it is already active there, skip the DNS migration. Otherwise verify existing DNS records, including mail records, before switching the domain registrar to the two nameservers assigned by Cloudflare. Follow Cloudflare's DNSSEC migration instructions if DNSSEC is enabled. Wait for the zone to become Active.
3. Under Workers & Pages → your Pages project → Custom domains → Set up a custom domain, enter drawingpro.app. Review the proposed root DNS change and confirm if this is the site you intend to serve at that address. Wait until the domain is Active and the HTTPS certificate works. Browsers enforce HTTPS for .app.
4. In Google Auth Platform → Clients, add https://drawingpro.app to the web client's Authorized JavaScript origins. Add drawingpro.app under Branding → Authorized domains if required. If a Drive API key is used for anonymous viewing, add https://drawingpro.app/* to the key's allowed websites.
5. Open https://drawingpro.app in a fresh browser tab, sign in and share a test drawing. Verify the copied link in a separate browser profile. If a www redirect is enabled, preserve the query string so the file ID and resource key reach the viewer.

## Share a drawing

Save the drawing and wait for the green check. Choose Share to open the centered dialog. Opening it only checks access. Enable Anyone with the link can view, then select Copy link. DrawingPro requests an unlisted, anyone-with-the-link reader permission for that file. The generated URL contains the Drive file ID and resource key when present. Select the URL in the dialog if clipboard access is unavailable. The link opens a separate view-only canvas. Reload to see newer saves. Viewers can download copies. Existing collaborators retain their own permissions. To revoke link access, uncheck the box or set General access to Restricted in Google Drive. Workspace administrators may block link sharing.

Share always uses https://drawingpro.app/ with the drawing ID and optional Google Drive resource key, even on localhost or in a private preview. Recipients must be able to reach the production domain. Existing localhost links can be copied again from Share after the update. No new permission is needed for an existing viewer link.

For direct viewing without Google sign-in, enable Google Drive API in Google Cloud and create a browser API key. Restrict the key to Google Drive API and to HTTP referrers for your site (https://drawingpro.app/*). Set VITE_GOOGLE_DRIVE_API_KEY in the build environment and rebuild. The key is public in the client bundle. Never put an OAuth secret or service account credential there.

Without that key, the viewer can use a signed-in Google session for files accessible to the app. The drive.file scope can limit access for new recipients. They can download the shared file from Drive and open the downloaded copy in the viewer. A downloaded copy does not receive updates.

## Optional Google Analytics 4

1. Visit https://analytics.google.com/ and select Start measuring, or Admin → Create → Account. Create a GA4 property named DrawingPro and choose your reporting time zone.
2. Under Admin → Data streams, choose Web. Enter your hosted URL and a stream name. Turn off Enhanced measurement to avoid collecting extra interactions, including search terms and outbound URLs.
3. Create the stream and copy its Measurement ID beginning with G-. Set VITE_GA4_MEASUREMENT_ID to that value in the build environment before running Vite. For a local build you can use the repository root .env.local. Rebuild and redeploy. No extra script tag is required.
4. Open the site, accept analytics and check Reports → Realtime. In Reports → Engagement → Pages and screens, review Active users and Average engagement time per active user. If your report collection differs, use Explore with those metrics and Page path. The app supplies / and /viewer as generic paths.
5. To estimate how many visitors actually draw, open Explore → Free form. Add Event name as the row dimension, Total users as the metric and filter Event name to exactly drawing_started. The editor sends this event once per page after a consenting visitor finishes a shape or edits text. The event has no drawing content or file identifiers. Event count can include repeat visits. Total users counts GA browser identities and cannot guarantee unique humans.
6. Leave the variable unset to disable analytics. The tag loads only after consent. Counts are estimates for participating browsers. Active time measures foreground engagement, not time spent moving the pen. Clear the drawingpro:analytics preference in browser storage to choose again. Avoid clearing other site data if you have local drawings.

## Secure a Cloudflare Pages deployment

- Decide who may open the app. The default pages.dev URL is public. For a private app, configure a Cloudflare Zero Trust Access self-hosted application for the exact production hostname with an Allow policy for your email or group. Protect preview deployments separately under Pages project settings. Check every reachable hostname, including the original pages.dev address and any custom domain, in a signed-out window. If production access controls require a custom domain, use a domain on Cloudflare and redirect or restrict the original pages.dev hostname. The Pages preview access toggle alone does not protect production. Recipients of view-only links must also pass Access.
- A web OAuth client ID is a public identifier embedded in the JavaScript bundle. Set Authorized JavaScript origins to the exact HTTPS origins you control. Remove obsolete hosts and use a separate OAuth client for development. Avoid authorizing temporary preview domains. Use the smallest scopes you need. This app requests openid, email and drive.file.
- For Direct Upload, the public ID is baked in at build time. Dashboard runtime variables cannot replace it in already-built assets. For a managed build, configure VITE_GOOGLE_CLIENT_ID in the production build settings. Avoid placing app credentials in source control. All VITE_ values can become public, even if the dashboard masks them.
- This frontend needs no OAuth client secret, service account key or Cloudflare API token in its code. Use Wrangler login outside the repository for direct deployment or a narrowly scoped deployment secret in a CI provider. Future server-only credentials belong in a Worker or Pages Function secret binding. Keep two-factor authentication enabled on Google and Cloudflare.
- Upload only static build files. Exclude source maps if source disclosure is a concern. Source maps are not a security boundary. Browser code is inherently visible. Avoid untrusted scripts because the tab stores temporary OAuth credentials. A protected site does not change Drive permissions. Granting anyone-with-link access allows downloads outside DrawingPro.
