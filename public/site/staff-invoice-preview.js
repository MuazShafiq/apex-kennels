const pdfVersion = '/site/vendor/pdfjs-6.5.438/';
const pdfPaths = new Set(['/staff/draft/saved.pdf', '/staff/invoices/pdf']);
const maxPreviewBytes = 10 * 1024 * 1024;
let library;

async function loadBytes(rawUrl) {
  const url = new URL(rawUrl, location.origin);
  if (url.origin !== location.origin || !pdfPaths.has(url.pathname)) throw Error('Invalid PDF preview source');
  const response = await fetch(url, {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout?.(15000),
  });
  if (!response.ok || !/^application\/pdf\b/i.test(response.headers.get('content-type') ?? '') || !response.body)
    throw Error('PDF preview unavailable');

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxPreviewBytes) {
      await reader.cancel();
      throw Error('PDF exceeds preview limit');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function showPreview(container) {
  const canvas = container.querySelector('canvas');
  const status = container.querySelector('[data-pdf-status]');
  status.textContent = 'Loading PDF preview…';
  let task;
  try {
    library ??= import(pdfVersion + 'pdf.min.mjs');
    const [pdfjs, data] = await Promise.all([library, loadBytes(container.dataset.invoicePdf)]);
    pdfjs.GlobalWorkerOptions.workerSrc = pdfVersion + 'pdf.worker.min.mjs';
    task = pdfjs.getDocument({
      data, disableFontFace: true, useSystemFonts: false, useWasm: false,
      isOffscreenCanvasSupported: false, isImageDecoderSupported: false,
    });
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const targetWidth = Math.min(1000, Math.max(400, container.clientWidth * devicePixelRatio));
    const viewport = page.getViewport({scale: targetWidth / page.getViewport({scale: 1}).width});
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({canvas, viewport, annotationMode: pdfjs.AnnotationMode.DISABLE}).promise;
    canvas.hidden = false;
    status.hidden = true;
  } catch {
    status.textContent = 'Preview unavailable. Open or download the PDF below.';
  } finally {
    if (task) await task.destroy().catch(() => {});
  }
}

const previews = document.querySelectorAll('[data-invoice-pdf]');
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      void showPreview(entry.target);
    }
  }, {rootMargin: '160px'});
  for (const preview of previews) observer.observe(preview);
} else {
  for (const preview of previews) void showPreview(preview);
}
