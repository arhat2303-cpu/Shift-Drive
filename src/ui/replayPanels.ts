// Ghost Traffic manager, Replay Theatre list + playback bar, and Photo Mode panel.
import type { UI } from './ui';
import { escapeHtml, formatDuration } from './dom';
import { downloadJson, pickJsonFile } from '../utilities/storage';
import { validateImportedRecordings, wrapExport } from '../storage/save';
import { GHOST_REC_HZ, MAX_GHOSTS, MAX_GHOST_DURATION, type TheatreCamera } from '../replay/recorder';
import { PHOTO_PRESETS } from '../core/Game';
import { confirmDialog } from './dom';
import { getSpec } from '../vehicles/vehicleData';

const GHOST_COLORS = ['#00e5ff', '#8b5cf6', '#ff4fd8', '#9cff2e', '#ffd166', '#f5f7fa'];

// ---------------------------------------------------------------------------
// Ghost Traffic
// ---------------------------------------------------------------------------

export function renderGhostPanel(ui: UI): string {
  const g = ui.game;
  const s = g.settings.ghosts;
  const rec = g.ghosts.ghosts;
  return `
    <div class="modal-backdrop">
      <div class="modal list-modal">
        <header><div><h2>GHOST TRAFFIC</h2><p class="sub">Record your journeys and replay them as translucent ghost vehicles</p></div><button class="icon-btn" data-close-panel>✕</button></header>
        <div class="modal-body">
          <p class="hint-line">Ghosts are non-collidable and replay your saved journeys through the city. Each recording is limited to ${MAX_GHOST_DURATION}s at ${GHOST_REC_HZ} samples per second. Only ${g.quality.ghostMax} ghosts show at your current graphics preset.</p>
          <div class="btn-row">
            <button class="btn ${g.recorder.recording && g.recordingIsGhost ? 'danger' : 'primary'} small" data-ghost-act="record">${g.recorder.recording && g.recordingIsGhost ? '■ Stop ghost recording' : '● Record ghost journey'}</button>
            <button class="btn small" data-ghost-act="export">Export all</button>
            <button class="btn small" data-ghost-act="import">Import</button>
            <button class="btn small danger" data-ghost-act="clear">Clear all</button>
          </div>
          <div class="ghost-settings">
            <label class="toggle-row"><input type="checkbox" id="ghost-show" ${s.show ? 'checked' : ''}><span>Show ghosts</span></label>
            <label class="ctrl-row"><span class="ctrl-label">Ghost opacity</span><input type="range" id="ghost-opacity" min="0.1" max="0.9" step="0.05" value="${s.opacity}"><output id="ghost-opacity-out">${Math.round(s.opacity * 100)}%</output></label>
            <label class="ctrl-row"><span class="ctrl-label">Ghost density</span><input type="range" id="ghost-density" min="0" max="1" step="0.05" value="${s.density}"><output id="ghost-density-out">${Math.round(s.density * 100)}%</output></label>
            <div class="ctrl-row"><span class="ctrl-label">Ghost colour</span><div class="swatch-row small">${GHOST_COLORS.map((c) => `<button class="swatch ${s.color.toLowerCase() === c.toLowerCase() ? 'sel' : ''}" style="--c:${c}" data-gcolor="${c}" title="${c}"></button>`).join('')}</div></div>
          </div>
          <div class="btn-row">
            <label class="ctrl-label" for="ghost-add-replay">Add a replay as a ghost:</label>
            <select class="select-input" id="ghost-add-replay">
              ${g.replays.length === 0 ? '<option value="">No replays saved yet</option>' : g.replays.map((r) => `<option value="${r.id}">${escapeHtml(r.name)} · ${formatDuration(r.duration)}</option>`).join('')}
            </select>
            <button class="btn small" data-ghost-act="add-replay">Add</button>
          </div>
          <h3 class="list-title">Saved ghosts <span class="muted">${rec.length} / ${MAX_GHOSTS}</span></h3>
          <div class="list">
            ${rec.length === 0 ? '<p class="empty">No ghost recordings yet. Record a journey, then drive and watch your past self pass by.</p>' : rec.slice().reverse().map((r) => `
              <div class="list-item" data-ghost="${r.id}">
                <div class="li-main"><b>${escapeHtml(r.name)}</b><small>${formatDuration(r.duration)} · ${escapeHtml(getSpec(r.vehicleId).name)} · ${new Date(r.createdAt).toLocaleString()}</small></div>
                <div class="li-actions">
                  <button class="btn tiny primary" data-gact="drive">Drive with it</button>
                  <button class="btn tiny" data-gact="rename">Rename</button>
                  <button class="btn tiny danger" data-gact="delete">Delete</button>
                </div>
              </div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;
}

