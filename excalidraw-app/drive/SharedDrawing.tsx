import React, { useEffect, useRef, useState } from "react";
import { Excalidraw, loadFromBlob } from "@excalidraw/excalidraw";
import {
  connect,
  prepareGoogle,
  restoreGoogle,
  resourceHeaders,
} from "./google";

type Scene = Awaited<ReturnType<typeof loadFromBlob>>;

// Keep the viewer isolated from the editor's local canvas and autosave.
export function SharedDrawing({ params }: { params: URLSearchParams }) {
  const root = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene>();
  const [message, setMessage] = useState("Loading drawing…");
  const [ready, setReady] = useState(false);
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
    const storage = restoreGoogle(owner);
    const controller = new AbortController();
    const load = async () => {
      const apiKey = import.meta.env.VITE_GOOGLE_DRIVE_API_KEY;
      if (apiKey) {
        const response = await owner.fetch(
          `https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(
            apiKey,
          )}`,
          {
            signal: controller.signal,
            headers: resourceHeaders(id, key),
            credentials: "omit",
          },
        );
        if (response.ok) return response.blob();
      }
      return storage?.read(id, key);
    };
    load()
      .then(async (blob) => {
        if (blob) setScene(await loadFromBlob(blob, null, null));
        else
          setMessage("Sign in to view this drawing or open a downloaded copy.");
      })
      .catch(() =>
        setMessage(
          "Unable to read this drawing. Check the link and Drive permissions.",
        ),
      )
      .finally(() => {
        if (
          !controller.signal.aborted &&
          import.meta.env.VITE_GOOGLE_CLIENT_ID
        ) {
          prepareGoogle(owner)
            .then(() => setReady(true))
            .catch(() => setReady(false));
        }
      });
    return () => {
      controller.abort();
      storage?.close();
    };
  }, [id, key, valid]);

  async function signIn() {
    setReady(false);
    try {
      const storage = await connect(root.current!.ownerDocument.defaultView!);
      try {
        setScene(await loadFromBlob(await storage.read(id, key), null, null));
      } finally {
        storage.close();
      }
    } catch {
      setMessage(
        "Google couldn’t open this file. Check access or download it from Drive and open it below.",
      );
    } finally {
      setReady(true);
    }
  }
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
              {ready && <button onClick={signIn}>Continue with Google</button>}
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
