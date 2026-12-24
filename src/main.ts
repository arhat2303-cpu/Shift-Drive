// Entry point: WebGL capability check, boot progress and error recovery.
import './style.css';
import { Game } from './core/Game';

const boot = document.getElementById('boot');
const fill = document.getElementById('boot-fill');
const text = document.getElementById('boot-text');

function setProgress(pct: number, label: string): void {
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (text) text.textContent = `${label} (${Math.round(pct)}%)`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function showBootError(title: string, detail: string): void {
  if (!boot) return;
  boot.classList.remove('done');
  boot.innerHTML = `
    <div class="boot-inner boot-error">
      <h2>${escapeHtml(title)}</h2>
      <p>SHIFT DRIVE could not finish starting. Your saved data has not been changed.</p>
      <pre>${escapeHtml(detail)}</pre>
      <p>What to try:<br>1. Reload this page.<br>2. Use a current browser with WebGL 2 enabled (Chrome, Edge, Firefox, Safari).<br>3. On Android or iPad, close other tabs and try landscape mode.<br>4. If the problem keeps happening, use “Safe reset” to clear local game data and reload.</p>
      <button class="primary" id="boot-retry">Reload</button>
      <button id="boot-reset">Safe reset local data</button>
    </div>`;
  document.getElementById('boot-retry')?.addEventListener('click', () => location.reload());
  document.getElementById('boot-reset')?.addEventListener('click', () => {
    try {
      localStorage.clear();
      indexedDB.deleteDatabase('shift-drive');
    } catch {
      /* ignore */
    }
    location.reload();
  });
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return !!gl;
  } catch {
    return false;
  }
}

async function bootGame(): Promise<void> {
  if (!hasWebGL()) {
    showBootError('WebGL is not available', 'This browser or device did not provide a WebGL context. Hardware acceleration may be turned off.');
    return;
  }
  const stage = document.getElementById('stage');
  const uiRoot = document.getElementById('ui-root');
  if (!stage || !uiRoot) {
    showBootError('Page markup is incomplete', '#stage or #ui-root is missing from index.html.');
    return;
  }
  const game = new Game(stage, uiRoot);
  // Expose for diagnostics, automated tests and community tools.
  (window as unknown as { __shiftDrive?: Game }).__shiftDrive = game;

  // Unlock Web Audio on the first user gesture (browser autoplay policy).
  const unlock = () => {
    game.audio.init();
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);

  try {
    await game.init((pct, label) => setProgress(pct, label));
  } catch (err) {
    console.error('SHIFT DRIVE init failed', err);
    showBootError('Startup failed', err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err));
    return;
  }
  setProgress(100, 'Ready');
  window.setTimeout(() => {
    boot?.classList.add('done');
    window.setTimeout(() => boot?.remove(), 700);
  }, 180);
}

void bootGame();
