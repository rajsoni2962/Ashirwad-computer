export interface YearInvoiceSeries {
  prefix: string;
  nextNumber: number;
}

export type YearlyInvoiceSeriesMap = Record<string, YearInvoiceSeries>;

export const DEFAULT_2027_SERIES: YearInvoiceSeries = {
  prefix: 'AT/2027/',
  nextNumber: 691,
};

export const DEFAULT_2026_SERIES: YearInvoiceSeries = {
  prefix: 'AT/2026/',
  nextNumber: 110,
};

/**
 * Extracts the 4-digit calendar year from an invoice date value.
 * - For ISO date-only strings like "2027-01-01" or ISO timestamps "2027-01-01T00:00:00.000Z",
 *   extracts the leading YYYY directly so timezone offsets never shift Jan 1 back to Dec 31.
 * - For Date instances created at runtime (e.g. `new Date()`), uses IST (UTC+05:30)
 *   for Indian billing accuracy unless UTC midnight date-only was constructed.
 */
export function extractInvoiceYear(dateInput?: Date | string | null): number {
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    const isoMatch = trimmed.match(/^(\d{4})-\d{2}-\d{2}/);
    if (isoMatch) {
      const parsedYear = parseInt(isoMatch[1], 10);
      if (parsedYear >= 2000 && parsedYear <= 2100) {
        return parsedYear;
      }
    }
    const parsedDate = new Date(trimmed);
    if (!isNaN(parsedDate.getTime())) {
      return parsedDate.getUTCFullYear();
    }
  }

  if (dateInput instanceof Date && !isNaN(dateInput.getTime())) {
    // If exact UTC midnight (standard output of new Date("YYYY-MM-DD")), read UTC year directly
    if (
      dateInput.getUTCHours() === 0 &&
      dateInput.getUTCMinutes() === 0 &&
      dateInput.getUTCSeconds() === 0 &&
      dateInput.getUTCMilliseconds() === 0
    ) {
      return dateInput.getUTCFullYear();
    }
    // Otherwise align to Asia/Kolkata (UTC+5:30) so midnight IST on Jan 1 maps to the new year
    const istMs = dateInput.getTime() + 5.5 * 60 * 60 * 1000;
    return new Date(istMs).getUTCFullYear();
  }

  const now = new Date();
  const istNowMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istNowMs).getUTCFullYear();
}

/**
 * Detects an embedded 4-digit year (e.g. 2026, 2027) inside a prefix string like "AT/2027/".
 */
export function extractYearFromPrefix(prefix?: string | null): number | null {
  if (!prefix) return null;
  const match = String(prefix).match(/(?:^|\D)(20\d{2})(?:\D|$)/);
  if (!match) return null;
  const yr = parseInt(match[1], 10);
  return yr >= 2000 && yr <= 2100 ? yr : null;
}

/**
 * Normalizes a prefix/nextNumber entry safely.
 */
function normalizeSeriesEntry(
  raw: any,
  fallbackPrefix: string,
  fallbackNext: number
): YearInvoiceSeries {
  const prefix =
    typeof raw?.prefix === 'string' && raw.prefix.trim()
      ? raw.prefix.trim()
      : fallbackPrefix;
  const parsedNext = Number(raw?.nextNumber);
  const nextNumber =
    Number.isFinite(parsedNext) && parsedNext >= 1
      ? Math.floor(parsedNext)
      : fallbackNext;
  return { prefix, nextNumber };
}

/**
 * Builds a clean, year-isolated invoice numbering map from `BusinessSettings.yearlyInvoiceSeries`
 * while safely migrating legacy `invoicePrefix` / `nextInvoiceNumber` ONLY into their own year.
 *
 * Rules enforced:
 * - 2027 defaults to `{ prefix: "AT/2027/", nextNumber: 691 }` and NEVER leaks into 2026.
 * - 2026 retains its own 2026 prefix & sequence and is NEVER overwritten by 2027 settings.
 */
