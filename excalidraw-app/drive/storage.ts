export type Drawing = { id: string; name: string; modifiedTime: string };
export interface Storage {
  account: string;
  subject: string;
  list(): Promise<Drawing[]>;
  read(id: string): Promise<Blob>;
  write(
    data: string,
    name: string,
    id: string | undefined,
    key: string,
  ): Promise<string>;
  remember?(): void;
  expiresAt?: number;
  close(): void;
}

export const demo =
  import.meta.env.DEV && !import.meta.env.VITE_GOOGLE_CLIENT_ID;

// Local-only development sandbox. Never fall back to it after a Google error.
export function localDemo(win: Window): Storage {
  const prefix = "drawingpro:demo:";
  const store = win.localStorage;
  const get = (id: string) => {
    const raw = store.getItem(prefix + id);
    if (!raw) {
      throw new Error("Drawing no longer exists.");
    }
    return JSON.parse(raw);
  };
  return {
    account: "Local demo · This browser only",
    subject: "demo",
    async list() {
      return Object.keys(store)
        .filter((k) => k.startsWith(prefix))
        .map((k) => {
          const { id, name, modifiedTime } = get(k.slice(prefix.length));
          return { id, name, modifiedTime };
        })
        .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
    },
    async read(id) {
      return new Blob([get(id).data]);
    },
    async write(data, name, id, key) {
      id = id || key;
      store.setItem(
        prefix + id,
        JSON.stringify({
          id,
          name,
          data,
          modifiedTime: new Date().toISOString(),
        }),
      );
      return id;
    },
    close() {},
  };
}
