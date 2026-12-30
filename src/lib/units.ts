export const DEFAULT_INVOICE_UNITS: readonly string[] = [
  'Pcs',
  'Nos',
  'Kg',
  'Gram',
  'Litre',
  'Meter',
  'Feet',
  'Box',
  'Set',
  'Pair',
  'Pack',
  'Roll',
  'Hour',
  'Day',
  'Service',
] as const;

const PRODUCT_UNIT_STORAGE_KEY = 'apna_vyaapar_product_units_v1';
const LAST_CUSTOM_UNIT_KEY = 'apna_vyaapar_last_custom_unit_v1';

/**
 * Safely parses stored custom units (JSON array string or string[]) into a clean deduplicated list.
 */
export function parseCustomUnits(raw: unknown): string[] {
  if (!raw) return [];
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = trimmed.split(',').map((s) => s.trim());
    }
  }

  const seen = new Set<string>(DEFAULT_INVOICE_UNITS.map((u) => u.toLowerCase()));
  const result: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || clean.length > 32) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

/**
 * Returns the full merged list of built-in units followed by custom reusable units.
 */
export function getMergedUnits(customUnits: string[] = []): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const u of [...DEFAULT_INVOICE_UNITS, ...customUnits]) {
    const clean = (u || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(clean);
    }
  }
  return merged;
}

/**
 * Computes the summary unit label for the invoice table footer Total row.
 * - If all items share the same unit, displays that unit (e.g. "Kg", "Meter", "Pcs", "Service").
 * - If items use multiple distinct units, displays "—" so mixed units are never forced to "Pcs".
 */
export function getInvoiceTotalUnitLabel(items: any[] = []): string {
  if (!Array.isArray(items) || items.length === 0) return '—';
  const distinct = new Map<string, string>();
  for (const item of items) {
    let snapUnit = '';
    if (item?.itemSnapshot) {
      try {
        const snap =
          typeof item.itemSnapshot === 'string'
            ? JSON.parse(item.itemSnapshot)
            : item.itemSnapshot;
        if (snap?.unit) snapUnit = String(snap.unit).trim();
      } catch {}
    }
    const raw = String(item?.unit || snapUnit || 'Pcs').trim() || 'Pcs';
    distinct.set(raw.toLowerCase(), raw);
  }
  if (distinct.size === 1) {
    return Array.from(distinct.values())[0];
  }
  return '—';
}

/**
 * Resolves the appropriate default unit for a selected product (preserving existing memory/defaults).
 */
export function getRememberedProductUnit(productId?: string | null): string | null {
  if (typeof window === 'undefined' || !productId) return null;
  try {
    const raw = localStorage.getItem(PRODUCT_UNIT_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw);
    return typeof map?.[productId] === 'string' ? map[productId] : null;
  } catch {
    return null;
  }
}

export function rememberProductUnit(productId: string | null | undefined, unit: string) {
  if (typeof window === 'undefined' || !unit?.trim()) return;
  const cleanUnit = unit.trim();
  try {
    if (productId) {
      const raw = localStorage.getItem(PRODUCT_UNIT_STORAGE_KEY);
      const map = raw ? JSON.parse(raw) : {};
      map[productId] = cleanUnit;
      localStorage.setItem(PRODUCT_UNIT_STORAGE_KEY, JSON.stringify(map));
    } else {
      localStorage.setItem(LAST_CUSTOM_UNIT_KEY, cleanUnit);
    }
  } catch {}
}

export function getLastUsedCustomUnit(): string {
  if (typeof window === 'undefined') return 'Pcs';
  try {
    return localStorage.getItem(LAST_CUSTOM_UNIT_KEY) || 'Pcs';
  } catch {
    return 'Pcs';
  }
}
