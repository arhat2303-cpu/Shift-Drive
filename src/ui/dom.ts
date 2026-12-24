// UI helper utilities: element creation, escaping, toasts and confirmation dialogs.

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

export function $(sel: string, root: ParentNode = document): HTMLElement | null {
  return root.querySelector(sel) as HTMLElement | null;
}

export function $$(sel: string, root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll(sel)) as HTMLElement[];
}

export function htmlToElement<T extends HTMLElement>(html: string): T {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild as T;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export interface ToastOptions {
  kind?: 'info' | 'good' | 'warn' | 'error';
  ms?: number;
}

let toastLayer: HTMLElement | null = null;

export function attachToastLayer(layer: HTMLElement): void {
  toastLayer = layer;
}

/** Small non-blocking notification in the top-center of the screen. */
export function toast(message: string, opts: ToastOptions = {}): void {
  if (!toastLayer) return;
  const el = document.createElement('div');
  el.className = `toast toast-${opts.kind ?? 'info'}`;
  el.textContent = message;
  toastLayer.appendChild(el);
  // Keep at most 4 toasts on screen.
  while (toastLayer.children.length > 4) toastLayer.firstElementChild?.remove();
  const ms = opts.ms ?? 2800;
  window.setTimeout(() => {
    el.classList.add('toast-out');
    window.setTimeout(() => el.remove(), 320);
  }, ms);
}

let confirmResolver: ((v: boolean) => void) | null = null;

/** Promise-based confirmation dialog rendered above every other panel. */
export function confirmDialog(title: string, text: string, confirmLabel = 'Confirm', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    if (confirmResolver) {
      confirmResolver(false);
      confirmResolver = null;
    }
    confirmResolver = resolve;
    const layer = document.getElementById('modal-layer') ?? document.body;
    const wrap = htmlToElement<HTMLDivElement>(`
      <div class="modal-backdrop confirm-backdrop" data-confirm>
        <div class="modal confirm-modal" role="alertdialog" aria-modal="true">
          <header><h2>${escapeHtml(title)}</h2></header>
          <div class="modal-body"><p class="confirm-text">${escapeHtml(text)}</p></div>
          <footer class="confirm-footer">
            <button class="btn" data-confirm-no>Cancel</button>
            <button class="btn ${danger ? 'danger' : 'primary'}" data-confirm-yes>${escapeHtml(confirmLabel)}</button>
          </footer>
        </div>
      </div>`);
    layer.appendChild(wrap);
    const done = (v: boolean) => {
      wrap.remove();
      if (confirmResolver === resolve) confirmResolver = null;
      resolve(v);
    };
    (wrap.querySelector('[data-confirm-no]') as HTMLElement).addEventListener('click', () => done(false));
    (wrap.querySelector('[data-confirm-yes]') as HTMLElement).addEventListener('click', () => done(true));
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) done(false);
    });
  });
}

/** Slider row HTML used across panels. */
export function sliderRow(id: string, label: string, value: number, min: number, max: number, step: number, unit = ''): string {
  return `
    <label class="ctrl-row" for="${id}">
      <span class="ctrl-label">${escapeHtml(label)}</span>
      <input type="range" id="${id}" data-slider min="${min}" max="${max}" step="${step}" value="${value}">
      <output class="ctrl-value" data-output="${id}">${value}${unit}</output>
    </label>`;
}

export function loadImageFromCanvas(canvas: HTMLCanvasElement, filename: string, mime = 'image/png'): void {
  try {
    const url = canvas.toDataURL(mime, 0.95);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    /* ignore */
  }
}