export function parseYearlyInvoiceSeries(
  rawYearlySeries?: string | Record<string, any> | null,
  legacyPrefix?: string | null,
  legacyNextNumber?: number | null
): YearlyInvoiceSeriesMap {
  const map: YearlyInvoiceSeriesMap = {};

  // 1. Parse explicitly saved per-year series JSON
  let parsed: Record<string, any> = {};
  if (rawYearlySeries) {
    if (typeof rawYearlySeries === 'string') {
      try {
        const obj = JSON.parse(rawYearlySeries);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsed = obj;
        }
      } catch {
        parsed = {};
      }
    } else if (typeof rawYearlySeries === 'object' && !Array.isArray(rawYearlySeries)) {
      parsed = rawYearlySeries;
    }
  }

  for (const [yearKey, entry] of Object.entries(parsed)) {
    if (!/^\d{4}$/.test(yearKey)) continue;
    const defaultPrefix = `AT/${yearKey}/`;
    const defaultNext = yearKey === '2027' ? DEFAULT_2027_SERIES.nextNumber : 1;
    map[yearKey] = normalizeSeriesEntry(entry, defaultPrefix, defaultNext);
  }

  // 2. Migrate legacy invoicePrefix / nextInvoiceNumber ONLY into the specific year it belongs to
  const cleanLegacyPrefix =
    typeof legacyPrefix === 'string' && legacyPrefix.trim() ? legacyPrefix.trim() : null;
  const cleanLegacyNext =
    typeof legacyNextNumber === 'number' && Number.isFinite(legacyNextNumber) && legacyNextNumber >= 1
      ? Math.floor(legacyNextNumber)
      : null;

  if (cleanLegacyPrefix) {
    const legacyYear = extractYearFromPrefix(cleanLegacyPrefix);
    if (legacyYear !== null) {
      const legacyYearKey = String(legacyYear);
      if (!map[legacyYearKey]) {
        map[legacyYearKey] = {
          prefix: cleanLegacyPrefix,
          nextNumber:
            cleanLegacyNext ??
            (legacyYear === 2027
              ? DEFAULT_2027_SERIES.nextNumber
              : DEFAULT_2026_SERIES.nextNumber),
        };
      }
    }
  }

  // 3. Guarantee isolated defaults for 2026 and 2027 so neither ever overwrites the other
  if (!map['2026']) {
    map['2026'] = { ...DEFAULT_2026_SERIES };
  }
  if (!map['2027']) {
    map['2027'] = { ...DEFAULT_2027_SERIES };
  }

  return map;
}

/**
 * Checks whether a specific year already has an explicit saved entry in raw `yearlyInvoiceSeries`.
 */
export function hasExplicitYearSeries(
  rawYearlySeries: string | Record<string, any> | null | undefined,
  year: number
): boolean {
  if (!rawYearlySeries) return false;
  try {
    const obj =
      typeof rawYearlySeries === 'string' ? JSON.parse(rawYearlySeries) : rawYearlySeries;
    return Boolean(obj && typeof obj === 'object' && obj[String(year)]);
  } catch {
    return false;
  }
}

/**
 * Returns the numbering configuration strictly for the requested calendar year.
 * For unconfigured future/past years, derives `AT/<year>/` starting at `1`.
 */
export function getSeriesForYear(
  seriesMap: YearlyInvoiceSeriesMap,
  year: number
): YearInvoiceSeries {
  const key = String(year);
  if (seriesMap[key]) {
    return { ...seriesMap[key] };
  }
  return {
    prefix: `AT/${key}/`,
    nextNumber: year === 2027 ? DEFAULT_2027_SERIES.nextNumber : 1,
  };
}

/**
 * Returns a new series map with ONLY the specified year updated, leaving all other years untouched.
 */
export function updateSeriesForYear(
  seriesMap: YearlyInvoiceSeriesMap,
  year: number,
  patch: Partial<YearInvoiceSeries>
): YearlyInvoiceSeriesMap {
  const key = String(year);
  const current = getSeriesForYear(seriesMap, year);
  return {
    ...seriesMap,
    [key]: {
      prefix:
        typeof patch.prefix === 'string' && patch.prefix.trim()
          ? patch.prefix.trim()
          : current.prefix,
      nextNumber:
        typeof patch.nextNumber === 'number' &&
        Number.isFinite(patch.nextNumber) &&
        patch.nextNumber >= 1
          ? Math.floor(patch.nextNumber)
          : current.nextNumber,
    },
  };
}

/**
 * Extracts the numeric sequence suffix from an invoice number matching a given prefix.
 * Example: extractTrailingNumber("AT/2027/691", "AT/2027/") -> 691
 */
export function extractTrailingNumber(
  invoiceNumber: string,
  prefix: string
): number | null {
  if (!invoiceNumber || !prefix || !invoiceNumber.startsWith(prefix)) return null;
  const suffix = invoiceNumber.slice(prefix.length).trim();
  if (!/^\d+$/.test(suffix)) return null;
  return parseInt(suffix, 10);
}

/**
 * Formats a preview invoice number for a given date using the year-specific series map.
 */
export function previewInvoiceNumberForDate(
  seriesMap: YearlyInvoiceSeriesMap,
  dateInput?: Date | string | null
): { year: number; prefix: string; nextNumber: number; invoiceNumber: string } {
  const year = extractInvoiceYear(dateInput);
  const { prefix, nextNumber } = getSeriesForYear(seriesMap, year);
  return {
    year,
    prefix,
    nextNumber,
    invoiceNumber: `${prefix}${nextNumber}`,
  };
}

/**
 * Allocates the next guaranteed-unique invoice number for the specific year of `invoiceDate`
 * inside a Prisma transaction, incrementing ONLY that year's sequence counter.
 */
