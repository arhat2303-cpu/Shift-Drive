// Vehicle Lab panel: live 3D preview, customization, saved configurations, handling presets and shop.
import type { UI } from './ui';
import type { Game } from '../core/Game';
import { escapeHtml } from './dom';
import {
  FINISHES, HANDLING_PRESETS, HEADLIGHT_COLORS, PAINT_SWATCHES, UNDERGLOW_COLORS, VEHICLES, WHEEL_DESIGNS,
  getSpec,
  type Finish, type HandlingPreset, type WheelDesign,
} from '../vehicles/vehicleData';
import { GARAGE_THEMES } from '../garage/garage';
import { SHOP_ITEMS, shopId } from '../currency/currency';
import { formatNumber } from '../utilities/math';

function swatchRow(attr: string, swatches: { hex: string; name: string; price: number }[], selected: string, game: Game, type: 'paint' | 'underglow'): string {
  return swatches.map((s) => {
    const owned = game.currency.hasAccess(shopId(type, s.hex), s.price);
    const sel = selected.toLowerCase() === s.hex.toLowerCase();
    return `<button class="swatch ${sel ? 'sel' : ''} ${owned ? '' : 'locked'}" style="--c:${s.hex}" data-${attr}="${s.hex}" data-cost="${s.price}" title="${escapeHtml(s.name)}${owned ? '' : ` — unlock for ${s.price} GlitchCoins`}">${owned ? '' : `<i>${s.price}</i>`}</button>`;
  }).join('');
}

function segButtons(attr: string, options: { value: string; label: string }[], selected: string): string {
  return `<div class="segmented small">${options.map((o) => `<button class="seg ${selected === o.value ? 'active' : ''}" data-${attr}="${o.value}">${escapeHtml(o.label)}</button>`).join('')}</div>`;
}

function statBar(label: string, value: number, max: number, otherValue?: number): string {
  const pct = Math.max(4, Math.min(100, (value / max) * 100));
  const otherPct = otherValue !== undefined ? Math.max(4, Math.min(100, (otherValue / max) * 100)) : null;
  return `<div class="stat-row"><span>${label}</span><div class="stat-bar"><i style="width:${pct}%"></i>${otherPct !== null ? `<em style="left:${otherPct}%"></em>` : ''}</div><b>${Math.round((value / max) * 100)}</b></div>`;
}

function statsHtml(game: Game, compareId: string): string {
  const cfg = game.draftConfig;
  if (!cfg) return '';
  const a = getSpec(cfg.vehicleId);
  const b = getSpec(compareId as typeof a.id);
  const bValid = compareId && compareId !== cfg.vehicleId;
  return `
    <div class="compare-head"><b>${escapeHtml(a.name)}</b>${bValid ? `<span>vs ${escapeHtml(b.name)}</span>` : '<span>select a vehicle to compare</span>'}</div>
    ${statBar('Top speed', a.maxSpeed, 100, bValid ? b.maxSpeed : undefined)}
    ${statBar('Acceleration', a.accel, 23, bValid ? b.accel : undefined)}
    ${statBar('Grip', a.grip, 1.2, bValid ? b.grip : undefined)}
    ${statBar('Steering', a.steerMax, 0.62, bValid ? b.steerMax : undefined)}
    ${statBar('Weight (lighter = higher)', 2400 - a.mass, 1500, bValid ? 2400 - b.mass : undefined)}
    <p class="hint-line">Handling preset: <b>${escapeHtml(HANDLING_PRESETS[cfg.handling].label)}</b> — ${escapeHtml(HANDLING_PRESETS[cfg.handling].desc)}</p>`;
}

