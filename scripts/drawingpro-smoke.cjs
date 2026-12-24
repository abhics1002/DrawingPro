const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    channel: process.env.CHROME_CHANNEL,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 1340, height: 850 },
    });
    page.setDefaultTimeout(15000);
    const analytics = [];
    await page.route(
      /^https:\/\/([^/]+\.)?(googletagmanager|google-analytics|simpleanalyticscdn)\.com\//,
      (route) => {
        analytics.push(new URL(route.request().url()).hostname);
        return route.abort();
      },
    );
    await page.addInitScript(() => {
      localStorage.setItem("drawingpro:analytics", "yes");
    });
    page.on("pageerror", (e) => console.log("err", e.message.slice(0, 200)));
    page.on("dialog", (d) => d.accept());
    let permission,
      filename,
      data,
      creates = 0,
      updates = 0,
      reads = 0;
    await page.route("https://accounts.google.com/gsi/client", (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: 'window.google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>c.callback({scope:c.scope,expires_in:3600,access_token:"mock"})})}}}',
      }),
    );
    await page.route("https://www.googleapis.com/**", async (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (req.headers().authorization !== "Bearer mock") return r.abort();
      const ok = (json) => r.fulfill({ json });
      console.log(req.method(), url.pathname);
      if (
        req.method() === "DELETE" &&
        url.pathname.endsWith("/permissions/anyoneWithLink")
      ) {
        permission = null;
        return ok({});
      }
      if (url.pathname.endsWith("/permissions")) {
        permission = { ...req.postDataJSON(), id: "anyoneWithLink" };
        return ok({ id: "anyoneWithLink" });
      }
      if (url.searchParams.get("fields")?.includes("resourceKey"))
        return ok({
          resourceKey: "file-key",
          permissions: permission ? [permission] : [],
        });
      if (url.pathname.includes("userinfo"))
        return ok({ sub: "test", email: "test@example.org" });
      if (url.searchParams.get("alt") === "media") {
        reads++;
        return ok(data);
      }
      if (
        req.method() === "GET" &&
        !data &&
        url.searchParams.get("q")?.includes("drawingpro'")
      ) {
        if (url.searchParams.get("orderBy") !== "createdTime desc")
          return r.abort();
        return ok({
          files: Array.from({ length: 25 }, (_, i) => ({
            id: String(i),
            name: `Drawing ${i}.excalidraw`,
            createdTime: new Date(Date.now() - i * 60000).toISOString(),
            modifiedTime: new Date().toISOString(),
          })),
        });
      }
      if (url.searchParams.get("q")?.includes("creation"))
        return ok({ files: [] });
      if (req.method() === "GET")
        return ok({
          files: data
            ? [
                {
                  id: "saved",
                  name: filename,
                  modifiedTime: new Date().toISOString(),
                },
              ]
            : [],
        });
      if (req.method() === "PATCH") {
        updates++;
        data = req.postDataJSON();
        return ok({ id: "saved" });
      }
      if (url.searchParams.has("uploadType")) {
        creates++;
        filename = JSON.parse(
          req.postData().split("\r\n\r\n")[1].split("\r\n--")[0],
        ).name;
        data = JSON.parse(
          req.postData().split("\r\n\r\n")[2].split("\r\n--")[0],
        );
        return ok({ id: "saved" });
      }
      return ok({ id: "folder" });
    });
    await page.route("**/_drawing", (route) => {
      const headers = route.request().headers();
      if (
        !permission ||
        headers.authorization ||
        headers.cookie ||
        headers["x-drawing-id"] !== "saved"
      )
        return route.abort();
      return route.fulfill({ json: data });
    });
    await page.clock.install();
    await page.goto(process.env.DRAWINGPRO_URL || "http://localhost:4312", {
      waitUntil: "domcontentloaded",
    });
    await page.locator(".dp-launch").waitFor();
    if (await page.locator(".dp-consent").count())
      throw Error("Unexpected analytics banner");
    await page.locator(".excalidraw.theme--dark").first().waitFor();
    await page.waitForTimeout(1500);
    const draw = async (x) => {
      await page.keyboard.press("r");
      await page.mouse.move(x, 280);
      await page.mouse.down();
      await page.mouse.move(x + 130, 450, { steps: 8 });
      await page.mouse.up();
    };
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.getByRole("button", { name: "Logout" }).waitFor();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Open my drawings" }).waitFor();
    await page.getByRole("button", { name: "Start drawing" }).click();
    await page.waitForTimeout(500);
    if (creates) throw Error("Empty drawing saved");
    const panel = () => page.locator(".dp-launch").click();
    const cloud = page.locator(".dp-launch");
    if (
      (await cloud.innerText()) ||
      (await cloud.getAttribute("data-saved")) !== "false"
    )
      throw Error("Expected icon only");
    await panel();
    const list = page.getByRole("region", { name: "Drive drawings" });
    await list.getByText("Drawing 24", { exact: false }).waitFor();
    if (!(await list.evaluate((el) => el.scrollHeight > el.clientHeight)))
      throw Error("Expected scrolling");
    const search = page.getByPlaceholder("Search drawings");
    await search.fill("Drawing 24");
    if ((await list.locator(".dp-row").count()) !== 1)
      throw Error("Search did not filter drawings");
    const shield = await page.locator(".encrypted-icon").boundingBox();
    const icon = await cloud.boundingBox();
    const dropdown = await page.locator(".dp-side").boundingBox();
    if (
      !shield ||
      !icon ||
      Math.abs(shield.y - icon.y) > 20 ||
      shield.x - icon.x > 70 ||
      shield.x <= icon.x ||
      !dropdown ||
      dropdown.x > 50
    )
      throw Error(JSON.stringify({ shield, icon, dropdown }));
    if (await page.getByLabel("Drawing name").count())
      throw Error("Unexpected filename prompt");
    await search.blur();
    await draw(470);
    await page.clock.fastForward(1200);
    const saved = page.locator('.dp-launch[data-saved="true"]');
    await saved.waitFor();
    await saved.locator('path[stroke="white"]').waitFor();
    const current = page.locator(".dp-cloud .dp-file");
    await current.getByText("Saved", { exact: true }).waitFor();
    if (
      filename !== "Rectangle sketch.excalidraw" ||
      filename !==
        (await current.locator("strong").textContent()) + ".excalidraw"
    )
      throw Error("Unexpected automatic filename");
    await draw(760);
    await page.locator('.dp-launch[data-saved="false"]').waitFor();
    await current.getByText("Pending").waitFor();
    await page.clock.fastForward(2200);
    if (updates) throw Error("Saved too early");
    await page.clock.fastForward(2100);
    await saved.waitFor();
    await page.clock.fastForward(5000);
    if (updates !== 1) throw Error("Unchanged document was saved");
    await panel();
    await page.locator(".drawingpro section button").first().click();
    await page.waitForFunction(
      () =>
        document.querySelector(".dp-side button[aria-current=true]") &&
        !document.querySelector(".dp-side fieldset").disabled,
    );
    await page.clock.fastForward(5000);
    console.log({ creates, updates, reads, elements: data.elements.length });
    if (
      creates !== 1 ||
      updates !== 1 ||
      reads !== 1 ||
      data.elements.length !== 2
    )
      throw Error("bad roundtrip");
    // A restored tab must keep saving to the same file without creating a duplicate.
    await page.reload({ waitUntil: "domcontentloaded" });
    await saved.waitFor();
    await draw(930);
    await current.getByText("Pending").waitFor();
    await page.clock.fastForward(5500);
    await saved.waitFor();
    if (creates !== 1 || updates !== 2 || data.elements.length !== 3)
      throw Error("Edit after refresh did not update the original Drive file");
    await page.locator(".dp-actions").getByText("Share").click();
    const share = page.getByRole("dialog", { name: /Share/ });
    const box = await share.boundingBox();
    if (
      !box ||
      Math.abs(box.x + box.width / 2 - 670) > 2 ||
      Math.abs(box.y + box.height / 2 - 425) > 2
    )
      throw Error("Share dialog off center");
    const toggle = share.getByRole("checkbox");
    if (permission) throw Error("Shared without consent");
    await toggle.click();
    await share.getByText("Copy link", { exact: true }).click();
    const link = await page.getByLabel("View-only link").inputValue();
    await share.getByLabel("Close sharing").click();
    if (
      permission?.role !== "reader" ||
      permission.type !== "anyone" ||
      permission.allowFileDiscovery !== false ||
      link !== "https://drawingpro.app/?drawing=saved&resourcekey=file-key" ||
      link.includes("mock")
    )
      throw Error("Invalid share");
    await page.locator(".dp-actions").getByText("Share").click();
    await share.getByRole("button", { name: "Copy link" }).waitFor();
    await page.waitForFunction(
      () => document.querySelector(".dp-share:not(.dp-manage) input").checked,
    );
    await toggle.click();
    await page.waitForFunction(
      () =>
        !document.querySelector(".dp-share:not(.dp-manage) input").disabled &&
        !document.querySelector(".dp-share:not(.dp-manage) input").checked,
    );
    if (permission) throw Error("Failed to remove viewer access");
    await toggle.click();
    await page.waitForFunction(
      () => document.querySelector(".dp-share:not(.dp-manage) input").checked,
    );
    await share.getByLabel("Close sharing").click();
    await page.getByText("New drawing", { exact: false }).first().click();
    await page
      .locator(".dp-side button[aria-current=true]")
      .waitFor({ state: "hidden" });
    await page.clock.fastForward(5500);
    if (creates !== 1) throw Error("Blank drawing created a file");
    await page.locator(".excalidraw.theme--dark").first().waitFor();
    await draw(480);
    await page.clock.fastForward(1500);
    await saved.waitFor();
    if (creates !== 2) throw Error("New drawing did not autosave");
    // Exercise the viewer locally without sending test data to the public site.
    const editor = new URL("/", page.url());
    const viewer = new URL(new URL(link).search, editor);
    await page.goto(viewer.href, { waitUntil: "domcontentloaded" });
    await page.locator(".dp-view-canvas canvas").first().waitFor();
    if (await page.locator(".dp-launch,.dp-side").count())
      throw Error("Viewer mounted editor");
    await page.goto(editor.href, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Logout" }).click();
    await page.getByRole("button", { name: "Sign in with Google" }).waitFor();
    await current.waitFor({ state: "hidden" });
    await page.reload({ waitUntil: "domcontentloaded" });
    const login = page.getByRole("button", { name: "Sign in with Google" });
    await login.click();
    await page.getByRole("button", { name: "Logout" }).waitFor();
    await page.clock.fastForward(3601000);
    await login.waitFor();
    await page.locator(".dp-side").waitFor({ state: "hidden" });
    // A change from another device must not be overwritten by the local canvas.
    await login.click();
    await page.getByRole("button", { name: "Logout" }).waitFor();
    const copy = page.getByText("Save a copy to Drive");
    await copy.click();
    await saved.waitFor();
    if (creates !== 3) throw Error("Local draft copy failed");
    data.elements[0].versionNonce++;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText("Save a copy to Drive").waitFor();
    await draw(920);
    await page.clock.fastForward(6000);
    if (creates !== 3 || updates !== 2)
      throw Error("Overwrote a changed Drive file");
    await page
      .locator(".dp-actions")
      .getByText("New drawing", { exact: false })
      .click();
    await page.getByRole("button", { name: "Logout" }).click();
    await login.waitFor();
    await draw(485);
    await draw(715);
    await page.clock.fastForward(6000);
    if (creates !== 3) throw Error("Uploaded a signed-out canvas");
    await login.click();
    await saved.waitFor();
    if (creates !== 4 || data.elements.length !== 2)
      throw Error("Did not save the guest draft on sign-in");
    await draw(940);
    await page.clock.fastForward(5500);
    await saved.waitFor();
    if (creates !== 4 || updates !== 3 || data.elements.length !== 3)
      throw Error("Did not autosave edits to the guest draft");
    if (analytics.length) throw Error("Unexpected analytics requests");
  } finally {
    await browser.close();
  }
})();
