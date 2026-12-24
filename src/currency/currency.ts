// GlitchCoins: the Glitchworks currency service. Local only; no purchases, no gambling.
// Kept modular so a future Glitchworks ecosystem can plug into the same interface.
import { FINISHES, PAINT_SWATCHES, UNDERGLOW_COLORS, WHEEL_DESIGNS } from '../vehicles/vehicleData';
import { OBJECT_LIBRARY } from '../construction/roadforge';

export type ShopType = 'paint' | 'finish' | 'wheel' | 'underglow' | 'decor';

export interface ShopItem {
  id: string;
  name: string;
  type: ShopType;
  cost: number;
  ref: string;
  desc: string;
}

/** Item id used to check ownership, e.g. "paint:#ff4fd8" or "wheel:mesh". */
export function shopId(type: ShopType, ref: string): string {
  return `${type}:${ref}`;
}

export function buildShopItems(): ShopItem[] {
  const items: ShopItem[] = [];
  for (const f of FINISHES) if (f.price > 0) items.push({ id: shopId('finish', f.id), name: `${f.name} Finish`, type: 'finish', cost: f.price, ref: f.id, desc: f.desc });
  for (const w of WHEEL_DESIGNS) if (w.price > 0) items.push({ id: shopId('wheel', w.id), name: `${w.name} Wheels`, type: 'wheel', cost: w.price, ref: w.id, desc: 'Cosmetic wheel design for any vehicle.' });
  for (const p of PAINT_SWATCHES) if (p.price > 0) items.push({ id: shopId('paint', p.hex), name: `${p.name} Paint`, type: 'paint', cost: p.price, ref: p.hex, desc: 'Premium paint colour.' });
  for (const u of UNDERGLOW_COLORS) if (u.price > 0) items.push({ id: shopId('underglow', u.hex), name: `${u.name} Underglow`, type: 'underglow', cost: u.price, ref: u.hex, desc: 'Underglow light colour.' });
  const pricedDecor: Record<string, number> = { floating_island: 200, crystal_spire: 80, billboard: 100, neon_arch: 120 };
  for (const o of OBJECT_LIBRARY) {
    if (pricedDecor[o.id]) items.push({ id: shopId('decor', o.id), name: `${o.name} (World Builder)`, type: 'decor', cost: pricedDecor[o.id], ref: o.id, desc: 'Unlocks this object in the World Builder.' });
  }
  return items;
}

export const SHOP_ITEMS: ShopItem[] = buildShopItems();

export const PRICED_DECOR: Record<string, number> = { floating_island: 200, crystal_spire: 80, billboard: 100, neon_arch: 120 };

export interface CurrencyHooks {
  onChange?: (coins: number) => void;
  onError?: (message: string) => void;
}

export class CurrencyService {
  coins = 0;
  totalEarned = 0;
  private unlocked = new Set<string>();
  hooks: CurrencyHooks = {};

  load(coins: number, totalEarned: number, unlocked: string[]): void {
    this.coins = Math.max(0, Math.floor(coins));
    this.totalEarned = Math.max(this.coins, Math.floor(totalEarned));
    this.unlocked = new Set(unlocked);
  }

  add(amount: number, _reason = ''): void {
    if (amount <= 0) return;
    this.coins += Math.floor(amount);
    this.totalEarned += Math.floor(amount);
    this.hooks.onChange?.(this.coins);
  }

  owned(id: string): boolean {
    return this.unlocked.has(id);
  }

  /** Checks whether a cosmetic item can be used. Items with cost 0 are always available. */
  hasAccess(id: string, cost: number): boolean {
    return cost <= 0 || this.unlocked.has(id);
  }

  buy(itemId: string): boolean {
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return false;
    if (this.unlocked.has(item.id)) return true;
    if (this.coins < item.cost) {
      this.hooks.onError?.(`Not enough GlitchCoins. Need ${item.cost - this.coins} more.`);
      return false;
    }
    this.coins -= item.cost;
    this.unlocked.add(item.id);
    this.hooks.onChange?.(this.coins);
    return true;
  }

  listUnlocked(): string[] {
    return [...this.unlocked];
  }

  serialize(): { coins: number; totalEarned: number; unlocked: string[] } {
    return { coins: this.coins, totalEarned: this.totalEarned, unlocked: [...this.unlocked] };
  }
}

export function decorCost(type: string): number {
  return PRICED_DECOR[type] ?? 0;
}

export function decorShopId(type: string): string {
  return shopId('decor', type);
}