export function renderGaragePanel(ui: UI): string {
  const g = ui.game;
  const cfg = g.draftConfig;
  if (!cfg) return '';
  const spec = getSpec(cfg.vehicleId);
  const owned = (type: 'paint' | 'finish' | 'wheel' | 'underglow', ref: string, cost: number) => g.currency.hasAccess(shopId(type, ref), cost);
  const compareDefault = VEHICLES.find((v) => v.id !== cfg.vehicleId)?.id ?? cfg.vehicleId;
  const shopList = SHOP_ITEMS.filter((i) => !g.currency.owned(i.id));

  return `
    <div class="modal-backdrop garage-backdrop">
      <div class="modal garage-modal">
        <header>
          <div><h2>VEHICLE LAB</h2><p class="sub">Live customization · every change applies to the drivable vehicle</p></div>
          <div class="garage-coins" title="GlitchCoins"><span>◈</span><b id="garage-coins">${formatNumber(g.currency.coins)}</b></div>
          <button class="icon-btn" data-close-panel aria-label="Close">✕</button>
        </header>
        <div class="garage-body">
          <div class="garage-left">
            <div class="garage-canvas-wrap">
              <canvas id="garage-canvas"></canvas>
              <div class="garage-overlay"><b id="garage-veh-title">${escapeHtml(cfg.name || spec.name)}</b><span>${escapeHtml(spec.className)} · ${escapeHtml(spec.tagline)}</span></div>
              <div class="garage-drag-hint">Drag to rotate</div>
            </div>
            <div class="veh-picker" id="garage-vehicles">
              ${VEHICLES.map((v) => `<button class="veh-btn ${v.id === cfg.vehicleId ? 'sel' : ''}" data-vehicle="${v.id}"><b>${escapeHtml(v.name)}</b><span>${escapeHtml(v.className)}</span></button>`).join('')}
            </div>
            <div class="garage-compare">
              <label class="ctrl-row"><span class="ctrl-label">Compare with</span>
                <select id="garage-compare-select" class="select-input">
                  ${VEHICLES.filter((v) => v.id !== cfg.vehicleId).map((v) => `<option value="${v.id}" ${v.id === compareDefault ? 'selected' : ''}>${escapeHtml(v.name)}</option>`).join('')}
                </select>
              </label>
              <div id="garage-stats">${statsHtml(g, compareDefault)}</div>
            </div>
          </div>
          <div class="garage-right">
            <section class="set-section">
              <h3>Paint &amp; finish</h3>
              <label class="field-label">Vehicle name</label>
              <input class="text-input" id="garage-name" maxlength="24" value="${escapeHtml(cfg.name)}">
              <label class="field-label">Primary paint</label>
              <div class="swatch-row">${swatchRow('paint', PAINT_SWATCHES, cfg.primary, g, 'paint')}</div>
              <label class="field-label">Secondary paint</label>
              <div class="swatch-row small">${swatchRow('secondary', PAINT_SWATCHES.filter((s) => s.price === 0), cfg.secondary, g, 'paint')}</div>
              <label class="field-label">Accent (wheels, trims)</label>
              <div class="swatch-row small">${swatchRow('accent', PAINT_SWATCHES.filter((s) => s.price === 0), cfg.accent, g, 'paint')}</div>
              <label class="field-label">Finish</label>
              <div class="segmented small">${FINISHES.map((f) => `<button class="seg ${cfg.finish === f.id ? 'active' : ''} ${owned('finish', f.id, f.price) ? '' : 'locked'}" data-finish="${f.id}" data-cost="${f.price}" title="${escapeHtml(f.desc)}">${escapeHtml(f.name)}${f.price && !owned('finish', f.id, f.price) ? ` ◈${f.price}` : ''}</button>`).join('')}</div>
            </section>
            <section class="set-section">
              <h3>Wheels &amp; stance</h3>
              <div class="segmented small wrap">${WHEEL_DESIGNS.map((w) => `<button class="seg ${cfg.wheelDesign === w.id ? 'active' : ''} ${owned('wheel', w.id, w.price) ? '' : 'locked'}" data-wheel="${w.id}" data-cost="${w.price}">${escapeHtml(w.name)}${w.price && !owned('wheel', w.id, w.price) ? ` ◈${w.price}` : ''}</button>`).join('')}</div>
              <label class="ctrl-row"><span class="ctrl-label">Wheel size</span><input type="range" id="garage-wheelsize" min="0.85" max="1.2" step="0.01" value="${cfg.wheelSize}"><output id="garage-wheelsize-out">${cfg.wheelSize.toFixed(2)}×</output></label>
              ${segButtons('susp', [{ value: 'stock', label: 'Stock' }, { value: 'low', label: 'Low' }, { value: 'lift', label: 'Lift' }, { value: 'race', label: 'Race' }], cfg.suspension)}
            </section>
            <section class="set-section">
              <h3>Body &amp; glass</h3>
              <label class="field-label">Spoiler</label>
              ${segButtons('spoiler', [{ value: 'none', label: 'None' }, { value: 'lip', label: 'Lip' }, { value: 'wing', label: 'Wing' }, { value: 'bigwing', label: 'Big Wing' }], cfg.spoiler)}
              <label class="field-label">Body kit</label>
              ${segButtons('kit', [{ value: 'stock', label: 'Stock' }, { value: 'wide', label: 'Wide' }, { value: 'aero', label: 'Aero' }], cfg.bodyKit)}
              <label class="field-label">Decals</label>
              ${segButtons('decal', [{ value: 'none', label: 'None' }, { value: 'stripes', label: 'Stripes' }, { value: 'racing', label: 'Racing' }, { value: 'visor', label: 'Visor' }], cfg.decal)}
              <label class="field-label">Exhaust</label>
              ${segButtons('exhaust', [{ value: 'stock', label: 'Stock' }, { value: 'dual', label: 'Dual' }, { value: 'neon', label: 'Neon Glow' }], cfg.exhaust)}
              <label class="ctrl-row"><span class="ctrl-label">Window tint</span><input type="range" id="garage-tint" min="0" max="1" step="0.02" value="${cfg.tint}"><output id="garage-tint-out">${Math.round(cfg.tint * 100)}%</output></label>
            </section>
            <section class="set-section">
              <h3>Lights &amp; reality effects</h3>
              <label class="field-label">Headlight colour</label>
              <div class="swatch-row small">${HEADLIGHT_COLORS.map((h) => `<button class="swatch ${cfg.headlight.toLowerCase() === h.hex.toLowerCase() ? 'sel' : ''}" style="--c:${h.hex}" data-headlight="${h.hex}" title="${escapeHtml(h.name)}"></button>`).join('')}</div>
              <label class="field-label">Underglow</label>
              <div class="swatch-row">${swatchRow('underglow', [{ hex: 'off', name: 'Off', price: 0 }, ...UNDERGLOW_COLORS], cfg.underglow, g, 'underglow')}</div>
              <label class="toggle-row"><input type="checkbox" id="garage-realityfx" ${cfg.realityFx ? 'checked' : ''}><span>Reality glow strips (Cyber / Void accent lighting)</span></label>
            </section>
            <section class="set-section">
              <h3>Handling preset</h3>
              <div class="segmented small wrap">${(Object.keys(HANDLING_PRESETS) as HandlingPreset[]).map((h) => `<button class="seg ${cfg.handling === h ? 'active' : ''}" data-handling="${h}">${escapeHtml(HANDLING_PRESETS[h].label)}</button>`).join('')}</div>
              <p class="hint-line">${escapeHtml(HANDLING_PRESETS[cfg.handling].desc)}</p>
            </section>
            <section class="set-section">
              <h3>Garage theme</h3>
              <div class="segmented small wrap">${GARAGE_THEMES.map((t) => `<button class="seg ${g.player.garageTheme === t.id ? 'active' : ''}" data-theme="${t.id}">${escapeHtml(t.name)}</button>`).join('')}</div>
            </section>
            <section class="set-section">
              <h3>Saved configurations</h3>
              <div class="btn-row">
                <input class="text-input" id="garage-config-name" placeholder="Configuration name" maxlength="32">
                <button class="btn small" data-garage-act="save-config">Save</button>
                <button class="btn small" data-garage-act="duplicate">Duplicate</button>
                <button class="btn small" data-garage-act="reset">Restore default appearance</button>
              </div>
              <div class="saved-list" id="garage-saved-list">
                ${g.player.savedConfigs.length === 0 ? '<p class="empty">No saved configurations yet.</p>' : g.player.savedConfigs.slice().reverse().map((s) => `
                  <div class="saved-item" data-saved="${s.id}">
                    <span><b>${escapeHtml(s.name)}</b><small>${escapeHtml(getSpec(s.config.vehicleId).name)}</small></span>
                    <span class="li-actions">
                      <button class="btn tiny primary" data-saved-act="load">Load</button>
                      <button class="btn tiny" data-saved-act="rename">Rename</button>
                      <button class="btn tiny danger" data-saved-act="delete">Delete</button>
                    </span>
                  </div>`).join('')}
              </div>
            </section>
            <section class="set-section">
              <h3>GlitchCoin shop <span class="coin-count">◈ <b id="garage-shop-coins">${formatNumber(g.currency.coins)}</b></span></h3>
              <p class="hint-line">Optional cosmetics only. All driving, building and reality features stay free. Earn GlitchCoins by exploring, discovering landmarks, driving distance and building.</p>
              <div class="shop-list" id="garage-shop">
                ${shopList.length === 0 ? '<p class="empty">Everything is unlocked. Enjoy the drive.</p>' : shopList.map((i) => `
                  <div class="shop-item">
                    <span><b>${escapeHtml(i.name)}</b><small>${escapeHtml(i.desc)}</small></span>
                    <button class="btn tiny ${g.currency.coins >= i.cost ? 'primary' : ''}" data-buy="${i.id}" data-cost="${i.cost}">◈ ${i.cost}</button>
                  </div>`).join('')}
              </div>
            </section>
          </div>
        </div>
        <footer class="garage-footer">
          <span class="hint-line">Changes save automatically. Equip to drive this vehicle.</span>
          <span class="li-actions">
            <button class="btn" data-close-panel>Back</button>
            <button class="btn primary" id="garage-equip">EQUIP &amp; DRIVE</button>
          </span>
        </footer>
      </div>
    </div>`;
}