export function bindGhostPanel(ui: UI, layer: HTMLElement): void {
  const g = ui.game;
  const el = layer.querySelector('.list-modal') as HTMLElement | null;
  if (!el) return;
  (el.querySelector('#ghost-show') as HTMLInputElement | null)?.addEventListener('change', (e) => {
    g.updateGhostSettings({ show: (e.target as HTMLInputElement).checked });
  });
  (el.querySelector('#ghost-opacity') as HTMLInputElement | null)?.addEventListener('input', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    g.updateGhostSettings({ opacity: v });
    const out = el.querySelector('#ghost-opacity-out');
    if (out) out.textContent = `${Math.round(v * 100)}%`;
  });
  (el.querySelector('#ghost-density') as HTMLInputElement | null)?.addEventListener('input', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    g.updateGhostSettings({ density: v });
    const out = el.querySelector('#ghost-density-out');
    if (out) out.textContent = `${Math.round(v * 100)}%`;
  });
  el.querySelectorAll('[data-gcolor]').forEach((b) => b.addEventListener('click', () => {
    g.updateGhostSettings({ color: b.getAttribute('data-gcolor')! });
    el.querySelectorAll('[data-gcolor]').forEach((x) => x.classList.toggle('sel', x === b));
  }));
  el.querySelector('[data-ghost-act="record"]')?.addEventListener('click', () => {
    if (g.recorder.recording) g.stopRecording();
    else {
      g.closePanel();
      g.startRecording('ghost');
    }
  });
  el.querySelector('[data-ghost-act="export"]')?.addEventListener('click', () => {
    downloadJson(`shift-drive-ghosts-${Date.now()}.json`, wrapExport('recordings', { recordings: g.ghosts.ghosts }));
    ui.toast('Ghost recordings exported.', 'good');
  });
  el.querySelector('[data-ghost-act="import"]')?.addEventListener('click', async () => {
    const raw = await pickJsonFile();
    if (raw === null) { ui.toast('Import cancelled or invalid JSON.', 'warn'); return; }
    const recs = validateImportedRecordings(raw).filter((r) => r.frames.length > 0);
    if (recs.length === 0) { ui.toast('No valid recordings found in that file.', 'error'); return; }
    const n = await g.addGhostsFromImport(recs);
    ui.toast(`Imported ${n} ghost recording(s).`, 'good');
  });
  el.querySelector('[data-ghost-act="clear"]')?.addEventListener('click', async () => {
    const ok = await confirmDialog('Clear all ghosts?', 'Every saved ghost recording will be deleted from this device.', 'Clear all', true);
    if (ok) await g.clearGhosts();
  });
  el.querySelector('[data-ghost-act="add-replay"]')?.addEventListener('click', async () => {
    const sel = el.querySelector('#ghost-add-replay') as HTMLSelectElement | null;
    if (sel && sel.value) {
      await g.saveReplayAsGhost(sel.value);
      ui.refresh();
    }
  });
  el.querySelectorAll('.list-item').forEach((row) => {
    const id = row.getAttribute('data-ghost')!;
    const rec = g.ghosts.ghosts.find((r) => r.id === id);
    if (!rec) return;
    row.querySelector('[data-gact="drive"]')?.addEventListener('click', () => {
      g.closePanel();
      ui.toast('Ghost is live in the world. Go and find it.', 'good');
    });
    row.querySelector('[data-gact="rename"]')?.addEventListener('click', async () => {
      const name = window.prompt('Ghost name', rec.name);
      if (name && name.trim()) await g.renameGhost(id, name.trim());
    });
    row.querySelector('[data-gact="delete"]')?.addEventListener('click', () => void g.deleteGhost(id));
  });
}

// ---------------------------------------------------------------------------
// Replay list
// ---------------------------------------------------------------------------

