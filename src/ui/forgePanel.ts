// ROADFORGE + World Builder panel. Builds roads and places objects in the live world.
import type { UI } from './ui';
import { escapeHtml } from './dom';
import { FORGE_COLORS, FORGE_MATERIALS, FORGE_TOOLS, OBJECT_LIBRARY, type ForgeTool } from '../construction/roadforge';
import { decorCost, decorShopId } from '../currency/currency';
import { downloadJson, pickJsonFile } from '../utilities/storage';
import { wrapExport } from '../storage/save';
import { confirmDialog } from './dom';

export function renderForgePanel(ui: UI): string {
  const g = ui.game;
  const f = g.forge;
  const s = f.state;
  const isRoad = s.mode === 'road';
  const toolName = FORGE_TOOLS.find((t) => t.id === s.tool)?.name ?? '';
  const objName = OBJECT_LIBRARY.find((o) => o.id === s.objectType)?.name ?? '';
  return `
    <div class="drawer right forge-panel" data-forge-panel>
      <header>
        <div><h2>ROADFORGE</h2><p class="sub">Build roads &amp; structures anywhere. No GlitchCoins needed.</p></div>
        <button class="icon-btn" data-forge="exit" aria-label="Exit ROADFORGE">✕</button>
      </header>
      <div class="forge-status" id="forge-status">Ready</div>
      <div class="segmented forge-mode">
        <button class="seg ${isRoad ? 'active' : ''}" data-forge-mode="road">ROAD TOOLS</button>
        <button class="seg ${!isRoad ? 'active' : ''}" data-forge-mode="object">WORLD BUILDER</button>
      </div>
      <div class="forge-scroll">
        <div id="forge-road-tools" class="${isRoad ? '' : 'hidden'}">
          <label class="field-label">Road type <b id="forge-tool-name">${escapeHtml(toolName)}</b></label>
          <div class="tool-grid">
            ${FORGE_TOOLS.map((t) => `<button class="tool-btn ${s.tool === t.id ? 'active' : ''}" data-tool="${t.id}" title="${escapeHtml(t.desc)}">${escapeHtml(t.name)}</button>`).join('')}
          </div>
          <p class="hint-line" id="forge-tool-desc">${escapeHtml(FORGE_TOOLS.find((t) => t.id === s.tool)?.desc ?? '')}</p>
          <div class="ctrl-row"><span class="ctrl-label">Width</span><input type="range" data-fslider="width" min="4" max="36" step="1" value="${s.width}"><output data-fout="width">${s.width} m</output></div>
          <div class="ctrl-row"><span class="ctrl-label">Length</span><input type="range" data-fslider="length" min="8" max="160" step="2" value="${s.length}"><output data-fout="length">${s.length} m</output></div>
          <div class="ctrl-row"><span class="ctrl-label">Elevation</span><input type="range" data-fslider="elevation" min="0" max="90" step="1" value="${s.elevation}"><output data-fout="elevation">${s.elevation} m</output></div>
          <div class="ctrl-row"><span class="ctrl-label">Curvature</span><input type="range" data-fslider="curvature" min="0" max="1" step="0.05" value="${Math.abs(s.curvature)}"><output data-fout="curvature">${Math.abs(s.curvature).toFixed(2)}</output></div>
          <div class="btn-row">
            <button class="btn tiny ${s.curveDir === 1 ? 'primary' : ''}" data-forge="curve-left">↺ Curve left</button>
            <button class="btn tiny ${s.curveDir === -1 ? 'primary' : ''}" data-forge="curve-right">↻ Curve right</button>
            <span class="ctrl-label">Lanes</span>
            <div class="segmented tiny">
              ${[1, 2, 3, 4].map((n) => `<button class="seg ${s.lanes === n ? 'active' : ''}" data-lanes="${n}">${n}</button>`).join('')}
            </div>
          </div>
          <label class="field-label">Surface material</label>
          <select class="select-input" id="forge-material">
            ${FORGE_MATERIALS.map((m) => `<option value="${m}" ${s.material === m ? 'selected' : ''}>${m.toUpperCase()}</option>`).join('')}
          </select>
          <label class="field-label">Road colour tint</label>
          <div class="swatch-row">${FORGE_COLORS.map((c) => `<button class="swatch ${s.color.toLowerCase() === c.toLowerCase() ? 'sel' : ''}" style="--c:${c}" data-fcolor="${c}" title="${c}"></button>`).join('')}</div>
          <div class="forge-toggles">
            <label class="toggle-row"><input type="checkbox" id="forge-light" ${s.lighting ? 'checked' : ''}><span>Glowing road lighting</span></label>
            <label class="toggle-row"><input type="checkbox" id="forge-barrier" ${s.barrier ? 'checked' : ''}><span>Barriers</span></label>
            <label class="toggle-row"><input type="checkbox" id="forge-snap" ${s.snap ? 'checked' : ''}><span>Grid &amp; road connection snapping</span></label>
          </div>
        </div>
        <div id="forge-object-tools" class="${isRoad ? 'hidden' : ''}">
          <label class="field-label">Object library <b id="forge-obj-name">${escapeHtml(objName)}</b></label>
          <input class="text-input" id="forge-search" placeholder="Search objects… (building, tree, neon…)">
          <div class="tool-grid objects" id="forge-object-list">
            ${OBJECT_LIBRARY.map((o) => {
              const cost = decorCost(o.id);
              const owned = g.currency.hasAccess(decorShopId(o.id), cost);
              return `<button class="tool-btn ${s.objectType === o.id ? 'active' : ''} ${owned ? '' : 'locked'}" data-object="${o.id}" data-cat="${escapeHtml(o.category)}" data-cost="${cost}">${escapeHtml(o.name)}${owned ? '' : ` ◈${cost}`}</button>`;
            }).join('')}
          </div>
          <p class="hint-line">Objects are placed at the cursor. Use ROTATE, MOVE, SCALE and DUPLICATE to adjust them. Locked items unlock in the Garage shop.</p>
          <div class="ctrl-row"><span class="ctrl-label">Lift (floating objects)</span><input type="range" data-fslider="elevation" min="0" max="90" step="1" value="${s.elevation}"><output data-fout="elevation">${s.elevation} m</output></div>
        </div>

        <div class="forge-actions">
          <button class="btn primary big" data-forge="place">PLACE <small>(Enter)</small></button>
          <div class="btn-row">
            <button class="btn small" data-forge="undo">Undo</button>
            <button class="btn small" data-forge="redo">Redo</button>
            <button class="btn small" data-forge="select">Select</button>
            <button class="btn small" data-forge="move">Move here</button>
            <button class="btn small" data-forge="rot-left">⟲ Rotate</button>
            <button class="btn small" data-forge="rot-right">⟳ Rotate</button>
          </div>
          <div class="btn-row">
            <button class="btn small" data-forge="scale-down">Scale −</button>
            <button class="btn small" data-forge="scale-up">Scale +</button>
            <button class="btn small" data-forge="duplicate">Duplicate</button>
            <button class="btn small danger" data-forge="delete">Delete</button>
          </div>
          <div class="btn-row" id="forge-spline-row">
            <button class="btn small" data-forge="finish-spline">Finish spline</button>
            <button class="btn small" data-forge="cancel-spline">Cancel spline</button>
          </div>
        </div>

        <div class="forge-world-actions">
          <button class="btn small" data-forge="save">Save world</button>
          <button class="btn small" data-forge="export">Export</button>
          <button class="btn small" data-forge="import">Import</button>
          <button class="btn small danger" data-forge="clear">Clear all</button>
          <button class="btn small primary" data-forge="exit">EXIT TO DRIVE</button>
        </div>

        <div class="forge-help hint-line">
          Drag on the world to move the cursor. Wheel zooms. Use the pad below to move the cursor. Rotate with the buttons. Snapping aligns new pieces to nearby road ends.
        </div>
        <div class="forge-pad-wrap">
          <div class="joy-pad" id="forge-joy"><div class="joy-knob" id="forge-joy-knob"></div></div>
          <div class="forge-pad-btns">
            <button class="btn tiny" data-forge="rot-left">⟲</button>
            <button class="btn tiny primary" data-forge="place">PLACE</button>
            <button class="btn tiny" data-forge="rot-right">⟳</button>
          </div>
        </div>
      </div>
    </div>`;
}