function refreshShop(ui: UI, el: HTMLElement): void {
  const g = ui.game;
  const coins = el.querySelector('#garage-coins');
  if (coins) coins.textContent = formatNumber(g.currency.coins);
  const sc = el.querySelector('#garage-shop-coins');
  if (sc) sc.textContent = formatNumber(g.currency.coins);
  const shop = el.querySelector('#garage-shop');
  if (shop) {
    const list = SHOP_ITEMS.filter((i) => !g.currency.owned(i.id));
    shop.innerHTML = list.length === 0 ? '<p class="empty">Everything is unlocked. Enjoy the drive.</p>' : list.map((i) => `
      <div class="shop-item"><span><b>${escapeHtml(i.name)}</b><small>${escapeHtml(i.desc)}</small></span>
      <button class="btn tiny ${g.currency.coins >= i.cost ? 'primary' : ''}" data-buy="${i.id}" data-cost="${i.cost}">◈ ${i.cost}</button></div>`).join('');
    bindShop(ui, el);
  }
  syncGarageUI(ui);
}

function bindShop(ui: UI, el: HTMLElement): void {
  el.querySelectorAll('[data-buy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-buy')!;
      if (ui.game.buyItem(id)) refreshShop(ui, el);
      else refreshShop(ui, el);
    });
  });
}