export function renderReplayList(ui: UI): string {
  const g = ui.game;
  const list = g.replays;
  return `
    <div class="modal-backdrop">
      <div class="modal list-modal">
        <header><div><h2>REPLAY THEATRE</h2><p class="sub">Watch, scrub and export your recorded journeys</p></div><button class="icon-btn" data-close-panel>✕</button></header>
        <div class="modal-body">
          <div class="btn-row">
            <button class="btn primary small" data-replay-list-act="import">Import replay</button>
            <button class="btn small" data-replay-list-act="export-all">Export all</button>
            <button class="btn small" data-replay-list-act="record">● Record a new journey</button>
          </div>
          <p class="hint-line">Press REC on the HUD while driving to record a journey (up to ${MAX_GHOST_DURATION}s). Replays use the same recording format as Ghost Traffic.</p>
          <div class="list">
            ${list.length === 0 ? '<p class="empty">No replays yet. Drive somewhere interesting, then press ● REC and stop to save it here.</p>' : list.slice().reverse().map((r) => `
              <div class="list-item" data-replay="${r.id}">
                <div class="li-main"><b>${escapeHtml(r.name)}</b><small>${formatDuration(r.duration)} · ${escapeHtml(getSpec(r.vehicleId).name)} · ${new Date(r.createdAt).toLocaleString()}</small></div>
                <div class="li-actions">
                  <button class="btn tiny primary" data-ract="open">Open in Theatre</button>
                  <button class="btn tiny" data-ract="ghost">Save as ghost</button>
                  <button class="btn tiny" data-ract="rename">Rename</button>
                  <button class="btn tiny" data-ract="export">Export</button>
                  <button class="btn tiny danger" data-ract="delete">Delete</button>
                </div>
              </div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;
}

export function bindReplayList(ui: UI, layer: HTMLElement): void {
  const g = ui.game;
  const el = layer.querySelector('.list-modal') as HTMLElement | null;
  if (!el) return;
  el.querySelector('[data-replay-list-act="import"]')?.addEventListener('click', async () => {
    const raw = await pickJsonFile();
    if (raw === null) { ui.toast('Import cancelled or invalid JSON.', 'warn'); return; }
    const recs = validateImportedRecordings(raw);
    if (recs.length === 0) { ui.toast('No valid replay recordings found in that file.', 'error'); return; }
    for (const r of recs) {
      g.replays.push({ ...r, id: r.id.startsWith('replay_') ? r.id : `replay_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e5)}`, kind: 'replay' });
    }
    while (g.replays.length > 12) g.replays.shift();
    const { saveRecordings } = await import('../replay/recorder');
    await saveRecordings('replay', g.replays);
    ui.toast(`Imported ${recs.length} replay(s).`, 'good');
    ui.refresh();
  });
  el.querySelector('[data-replay-list-act="export-all"]')?.addEventListener('click', () => {
    downloadJson(`shift-drive-replays-${Date.now()}.json`, wrapExport('recordings', { recordings: g.replays }));
    ui.toast('Replay files exported.', 'good');
  });
  el.querySelector('[data-replay-list-act="record"]')?.addEventListener('click', () => {
    g.closePanel();
    g.toggleRecording('replay');
  });
  el.querySelectorAll('.list-item').forEach((row) => {
    const id = row.getAttribute('data-replay')!;
    const rec = g.replays.find((r) => r.id === id);
    if (!rec) return;
    row.querySelector('[data-ract="open"]')?.addEventListener('click', () => g.openTheatre(id));
    row.querySelector('[data-ract="ghost"]')?.addEventListener('click', () => void g.saveReplayAsGhost(id));
    row.querySelector('[data-ract="rename"]')?.addEventListener('click', async () => {
      const name = window.prompt('Replay name', rec.name);
      if (name && name.trim()) await g.renameReplay(id, name.trim());
    });
    row.querySelector('[data-ract="export"]')?.addEventListener('click', () => {
      downloadJson(`shift-drive-replay-${rec.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`, wrapExport('recordings', { recordings: [rec] }));
      ui.toast('Replay exported.', 'good');
    });
    row.querySelector('[data-ract="delete"]')?.addEventListener('click', async () => {
      const ok = await confirmDialog('Delete replay?', `"${rec.name}" will be permanently deleted from this device.`, 'Delete', true);
      if (ok) await g.deleteReplay(id);
    });
  });
}

// ---------------------------------------------------------------------------
// Replay Theatre playback bar
// ---------------------------------------------------------------------------

