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
  shareRef,
  slot,
  theme,
  account,
  setAccount,
}: {
  theme: "dark" | "light";
  slot: HTMLDivElement | null;
  shareRef: React.RefObject<HTMLButtonElement | null>;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
  account: string;
  setAccount: (value: string) => void;
  api: ExcalidrawImperativeAPI;
  active: React.MutableRefObject<boolean>;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const sharing = useRef<HTMLDialogElement>(null);
  const firstSave = useRef<number | undefined>(undefined);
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
  const [collapsed, setCollapsed] = useState(false);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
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
        sharing.current?.close();
        setLink("");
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
      if (!file.id) {
        const now = new Date().toISOString();
        setItems((old) => [
          { id, name: file.name, createdTime: now, modifiedTime: now },
          ...old.filter((i) => i.id !== id),
        ]);
        setQuery("");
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
      win().clearTimeout(firstSave.current);
      win().clearInterval(timer.current);
      if (file) {
        timer.current = win().setInterval(() => {
          if (
            dirty.current &&
            (file.id ||
              (!api.getAppState().newElement &&
                !api.getAppState().editingTextElement))
          ) {
            void save();
          }
        }, 5_000);
      }
      setLink("");
      target.current = file;
      active.current = !!file;
      dirty.current = false;
      previous.current = fingerprint();
      ids.current = new Set(api.getSceneElements().map((e) => e.id));
      setStatus(file?.id ? "Saved" : file ? "Pending" : "");
    },
    [active, api, fingerprint, save],
  );
  useEffect(() => {
    const owner = win();
    if (!demo) {
      session.current = restoreGoogle(owner);
      setAccount(session.current?.account || "");
    }
    const restored = session.current;
    if (restored) {
      restored
        .list()
        .then((list) => {
          if (session.current === restored) setItems(list);
        })
        .catch((e) => {
          if (session.current === restored) fail(e);
        });
    }
    // Only start a new Drive file from an empty canvas after user input.
    // Restoring a local canvas or opening a Drive file must not create a copy.
    let starting = false;
    const arm = () => {
      starting =
        !!session.current && !target.current && !api.getSceneElements().length;
    };
    const stopPointer = api.onPointerDown(arm);
    owner.addEventListener("paste", arm);
    const unsubscribe = api.onChange((elements, state) => {
      if (!target.current) {
        if (
          !session.current ||
          state.isLoading ||
          !api.getSceneElements().length
        )
          return;
        // A new element added over a restored canvas is not a new drawing.
        const firstShape =
          state.newElement &&
          api.getSceneElements().every((el) => el.id === state.newElement?.id);
        if (!starting && !firstShape) return;
        starting = false;
        const initial: Target = {
          name: drawingName(api.getSceneElements()),
          subject: session.current.subject,
          key: owner.crypto.randomUUID(),
        };
        bind(initial);
        dirty.current = true;
        setStatus("Pending");

        const create = () => {
          if (target.current !== initial || initial.id || !dirty.current)
            return;
          const app = api.getAppState();
          if (app.newElement || app.editingTextElement) {
            firstSave.current = owner.setTimeout(create, 500);
            return;
          }
          initial.name = drawingName(api.getSceneElements());
          void save();
        };
        firstSave.current = owner.setTimeout(create, 1000);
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
      stopPointer();
      owner.removeEventListener("paste", arm);
      owner.clearTimeout(firstSave.current);
      unsubscribe();
      owner.clearInterval(timer.current);
      owner.removeEventListener("online", online);
      owner.removeEventListener("beforeunload", warn);
      session.current?.close();
      session.current = null;
      active.current = false;
      setAccount("");
    };
  }, [api, active, bind, fingerprint, save, setAccount, fail]);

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
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (e) {
      if (e instanceof Expired) fail(e);
      else setError(e instanceof Error ? e.message : "Drive unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    const storage = session.current;
    if (storage) {
      const list = await storage.list();
      if (session.current === storage) setItems(list);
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
    setCollapsed(false);
    modal.current.close();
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
      !modal.current ||
      snapshot !== fingerprint()
    ) {
      return;
    }
    if (
      !target.current &&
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
      appState: {
        ...scene.appState,
        theme,
        fileHandle: null,
        selectedElementIds: {},
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.history.clear();
    modal.current
      ?.closest(".excalidraw-app")
      ?.querySelector<HTMLElement>(".excalidraw")
      ?.focus();
    api.setViewport({ target: scene.elements, fit: "scale-down" });
    setError("");
    bind({
      name: title(file.name),
      id: file.id,
      key: win().crypto.randomUUID(),
      subject: storage.subject,
    });
    if (win().innerWidth < 900) setCollapsed(true);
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
    if (!session.current) dialog.showModal();
    else setCollapsed(false);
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
  function newDrawing() {
    if (dirty.current || uploading.current) {
      setError("Save pending edits before starting another drawing.");
      return;
    }
    if (
      !target.current &&
      api.getSceneElements().length &&
      !win().confirm("Clear the current unsaved drawing?")
    )
      return;
    bind(null);
    api.resetScene({ resetLoadingState: true });
    api.history.clear();
    modal.current
      ?.closest(".excalidraw-app")
      ?.querySelector<HTMLElement>(".excalidraw")
      ?.focus();
    setQuery("");
    setError("");
    if (win().innerWidth < 900) setCollapsed(true);
  }
  async function share(enabled?: boolean) {
    const storage = session.current;
    const current = target.current;
    if (dirty.current && !uploading.current) await save();
    if (
      !storage?.share ||
      !current?.id ||
      dirty.current ||
      uploading.current ||
      target.current !== current
    ) {
      throw new Error("Save a drawing to Drive before sharing.");
    }
    const url = await storage.share(current.id, enabled);
    if (session.current !== storage || target.current !== current) return;
    setLink(url);
    setCopied(false);
  }
  async function copyLink() {
    try {
      await win().navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      sharing.current
        ?.querySelector<HTMLInputElement>("input[readonly]")
        ?.select();
      setError("Copy the selected link using your browser.");
    }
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
        {error && <p role="alert">{error}</p>}
        {busy ? (
          <p role="status">Connecting to Google Drive…</p>
        ) : (
          <button className="primary" onClick={() => run(login)}>
            Connect Google Drive
          </button>
        )}
        {file && <button onClick={detach}>Logout</button>}
      </dialog>
      <dialog
        ref={sharing}
        className="dp-share"
        aria-labelledby="dp-share-title"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <b id="dp-share-title">Share “{file?.name || "New drawing"}”</b>
          <button
            aria-label="Close sharing"
            onClick={() => sharing.current?.close()}
          >
            ×
          </button>
        </header>
        <label>
          <input
            type="checkbox"
            checked={!!link}
            disabled={busy || !file?.id || (!!error && !link)}
            onChange={(e) => {
              const enabled = e.currentTarget.checked;
              void run(() => share(enabled));
            }}
          />{" "}
          Anyone with the link can view
        </label>
        <div className="dp-url">
          <input
            aria-label="View-only link"
            readOnly
            value={link}
            onFocus={(e) => e.target.select()}
            placeholder={
              busy ? "Checking Drive access…" : "Enable link sharing above"
            }
          />
          <button
            className="primary"
            disabled={!link || busy}
            onClick={copyLink}
          >
            {copied ? "Copied!" : "Copy link"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <small>
          Anyone with the link can view and download the latest saved version.
          The link doesn’t grant editing access. Uncheck to remove link access
          in Google Drive.
        </small>
      </dialog>
      {account && (
        <aside
          className="dp-side"
          hidden={collapsed}
          aria-label="DrawingPro library"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <header>
            <b>DrawingPro</b>
            <button
              aria-label="Collapse drawings"
              onClick={() => setCollapsed(true)}
            >
              «
            </button>
          </header>
          <fieldset disabled={busy || uploading.current}>
            <div className="dp-actions">
              <button onClick={newDrawing}>＋ New drawing</button>
              {!demo && (
                <button
                  ref={shareRef}
                  onClick={() => {
                    setLink("");
                    setCopied(false);
                    sharing.current?.showModal();
                    void run(() => share());
                  }}
                >
                  Share
                </button>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {busy && <small role="status">Working…</small>}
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
              }}
            >
              {fileStatus}
              <button className="primary" type="submit">
                {status === "Retry" ? "Retry save" : "Save now"}
              </button>
            </form>
            <h3>
              Drawings <small>Newest first</small>
            </h3>
            <input
              type="search"
              placeholder="Search drawings"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <section aria-label="Drive drawings">
              {visibleItems.map((item) => (
                <button
                  key={item.id}
                  aria-current={file?.id === item.id}
                  onClick={() => run(() => open(item))}
                >
                  {title(item.name)}
                  <small>
                    {new Date(
                      item.createdTime || item.modifiedTime,
                    ).toLocaleString()}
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
          </fieldset>
          <footer>
            <span title={account}>{account}</span>
            <button disabled={busy || uploading.current} onClick={detach}>
              Logout
            </button>
          </footer>
        </aside>
      )}
    </div>
  );
}