function bindingFor(ui: UI, el: HTMLElement, selector: string, handler: (target: HTMLElement) => void): void {
  el.querySelectorAll(selector).forEach((node) => {
    node.addEventListener('click', (e) => {
      e.preventDefault();
      handler(node as HTMLElement);
    });
  });
}

function tryUnlock(ui: UI, el: HTMLElement, itemId: string, cost: number, apply: () => void): void {
  const g = ui.game;
  if (cost <= 0 || g.currency.owned(itemId)) {
    apply();
    return;
  }
  if (g.buyItem(itemId)) {
    apply();
    refreshShop(ui, el);
  } else {
    ui.toast(`Need ${cost - g.currency.coins} more GlitchCoins for this item.`, 'warn');
  }
}

export function bindGaragePanel(ui: UI, el: HTMLElement): void {
  const g = ui.game;
  // Vehicle picker.
  bindingFor(ui, el, '[data-vehicle]', (t) => {
    g.garageSelectVehicle(t.getAttribute('data-vehicle') as never);
    ui.game.audio.playUi('click');
    // Full re-render would destroy the preview canvas, so update the panel in place.
    rebindGarageAfterVehicleChange(ui, el);
  });
  bindPaintAndParts(ui, el);
  // Vehicle name.
  const nameInput = el.querySelector('#garage-name') as HTMLInputElement | null;
  nameInput?.addEventListener('change', () => {
    g.garageUpdate({ name: nameInput.value.slice(0, 24) || getSpec(g.draftConfig!.vehicleId).name });
    const title = el.querySelector('#garage-veh-title');
    if (title) title.textContent = g.draftConfig!.name;
  });
  // Sliders.
  const wheelSize = el.querySelector('#garage-wheelsize') as HTMLInputElement | null;
  wheelSize?.addEventListener('input', () => {
    const v = Number(wheelSize.value);
    g.garageUpdate({ wheelSize: v });
    const out = el.querySelector('#garage-wheelsize-out');
    if (out) out.textContent = `${v.toFixed(2)}×`;
  });
  const tint = el.querySelector('#garage-tint') as HTMLInputElement | null;
  tint?.addEventListener('input', () => {
    const v = Number(tint.value);
    g.garageUpdate({ tint: v });
    const out = el.querySelector('#garage-tint-out');
    if (out) out.textContent = `${Math.round(v * 100)}%`;
  });
  const rfx = el.querySelector('#garage-realityfx') as HTMLInputElement | null;
  rfx?.addEventListener('change', () => g.garageUpdate({ realityFx: rfx.checked }));
  // Compare select.
  const cmp = el.querySelector('#garage-compare-select') as HTMLSelectElement | null;
  cmp?.addEventListener('change', () => {
    const stats = el.querySelector('#garage-stats');
    if (stats) stats.innerHTML = statsHtml(g, cmp.value);
  });
  // Saved configs and actions.
  bindSavedConfigs(ui, el);
  bindShop(ui, el);
  // Equip.
  el.querySelector('#garage-equip')?.addEventListener('click', () => g.garageEquip());
}

