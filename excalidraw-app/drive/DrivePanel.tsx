import { createPortal } from "react-dom";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  loadFromBlob,
  serializeAsJSON,
  CaptureUpdateAction,
} from "@excalidraw/excalidraw";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { drawingName } from "./drawingName";
import {
  restoreGoogle,
  forgetGoogle,
  connect,
  Expired,
  prepareGoogle,
  googleReady,
} from "./google";
import { demo, localDemo } from "./storage";

import "./drive.css";

import type { Drawing, Storage } from "./storage";

type Target = { name: string; id?: string; key: string; subject: string };
const title = (name: string) => name.replace(/\.excalidraw$/i, "");

export function DrivePanel({
  api,
  active,
  buttonRef,
  slot,
  theme,
  account,
  setAccount,
}: {
  theme: "dark" | "light";
  slot: HTMLDivElement | null;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
  account: string;
  setAccount: (value: string) => void;
  api: ExcalidrawImperativeAPI;
  active: React.MutableRefObject<boolean>;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const session = useRef<Storage | null>(null);
  const target = useRef<Target | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const dirty = useRef(false);
  const uploading = useRef(false);
  const revision = useRef(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Drawing[]>([]);
  const [query, setQuery] = useState("");
  const win = () => modal.current!.ownerDocument.defaultView!;
  const fingerprint = useCallback(
    () =>
      JSON.stringify([
        api.getAppState().viewBackgroundColor,
        ...api.getSceneElements().map((e) => [e.id, e.versionNonce]),
      ]),
    [api],
  );
  const previous = useRef("");
  const ids = useRef(new Set<string>());
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Expired) {
        forgetGoogle(win());
        session.current?.close();
        session.current = null;
        setAccount("");
        setItems([]);
      }
      setError(e instanceof Error ? e.message : "Drive unavailable");
      setStatus(e instanceof Expired ? "Reconnect" : "Retry");
    },
    [setAccount],
  );
  const save = useCallback(async () => {
    const file = target.current;
    const storage = session.current;
    if (
      !file ||
      !storage ||
      uploading.current ||
      file.subject !== storage.subject
    ) {
      return;
    }
    const rev = revision.current;
    uploading.current = true;
    dirty.current = true;
    setStatus("Saving…");
    setError("");
    try {
      const elements = api.getSceneElements();
      const files = api.getFiles();
      if (
        elements.some(
          (e) => e.type === "image" && (!e.fileId || !files[e.fileId]),
        )
      ) {
        throw new Error("Wait for images to load before saving.");
      }
      const data = serializeAsJSON(elements, api.getAppState(), files, "local");
      const id = await storage.write(data, file.name, file.id, file.key);
      if (target.current !== file || session.current !== storage) {
        return;
      }
      file.id = id;
      dirty.current = revision.current !== rev;
      setStatus(dirty.current ? "Pending" : "Saved");
    } catch (e) {
      if (target.current === file && session.current === storage) {
        fail(e);
      }
    } finally {
      uploading.current = false;
    }
  }, [api, fail]);
  const bind = useCallback(
    (file: Target | null) => {
      win().clearInterval(timer.current);
      if (file) {
        timer.current = win().setInterval(() => {
          if (dirty.current) {
            void save();
          }
        }, 5_000);
      }
      target.current = file;
      active.current = !!file;
      dirty.current = false;
      previous.current = fingerprint();
      ids.current = new Set(api.getSceneElements().map((e) => e.id));
      setStatus(file ? "Saved" : "");
    },
    [active, api, fingerprint, save],
  );
  useEffect(() => {
    const owner = win();
    if (!demo) {
      session.current = restoreGoogle(owner);
      setAccount(session.current?.account || "");
    }
    const unsubscribe = api.onChange((elements) => {
      if (!target.current) {
        return;
      }
      const next = fingerprint();
      if (next === previous.current) {
        return;
      }
      // A clear or unrelated native import ends this file's autosave session.
      if (
        !api.getSceneElements().length ||
        (ids.current.size && !elements.some((e) => ids.current.has(e.id)))
      ) {
        bind(null);
        setStatus("Detached");
        return;
      }
      revision.current++;
      previous.current = next;
      ids.current = new Set(api.getSceneElements().map((e) => e.id));
      dirty.current = true;
      if (!session.current) {
        return;
      }
      setStatus("Pending");
    });
    const online = () => {
      if (dirty.current) {
        void save();
      }
    };
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    owner.addEventListener("online", online);
    owner.addEventListener("beforeunload", warn);
    return () => {
      unsubscribe();
      owner.clearInterval(timer.current);
      owner.removeEventListener("online", online);
      owner.removeEventListener("beforeunload", warn);
      session.current?.close();
      session.current = null;
      active.current = false;
      setAccount("");
    };
  }, [api, active, bind, fingerprint, save, setAccount]);

  useEffect(() => {
    const storage = session.current;
    if (!account || !storage?.expiresAt) return;
    const owner = win();
    const timerId = owner.setTimeout(() => {
      if (session.current === storage)
        fail(new Expired("Reconnect Google Drive to continue."));
    }, Math.max(0, storage.expiresAt - Date.now()));
    return () => owner.clearTimeout(timerId);
  }, [account, fail]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    const storage = session.current;
    if (storage) {
      setItems(await storage.list());
    }
  }
  async function login() {
    setError("");
    if (!demo) {
      const owner = win();
      if (!googleReady(owner)) {
        await prepareGoogle(owner);
        if (!modal.current?.open) return;
      }
    }
    const storage = demo ? localDemo(win()) : await connect(win());
    if (!modal.current) {
      storage.close();
      return;
    }
    if (target.current && target.current.subject !== storage.subject) {
      storage.close();
      throw new Error(
        "Reconnect the original account or detach this drawing first.",
      );
    }
    storage.remember?.();
    session.current = storage;
    setAccount(storage.account);
    setStatus(dirty.current ? "Pending" : target.current ? "Saved" : "");
    await refresh();
  }
  async function open(file: Drawing) {
    if (dirty.current || uploading.current) {
      throw new Error("Save pending edits or detach first.");
    }
    const storage = session.current!;
    const snapshot = fingerprint();
    const scene = await loadFromBlob(await storage.read(file.id), null, null);
    if (
      session.current !== storage ||
      !modal.current?.open ||
      snapshot !== fingerprint()
    ) {
      return;
    }
    if (
      api.getSceneElements().length &&
      !win().confirm(
        "Replace the current canvas? Export any unsaved local drawing first.",
      )
    ) {
      return;
    }
    bind(null);
    api.resetScene({ resetLoadingState: true });
    api.addFiles(Object.values(scene.files || {}));
    api.updateScene({
      elements: scene.elements,
      appState: { ...scene.appState, fileHandle: null, selectedElementIds: {} },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.history.clear();
    api.setViewport({ target: scene.elements, fit: "scale-down" });
    setError("");
    bind({
      name: title(file.name),
      id: file.id,
      key: win().crypto.randomUUID(),
      subject: storage.subject,
    });
    modal.current.close();
  }
  function show() {
    setQuery("");
    const dialog = modal.current!;
    const anchor = dialog.ownerDocument
      .querySelector(".dp-account")
      ?.getBoundingClientRect();
    dialog.style.setProperty(
      "--drive-top",
      anchor?.height ? `${anchor.bottom + 8}px` : "12px",
    );
    dialog.style.setProperty(
      "--drive-right",
      anchor?.width
        ? `${Math.max(12, win().innerWidth - anchor.right)}px`
        : "12px",
    );
    dialog.showModal();
    if (busy) return;
    if (session.current) {
      void run(refresh);
    } else {
      void run(login);
    }
  }
  function detach() {
    if (
      dirty.current &&
      !win().confirm("Stop uploading pending edits? The canvas stays open.")
    ) {
      return;
    }
    bind(null);
    forgetGoogle(win());
    session.current?.close();
    session.current = null;
    setAccount("");
    setError("");
    setItems([]);
    modal.current!.close();
  }
  const file = target.current;
  const label = [
    demo ? "Drive demo" : "Google Drive",
    file?.name,
    status || "Not saved",
  ]
    .filter(Boolean)
    .join(" · ");
  const fileStatus = (
    <span className="dp-file" role="status">
      <strong title={file?.name}>{file?.name || "Current drawing"}</strong>
      <span>{status || "Not saved to Drive"}</span>
    </span>
  );
  const cloud = (
    <div className="drawingpro dp-cloud" data-theme={theme}>
      {(file || account) && fileStatus}
      <button
        ref={buttonRef}
        aria-haspopup="dialog"
        className="dp-launch"
        data-saved={status === "Saved"}
        title={label}
        aria-label={label}
        onClick={show}
      >
        <svg
          width="23"
          height="23"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <path d="M7 19a5 5 0 0 1-1-10 7 7 0 0 1 13 2 4 4 0 0 1-1 8Z" />
          {status === "Saved" && (
            <path
              d="m8.5 12 2.5 2.5 5-5"
              fill="none"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </button>
    </div>
  );
  const visibleItems = items.filter((item) =>
    item.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="drawingpro" data-theme={theme}>
      {slot ? createPortal(cloud, slot) : cloud}
      <dialog
        onClick={(event) => {
          const dialog = event.currentTarget;
          if (event.target !== dialog) return;
          const rect = dialog.getBoundingClientRect();
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            dialog.close();
        }}
        ref={modal}
        aria-label="DrawingPro Drive"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <b>{demo ? "Drive demo" : "Google Drive"}</b>
          <button aria-label="Close" onClick={() => modal.current!.close()}>
            ×
          </button>
        </header>
        <small>
          {account || "Save editable Excalidraw files to your Google Drive."}
        </small>
        {error && <p role="alert">{error}</p>}
        <fieldset disabled={busy || uploading.current}>
          {busy && (
            <small role="status">
              {account ? "Loading drawings…" : "Connecting to Google Drive…"}
            </small>
          )}
          {!account ? (
            !busy && (
              <button className="primary" onClick={() => run(login)}>
                {file ? "Reconnect Google Drive" : "Connect Google Drive"}
              </button>
            )
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!file) {
                    if (!api.getSceneElements().length) {
                      setError("Draw something before saving.");
                      return;
                    }
                    bind({
                      name: drawingName(api.getSceneElements()),
                      key: win().crypto.randomUUID(),
                      subject: session.current!.subject,
                    });
                  }
                  void save();
                  modal.current!.close();
                }}
              >
                {fileStatus}
                <button className="primary" type="submit">
                  {demo ? "Save demo" : "Save to Drive"}
                </button>
              </form>
              <h3>Open drawing</h3>
              <input
                type="search"
                placeholder="Search drawings"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <section aria-label="Drive drawings">
                {visibleItems.map((item) => (
                  <button key={item.id} onClick={() => run(() => open(item))}>
                    {title(item.name)}
                    <small>
                      {new Date(item.modifiedTime).toLocaleString()}
                    </small>
                  </button>
                ))}
                {!busy && !error && !visibleItems.length && (
                  <small>
                    {items.length
                      ? "No matching drawings."
                      : "No saved drawings yet."}
                  </small>
                )}
              </section>
            </>
          )}
          {(file || account) && <button onClick={detach}>Logout</button>}
        </fieldset>
      </dialog>
    </div>
  );
}
