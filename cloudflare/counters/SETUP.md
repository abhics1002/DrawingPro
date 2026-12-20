# DrawingPro aggregate counts

The release contains three items. Deploy only the contents of the site folder to the existing drawingpro Worker. Use worker.mjs for a separate counter Worker. Keep this guide outside the public site.

## One-time setup in the Cloudflare dashboard

1. In the account that owns drawingpro.app, open Storage & databases → D1 SQL Database → Create database. Name it drawingpro-counts.
2. Under Workers & Pages → Create application, start a new Hello World Worker named drawingpro-counts. Do not replace the drawingpro website Worker. Choose Edit code, replace the sample with the full text of worker.mjs and deploy.
3. In drawingpro-counts → Bindings → Add binding, choose D1 database. Enter COUNTS as the variable name and select drawingpro-counts as the database. Deploy the binding.
4. Under Settings → Observability, turn off Workers Logs and tracing for the counter. Do not enable Logpush, a browser analytics beacon or a tag manager for these counters. Review the website Worker's logging separately.
5. In drawingpro-counts → Settings → Domains & Routes → Add → Route, choose the drawingpro.app zone and enter exactly `drawingpro.app/_counts/event`. Use a Route, not a Custom Domain. Do not use a wildcard that would take over the rest of the site. Disable the counter Worker's public workers.dev URL if offered.
6. In the existing drawingpro website Worker, create a new static asset deployment using the extracted site folder, with index.html at its root. Keep the existing drawingpro.app custom domain. The static ZIP alone cannot store counters.
7. Open https://drawingpro.app/ in a browser with no privacy opt-out signal. Check Developer Tools → Network. The POST to /_counts/event should return 204. A 404 or 405 suggests the route is missing. A 503 suggests a database binding or quota issue. The first accepted request creates the counts table. GPC and Do Not Track suppress counting. The preview, localhost and workers.dev do not count.

## Your private report

In Cloudflare → D1 SQL Database → drawingpro-counts → Console, run the following query. No public dashboard or public read API is installed.

```sql
SELECT metric, bucket, SUM(total) AS total
FROM counts
WHERE day >= date('now','-6 days')
GROUP BY metric, bucket
ORDER BY metric, total DESC;
```

This covers seven UTC calendar days including today. Remove the WHERE line for all stored days. Replace it with WHERE day = date('now') for today.

- pageview counts editor and shared viewer loads, including refreshes. Each country, browser and device breakdown partitions the same pageviews. Do not sum across metrics.
- login counts successful Google sign-ins including reconnects. Restoring a tab session adds no login.
- drawing counts new drawing files successfully created in Drive, including saved copies. Local-only sketches, empty canvases and later updates do not count.
- For total HTTP requests use drawingpro.app → Analytics & Logs → HTTP Traffic → Requests. This includes assets, bots and counter requests. Filter out /_counts/event to exclude counting overhead.
- For website performance use the website Worker's Metrics → Duration and Cloudflare HTTP Traffic response timing where available. These are server metrics. No client timing or session duration is measured.

## Limits and privacy

The counter stores only UTC date, metric, broad category and count. Browser/device categories are estimates from the ordinary User-Agent header. Country comes from Cloudflare. Each breakdown is independent. Requests carry no custom visitor ID, event body, cookies, referrer, drawing ID, email or Google token. Cloudflare still processes network information such as IP addresses as hosting provider. Review Cloudflare settings, privacy notice and applicable law before enabling. Cookie-free operation alone does not grant a universal consent exemption.

Counts are estimates of events, not unique humans. Automated or forged reports, opt-outs, blocked requests, offline use and quota limits can affect them. Failure to count never blocks drawing. Records remain until deleted. Restrict database access to authorized administrators.