function bindPaintAndParts(ui: UI, el: HTMLElement): void {
  const g = ui.game;
  bindingFor(ui, el, '[data-paint]', (t) => {
    const hex = t.getAttribute('data-paint')!;
    const cost = Number(t.getAttribute('data-cost') || 0);
    tryUnlock(ui, el, shopId('paint', hex), cost, () => g.garageUpdate({ primary: hex }));
  });
  bindingFor(ui, el, '[data-secondary]', (t) => g.garageUpdate({ secondary: t.getAttribute('data-secondary')! }));
  bindingFor(ui, el, '[data-accent]', (t) => g.garageUpdate({ accent: t.getAttribute('data-accent')! }));
  bindingFor(ui, el, '[data-finish]', (t) => {
    const id = t.getAttribute('data-finish') as Finish;
    const cost = Number(t.getAttribute('data-cost') || 0);
    tryUnlock(ui, el, shopId('finish', id), cost, () => g.garageUpdate({ finish: id }));
  });
  bindingFor(ui, el, '[data-wheel]', (t) => {
    const id = t.getAttribute('data-wheel') as WheelDesign;
    const cost = Number(t.getAttribute('data-cost') || 0);
    tryUnlock(ui, el, shopId('wheel', id), cost, () => g.garageUpdate({ wheelDesign: id }));
  });
  bindingFor(ui, el, '[data-susp]', (t) => g.garageUpdate({ suspension: t.getAttribute('data-susp') as never }));
  bindingFor(ui, el, '[data-spoiler]', (t) => g.garageUpdate({ spoiler: t.getAttribute('data-spoiler') as never }));
  bindingFor(ui, el, '[data-kit]', (t) => g.garageUpdate({ bodyKit: t.getAttribute('data-kit') as never }));
  bindingFor(ui, el, '[data-decal]', (t) => g.garageUpdate({ decal: t.getAttribute('data-decal') as never }));
  bindingFor(ui, el, '[data-exhaust]', (t) => g.garageUpdate({ exhaust: t.getAttribute('data-exhaust') as never }));
  bindingFor(ui, el, '[data-headlight]', (t) => g.garageUpdate({ headlight: t.getAttribute('data-headlight')! }));
  bindingFor(ui, el, '[data-underglow]', (t) => {
    const hex = t.getAttribute('data-underglow')!;
    if (hex === 'off') {
      g.garageUpdate({ underglow: 'off' });
      return;
    }
    const cost = Number(t.getAttribute('data-cost') || 0);
    tryUnlock(ui, el, shopId('underglow', hex), cost, () => g.garageUpdate({ underglow: hex }));
  });
  bindingFor(ui, el, '[data-handling]', (t) => g.garageUpdate({ handling: t.getAttribute('data-handling') as HandlingPreset }));
  bindingFor(ui, el, '[data-theme]', (t) => g.garageSetTheme(t.getAttribute('data-theme')!));
}

