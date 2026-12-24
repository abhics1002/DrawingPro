import { createPortal } from "react-dom";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  loadFromBlob,
  serializeAsJSON,
  CaptureUpdateAction,
} from "@excalidraw/excalidraw";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { publicDrawing } from "./publicDrawing";
import { remember, recalled, sceneVersion } from "./resume";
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
const title = (name: string) =>
  name
    .replace(/\.excalidraw$/i, "")
    .replace(/ — \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2} UTC$/, "");

export function DrivePanel({
  api,
  active,
  buttonRef,
  shareRef,
  slot,
  theme,
  account,
  setAccount,
  collapsed,
  setCollapsed,
}: {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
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
  const [menu, setMenu] = useState("");
  const [action, setAction] = useState<{
    item: Drawing;
    kind: "Rename" | "Delete";
  }>();
  const [name, setName] = useState("");
  const manage = useRef<HTMLDialogElement>(null);
  const [sharedItem, setSharedItem] = useState<Pick<Drawing, "id" | "name">>();
  const [verified, setVerified] = useState(false);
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

  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const win = () => modal.current!.ownerDocument.defaultView!;
  const fingerprint = useCallback(
    () =>
      sceneVersion(
        api.getSceneElements(),
        api.getAppState().viewBackgroundColor,
      ),
    [api],
  );
  const guestDraft = useRef<Set<string> | null>(null);
  const savedVersion = useRef("");
  const [hasContent, setHasContent] = useState(false);
  const [checking, setChecking] = useState(false);
  const bindingRevision = useRef(0);
  const previous = useRef("");
  const ids = useRef(new Set<string>());
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Expired) {
        sharing.current?.close();
        manage.current?.close();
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
    const version = fingerprint();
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
      savedVersion.current = version;
      remember(win(), { id, subject: file.subject, saved: version });
      dirty.current = revision.current !== rev;
      setStatus(dirty.current ? "Pending" : "Saved");
    } catch (e) {
      if (target.current === file && session.current === storage) {
        fail(e);
      }
    } finally {
      uploading.current = false;
    }
  }, [api, fail, fingerprint]);
  const bind = useCallback(
    (file: Target | null, saved = fingerprint()) => {
      guestDraft.current = null;
      bindingRevision.current++;
      setChecking(false);
      savedVersion.current = saved;
      remember(
        win(),
        file?.id ? { id: file.id, subject: file.subject, saved } : null,
      );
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
  // Reattach only after matching the tab, account, loaded scene and remote version.
  const resume = useCallback(
    async (storage: Storage, list: Drawing[]) => {
      if (target.current || session.current !== storage || demo) return;
      const mark = recalled(win(), storage.subject);
      const item = list.find((d) => d.id === mark?.id);
      if (!mark || !item) return;
      const generation = bindingRevision.current;
      const valid = () =>
        generation === bindingRevision.current &&
        storage === session.current &&
        !target.current;
      setChecking(true);
      try {
        const remote = JSON.parse(await (await storage.read(item.id)).text());
        if (!valid()) return;
        const version = sceneVersion(
          remote.elements,
          remote.appState.viewBackgroundColor,
        );
        if (version !== mark.saved && version !== mark.pending) return;
        // A fast Drive response can arrive before the canvas finishes loading.
        while (valid() && api.getAppState().isLoading) {
          await new Promise<void>((resolve) => win().setTimeout(resolve, 100));
        }
        if (!valid() || !api.getSceneElements().length) return;
        const local = fingerprint();
        if (local !== mark.saved && local !== mark.pending) return;
        if (version !== mark.saved && version !== local) return;
        bind(
          {
            id: item.id,
            name: title(item.name),
            subject: storage.subject,
            key: win().crypto.randomUUID(),
          },
          version,
        );
        if (local !== version) {
          dirty.current = true;
          setStatus("Pending");
        }
      } catch (e) {
        if (valid() && e instanceof Expired) fail(e);
      } finally {
        if (valid()) setChecking(false);
      }
    },
    [api, fingerprint, bind, fail],
  );
  useEffect(() => {
    const owner = win();
    if (!demo) {
      session.current = restoreGoogle(owner);
      setAccount(session.current?.account || "");
    }
    setHasContent(!!api.getSceneElements().length);
    const restored = session.current;
    if (restored) {
      restored
        .list()
        .then((list) => {
          if (session.current === restored) {
            setItems(list);
            void resume(restored, list);
          }
        })
        .catch((e) => {
          if (session.current === restored) fail(e);
        });
    }
    // Only start a new Drive file from an empty canvas after user input.
    // Restoring a local canvas or opening a Drive file must not create a copy.
    let starting = false;
    const arm = () => {
      starting = !target.current && !api.getSceneElements().length;
    };
    const stopPointer = api.onPointerDown(arm);
    owner.addEventListener("paste", arm);
    const unsubscribe = api.onChange((elements, state) => {
      setHasContent(!!api.getSceneElements().length);
      if (!target.current) {
        const canvas = api.getSceneElements();
        if (state.isLoading || !canvas.length) {
          guestDraft.current = null;
          return;
        }
        // A new element added over a restored canvas is not a new drawing.
        const firstShape =
          state.newElement &&
          api.getSceneElements().every((el) => el.id === state.newElement?.id);
        const beganHere = starting || firstShape;
        starting = false;
        if (!session.current) {
          // Only the draft begun here follows the user through sign-in. A
          // restored, imported or logged-out canvas needs an explicit copy.
          if (
            beganHere ||
            (guestDraft.current &&
              canvas.some((el) => guestDraft.current?.has(el.id)))
          ) {
            guestDraft.current = new Set(canvas.map((el) => el.id));
          } else guestDraft.current = null;
          return;
        }
        if (!beganHere) return;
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
    const checkpoint = () => {
      const file = target.current;
      if (file?.id && dirty.current)
        remember(owner, {
          id: file.id,
          subject: file.subject,
          saved: savedVersion.current,
          pending: fingerprint(),
        });
    };
    const warn = (e: BeforeUnloadEvent) => {
      checkpoint();
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    owner.addEventListener("pagehide", checkpoint);
    owner.addEventListener("online", online);
    owner.addEventListener("beforeunload", warn);
    return () => {
      stopPointer();
      owner.removeEventListener("paste", arm);
      owner.clearTimeout(firstSave.current);
      unsubscribe();
      owner.clearInterval(timer.current);
      owner.removeEventListener("pagehide", checkpoint);
      owner.removeEventListener("online", online);
      owner.removeEventListener("beforeunload", warn);
      session.current?.close();
      session.current = null;
      active.current = false;
      setAccount("");
    };
  }, [api, active, bind, fingerprint, save, setAccount, fail, resume]);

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
    if (
      guestDraft.current &&
      api.getSceneElements().some((el) => guestDraft.current?.has(el.id))
    ) {
      await enableAutosave();
    }
    if (session.current !== storage) return;
    const list = await storage.list();
    if (session.current === storage) {
      setItems(list);
      await resume(storage, list);
    }
  }
  async function enableAutosave() {
    const storage = session.current;
    if (!storage || target.current || !api.getSceneElements().length) return;
    bind({
      name: drawingName(api.getSceneElements()),
      subject: storage.subject,
      key: win().crypto.randomUUID(),
    });
    await save();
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
    setMenu("");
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
  function beginAction(item: Drawing, kind: "Rename" | "Delete") {
    setMenu("");
    setError("");
    setAction({ item, kind });
    setName(title(item.name));
    manage.current?.showModal();
    win().requestAnimationFrame(() => {
      const dialog = manage.current;
      if (!dialog?.open) return;
      if (kind === "Rename") dialog.querySelector("input")?.select();
      else dialog.querySelector("button")?.focus();
    });
  }
  const cleanName = name
    .trim()
    .replace(/\.excalidraw$/i, "")
    .trim();
  async function applyAction() {
    const storage = session.current;
    if (!storage || !action) return;
    const { item, kind } = action;
    const current = target.current;
    if (kind === "Rename") {
      if (!cleanName) return;
      await storage.rename(item.id, cleanName);
      if (session.current !== storage) return;
      if (current?.id === item.id) current.name = cleanName;
      setItems((old) =>
        old.map((d) => (d.id === item.id ? { ...d, name: cleanName } : d)),
      );
    } else {
      if (current?.id === item.id && (dirty.current || uploading.current))
        throw new Error("Wait for the drawing to finish saving.");
      await storage.trash(item.id);
      if (session.current !== storage) return;
      if (target.current?.id === item.id) {
        bind(null);
        api.resetScene({ resetLoadingState: true });
        api.history.clear();
      }
      setItems((old) => old.filter((d) => d.id !== item.id));
    }
    manage.current?.close();
  }
  function startShare(item?: Drawing) {
    const current = target.current;
    const selected =
      item ||
      (current?.id ? { id: current.id, name: current.name } : undefined);
    setMenu("");
    setSharedItem(selected);
    setLink("");
    setVerified(false);
    setCopied(false);
    sharing.current?.showModal();
    void run(() => share(selected));
  }
  async function share(
    selected?: Pick<Drawing, "id" | "name">,
    enabled?: boolean,
  ) {
    const storage = session.current;
    if (!storage?.share || !selected)
      throw new Error("Save a drawing to Drive before sharing.");
    if (target.current?.id === selected.id) {
      if (dirty.current && !uploading.current) await save();
      if (dirty.current || uploading.current || session.current !== storage)
        throw new Error("Wait for the drawing to finish saving.");
    }
    const url = await storage.share(selected.id, enabled);
    if (session.current !== storage) return;
    setLink(url);
    setCopied(false);
    setVerified(false);
    if (url) {
      try {
        const blob = await publicDrawing(
          win(),
          new URL(url).searchParams,
          AbortSignal.timeout(15000),
        );
        await loadFromBlob(blob, null, null);
        if (session.current === storage) setVerified(true);
      } catch (e) {
        throw new Error(
          "Drive link access is on. " +
            (e instanceof Error && e.message.includes("/_drawing")
              ? e.message
              : "Couldn’t verify guest access. Retry in a moment or uncheck to revoke access."),
        );
      }
    }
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
    file && title(file.name),
    status || "Not saved",
  ]
    .filter(Boolean)
    .join(" · ");
  const fileStatus = (
    <span className="dp-file" role="status">
      <strong title={file ? title(file.name) : undefined}>
        {file ? title(file.name) : "Current drawing"}
      </strong>
      <span>
        {checking
          ? "Checking Drive…"
          : status || (hasContent ? "Local only" : "Draw to autosave")}
      </span>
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
    title(item.name).toLowerCase().includes(query.trim().toLowerCase()),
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
        ref={manage}
        className="dp-share dp-manage"
        aria-label={action?.kind + " drawing"}
        onKeyDown={(e) => e.stopPropagation()}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <b>{action?.kind} drawing</b>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void run(applyAction);
          }}
        >
          {action?.kind === "Rename" ? (
            <input
              aria-label="Drawing name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={180}
              onFocus={(e) => e.target.select()}
              disabled={busy}
            />
          ) : (
            <p>
              Move “{title(action?.item.name || "")}” to{" "}
              {demo ? "the trash" : "Google Drive Trash"}?{" "}
              {demo
                ? "This removes the local demo copy."
                : "You can restore it from Drive."}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => manage.current?.close()}
            >
              Cancel
            </button>
            <button
              className={action?.kind === "Delete" ? "dp-delete" : "primary"}
              type="submit"
              disabled={busy || (action?.kind === "Rename" && !cleanName)}
            >
              {action?.kind}
            </button>
          </div>
        </form>
      </dialog>
      <dialog
        ref={sharing}
        className="dp-share"
        aria-labelledby="dp-share-title"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <b id="dp-share-title">
            Share “{sharedItem ? title(sharedItem.name) : "New drawing"}”
          </b>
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
            disabled={busy || !sharedItem?.id || (!!error && !link)}
            onChange={(e) => {
              const enabled = e.currentTarget.checked;
              void run(() => share(sharedItem, enabled));
            }}
          />{" "}
          Anyone with the link can view
        </label>
        <div className="dp-url">
          <input
            aria-label="View-only link"
            readOnly
            value={verified ? link : ""}
            onFocus={(e) => e.target.select()}
            placeholder={
              busy
                ? "Checking Drive access…"
                : link
                ? "Guest access unverified"
                : "Enable link sharing above"
            }
          />
          <button
            className="primary"
            disabled={!verified || !link || busy}
            onClick={copyLink}
          >
            {copied ? "Copied!" : "Copy link"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {link && !verified && !busy && (
          <button onClick={() => void run(() => share(sharedItem))}>
            Retry verification
          </button>
        )}
        <small>
          Anyone with the link can view the latest save in DrawingPro without
          signing in. They can’t edit your original. Google Drive may allow
          copies. Uncheck to remove link access in Google Drive.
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
            <a
              className="dp-home"
              href="/about/"
              target="_blank"
              rel="noreferrer"
            >
              <img src="/drawingpro.svg" alt="" width="26" height="26" />{" "}
              DrawingPro
            </a>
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
                <button ref={shareRef} onClick={() => startShare()}>
                  Share
                </button>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {busy && <small role="status">Working…</small>}
            <div className="dp-save-status">
              {fileStatus}
              {hasContent && !file && !checking && (
                <button
                  onClick={enableAutosave}
                  title="Create a new Drive file and autosave edits"
                >
                  Save a copy to Drive
                </button>
              )}
              {status === "Retry" && file && (
                <button onClick={() => void save()}>Retry save</button>
              )}
            </div>
            <h3>
              Drawings <small>Newest first</small>
            </h3>
            <input
              type="search"
              placeholder="Search drawings"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <section
              aria-label="Drive drawings"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setMenu("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") setMenu("");
              }}
            >
              {visibleItems.map((item) => (
                <div key={item.id} className="dp-row">
                  <button
                    aria-current={file?.id === item.id}
                    onClick={() => {
                      setMenu("");
                      void run(() => open(item));
                    }}
                  >
                    {title(item.name)}
                    <small>
                      {new Date(
                        item.createdTime || item.modifiedTime,
                      ).toLocaleString()}
                    </small>
                  </button>
                  <button
                    className="dp-more"
                    aria-expanded={menu === item.id}
                    aria-label={"Actions for " + title(item.name)}
                    onClick={(e) => {
                      const row = e.currentTarget.parentElement;
                      setMenu(menu === item.id ? "" : item.id);
                      win().requestAnimationFrame(() =>
                        row?.scrollIntoView({ block: "nearest" }),
                      );
                    }}
                  >
                    •••
                  </button>
                  {menu === item.id && (
                    <div
                      className="dp-choices"
                      role="group"
                      aria-label="Drawing actions"
                    >
                      <button onClick={() => beginAction(item, "Rename")}>
                        Rename
                      </button>
                      {!demo && (
                        <button onClick={() => startShare(item)}>Share</button>
                      )}
                      <button onClick={() => beginAction(item, "Delete")}>
                        Delete
                      </button>
                    </div>
                  )}
                </div>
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
            <a
              className="dp-feedback"
              title="Send feedback"
              aria-label="Send feedback"
              href="mailto:hello@drawingpro.app?subject=DrawingPro%20feedback"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
                <path d="M7 9h9M7 13h6" />
              </svg>
            </a>
            <button disabled={busy || uploading.current} onClick={detach}>
              Logout
            </button>
          </footer>
        </aside>
      )}
    </div>
  );
}