export async function allocateYearInvoiceNumber(
  tx: any,
  fallbackSettings: any,
  invoiceDate: Date | string,
  companyName = 'ASHIRWAD TECHNOLOGIES'
): Promise<{
  invoiceNumber: string;
  year: number;
  prefix: string;
  sequenceNumber: number;
  yearlySeriesMap: YearlyInvoiceSeriesMap;
}> {
  const txSettings = await tx.businessSettings.findUnique({ where: { id: 'default' } });
  const effectiveSettings = txSettings || fallbackSettings || {};

  const year = extractInvoiceYear(invoiceDate);
  const seriesMap = parseYearlyInvoiceSeries(
    effectiveSettings.yearlyInvoiceSeries,
    effectiveSettings.invoicePrefix,
    effectiveSettings.nextInvoiceNumber
  );

  const { prefix, nextNumber: configuredNext } = getSeriesForYear(seriesMap, year);
  let nextNum = configuredNext;

  // If this year wasn't yet explicitly tracked in yearlyInvoiceSeries (e.g. backdated 2026
  // invoice after legacy settings were already changed to 2027), scan existing DB invoices
  // with the same year prefix so we seamlessly continue that year's actual sequence!
  const wasExplicit = hasExplicitYearSeries(effectiveSettings.yearlyInvoiceSeries, year);
  if (!wasExplicit && year !== 2027) {
    const existingForPrefix = await tx.invoice.findMany({
      where: { invoiceNumber: { startsWith: prefix } },
      select: { invoiceNumber: true },
    });
    let maxExisting = 0;
    for (const row of existingForPrefix) {
      const n = extractTrailingNumber(row.invoiceNumber, prefix);
      if (n !== null && n > maxExisting) {
        maxExisting = n;
      }
    }
    if (maxExisting >= nextNum) {
      nextNum = maxExisting + 1;
    }
  }

  // Guarantee uniqueness even under concurrent or pre-existing manual numbers
  let invoiceNumber = `${prefix}${nextNum}`;
  while (await tx.invoice.findUnique({ where: { invoiceNumber } })) {
    nextNum++;
    invoiceNumber = `${prefix}${nextNum}`;
  }

  // Increment ONLY this year's sequence inside the persisted yearlyInvoiceSeries JSON.
  // Important: Do not bake unconfigured default years into the persisted map, so a later
  // backdated invoice for another year (e.g. 2026) can still auto-detect its true DB sequence.
  let persistedMap: YearlyInvoiceSeriesMap = {};
  if (effectiveSettings.yearlyInvoiceSeries) {
    try {
      const rawObj =
        typeof effectiveSettings.yearlyInvoiceSeries === 'string'
          ? JSON.parse(effectiveSettings.yearlyInvoiceSeries)
          : effectiveSettings.yearlyInvoiceSeries;
      if (rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj)) {
        for (const [k, v] of Object.entries(rawObj)) {
          if (/^\d{4}$/.test(k) && v && typeof v === 'object') {
            persistedMap[k] = normalizeSeriesEntry(v, `AT/${k}/`, k === '2027' ? DEFAULT_2027_SERIES.nextNumber : 1);
          }
        }
      }
    } catch {}
  }

  const legacyYear = extractYearFromPrefix(effectiveSettings.invoicePrefix);
  if (legacyYear !== null && !persistedMap[String(legacyYear)] && effectiveSettings.invoicePrefix) {
    persistedMap[String(legacyYear)] = {
      prefix: String(effectiveSettings.invoicePrefix).trim(),
      nextNumber:
        typeof effectiveSettings.nextInvoiceNumber === 'number' && effectiveSettings.nextInvoiceNumber >= 1
          ? Math.floor(effectiveSettings.nextInvoiceNumber)
          : legacyYear === 2027
          ? DEFAULT_2027_SERIES.nextNumber
          : DEFAULT_2026_SERIES.nextNumber,
    };
  }

  const updatedPersistedMap = updateSeriesForYear(persistedMap, year, {
    prefix,
    nextNumber: nextNum + 1,
  });
  const fullSeriesMap = updateSeriesForYear(seriesMap, year, {
    prefix,
    nextNumber: nextNum + 1,
  });

  // Update legacy counter ONLY if legacy prefix already belongs to this same year
  const updateLegacyCounter = legacyYear === year;

  await tx.businessSettings.upsert({
    where: { id: 'default' },
    update: {
      yearlyInvoiceSeries: JSON.stringify(updatedPersistedMap),
      ...(updateLegacyCounter ? { nextInvoiceNumber: nextNum + 1 } : {}),
    },
    create: {
      id: 'default',
      companyName,
      invoicePrefix: DEFAULT_2027_SERIES.prefix,
      nextInvoiceNumber: year === 2027 ? nextNum + 1 : DEFAULT_2027_SERIES.nextNumber,
      yearlyInvoiceSeries: JSON.stringify(updatedPersistedMap),
    },
  });

  return {
    invoiceNumber,
    year,
    prefix,
    sequenceNumber: nextNum,
    yearlySeriesMap: fullSeriesMap,
  };
}
