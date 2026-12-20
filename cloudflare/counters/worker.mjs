// Separate, low-cardinality totals only. Never store request objects or raw headers.
const schema = `CREATE TABLE IF NOT EXISTS counts (
  day TEXT NOT NULL, metric TEXT NOT NULL, bucket TEXT NOT NULL,
  total INTEGER NOT NULL, PRIMARY KEY (day, metric, bucket)
) WITHOUT ROWID`;
const increment = `INSERT INTO counts (day,metric,bucket,total) VALUES (?,?,?,1)
  ON CONFLICT(day,metric,bucket) DO UPDATE SET total=total+1`;

function buckets(request, event) {
  const totals = [[event, "all"]];
  if (event !== "pageview") return totals;
  const ua = request.headers.get("user-agent") || "";
  const country = request.cf?.country;
  const browser = /Edg(e|A|iOS)?\//i.test(ua)
    ? "Edge"
    : /OPR\//i.test(ua)
    ? "Opera"
    : /Firefox|FxiOS/i.test(ua)
    ? "Firefox"
    : /Chrome|CriOS/i.test(ua)
    ? "Chrome"
    : /Safari/i.test(ua)
    ? "Safari"
    : "Other";
  const device = /iPad|Tablet|Android(?!.*Mobile)/i.test(ua)
    ? "Tablet"
    : /Mobile|iPhone|Android/i.test(ua)
    ? "Mobile"
    : /Windows|Macintosh|X11|CrOS/i.test(ua)
    ? "Desktop"
    : "Other";
  totals.push(
    ["country", /^[A-Z]{2}$/.test(country) ? country : "Other"],
    ["browser", browser],
    ["device", device],
  );
  return totals;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const event = request.headers.get("X-DrawingPro-Count");
    if (
      url.href !== "https://drawingpro.app/_counts/event" ||
      request.method !== "POST" ||
      request.body !== null ||
      request.headers.get("origin") !== url.origin ||
      !["pageview", "login", "drawing"].includes(event)
    ) {
      return new Response(null, { status: 400 });
    }
    if (
      request.headers.get("DNT") === "1" ||
      request.headers.get("Sec-GPC") === "1"
    ) {
      return new Response(null, { status: 204 });
    }
    const db = env.COUNTS;
    if (!db) return new Response(null, { status: 503 });
    const day = new Date().toISOString().slice(0, 10);
    try {
      await db.batch([
        db.prepare(schema),
        ...buckets(request, event).map(([metric, bucket]) =>
          db.prepare(increment).bind(day, metric, bucket),
        ),
      ]);
      return new Response(null, { status: 204 });
    } catch {
      return new Response(null, { status: 503 });
    }
  },
};
