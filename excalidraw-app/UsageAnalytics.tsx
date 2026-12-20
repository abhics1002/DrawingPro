import React, { useEffect, useRef, useState } from "react";

const id = import.meta.env.VITE_GA4_MEASUREMENT_ID;
const preference = "drawingpro:analytics";
type AnalyticsWindow = Window & { dataLayer?: IArguments[] };

let recordDrawing: (() => void) | undefined;

// Record one completed drawing interaction per editor page after consent.
export function useDrawingAnalytics() {
  const pending = useRef<string | null>(null);
  return (candidate?: string, committed?: (id: string) => boolean) => {
    if (!recordDrawing) return;
    if (candidate) {
      pending.current = candidate;
    } else if (pending.current) {
      if (committed?.(pending.current)) {
        recordDrawing();
        recordDrawing = undefined;
      }
      pending.current = null;
    }
  };
}

function enable(owner: AnalyticsWindow, viewer: boolean) {
  const doc = owner.document;
  if (doc.getElementById("drawingpro-ga")) return;
  const script = doc.createElement("script");
  script.id = "drawingpro-ga";
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  const queue = (owner.dataLayer ||= []);
  function gtag(..._args: unknown[]) {
    queue.push(arguments);
  }
  gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  gtag("js", new Date());
  gtag("config", id, {
    page_location: owner.location.origin + (viewer ? "/viewer" : "/"),
    page_title: viewer ? "DrawingPro viewer" : "DrawingPro editor",
    page_referrer: "",
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  if (!viewer) recordDrawing = () => gtag("event", "drawing_started");
  doc.head.appendChild(script);
}

export function UsageAnalytics({ viewer }: { viewer: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    const owner = root.current?.ownerDocument.defaultView;
    if (
      !owner ||
      owner.self !== owner.top ||
      owner.navigator.doNotTrack === "1"
    )
      return;
    try {
      const choice = owner.localStorage.getItem(preference);
      if (choice === "yes") enable(owner, viewer);
      else if (!choice) setAsk(true);
    } catch {
      // No consent storage, no analytics.
    }
  }, [viewer]);
  if (!/^G-[A-Z0-9]+$/.test(id)) return null;
  function choose(allow: boolean) {
    const owner = root.current!.ownerDocument.defaultView!;
    setAsk(false);
    try {
      owner.localStorage.setItem(preference, allow ? "yes" : "no");
    } catch {
      return;
    }
    if (allow) enable(owner, viewer);
  }
  return (
    <div ref={root}>
      {ask && (
        <aside className="dp-consent" aria-label="Usage analytics">
          <p>
            Allow Google Analytics cookies to measure how many people use
            DrawingPro, how long they stay active and whether they draw? Clear
            site data to reset your choice.
          </p>
          <button onClick={() => choose(false)}>Decline</button>
          <button onClick={() => choose(true)}>Allow analytics</button>
        </aside>
      )}
    </div>
  );
}
