import { authFetch } from "@/lib/api";

// Thermal label tags (2026-10-28): fetches the 40x30 mm PNG from the API (needs the staff login, so a
// plain link won't do) and saves it; drag the file into Labelnize > Image Printing on the PC.
// Returns "" on success, otherwise an error message to show.
export async function downloadLabelPng(path: string, filename: string): Promise<string> {
  try {
    const res = await authFetch(path);
    if (!res.ok) return "Could not create the label.";
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return "";
  } catch {
    return "Could not create the label — check your connection.";
  }
}

// Phone printing (2026-12-28, Michael: Labelnize doesn't work well on PC, "phone button would work best"):
// fetches the sticker PNG and opens Android's share sheet with the image attached, so Labelnize is one tap away.
// Falls back to a normal download where sharing files isn't supported (e.g. desktop browsers).
// Returns "" on success (or if the share sheet was cancelled), otherwise an error message.
export async function shareLabelPng(path: string, filename: string): Promise<string> {
  try {
    const res = await authFetch(path);
    if (!res.ok) return "Could not create the label.";
    const blob = await res.blob();
    const file = new File([blob], filename, { type: blob.type || "image/png" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare && nav.canShare({ files: [file] })) {
      try { await nav.share({ files: [file], title: filename }); return ""; }
      catch (e) { if ((e as Error)?.name === "AbortError") return ""; /* else fall back to download */ }
    }
    return await downloadLabelPng(path, filename);
  } catch {
    return "Could not create the label — check your connection.";
  }
}

// Several stickers in ONE Android share sheet (2026-12-31, Claim Sale). Falls back to separate downloads.
export async function shareLabelPngs(labels: { path: string; filename: string }[]): Promise<string> {
  if (labels.length === 1) return shareLabelPng(labels[0].path, labels[0].filename);
  try {
    const files = await Promise.all(labels.map(async (l) => {
      const res = await authFetch(l.path);
      if (!res.ok) throw new Error("label");
      return new File([await res.blob()], l.filename, { type: "image/png" });
    }));
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare && nav.canShare({ files })) {
      try { await nav.share({ files, title: "Stickers" }); return ""; }
      catch (e) { if ((e as Error)?.name === "AbortError") return ""; /* else fall back to downloads */ }
    }
    for (const l of labels) {
      const m = await downloadLabelPng(l.path, l.filename);
      if (m) return m;
      await new Promise((r) => setTimeout(r, 500));
    }
    return "";
  } catch {
    return "Could not create the stickers — check your connection.";
  }
}