function bindSavedConfigs(ui: UI, el: HTMLElement): void {
  const g = ui.game;
  bindingFor(ui, el, '[data-garage-act]', (t) => {
    const act = t.getAttribute('data-garage-act');
    if (act === 'save-config') {
      const input = el.querySelector('#garage-config-name') as HTMLInputElement | null;
      g.garageSaveDraftConfig((input?.value || '').trim());
      renderSavedList(ui, el);
    } else if (act === 'duplicate') {
      g.garageDuplicateDraft();
      renderSavedList(ui, el);
    } else if (act === 'reset') {
      g.garageResetDraft();
      renderSavedList(ui, el);
    }
  });
  el.querySelectorAll('.saved-item').forEach((row) => {
    const id = row.getAttribute('data-saved')!;
    row.querySelector('[data-saved-act="load"]')?.addEventListener('click', () => {
      g.garageLoadSavedConfig(id);
      syncGarageUI(ui);
    });
    row.querySelector('[data-saved-act="rename"]')?.addEventListener('click', () => {
      const cur = g.player.savedConfigs.find((s) => s.id === id)?.name ?? '';
      const name = window.prompt('Rename configuration', cur);
      if (name && name.trim()) {
        g.garageRenameSavedConfig(id, name.trim());
        renderSavedList(ui, el);
      }
    });
    row.querySelector('[data-saved-act="delete"]')?.addEventListener('click', () => {
      g.garageDeleteSavedConfig(id);
      renderSavedList(ui, el);
    });
  });
}

function renderSavedList(ui: UI, el: HTMLElement): void {
  const g = ui.game;
  const list = el.querySelector('#garage-saved-list');
  if (!list) return;
  list.innerHTML = g.player.savedConfigs.length === 0 ? '<p class="empty">No saved configurations yet.</p>' : g.player.savedConfigs.slice().reverse().map((s) => `
    <div class="saved-item" data-saved="${s.id}">
      <span><b>${escapeHtml(s.name)}</b><small>${escapeHtml(getSpec(s.config.vehicleId).name)}</small></span>
      <span class="li-actions">
        <button class="btn tiny primary" data-saved-act="load">Load</button>
        <button class="btn tiny" data-saved-act="rename">Rename</button>
        <button class="btn tiny danger" data-saved-act="delete">Delete</button>
      </span>
    </div>`).join('');
  bindSavedConfigs(ui, el);
}