export function renderTheatre(ui: UI): string {
  const g = ui.game;
  const rec = g.replayPlayer.recording;
  const cams: TheatreCamera[] = ['chase', 'side', 'top', 'cinematic', 'free'];
  return `
    <div class="theatre-bar" data-theatre>
      <div class="theatre-top">
        <div class="theatre-title"><span class="tag">REPLAY THEATRE</span><b id="th-name">${escapeHtml(rec?.name ?? 'Replay')}</b><span id="th-time" class="muted">0:00 / ${formatDuration(rec?.duration ?? 0)}</span></div>
        <div class="theatre-buttons">
          <button class="btn tiny" data-th="restart" title="Restart">⏮</button>
          <button class="btn tiny" data-th="prev" title="Previous frame">◀❙</button>
          <button class="btn tiny primary" data-th="play" id="th-play">▶ Play</button>
          <button class="btn tiny" data-th="next" title="Next frame">❙▶</button>
          <select class="select-input tiny" id="th-speed" title="Playback speed">
            <option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option>
          </select>
          <button class="btn tiny" data-th="loop" id="th-loop">LOOP ON</button>
          <select class="select-input tiny" id="th-cam" title="Recording camera">
            ${cams.map((c) => `<option value="${c}">CAM: ${c}</option>`).join('')}
          </select>
          <button class="btn tiny" data-th="hide">HIDE UI</button>
          <button class="btn tiny danger" data-th="exit">EXIT</button>
        </div>
      </div>
      <input type="range" id="th-timeline" class="timeline" min="0" max="${rec?.duration ?? 1}" step="0.01" value="0">
      <div class="theatre-lower">
        <div class="joy-pad small" id="th-joy"><div class="joy-knob" id="th-joy-knob"></div></div>
        <span class="hint-line">Drag to orbit the camera · pad rotates the free camera · mouse wheel or + / − buttons zoom · ◀❙ ❙▶ step frames.</span>
        <span class="li-actions"><button class="btn tiny" data-th="zoom-in">+</button><button class="btn tiny" data-th="zoom-out">−</button></span>
      </div>
    </div>`;
}

let theatreTick = 0;

export function bindTheatre(ui: UI, layer: HTMLElement): void {
  const g = ui.game;
  const el = layer.querySelector('[data-theatre]') as HTMLElement | null;
  if (!el) return;
  el.querySelectorAll('[data-th]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.preventDefault();
    const act = btn.getAttribute('data-th');
    switch (act) {
      case 'restart': g.theatreRestart(); g.replayPlayer.playing = true; break;
      case 'prev': g.theatreStep(-1); break;
      case 'next': g.theatreStep(1); break;
      case 'play': g.theatrePlayToggle(); break;
      case 'loop': g.theatreSetLoop(!g.theatreLooping); break;
      case 'camera': g.theatreCycleCamera(); break;
      case 'hide': g.theatreSetHideHud(true); break;
      case 'exit': g.exitTheatre(); return;
      case 'zoom-in': g.rig.zoomFree(-120); break;
      case 'zoom-out': g.rig.zoomFree(120); break;
      default: break;
    }
    updateTheatrePanel(ui);
  }));
  const tl = el.querySelector('#th-timeline') as HTMLInputElement | null;
  tl?.addEventListener('input', () => {
    g.replayPlayer.playing = false;
    g.theatreSeek(Number(tl.value));
    updateTheatrePanel(ui);
  });
  const speed = el.querySelector('#th-speed') as HTMLSelectElement | null;
  speed?.addEventListener('change', () => g.theatreSetSpeed(Number(speed.value)));
  const cam = el.querySelector('#th-cam') as HTMLSelectElement | null;
  cam?.addEventListener('change', () => g.theatreSetCamera(cam.value as TheatreCamera));

  // Joystick rotates the free camera.
  const joy = el.querySelector('#th-joy') as HTMLElement | null;
  const knob = el.querySelector('#th-joy-knob') as HTMLElement | null;
  if (joy) {
    const setJoy = (e: PointerEvent) => {
      const rect = joy.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const r = rect.width * 0.36;
      let dx = (e.clientX - cx) / r;
      let dy = (e.clientY - cy) / r;
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      ui.joy.active = true;
      ui.joy.x = dx;
      ui.joy.y = dy;
      if (knob) knob.style.transform = `translate(${dx * r}px, ${dy * r}px)`;
      if (g.replayPlayer.cameraPreset !== 'free') g.theatreSetCamera('free');
    };
    const endJoy = () => {
      ui.joy.active = false;
      ui.joy.x = 0;
      ui.joy.y = 0;
      if (knob) knob.style.transform = 'translate(0px, 0px)';
    };
    joy.addEventListener('pointerdown', (e) => { e.preventDefault(); joy.setPointerCapture?.(e.pointerId); setJoy(e); });
    joy.addEventListener('pointermove', (e) => { if (ui.joy.active) setJoy(e); });
    joy.addEventListener('pointerup', endJoy);
    joy.addEventListener('pointercancel', endJoy);
    joy.addEventListener('lostpointercapture', endJoy);
  }
  updateTheatrePanel(ui);
}

