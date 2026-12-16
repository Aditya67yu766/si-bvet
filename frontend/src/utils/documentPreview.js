const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i;

export function isImageUrl(url) {
  try {
    const pathname = new URL(url, window.location.origin).pathname;
    return IMAGE_EXTENSION.test(pathname);
  } catch {
    return false;
  }
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Gagal membaca berkas."));
    reader.readAsDataURL(blob);
  });
}

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));

export function writeDocumentLoading(targetWindow) {
  if (!targetWindow?.document) return;
  targetWindow.document.open();
  targetWindow.document.write(
    '<!doctype html><html lang="id"><head><meta charset="utf-8">' +
    "<title>Memuat dokumen...</title></head>" +
    '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
    'font-family:system-ui,-apple-system,\'Segoe UI\',sans-serif;color:#64748b;background:#f8fafc">' +
    "Memuat dokumen...</body></html>"
  );
  targetWindow.document.close();
}

export function writeImageViewer(targetWindow, { title, subtitle, fileName, dataUrl }) {
  if (!targetWindow?.document) return;

  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle);
  const safeFileName = escapeHtml(fileName);

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;min-height:100%}
  body{background:#0f172a;color:#e2e8f0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;min-height:100vh}
  header{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:12px 20px;background:#233B6E;color:#fff;box-shadow:0 2px 12px rgba(0,0,0,.35)}
  .meta{min-width:0}
  .meta strong{display:block;font-size:14px;line-height:1.35}
  .meta span{display:block;font-size:12px;opacity:.75;margin-top:2px}
  .download{display:inline-flex;align-items:center;gap:8px;background:#F5C400;color:#233B6E;font-size:13px;font-weight:700;padding:9px 14px;border-radius:8px;text-decoration:none;white-space:nowrap}
  .download:hover{background:#e0b300}
  .download svg{width:16px;height:16px;flex-shrink:0}
  main{flex:1;display:flex;align-items:flex-start;justify-content:center;padding:20px}
  img{max-width:100%;height:auto;border-radius:10px;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,.4)}
  .hint{margin:0;padding:0 20px 18px;text-align:center;font-size:12px;color:#94a3b8}
</style>
</head>
<body>
<header>
  <div class="meta">
    <strong>${safeTitle}</strong>
    <span>${safeSubtitle}</span>
  </div>
  <a class="download" href="${dataUrl}" download="${safeFileName}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
      <polyline points="7 10 12 15 17 10"></polyline>
      <line x1="12" y1="15" x2="12" y2="3"></line>
    </svg>
    Unduh berkas
  </a>
</header>
<main>
  <img src="${dataUrl}" alt="${safeTitle}">
</main>
<p class="hint">Klik "Unduh berkas" untuk menyimpan gambar ini ke perangkat Anda.</p>
</body>
</html>`;

  targetWindow.document.open();
  targetWindow.document.write(html);
  targetWindow.document.close();
}