/** Called after switching the previewed vehicle: rebuild picker state, stats and fields without touching the canvas. */
function rebindGarageAfterVehicleChange(ui: UI, el: HTMLElement): void {
  const g = ui.game;
  const cfg = g.draftConfig!;
  const spec = getSpec(cfg.vehicleId);
  el.querySelectorAll('[data-vehicle]').forEach((b) => b.classList.toggle('sel', b.getAttribute('data-vehicle') === cfg.vehicleId));
  const title = el.querySelector('#garage-veh-title');
  if (title) title.textContent = cfg.name || spec.name;
  const sub = el.querySelector('.garage-overlay span');
  if (sub) sub.textContent = `${spec.className} · ${spec.tagline}`;
  const nameInput = el.querySelector('#garage-name') as HTMLInputElement | null;
  if (nameInput) nameInput.value = cfg.name;
  const cmp = el.querySelector('#garage-compare-select') as HTMLSelectElement | null;
  if (cmp) cmp.value = VEHICLES.find((v) => v.id !== cfg.vehicleId)?.id ?? cfg.vehicleId;
  const stats = el.querySelector('#garage-stats');
  if (stats) stats.innerHTML = statsHtml(g, cmp?.value ?? cfg.vehicleId);
  syncGarageUI(ui);
}

/** Sync selection markers, sliders and shop state with the current draft configuration. */
export function syncGarageUI(ui: UI): void {
  const el = document.querySelector('.garage-modal') as HTMLElement | null;
  const g = ui.game;
  const cfg = g.draftConfig;
  if (!el || !cfg) return;
  el.querySelectorAll('[data-vehicle]').forEach((b) => b.classList.toggle('sel', b.getAttribute('data-vehicle') === cfg.vehicleId));
  el.querySelectorAll('[data-paint]').forEach((b) => b.classList.toggle('sel', (b.getAttribute('data-paint') || '').toLowerCase() === cfg.primary.toLowerCase()));
  el.querySelectorAll('[data-secondary]').forEach((b) => b.classList.toggle('sel', (b.getAttribute('data-secondary') || '').toLowerCase() === cfg.secondary.toLowerCase()));
  el.querySelectorAll('[data-accent]').forEach((b) => b.classList.toggle('sel', (b.getAttribute('data-accent') || '').toLowerCase() === cfg.accent.toLowerCase()));
  el.querySelectorAll('[data-finish]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-finish') === cfg.finish));
  el.querySelectorAll('[data-wheel]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-wheel') === cfg.wheelDesign));
  el.querySelectorAll('[data-susp]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-susp') === cfg.suspension));
  el.querySelectorAll('[data-spoiler]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-spoiler') === cfg.spoiler));
  el.querySelectorAll('[data-kit]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-kit') === cfg.bodyKit));
  el.querySelectorAll('[data-decal]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-decal') === cfg.decal));
  el.querySelectorAll('[data-exhaust]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-exhaust') === cfg.exhaust));
  el.querySelectorAll('[data-headlight]').forEach((b) => b.classList.toggle('sel', (b.getAttribute('data-headlight') || '').toLowerCase() === cfg.headlight.toLowerCase()));
  el.querySelectorAll('[data-underglow]').forEach((b) => b.classList.toggle('sel', (b.getAttribute('data-underglow') || '').toLowerCase() === (cfg.underglow || 'off').toLowerCase()));
  el.querySelectorAll('[data-handling]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-handling') === cfg.handling));
  el.querySelectorAll('[data-theme]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-theme') === g.player.garageTheme));
  const ws = el.querySelector('#garage-wheelsize') as HTMLInputElement | null;
  if (ws) ws.value = String(cfg.wheelSize);
  const t = el.querySelector('#garage-tint') as HTMLInputElement | null;
  if (t) t.value = String(cfg.tint);
  const rfx = el.querySelector('#garage-realityfx') as HTMLInputElement | null;
  if (rfx) rfx.checked = cfg.realityFx;
  const nameInput = el.querySelector('#garage-name') as HTMLInputElement | null;
  if (nameInput && document.activeElement !== nameInput) nameInput.value = cfg.name;
  const coins = el.querySelector('#garage-coins');
  if (coins) coins.textContent = formatNumber(g.currency.coins);
  const sc = el.querySelector('#garage-shop-coins');
  if (sc) sc.textContent = formatNumber(g.currency.coins);
}