export function updateTheatrePanel(ui: UI): void {
  const g = ui.game;
  const el = document.querySelector('[data-theatre]') as HTMLElement | null;
  if (!el) return;
  const p = g.replayPlayer;
  // Joystick orbit (every frame).
  if (ui.joy.active && (Math.abs(ui.joy.x) > 0.02 || Math.abs(ui.joy.y) > 0.02)) {
    const dt = ui.currentDt;
    g.rig.orbitFree(ui.joy.x * 420 * dt, ui.joy.y * 260 * dt);
  }
  theatreTick++;
  if (theatreTick % 3 !== 0) return;
  const rec = p.recording;
  const tl = el.querySelector('#th-timeline') as HTMLInputElement | null;
  const time = el.querySelector('#th-time');
  const play = el.querySelector('#th-play') as HTMLElement | null;
  const loop = el.querySelector('#th-loop') as HTMLElement | null;
  const cam = el.querySelector('#th-cam') as HTMLSelectElement | null;
  if (tl && rec) {
    tl.max = String(rec.duration);
  }
  if (tl && document.activeElement !== tl) tl.value = String(p.time);
  if (time && rec) time.textContent = `${formatDuration(p.time)} / ${formatDuration(rec.duration)}`;
  if (play) play.textContent = p.playing ? '❚❚ Pause' : '▶ Play';
  if (loop) {
    loop.textContent = g.theatreLooping ? 'LOOP ON' : 'LOOP OFF';
    loop.classList.toggle('primary', g.theatreLooping);
  }
  if (cam && document.activeElement !== cam) cam.value = p.cameraPreset;
}

// ---------------------------------------------------------------------------
// Photo Mode
// ---------------------------------------------------------------------------

export function renderPhotoPanel(ui: UI): string {
  const p = ui.game.photoState;
  const presets = Object.entries(PHOTO_PRESETS);
  return `
    <div class="drawer left photo-panel" data-photo-panel>
      <header><div><h2>PHOTO MODE</h2><p class="sub">Simulation paused · frame the shot</p></div><button class="icon-btn" data-photo="exit" aria-label="Exit Photo Mode">✕</button></header>
      <div class="forge-scroll">
        <label class="field-label">Film presets</label>
        <div class="chip-row">${presets.map(([id, pr]) => `<button class="chip-btn ${p.preset === id ? 'active' : ''}" data-photo-preset="${id}">${escapeHtml(pr.name)}</button>`).join('')}</div>
        <div class="ctrl-row"><span class="ctrl-label">Camera field of view</span><input type="range" data-photo-slider="fov" min="25" max="100" step="1" value="${p.fov}"><output data-photo-out="fov">${Math.round(p.fov)}°</output></div>
        <div class="ctrl-row"><span class="ctrl-label">Camera roll</span><input type="range" data-photo-slider="roll" min="-45" max="45" step="1" value="${Math.round((p.roll * 180) / Math.PI)}"><output data-photo-out="roll">${Math.round((p.roll * 180) / Math.PI)}°</output></div>
        <div class="ctrl-row"><span class="ctrl-label">Exposure</span><input type="range" data-photo-slider="exposure" min="0.5" max="1.6" step="0.02" value="${p.exposure}"><output data-photo-out="exposure">${p.exposure.toFixed(2)}</output></div>
        <div class="ctrl-row"><span class="ctrl-label">Contrast</span><input type="range" data-photo-slider="contrast" min="0.6" max="1.6" step="0.02" value="${p.contrast}"><output data-photo-out="contrast">${p.contrast.toFixed(2)}</output></div>
        <div class="ctrl-row"><span class="ctrl-label">Saturation</span><input type="range" data-photo-slider="saturation" min="0" max="1.8" step="0.02" value="${p.saturation}"><output data-photo-out="saturation">${p.saturation.toFixed(2)}</output></div>
        <div class="ctrl-row"><span class="ctrl-label">Colour temperature</span><input type="range" data-photo-slider="temperature" min="-1" max="1" step="0.02" value="${p.temperature}"><output data-photo-out="temperature">${p.temperature.toFixed(2)}</output></div>
        <label class="toggle-row"><input type="checkbox" id="photo-dof" ${p.dof ? 'checked' : ''}><span>Depth-of-field look (soft edges + vignette)</span></label>
        <label class="toggle-row"><input type="checkbox" id="photo-hide-ghosts" ${p.hideGhosts ? 'checked' : ''}><span>Hide ghost vehicles</span></label>
        <p class="hint-line">The in-game HUD never appears in screenshots. Drag the scene to orbit; use the buttons below or mouse wheel to zoom.</p>
        <div class="btn-row">
          <button class="btn small" data-photo="zoom-in">Zoom +</button>
          <button class="btn small" data-photo="zoom-out">Zoom −</button>
          <button class="btn small" data-photo="orbit-left">Orbit ⟲</button>
          <button class="btn small" data-photo="orbit-right">Orbit ⟳</button>
          <button class="btn small" data-photo="car">Focus car</button>
          <button class="btn small" data-photo="reset">Reset shot</button>
        </div>
        <div class="btn-row">
          <button class="btn primary" data-photo="shot">TAKE SCREENSHOT</button>
          <button class="btn" data-photo="exit">Exit Photo Mode</button>
        </div>
      </div>
    </div>`;
}

