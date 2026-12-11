// Renders an uploaded PDF with PDF.js (works on phones, where <iframe> PDFs often download instead).
import { html, setHTML, $ } from './util.js';

const PDFJS_VERSION = '3.11.174';
const PDFJS_URL = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`;
const WORKER_URL = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;

let loading = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDFJS_URL;
    s.crossOrigin = 'anonymous';
    s.onload = () => {
      if (!window.pdfjsLib) { reject(new Error('PDF viewer failed to start.')); return; }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_URL;
      resolve(window.pdfjsLib);
    };
    s.onerror = () => { loading = null; reject(new Error('Could not load the PDF viewer. Check your internet connection.')); };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Mounts a viewer into `pane` (an element with .paper-tools and .paper-scroll children).
 * Returns { destroy }.
 */
export async function mountPdfViewer(pane, bytes) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: bytes.slice() }).promise;
  const scroller = $('.paper-scroll', pane);
  const tools = $('.paper-tools', pane);
  let zoom = 1; // relative to fit-width
  let destroyed = false;
  const rendered = new Map(); // pageNo → scale rendered at
  const pages = [];

  setHTML(tools, html`
    <button class="icon-btn" data-z="-" title="Zoom out" aria-label="Zoom out">−</button>
    <span class="mono" data-zl style="min-width:48px;text-align:center">100%</span>
    <button class="icon-btn" data-z="+" title="Zoom in" aria-label="Zoom in">+</button>
    <button class="icon-btn" data-z="fit" title="Fit width" aria-label="Fit width">⤢</button>
    <span class="grow"></span>
    <span>${doc.numPages} page${doc.numPages === 1 ? '' : 's'}</span>`);

  setHTML(scroller, '');
  for (let n = 1; n <= doc.numPages; n++) {
    const holder = document.createElement('div');
    holder.className = 'paper-page';
    holder.dataset.page = String(n);
    scroller.appendChild(holder);
    pages.push(holder);
  }

  const first = await doc.getPage(1);
  const baseVp = first.getViewport({ scale: 1 });

  function fitScale() {
    const w = Math.max(240, scroller.clientWidth - 32);
    return (w / baseVp.width) * zoom;
  }

  function sizeHolders() {
    const s = fitScale();
    pages.forEach((h) => {
      h.style.width = `${Math.floor(baseVp.width * s)}px`;
      h.style.height = `${Math.floor(baseVp.height * s)}px`;
    });
    $('[data-zl]', tools).textContent = `${Math.round(zoom * 100)}%`;
  }

  async function renderPage(n) {
    const s = fitScale();
    if (rendered.get(n) === s || destroyed) return;
    rendered.set(n, s);
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: s });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width * dpr);
    canvas.height = Math.floor(vp.height * dpr);
    canvas.style.width = `${Math.floor(vp.width)}px`;
    canvas.style.height = `${Math.floor(vp.height)}px`;
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
    if (destroyed || rendered.get(n) !== s) return;
    const holder = pages[n - 1];
    holder.replaceChildren(canvas);
    holder.style.height = 'auto';
  }

  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) renderPage(Number(en.target.dataset.page)).catch(() => {}); });
  }, { root: scroller, rootMargin: '600px 0px' });

  function relayout() {
    rendered.clear();
    sizeHolders();
    pages.forEach((p) => { io.unobserve(p); io.observe(p); });
  }

  tools.addEventListener('click', (e) => {
    const b = e.target.closest('[data-z]');
    if (!b) return;
    const v = b.dataset.z;
    if (v === '+') zoom = Math.min(3, +(zoom + 0.2).toFixed(2));
    else if (v === '-') zoom = Math.max(0.4, +(zoom - 0.2).toFixed(2));
    else zoom = 1;
    relayout();
  });

  let rt;
  const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(relayout, 200); });
  ro.observe(scroller);
  relayout();

  return {
    destroy() {
      destroyed = true;
      io.disconnect();
      ro.disconnect();
      doc.destroy();
    },
  };
}
