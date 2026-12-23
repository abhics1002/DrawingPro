import { resourceHeaders } from "./google";

// The owner and guests use the same credential-free path, including resource keys.
export async function publicDrawing(
  owner: Window,
  params: URLSearchParams,
  signal?: AbortSignal,
) {
  const id = params.get("drawing") || "";
  const key = params.get("resourcekey") || "";
  if (!/^[\w-]{1,256}$/.test(id) || !/^[\w-]{0,256}$/.test(key))
    throw new Error("Invalid drawing link.");
  const apiKey = import.meta.env.VITE_GOOGLE_DRIVE_API_KEY;
  const response = await owner.fetch(
    apiKey
      ? `https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(
          apiKey,
        )}`
      : "/_drawing",
    {
      signal,
      headers: apiKey
        ? resourceHeaders(id, key)
        : { "X-Drawing-Id": id, "X-Drawing-Key": key },
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: apiKey ? "origin" : "no-referrer",
    },
  );
  if (response.headers.get("content-type")?.includes("text/html"))
    throw new Error(
      "DrawingPro’s public viewer is unavailable. The site owner needs to check the /_drawing Worker route.",
    );
  if (!response.ok)
    throw new Error(
      "Google Drive couldn’t provide a public copy. Check link access and try again.",
    );
  return response.blob();
}