export function bindPhotoPanel(ui: UI, layer: HTMLElement): void {
  const g = ui.game;
  const el = layer.querySelector('[data-photo-panel]') as HTMLElement | null;
  if (!el) return;
  el.querySelectorAll('[data-photo-preset]').forEach((b) => b.addEventListener('click', () => {
    g.applyPhotoPreset(b.getAttribute('data-photo-preset')!);
  }));
  el.querySelectorAll('[data-photo-slider]').forEach((inp) => {
    const input = inp as HTMLInputElement;
    input.addEventListener('input', () => {
      const key = input.dataset.photoSlider!;
      const v = Number(input.value);
      const out = el.querySelector(`[data-photo-out="${key}"]`) as HTMLElement | null;
      if (key === 'fov') { g.setPhoto({ fov: v, preset: 'custom' }); if (out) out.textContent = `${Math.round(v)}°`; }
      else if (key === 'roll') { g.setPhoto({ roll: (v * Math.PI) / 180, preset: 'custom' }); if (out) out.textContent = `${Math.round(v)}°`; }
      else if (key === 'exposure') { g.setPhoto({ exposure: v, preset: 'custom' }); if (out) out.textContent = v.toFixed(2); }
      else if (key === 'contrast') { g.setPhoto({ contrast: v, preset: 'custom' }); if (out) out.textContent = v.toFixed(2); }
      else if (key === 'saturation') { g.setPhoto({ saturation: v, preset: 'custom' }); if (out) out.textContent = v.toFixed(2); }
      else if (key === 'temperature') { g.setPhoto({ temperature: v, preset: 'custom' }); if (out) out.textContent = v.toFixed(2); }
      el.querySelectorAll('[data-photo-preset]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-photo-preset') === g.photoState.preset));
    });
  });
  (el.querySelector('#photo-dof') as HTMLInputElement | null)?.addEventListener('change', (e) => g.setPhoto({ dof: (e.target as HTMLInputElement).checked }));
  (el.querySelector('#photo-hide-ghosts') as HTMLInputElement | null)?.addEventListener('change', (e) => g.setPhoto({ hideGhosts: (e.target as HTMLInputElement).checked }));
  el.querySelectorAll('[data-photo]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.preventDefault();
    const act = btn.getAttribute('data-photo');
    if (act === 'exit') g.exitPhoto();
    else if (act === 'shot') g.takePhotoScreenshot();
    else if (act === 'zoom-in') g.rig.zoomFree(-140);
    else if (act === 'zoom-out') g.rig.zoomFree(140);
    else if (act === 'orbit-left') g.rig.freeYaw += 0.25;
    else if (act === 'orbit-right') g.rig.freeYaw -= 0.25;
    else if (act === 'car') {
      const p = g.playerCar.groundPosition;
      g.rig.freeTarget.set(p.x, p.y + 1, p.z);
      g.rig.freeDist = 9.5;
    } else if (act === 'reset') {
      g.applyPhotoPreset('natural');
      g.setPhoto({ roll: 0 });
      const p = g.playerCar.groundPosition;
      g.rig.freeTarget.set(p.x, p.y + 1, p.z);
      g.rig.freeYaw = g.playerCar.yaw + Math.PI + 0.5;
      g.rig.freePitch = 0.2;
      g.rig.freeDist = 9.5;
      ui.refresh();
    }
  }));
}