function setActiveTool(ui: UI, el: HTMLElement, tool: ForgeTool): void {
  const f = ui.game.forge;
  f.setTool(tool);
  el.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tool') === tool));
  const info = FORGE_TOOLS.find((t) => t.id === tool);
  const name = el.querySelector('#forge-tool-name');
  if (name) name.textContent = info?.name ?? '';
  const desc = el.querySelector('#forge-tool-desc');
  if (desc) desc.textContent = info?.desc ?? '';
  // Sync the sliders with the tool defaults (elevation/barrier may have changed).
  const s = f.state;
  const sync = (key: string, value: number, unit: string) => {
    const input = el.querySelector(`[data-fslider="${key}"]`) as HTMLInputElement | null;
    const out = el.querySelector(`[data-fout="${key}"]`) as HTMLElement | null;
    if (input) input.value = String(value);
    if (out) out.textContent = `${value}${unit}`;
  };
  sync('elevation', s.elevation, ' m');
  sync('width', s.width, ' m');
  sync('length', s.length, ' m');
  const barrier = el.querySelector('#forge-barrier') as HTMLInputElement | null;
  if (barrier) barrier.checked = s.barrier;
  const mat = el.querySelector('#forge-material') as HTMLSelectElement | null;
  if (mat) mat.value = s.material;
}

