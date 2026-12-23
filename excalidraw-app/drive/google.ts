import { count } from "../count";

import type { Drawing, Storage } from "./storage";

const scope = "https://www.googleapis.com/auth/drive.file";
const files = "/drive/v3/files";
const folderMime = "application/vnd.google-apps.folder";
type Token = {
  expires_in: number;
  access_token: string;
  scope: string;
  error?: string;
};
type GoogleWindow = Window & {
  google?: {
    accounts: {
      oauth2: {
        initTokenClient(config: {
          client_id: string;
          scope: string;
          callback: (response: Token) => void;
          error_callback: () => void;
        }): { requestAccessToken(options: { prompt: string }): void };
      };
    };
  };
};

export class Expired extends Error {}

export const googleReady = (win: GoogleWindow) => !!win.google;

export async function prepareGoogle(win: GoogleWindow) {
  if (!win.google) {
    await new Promise<void>((resolve, reject) => {
      const script = win.document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.onload = () => resolve();
      script.onerror = () =>
        reject(
          new Error("Could not load Google sign-in. Check your connection."),
        );
      win.document.head.appendChild(script);
    });
  }
}

export async function connect(win: GoogleWindow): Promise<Storage> {
  if (!win.google) {
    throw new Error("Reopen the Drive dialog to load Google sign-in.");
  }
  const google = win.google;
  const response = await new Promise<Token>((resolve, reject) => {
    const cancel = () =>
      reject(new Error("Google connection cancelled or permission missing."));
    google.accounts.oauth2
      .initTokenClient({
        client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID,
        scope: `openid email ${scope}`,
        callback: (r) =>
          r.access_token && r.scope?.split(" ").includes(scope)
            ? resolve(r)
            : cancel(),
        error_callback: cancel,
      })
      .requestAccessToken({ prompt: "select_account" });
  });
  const token = response.access_token;
  const expiresAt = Date.now() + Number(response.expires_in) * 1000;
  const { request, controller } = transport(win, token, expiresAt);
  try {
    const profile = await (await request("/oauth2/v3/userinfo")).json();
    if (!profile.sub || !profile.email) {
      throw new Error("Google account information unavailable.");
    }
    count(win, "login");
    return drive(win, {
      token,
      expiresAt,
      subject: profile.sub,
      account: profile.email,
    });
  } finally {
    controller.abort();
  }
}

type Session = {
  token: string;
  expiresAt: number;
  subject: string;
  account: string;
};
const sessionKey = "drawingpro:google:v1";

export function forgetGoogle(win: Window) {
  try {
    win.sessionStorage.removeItem(sessionKey);
  } catch {
    // Storage may be blocked in private browsing.
  }
}

export function restoreGoogle(win: Window) {
  try {
    const data: Session = JSON.parse(
      win.sessionStorage.getItem(sessionKey) || "null",
    );
    if (
      data &&
      data.expiresAt > Date.now() &&
      Number.isFinite(data.expiresAt) &&
      [data.token, data.account, data.subject].every(
        (value) => typeof value === "string" && value,
      )
    ) {
      return drive(win, data);
    }
  } catch {
    // Ignore an unreadable tab session.
  }
  forgetGoogle(win);
  return null;
}

