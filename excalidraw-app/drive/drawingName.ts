import type { ExcalidrawElement } from "@excalidraw/element/types";

export function drawingName(elements: readonly ExcalidrawElement[]) {
  const labels: { text: string; size: number; y: number }[] = [];
  const types = new Set<string>();
  for (const el of elements) {
    if (el.isDeleted) continue;
    types.add(el.type);
    const raw =
      el.type === "text" ? el.originalText : el.type === "frame" ? el.name : "";
    const text = raw
      ?.trim()
      .split(/\r?\n/)[0]
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text)
      labels.push({
        text,
        size: el.type === "text" ? el.fontSize : 20,
        y: el.y,
      });
  }
  labels.sort((a, b) => b.size - a.size || a.y - b.y);
  const fallback = types.has("arrow")
    ? "Flow diagram"
    : types.has("freedraw")
    ? "Freehand sketch"
    : types.has("image")
    ? "Image study"
    : types.has("frame")
    ? "Storyboard"
    : types.size > 1
    ? "Shape diagram"
    : types.has("rectangle")
    ? "Rectangle sketch"
    : types.has("ellipse")
    ? "Ellipse sketch"
    : types.has("diamond")
    ? "Diamond sketch"
    : "Line sketch";
  const title = Array.from(labels[0]?.text || fallback)
    .slice(0, 60)
    .join("")
    .trim();
  const stamp = new Date()
    .toISOString()
    .slice(0, 19)
    .replace("T", " ")
    .replace(/:/g, "-");
  return `${title} — ${stamp} UTC`;
}