function setMode(ui: UI, el: HTMLElement, mode: 'road' | 'object'): void {
  const f = ui.game.forge;
  if (mode === 'road') {
    f.setTool(f.state.tool);
  } else {
    f.setObjectType(f.state.objectType);
  }
  el.querySelectorAll('[data-forge-mode]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-forge-mode') === mode));
  el.querySelector('#forge-road-tools')?.classList.toggle('hidden', mode !== 'road');
  el.querySelector('#forge-object-tools')?.classList.toggle('hidden', mode !== 'object');
}

export function bindForgePanel(ui: UI, layer: HTMLElement): void {
  const g = ui.game;
  const f = g.forge;
  const el = layer.querySelector('[data-forge-panel]') as HTMLElement | null;
  if (!el) return;

  el.querySelectorAll('[data-forge-mode]').forEach((b) => b.addEventListener('click', () => setMode(ui, el, b.getAttribute('data-forge-mode') as 'road' | 'object')));
  el.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setActiveTool(ui, el, b.getAttribute('data-tool') as ForgeTool)));
  el.querySelectorAll('[data-object]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-object')!;
    const cost = Number(b.getAttribute('data-cost') || 0);
    if (cost > 0 && !g.currency.owned(decorShopId(id))) {
      ui.toast(`Unlock "${OBJECT_LIBRARY.find((o) => o.id === id)?.name}" in the Garage shop for ◈ ${cost}.`, 'warn');
      return;
    }
    f.setObjectType(id);
    el.querySelectorAll('[data-object]').forEach((x) => x.classList.toggle('active', x === b));
    const name = el.querySelector('#forge-obj-name');
    if (name) name.textContent = OBJECT_LIBRARY.find((o) => o.id === id)?.name ?? id;
  }));
  // Object search.
  const search = el.querySelector('#forge-search') as HTMLInputElement | null;
  search?.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    el.querySelectorAll('[data-object]').forEach((b) => {
      const text = `${b.textContent} ${b.getAttribute('data-cat')}`.toLowerCase();
      b.classList.toggle('hidden', q.length > 0 && !text.includes(q));
    });
  });
  // Sliders.
  el.querySelectorAll('[data-fslider]').forEach((inp) => {
    const input = inp as HTMLInputElement;
    input.addEventListener('input', () => {
      const key = input.dataset.fslider as 'width' | 'length' | 'elevation' | 'curvature';
      const v = Number(input.value);
      if (key === 'curvature') f.setState({ curvature: v * f.state.curveDir });
      else f.setState({ [key]: v } as never);
      el.querySelectorAll(`[data-fout="${key}"]`).forEach((out) => {
        out.textContent = key === 'curvature' ? v.toFixed(2) : key === 'width' || key === 'length' || key === 'elevation' ? `${v} m` : String(v);
      });
    });
  });
  el.querySelectorAll('[data-lanes]').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.getAttribute('data-lanes'));
    f.setState({ lanes: n });
    el.querySelectorAll('[data-lanes]').forEach((x) => x.classList.toggle('active', x === b));
  }));
  const mat = el.querySelector('#forge-material') as HTMLSelectElement | null;
  mat?.addEventListener('change', () => f.setState({ material: mat.value as never }));
  el.querySelectorAll('[data-fcolor]').forEach((b) => b.addEventListener('click', () => {
    const c = b.getAttribute('data-fcolor')!;
    f.setState({ color: c });
    el.querySelectorAll('[data-fcolor]').forEach((x) => x.classList.toggle('sel', x === b));
  }));
  const light = el.querySelector('#forge-light') as HTMLInputElement | null;
  light?.addEventListener('change', () => f.setState({ lighting: light.checked }));
  const barrier = el.querySelector('#forge-barrier') as HTMLInputElement | null;
  barrier?.addEventListener('change', () => f.setState({ barrier: barrier.checked }));
  const snap = el.querySelector('#forge-snap') as HTMLInputElement | null;
  snap?.addEventListener('change', () => f.setState({ snap: snap.checked }));

  // Actions.
  el.querySelectorAll('[data-forge]').forEach((btn) => btn.addEventListener('click', async (e) => {
    e.preventDefault();
    const act = btn.getAttribute('data-forge');
    g.audio.playUi('click');
    switch (act) {
      case 'place': f.place(); break;
      case 'undo': f.undo(); break;
      case 'redo': f.redo(); break;
      case 'select': f.selectNearCursor(); updateForgePanel(ui, true); break;
      case 'move': f.moveSelectedToCursor(); break;
      case 'rot-left': if (f.selectedId) f.rotateSelected(1); else f.rotateCursor(Math.PI / 12); break;
      case 'rot-right': if (f.selectedId) f.rotateSelected(-1); else f.rotateCursor(-Math.PI / 12); break;
      case 'duplicate': f.duplicateSelected(); break;
      case 'delete': f.deleteSelected(); break;
      case 'scale-up': f.scaleSelected(1.15); break;
      case 'scale-down': f.scaleSelected(1 / 1.15); break;
      case 'finish-spline': f.finishSpline(); break;
      case 'cancel-spline': f.cancelSpline(); break;
      case 'curve-left': f.setState({ curveDir: 1, curvature: Math.abs(f.state.curvature) }); el.querySelectorAll('[data-forge="curve-left"]').forEach((x) => x.classList.add('primary')); el.querySelectorAll('[data-forge="curve-right"]').forEach((x) => x.classList.remove('primary')); break;
      case 'curve-right': f.setState({ curveDir: -1, curvature: -Math.abs(f.state.curvature) }); el.querySelectorAll('[data-forge="curve-right"]').forEach((x) => x.classList.add('primary')); el.querySelectorAll('[data-forge="curve-left"]').forEach((x) => x.classList.remove('primary')); break;
      case 'save': g.saveCustomWorldNow(true); break;
      case 'export': downloadJson(`shift-drive-roadforge-${Date.now()}.json`, wrapExport('world', f.exportData())); ui.toast('Road network exported (JSON).', 'good'); break;
      case 'import': {
        const raw = await pickJsonFile();
        if (raw === null) { ui.toast('Import cancelled or invalid file.', 'warn'); break; }
        const ok = await confirmDialog('Import road network?', 'This replaces your current custom roads and placed objects.', 'Import');
        if (!ok) break;
        const data = (raw as Record<string, unknown>).data ?? raw;
        if (g.importWorld(data)) ui.toast('Road network imported.', 'good');
        else ui.toast('That file has no valid ROADFORGE data.', 'error');
        break;
      }
      case 'clear': {
        const ok = await confirmDialog('Clear custom world?', 'All player-built roads and placed objects will be removed. You can undo once.', 'Clear all', true);
        if (ok) f.clearAll();
        break;
      }
      case 'exit': g.exitRoadforge(); return;
      default: break;
    }
    f.updatePreview();
    updateForgePanel(ui, true);
  }));

  // Cursor joystick.
  const joy = el.querySelector('#forge-joy') as HTMLElement | null;
  const knob = el.querySelector('#forge-joy-knob') as HTMLElement | null;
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
    };
    const endJoy = () => {
      ui.joy.active = false;
      ui.joy.x = 0;
      ui.joy.y = 0;
      if (knob) knob.style.transform = 'translate(0px, 0px)';
    };
    joy.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      joy.setPointerCapture?.(e.pointerId);
      setJoy(e);
    });
    joy.addEventListener('pointermove', (e) => {
      if (ui.joy.active) setJoy(e);
    });
    joy.addEventListener('pointerup', endJoy);
    joy.addEventListener('pointercancel', endJoy);
    joy.addEventListener('lostpointercapture', endJoy);
  }

  updateForgePanel(ui, true);
}

let statusTick = 0;

export function updateForgePanel(ui: UI, force = false): void {
  statusTick++;
  if (!force && statusTick % 5 !== 0) return;
  const el = document.querySelector('[data-forge-panel]') as HTMLElement | null;
  if (!el) return;
  const f = ui.game.forge;
  const c = f.cursor;
  const status = el.querySelector('#forge-status') as HTMLElement | null;
  if (status) {
    const sel = f.selectedId ? ` · Selected: ${f.describe(f.selectedId)}` : '';
    const pen = f.pendingSpline.length ? ` · Spline points: ${f.pendingSpline.length}` : '';
    status.innerHTML = `Cursor <b>${c.x.toFixed(0)}, ${c.y.toFixed(1)}, ${c.z.toFixed(0)}</b>${f.snapped ? ' · <span class="snap-on">SNAPPED</span>' : ''}<span class="muted"> · ${f.roads.length} roads · ${f.objects.length} objects${sel}${pen}</span>`;
  }
  const splineRow = el.querySelector('#forge-spline-row') as HTMLElement | null;
  if (splineRow) splineRow.classList.toggle('hidden', !(f.state.mode === 'road' && f.state.tool === 'spline'));
}