function transport(win: Window, token: string, expiresAt: number) {
  const controller = new AbortController();
  const request = async (path: string, init: RequestInit = {}) => {
    if (Date.now() >= expiresAt)
      throw new Expired("Reconnect Google Drive to continue.");
    const response = await win.fetch(`https://www.googleapis.com${path}`, {
      ...init,
      signal: controller.signal,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
    if (response.status === 401) {
      throw new Expired("Reconnect Google Drive to continue.");
    }
    if (!response.ok) {
      throw new Error(
        `Google Drive request failed (${response.status}). Check access and available storage.`,
      );
    }
    return response;
  };
  return { request, controller };
}

function drive(win: Window, data: Session): Storage {
  const { request, controller } = transport(win, data.token, data.expiresAt);
  async function updateMetadata(
    id: string,
    metadata: { name: string } | { trashed: true },
  ) {
    await request(`${files}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(metadata),
    });
  }
  async function list(q: string) {
    const results: Drawing[] = [];
    const params = new URLSearchParams({
      q: `trashed = false and ${q}`,
      fields: "nextPageToken,files(id,name,modifiedTime,createdTime)",
      orderBy: "createdTime desc",
      pageSize: "100",
    });
    do {
      const page = await (await request(`${files}?${params}`)).json();
      results.push(...page.files);
      if (!page.nextPageToken) {
        break;
      }
      params.set("pageToken", page.nextPageToken);
    } while (true);
    return results;
  }
  const tag = (key: string, value: string) =>
    `appProperties has { key='${key}' and value='${value}' }`;
  async function folder() {
    const existing = await list(
      `${tag("drawingproFolder", "1")} and mimeType='${folderMime}'`,
    );
    if (existing.length) {
      return existing[0].id;
    }
    return (
      await (
        await request(files, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "DrawingPro",
            mimeType: folderMime,
            appProperties: { drawingproFolder: "1" },
          }),
        })
      ).json()
    ).id;
  }
  return {
    account: data.account,
    subject: data.subject,
    expiresAt: data.expiresAt,
    remember() {
      try {
        win.sessionStorage.setItem(sessionKey, JSON.stringify(data));
      } catch {
        // Keep the in-memory session if tab storage is disabled.
      }
    },
    close: () => controller.abort(),
    list: () => list(tag("app", "drawingpro")),
    read: async (id, resourceKey) =>
      (
        await request(`${files}/${encodeURIComponent(id)}?alt=media`, {
          headers: resourceHeaders(id, resourceKey),
        })
      ).blob(),
    rename: (id, name) => updateMetadata(id, { name: `${name}.excalidraw` }),
    trash: (id) => updateMetadata(id, { trashed: true }),
    async share(id, enabled) {
      const path = `${files}/${encodeURIComponent(id)}`;
      const info = async () =>
        (
          await request(`${path}?fields=resourceKey,permissions(id,type,role)`)
        ).json();
      let metadata = await info();
      const existing = metadata.permissions?.find(
        (p: { type: string }) => p.type === "anyone",
      );
      if (existing && existing.role !== "reader") {
        throw new Error(
          "This link already grants broader access. Change it to Viewer in Google Drive first.",
        );
      }
      if (enabled === false && existing) {
        if (!existing.id)
          throw new Error("Manage this permission in Google Drive.");
        await request(
          `${path}/permissions/${encodeURIComponent(existing.id)}`,
          { method: "DELETE" },
        );
        return "";
      }
      if (!existing && !enabled) return "";
      if (!existing) {
        await request(`${path}/permissions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "anyone",
            role: "reader",
            allowFileDiscovery: false,
          }),
        });
        metadata = await info();
      }
      const url = new URL("https://drawingpro.app/");
      url.searchParams.set("drawing", id);
      if (metadata.resourceKey)
        url.searchParams.set("resourcekey", metadata.resourceKey);
      return url.href;
    },
    async write(data, name, id, key) {
      if (!id) {
        id = (await list(tag("creation", key)))[0]?.id;
      }
      if (id) {
        await request(
          `/upload${files}/${encodeURIComponent(id)}?uploadType=media`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: data,
          },
        );
        return id;
      }
      const metadata = {
        name: `${name}.excalidraw`,
        parents: [await folder()],
        mimeType: "application/json",
        appProperties: { app: "drawingpro", creation: key },
      };
      const boundary = `drawingpro-${key}`;
      const part = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`;
      const body = `${
        part + JSON.stringify(metadata)
      }\r\n${part}${data}\r\n--${boundary}--`;
      const created = await request(
        `/upload${files}?uploadType=multipart&fields=id`,
        {
          method: "POST",
          headers: {
            "Content-Type": `multipart/related; boundary=${boundary}`,
          },
          body,
        },
      );
      const result = await created.json();
      if (result.id) count(win, "drawing");
      return result.id;
    },
  };
}

export function resourceHeaders(
  id: string,
  key?: string,
): Record<string, string> {
  return key ? { "X-Goog-Drive-Resource-Keys": `${id}/${key}` } : {};
}
