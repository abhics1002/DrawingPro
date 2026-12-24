import type { ExcalidrawElement } from "@excalidraw/element/types";

const storageKey = "drawingpro:active-file:v1";

export function sceneVersion(
  elements: readonly ExcalidrawElement[],
  background: string,
) {
  return JSON.stringify([
    background,
    ...elements.map((e) => [e.id, e.versionNonce]),
  ]);
}

type Bookmark = {
  id: string;
  subject: string;
  saved: string;
  pending?: string;
};

// Per-tab only. Never guess the destination from a drawing title.
export function remember(owner: Window, bookmark: Bookmark | null) {
  try {
    owner.sessionStorage.removeItem(storageKey);
    if (bookmark)
      owner.sessionStorage.setItem(storageKey, JSON.stringify(bookmark));
  } catch {
    // Storage may be disabled or full. Keep saving in the active tab.
  }
}

export function recalled(owner: Window, subject: string): Bookmark | null {
  try {
    const value = JSON.parse(
      owner.sessionStorage.getItem(storageKey) || "null",
    );
    if (
      value?.subject === subject &&
      typeof value.id === "string" &&
      typeof value.saved === "string"
    )
      return value;
  } catch {
    // An unreadable bookmark must never authorize an overwrite.
  }
  return null;
}
