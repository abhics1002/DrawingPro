// Serve the production build and the public Drive reader on the same origin.
import { preview } from "vite";
import viewer from "../cloudflare/viewer/worker.mjs";
import { Readable } from "node:stream";

await preview({
  configFile: false,
  envFile: false,
  appType: "mpa",
  build: { outDir: "build" },
  preview: {
    host: "0.0.0.0",
    port: 3001,
    strictPort: true,
    cors: false,
    allowedHosts: process.env.CODEX_PREVIEW_HOST
      ? [process.env.CODEX_PREVIEW_HOST]
      : [],
  },
  plugins: [
    {
      name: "drawingpro-viewer",
      configurePreviewServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url !== "/_drawing") return next();
          if (req.method !== "GET") return res.writeHead(405).end();
          const result = await viewer.fetch(
            new Request("http://localhost/_drawing", { headers: req.headers }),
          );
          res.writeHead(result.status, Object.fromEntries(result.headers));
          if (result.body) Readable.fromWeb(result.body).pipe(res);
          else res.end();
        });
      },
    },
  ],
});
