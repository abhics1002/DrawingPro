const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1340, height: 850 },
    });
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => console.log("err", e.message.slice(0, 200)));
    page.on("dialog", (d) => d.accept());
    let filename,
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
        return ok({
          files: Array.from({ length: 25 }, (_, i) => ({
            id: String(i),
            name: `Drawing ${i}.excalidraw`,
            modifiedTime: new Date().toISOString(),
          })),
        });
      }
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
    await page.clock.install();
    await page.goto(process.env.DRAWINGPRO_URL || "http://localhost:4312", {
      waitUntil: "domcontentloaded",
    });
    await page.locator(".dp-launch").waitFor();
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
    await draw(320);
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
    if ((await list.getByRole("button").count()) !== 1)
      throw Error("Search did not filter drawings");
    const shield = await page.locator(".encrypted-icon").boundingBox();
    const icon = await cloud.boundingBox();
    const dropdown = await page.locator(".drawingpro dialog").boundingBox();
    if (
      !shield ||
      !icon ||
      Math.abs(shield.y - icon.y) > 20 ||
      shield.x - icon.x > 70 ||
      shield.x <= icon.x ||
      dropdown.x < 670
    )
      throw Error(JSON.stringify({ shield, icon, dropdown }));
    if (await page.getByLabel("Drawing name").count())
      throw Error("Unexpected filename prompt");
    await page.getByText("Save to Drive", { exact: true }).click();
    const saved = page.locator('.dp-launch[data-saved="true"]');
    await saved.waitFor();
    await saved.locator('path[stroke="white"]').waitFor();
    const current = page.locator(".dp-cloud .dp-file");
    await current.getByText("Saved", { exact: true }).waitFor();
    if (
      !filename.startsWith("Rectangle sketch — ") ||
      filename !==
        (await current.locator("strong").textContent()) + ".excalidraw"
    )
      throw Error("Unexpected automatic filename");
    await draw(600);
    await page.locator('.dp-launch[data-saved="false"]').waitFor();
    await current.getByText("Pending").waitFor();
    await page.clock.fastForward(3500);
    if (updates) throw Error("Saved too early");
    await page.clock.fastForward(1500);
    await saved.waitFor();
    await page.clock.fastForward(5000);
    if (updates !== 1) throw Error("Unchanged document was saved");
    await panel();
    await page.locator(".drawingpro section button").first().click();
    await page.locator(".drawingpro dialog").waitFor({ state: "hidden" });
    await page.clock.fastForward(5000);
    console.log({ creates, updates, reads, elements: data.elements.length });
    if (
      creates !== 1 ||
      updates !== 1 ||
      reads !== 1 ||
      data.elements.length !== 2
    )
      throw Error("bad roundtrip");
    await panel();
    await page.getByRole("button", { name: "Logout" }).click();
    await page.getByRole("button", { name: "Sign in with Google" }).waitFor();
    await current.waitFor({ state: "hidden" });
    await page.reload({ waitUntil: "domcontentloaded" });
    const login = page.getByRole("button", { name: "Sign in with Google" });
    await login.click();
    await page.getByRole("button", { name: "Logout" }).waitFor();
    await page.clock.fastForward(3601000);
    await login.waitFor();
    await page.getByText("Reconnect Google Drive to continue.").waitFor();
  } finally {
    await browser.close();
  }
})();
