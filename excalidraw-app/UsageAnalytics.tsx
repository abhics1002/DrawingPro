import React, { useEffect, useRef, useState } from "react";

const id = import.meta.env.VITE_GA4_MEASUREMENT_ID;
const preference = "drawingpro:analytics";
type AnalyticsWindow = Window & { dataLayer?: IArguments[] };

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
            DrawingPro and how long they stay active? Clear site data to reset
            your choice.
          </p>
          <button onClick={() => choose(false)}>Decline</button>
          <button onClick={() => choose(true)}>Allow analytics</button>
        </aside>
      )}
    </div>
  );
}
