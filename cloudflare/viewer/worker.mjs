// Only fetch link-accessible Drive files. Never forward cookies or credentials.
const limit = 16 * 1024 * 1024;
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const unavailable = () => new Response(null, { status: 404, headers });

export default {
  async fetch(request, env = {}) {
    if (
      request.method === "GET" &&
      new URL(request.url).pathname === "/_drawing" &&
      !request.headers.has("X-Drawing-Id")
    ) {
      return Response.json(
        { viewer: "DrawingPro", status: "ready" },
        { headers },
      );
    }
    const id = request.headers.get("X-Drawing-Id");
    const key = request.headers.get("X-Drawing-Key") || "";
    if (
      request.method !== "GET" ||
      new URL(request.url).pathname !== "/_drawing" ||
      !id ||
      !/^[\w-]{1,256}$/.test(id) ||
      !/^[\w-]{0,256}$/.test(key)
    )
      return unavailable();
    const api = env.DRIVE_API_KEY;
    const url = api
      ? new URL(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)
      : new URL(
          `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
        );
    if (key && !api) url.searchParams.set("resourcekey", key);
    try {
      const response = await fetch(url, {
        redirect: "error",
        cache: "no-store",
        headers: api
          ? {
              "X-Goog-Api-Key": api,
              ...(key ? { "X-Goog-Drive-Resource-Keys": `${id}/${key}` } : {}),
            }
          : {},
      });
      if (
        !response.ok ||
        !response.body ||
        Number(response.headers.get("content-length")) > limit ||
        response.headers.get("content-type")?.includes("text/html")
      )
        return unavailable();
      const reader = response.body.getReader();
      let size = 0;
      const chunks = [];
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          return unavailable();
        }
        chunks.push(value);
      }
      const file = new Blob(chunks, { type: "application/json" });
      const scene = JSON.parse(await file.text());
      if (scene.type !== "excalidraw" || !Array.isArray(scene.elements))
        return unavailable();
      return new Response(file, { headers });
    } catch {
      return unavailable();
    }
  },
};
