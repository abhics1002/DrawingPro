// No payload, credentials, referring URL, or persistent visitor identifier.
export function count(owner: Window, event: "pageview" | "login" | "drawing") {
  if (
    owner.location.origin !== "https://drawingpro.app" ||
    owner.self !== owner.top ||
    owner.navigator.doNotTrack === "1" ||
    ("globalPrivacyControl" in owner.navigator &&
      owner.navigator.globalPrivacyControl === true)
  ) {
    return;
  }
  // A missing Worker or network failure must never block drawing or sign-in.
  void owner
    .fetch("/_counts/event", {
      method: "POST",
      headers: { "X-DrawingPro-Count": event },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      mode: "same-origin",
      redirect: "error",
      keepalive: true,
    })
    .catch(() => {});
}
