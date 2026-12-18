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
    let data,
      creates = 0,
      updates = 0,
      reads = 0;
    await page.route("https://accounts.google.com/gsi/client", (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: 'window.google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>c.callback({scope:c.scope,access_token:"mock"})})}}}',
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
      if (req.method() === "GET")
        return ok({
          files: data
            ? [
                {
                  id: "saved",
                  name: "First sketch.excalidraw",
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
    await page.waitForTimeout(1500);
    const draw = async (x) => {
      await page.keyboard.press("r");
      await page.mouse.move(x, 280);
      await page.mouse.down();
      await page.mouse.move(x + 130, 450, { steps: 8 });
      await page.mouse.up();
    };
    await draw(320);
    const panel = () => page.locator(".dp-launch").click();
    const cloud = page.locator(".dp-launch");
    if (
      (await cloud.innerText()) ||
      (await cloud.getAttribute("data-saved")) !== "false"
    )
      throw Error("Expected icon only");
    await page.getByRole("button", { name: "Sign in with Google" }).click();
    await page.getByText("Connect Google Drive", { exact: true }).click();
    await page.getByLabel("Drawing name").fill("First sketch");
    await page.getByText("Save to Drive", { exact: true }).click();
    const saved = page.locator('.dp-launch[data-saved="true"]');
    await saved.waitFor();
    await draw(600);
    await page.locator('.dp-launch[data-saved="false"]').waitFor();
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
  } finally {
    await browser.close();
  }
})();
