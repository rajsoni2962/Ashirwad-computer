export interface HsnMappingEntry {
  category: string;
  codes: string[];
  aliases?: string[];
}

/**
 * User-provided default HSN code suggestions by IT hardware category.
 * Note: These are default suggestions only and not a substitute for verifying
 * legally applicable HSN classification. Selecting an HSN never alters GST rates.
 */
export const DEFAULT_HSN_MAPPINGS: readonly HsnMappingEntry[] = [
  { category: 'Laptop', codes: ['84713010'], aliases: ['notebook', 'macbook'] },
  { category: 'Desktop / PC', codes: ['84714110'], aliases: ['desktop', 'pc', 'custom pc', 'workstation'] },
  { category: 'Computer Parts', codes: ['84733099'], aliases: ['parts', 'gpu', 'graphics card', 'accessories', 'smps', 'cabinet'] },
  { category: 'Motherboard', codes: ['84733020'], aliases: ['mobo', 'mainboard'] },
  { category: 'RAM', codes: ['847330'], aliases: ['memory', 'ddr3', 'ddr4', 'ddr5'] },
  { category: 'Processor', codes: ['85423100'], aliases: ['cpu'] },
  { category: 'HDD / SSD', codes: ['847170'], aliases: ['ssd', 'hdd', 'hard drive', 'nvme', 'storage'] },
  { category: 'Keyboard', codes: ['84716040'] },
  { category: 'Mouse', codes: ['84716060'] },
  { category: 'Monitor', codes: ['85285200'], aliases: ['display', 'screen'] },
  { category: 'Printer', codes: ['844332'] },
  { category: 'Laptop Charger', codes: ['85044090'], aliases: ['charger', 'adapter', 'power adapter'] },
  { category: 'Laptop Battery', codes: ['85076000'], aliases: ['battery'] },
  { category: 'Pen Drive', codes: ['85235100'], aliases: ['pendrive', 'usb drive', 'flash drive'] },
  { category: 'Router', codes: ['85176930'], aliases: ['wifi router'] },
  { category: 'Network Switch', codes: ['85176290'], aliases: ['switch', 'ethernet switch'] },
  { category: 'LAN Cable', codes: ['854442', '854449'], aliases: ['ethernet cable', 'cat6', 'cat5', 'patch cord', 'network cable'] },
  { category: 'Headphones', codes: ['85183000'], aliases: ['headset', 'earphones'] },
  { category: 'Laptop Bag', codes: ['4202'], aliases: ['bag', 'backpack'] },
  { category: 'UPS', codes: ['85044090'], aliases: ['backup ups', 'power backup'] },
] as const;

export const PRODUCT_PHYSICAL_CATEGORIES: readonly string[] = [
  'Laptop',
  'Desktop / PC',
  'Computer Parts',
  'Motherboard',
  'RAM',
  'Processor',
  'HDD / SSD',
  'Keyboard',
  'Mouse',
  'Monitor',
  'Printer',
  'Laptop Charger',
  'Laptop Battery',
  'Pen Drive',
  'Router',
  'Network Switch',
  'LAN Cable',
  'Headphones',
  'Laptop Bag',
  'UPS',
  'Accessories',
  'Custom PC',
  'Other',
] as const;

/**
 * Parses a raw code string like "854442 / 854449" or "854442, 854449" into clean HSN codes.
 */
export function parseHsnCodeList(raw: string | string[]): string[] {
  const parts = Array.isArray(raw) ? raw : String(raw || '').split(/[/,;|]+/);
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const p of parts) {
    const clean = String(p || '').trim();
    if (!clean || clean.length > 20) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      codes.push(clean);
    }
  }
  return codes;
}

/**
 * Parses saved custom HSN mappings from BusinessSettings.customHsnMappings JSON,
 * merging overrides cleanly with DEFAULT_HSN_MAPPINGS.
 */
export function parseHsnMappings(raw: unknown): HsnMappingEntry[] {
  const baseMap = new Map<string, HsnMappingEntry>();
  for (const entry of DEFAULT_HSN_MAPPINGS) {
    baseMap.set(entry.category.toLowerCase(), {
      category: entry.category,
      codes: [...entry.codes],
      aliases: entry.aliases ? [...entry.aliases] : [],
    });
  }

  if (!raw) {
    return Array.from(baseMap.values());
  }

  let list: any[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }

  for (const item of list) {
    if (!item || typeof item.category !== 'string') continue;
    const category = item.category.trim();
    if (!category) continue;
    const codes = parseHsnCodeList(item.codes ?? item.code ?? '');
    if (codes.length === 0) continue;

    const key = category.toLowerCase();
    const existing = baseMap.get(key);
    baseMap.set(key, {
      category: existing ? existing.category : category,
      codes,
      aliases: existing?.aliases ? [...existing.aliases] : [],
    });
  }

  return Array.from(baseMap.values());
}

/**
 * Finds the suggested HSN entry for a given product category (matching exact name or alias).
 */
export function findHsnMappingForCategory(
  category?: string | null,
  mappings: HsnMappingEntry[] = parseHsnMappings(null)
): HsnMappingEntry | null {
  if (!category || !category.trim()) return null;
  const q = category.trim().toLowerCase();

  // 1. Exact category match
  for (const entry of mappings) {
    if (entry.category.toLowerCase() === q) {
      return entry;
    }
  }

  // 2. Alias match
  for (const entry of mappings) {
    if (entry.aliases?.some((a) => a.toLowerCase() === q)) {
      return entry;
    }
  }

  // 3. Partial fallback for legacy category names like "Desktop" -> "Desktop / PC", "SSD" -> "HDD / SSD"
  for (const entry of mappings) {
    if (entry.category.toLowerCase().includes(q) && q.length >= 3) {
      return entry;
    }
  }

  return null;
}

/**
 * Returns true if the existing HSN value is empty or a generic/auto-suggested code,
 * helping ensure manually entered custom HSNs are never overwritten when changing category.
 */
export function isGenericOrKnownHsn(
  hsn: string | null | undefined,
  mappings: HsnMappingEntry[] = parseHsnMappings(null)
): boolean {
  const clean = String(hsn || '').trim();
  if (!clean || clean === '8471' || clean === '9987') return true;
  for (const entry of mappings) {
    if (entry.codes.includes(clean)) return true;
  }
  return false;
}
