let itemUidCounter = 0;

/**
 * Generates a stable unique client-side identifier for an invoice item row.
 * Used as React key and sortable item ID so reordering, adding, or deleting
 * items never mis-associates form values or dropdown state.
 */
export function createClientItemId(prefix = 'inv_item'): string {
  itemUidCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${itemUidCounter}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Ensures every item in an invoice items array has a unique, stable `clientId`.
 */
export function ensureClientItemIds<T extends Record<string, any>>(
  items: T[]
): Array<T & { clientId: string }> {
  const seen = new Set<string>();
  return (items || []).map((item) => {
    const candidate =
      typeof item?.clientId === 'string' && item.clientId.trim()
        ? item.clientId.trim()
        : typeof item?.id === 'string' && item.id.trim()
        ? item.id.trim()
        : '';

    let clientId = candidate;
    if (!clientId || seen.has(clientId)) {
      clientId = createClientItemId();
    }
    seen.add(clientId);

    return {
      ...item,
      clientId,
    };
  });
}

function extractSortOrder(item: any): number | null {
  if (typeof item?.sortOrder === 'number' && Number.isFinite(item.sortOrder)) {
    return item.sortOrder;
  }
  if (item?.itemSnapshot) {
    try {
      const snap =
        typeof item.itemSnapshot === 'string'
          ? JSON.parse(item.itemSnapshot)
          : item.itemSnapshot;
      if (typeof snap?.sortOrder === 'number' && Number.isFinite(snap.sortOrder)) {
        return snap.sortOrder;
      }
    } catch {
      // Ignore malformed snapshots
    }
  }
  return null;
}

/**
 * Deterministically sorts invoice items by persisted `sortOrder` ascending.
 * Legacy invoices without `sortOrder` retain their exact original array sequence.
 */
export function sortInvoiceItems<T extends Record<string, any>>(
  items: T[] | null | undefined
): T[] {
  if (!Array.isArray(items) || items.length <= 1) {
    return Array.isArray(items) ? [...items] : [];
  }

  const annotated = items.map((item, originalIndex) => ({
    item,
    originalIndex,
    order: extractSortOrder(item),
  }));

  const hasAnyOrder = annotated.some((entry) => entry.order !== null);
  if (!hasAnyOrder) {
    return [...items];
  }

  annotated.sort((a, b) => {
    const aOrder = a.order !== null ? a.order : Number.MAX_SAFE_INTEGER;
    const bOrder = b.order !== null ? b.order : Number.MAX_SAFE_INTEGER;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return a.originalIndex - b.originalIndex;
  });

  return annotated.map((entry) => entry.item);
}

/**
 * Moves an item from its current position (`activeId`) to the position of `overId`
 * without mutating any item properties.
 */
export function reorderById<T>(
  items: T[],
  activeId: string,
  overId: string,
  getId: (item: T) => string
): T[] {
  if (!activeId || !overId || activeId === overId) return items;
  const oldIndex = items.findIndex((it) => getId(it) === activeId);
  const newIndex = items.findIndex((it) => getId(it) === overId);
  if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return items;

  const next = [...items];
  const [moved] = next.splice(oldIndex, 1);
  next.splice(newIndex, 0, moved);
  return next;
}
