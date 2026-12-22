const EXPORT_ERROR_FALLBACK = "Gagal mengekspor data.";

const parseFilename = (disposition, fallback) => {
  if (!disposition) return fallback;

  const utf8Match = disposition.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i);
  if (utf8Match) {
    const raw = utf8Match[1].trim().replace(/^"|"$/g, "");
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  const asciiMatch = disposition.match(/filename\s*=\s*"?([^";]+)"?/i);
  return asciiMatch ? asciiMatch[1].trim() : fallback;
};

export const readExportErrorMessage = async (res, fallback = EXPORT_ERROR_FALLBACK) => {
  try {
    const text = await res.text();
    if (!text) return fallback;
    try {
      const json = JSON.parse(text);
      return json.error ?? json.message ?? fallback;
    } catch {
      const clean = text.trim();
      return clean && clean.length <= 300 && !clean.startsWith("<") ? clean : fallback;
    }
  } catch {
    return fallback;
  }
};

// Downloads the Excel response while safely handling error responses, missing
// CORS headers, and browsers that cancel downloads when the blob URL is revoked
// immediately after the click.
export const downloadExportResponse = async (res, fallbackFilename, fallbackError) => {
  if (!res.ok) {
    throw new Error(await readExportErrorMessage(res, fallbackError));
  }

  const contentType = (res.headers.get("Content-Type") ?? "").toLowerCase();
  const blob = await res.blob();

  if (!blob || blob.size === 0) {
    throw new Error(fallbackError ?? "File export kosong.");
  }

  // Guard against a JSON payload returned with a 2xx status.
  if (contentType.includes("application/json") || contentType.includes("text/plain")) {
    const text = await blob.text();
    let message = fallbackError;
    try {
      const json = JSON.parse(text);
      message = json.error ?? json.message ?? fallbackError;
    } catch {
      // Keep the fallback message when the payload is not valid JSON.
    }
    throw new Error(message);
  }

  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filename = parseFilename(disposition, fallbackFilename);

  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();

  // Delay revocation so Firefox/Safari have time to start the download.
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1500);

  return filename;
};
