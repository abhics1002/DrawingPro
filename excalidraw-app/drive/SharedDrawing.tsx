import React, { useEffect, useRef, useState } from "react";
import { Excalidraw, loadFromBlob } from "@excalidraw/excalidraw";
import { publicDrawing } from "./publicDrawing";

type Scene = Awaited<ReturnType<typeof loadFromBlob>>;

// Keep the viewer isolated from the editor's local canvas and autosave.
export function SharedDrawing({ params }: { params: URLSearchParams }) {
  const root = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene>();
  const [message, setMessage] = useState("Loading drawing…");

  const id = params.get("drawing") || "";
  const key = params.get("resourcekey") || "";
  const valid = /^[\w-]+$/.test(id) && /^[\w-]*$/.test(key);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [copy, setCopy] = useState("");
  useEffect(() => {
    if (!scene || !copy) return;
    return () => URL.revokeObjectURL(copy);
  }, [scene, copy]);
  useEffect(() => {
    if (!valid) {
      setMessage("Invalid drawing link.");
      return;
    }
    const owner = root.current!.ownerDocument.defaultView!;

    const controller = new AbortController();
    setFailed(false);
    setMessage("Loading drawing…");
    publicDrawing(owner, params, controller.signal)
      .then(async (blob) => {
        const drawing = await loadFromBlob(blob, null, null);
        if (!controller.signal.aborted) {
          setScene(drawing);
          setCopy(URL.createObjectURL(blob));
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setFailed(true);
          setMessage(
            error instanceof Error && error.message.includes("/_drawing")
              ? error.message
              : "This drawing is unavailable. Ask the owner to check link access or try again.",
          );
        }
      });
    return () => controller.abort();
  }, [params, valid, retry]);

  return (
    <div ref={root} className="dp-viewer">
      <header>
        <strong>DrawingPro</strong>
        <span>View only</span>
        {copy && (
          <a href={copy} download="Drawing.excalidraw">
            Download copy
          </a>
        )}
        <a href="./">Open DrawingPro</a>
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
          {valid && failed && (
            <>
              <button onClick={() => setRetry((n) => n + 1)}>Try again</button>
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
