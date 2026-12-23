import React, { useEffect, useRef, useState } from "react";
import { Excalidraw, loadFromBlob } from "@excalidraw/excalidraw";
import { resourceHeaders } from "./google";

type Scene = Awaited<ReturnType<typeof loadFromBlob>>;

// Keep the viewer isolated from the editor's local canvas and autosave.
export function SharedDrawing({ params }: { params: URLSearchParams }) {
  const root = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene>();
  const [message, setMessage] = useState("Loading drawing…");

  const id = params.get("drawing") || "";
  const key = params.get("resourcekey") || "";
  const valid = /^[\w-]+$/.test(id) && /^[\w-]*$/.test(key);
  const download = new URL("https://drive.google.com/uc");
  download.searchParams.set("id", id);
  download.searchParams.set("export", "download");
  if (key) download.searchParams.set("resourcekey", key);

  useEffect(() => {
    if (!valid) {
      setMessage("Invalid drawing link.");
      return;
    }
    const owner = root.current!.ownerDocument.defaultView!;

    const controller = new AbortController();
    const load = async () => {
      const apiKey = import.meta.env.VITE_GOOGLE_DRIVE_API_KEY;
      const response = await owner.fetch(
        apiKey
          ? `https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(
              apiKey,
            )}`
          : "/_drawing",
        {
          signal: controller.signal,
          headers: apiKey
            ? resourceHeaders(id, key)
            : { "X-Drawing-Id": id, "X-Drawing-Key": key },
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          referrerPolicy: apiKey ? "origin" : "no-referrer",
        },
      );
      if (
        !response.ok ||
        response.headers.get("content-type")?.includes("text/html")
      )
        throw new Error();
      return loadFromBlob(await response.blob(), null, null);
    };
    load()
      .then((drawing) => {
        if (!controller.signal.aborted) setScene(drawing);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMessage(
            "This drawing couldn’t be opened. Check that link sharing is still enabled or open a downloaded copy.",
          );
      });
    return () => controller.abort();
  }, [id, key, valid]);

  return (
    <div ref={root} className="dp-viewer">
      <header>
        <strong>DrawingPro</strong>
        <span>View only</span>
        <a href="./">My drawings</a>
      </header>
      {scene ? (
        <div className="dp-view-canvas">
          <Excalidraw
            viewModeEnabled
            theme="dark"
            initialData={{
              elements: scene.elements,
              files: scene.files,
              appState: {
                viewBackgroundColor: scene.appState?.viewBackgroundColor,
              },
              scrollToContent: true,
            }}
          />
        </div>
      ) : (
        <main>
          <h1>Shared drawing</h1>
          <p role="status">{message}</p>
          {valid && (
            <>
              <a href={download.href} target="_blank" rel="noreferrer">
                Download from Google Drive
              </a>
              <label>
                Open downloaded drawing
                <input
                  type="file"
                  accept=".excalidraw,.json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file)
                      try {
                        setScene(await loadFromBlob(file, null, null));
                      } catch {
                        setMessage("Choose a valid DrawingPro drawing.");
                      }
                  }}
                />
              </label>
            </>
          )}
        </main>
      )}
    </div>
  );
}
