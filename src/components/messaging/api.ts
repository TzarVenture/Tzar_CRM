/** Calls the messaging API and turns a refusal into an Error whose message can be shown as it is. */
export async function api<T = unknown>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/messaging${path}`, {
      method,
      signal,
      headers: body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new Error("Could not reach the CRM. Check your internet connection and try again");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Something went wrong. Try again");
  return data as T;
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again");

export interface UploadedFile {
  id: string;
  type: "image" | "video" | "document";
  fileName: string;
  size: number;
  /** The file on this computer, so it can be shown without downloading it again */
  preview?: string;
}

/** Files sent from this tab, by message id. They show at once instead of being fetched back from WhatsApp. */
export const sentFiles = new Map<string, string>();

/** Sends a file in pieces, because the server refuses large requests. `onProgress` gets 0 to 100. */
export async function uploadFile(
  file: File,
  target: { business: string; channel: "WHATSAPP" | "EMAIL"; sample?: boolean },
  onProgress: (percent: number) => void
): Promise<UploadedFile> {
  const { id, partSize, parts } = await api<{ id: string; partSize: number; parts: number }>("POST", "/uploads", {
    business: target.business,
    channel: target.channel,
    fileName: file.name,
    mimeType: file.type,
    size: file.size,
  });
  let sent = 0;
  const sendPart = async (i: number) => {
    const piece = file.slice(i * partSize, (i + 1) * partSize);
    let done = false;
    for (let attempt = 0; attempt < 3 && !done; attempt++) {
      const res = await fetch(`/api/v1/messaging/uploads/${id}/parts/${i}`, { method: "PUT", body: piece }).catch(() => null);
      done = Boolean(res?.ok);
    }
    if (!done) throw new Error("The upload was interrupted. Attach the file again");
    onProgress(Math.round((++sent / (parts + 1)) * 100));
  };
  // Three at a time, which is quicker on a normal connection without flooding a slow one
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => { while (next < parts) await sendPart(next++); }));
  const result = await api<UploadedFile>("POST", `/uploads/${id}/complete${target.sample ? "?sample=1" : ""}`);
  onProgress(100);
  return { ...result, preview: URL.createObjectURL(file) };
}

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
