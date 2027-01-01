'use client';

import React, { useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragStartEvent,
  DragOverEvent,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Trash2 } from 'lucide-react';
import { reorderById } from '@/lib/invoice-items';

interface SortableInvoiceItemsContainerProps<T extends { clientId: string }> {
  items: T[];
  onReorder: (reorderedItems: T[]) => void;
  renderItem: (
    item: T,
    index: number,
    dragState: {
      activeId: string | null;
      activeIndex: number | null;
      overId: string | null;
    }
  ) => React.ReactNode;
}

/**
 * Provides full mouse, trackpad, touch, and keyboard drag-and-drop reordering
 * for invoice item cards while preserving stable item IDs.
 */
export function SortableInvoiceItemsContainer<T extends { clientId: string }>({
  items,
  onReorder,
  renderItem,
}: SortableInvoiceItemsContainerProps<T>) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: {
        distance: 4,
      },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 120,
        tolerance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const activeIndex = activeId
    ? items.findIndex((it) => it.clientId === activeId)
    : null;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
    setOverId(String(event.active.id));
  };

  const handleDragOver = (event: DragOverEvent) => {
    setOverId(event.over ? String(event.over.id) : null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    setOverId(null);

    if (over && active.id !== over.id) {
      const reordered = reorderById(
        items,
        String(active.id),
        String(over.id),
        (it) => it.clientId
      );
      if (reordered !== items) {
        onReorder(reordered);
      }
    }
  };

  const handleDragCancel = () => {
    setActiveId(null);
    setOverId(null);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <SortableContext
        items={items.map((it) => it.clientId)}
        strategy={verticalListSortingStrategy}
      >
        <div className="space-y-3">
          {items.map((item, index) =>
            renderItem(item, index, {
              activeId,
              activeIndex: activeIndex !== -1 ? activeIndex : null,
              overId,
            })
          )}
        </div>
      </SortableContext>
    </DndContext>
  );
}

interface SortableInvoiceItemCardProps {
  id: string;
  index: number;
  totalCount: number;
  isInvoiceOnly?: boolean;
  isInventoryLinked?: boolean;
  onRemove?: () => void;
  activeIndex: number | null;
  overId: string | null;
  children: React.ReactNode;
}

/**
 * Individual sortable invoice line-item card.
 * Dragging is strictly initiated via the top-left six-dot grip handle so all
 * inputs, searchable dropdowns, checkboxes, and buttons remain freely usable.
 */
export function SortableInvoiceItemCard({
  id,
  index,
  totalCount,
  isInvoiceOnly = false,
  isInventoryLinked = false,
  onRemove,
  activeIndex,
  overId,
  children,
}: SortableInvoiceItemCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    disabled: totalCount <= 1,
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: transition || 'transform 180ms cubic-bezier(0.2, 0, 0, 1)',
  };

  const isDropTarget = overId === id && !isDragging && activeIndex !== null && activeIndex !== index;
  const showDropAbove = isDropTarget && activeIndex !== null && activeIndex > index;
  const showDropBelow = isDropTarget && activeIndex !== null && activeIndex < index;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative rounded-xl border p-3.5 space-y-3 transition-shadow ${
        isDragging
          ? 'z-30 border-slate-900 bg-white shadow-lg ring-2 ring-slate-900/15 opacity-95'
          : isDropTarget
          ? 'border-slate-400 bg-slate-50/70'
          : isInvoiceOnly
          ? 'border-slate-300 bg-slate-50/50'
          : 'border-slate-200 bg-white'
      }`}
    >
      {/* Clear top drop indicator line when dragging upward over this card */}
      {showDropAbove && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 left-2 right-2 h-0.5 rounded-full bg-slate-900 flex items-center justify-between z-20"
        >
          <span className="w-2 h-2 rounded-full bg-slate-900 -ml-1" />
          <span className="w-2 h-2 rounded-full bg-slate-900 -mr-1" />
        </div>
      )}

      {/* Card Top Header: Drag Handle + Dynamic Item Number + Status Pill + Delete */}
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            {...attributes}
            {...listeners}
            disabled={totalCount <= 1}
            aria-label={`Drag to reorder item #${index + 1}`}
            title={
              totalCount > 1
                ? 'Drag to reorder item'
                : 'Add another item to reorder'
            }
            className={`p-1 -ml-1 rounded-md transition select-none touch-none ${
              totalCount > 1
                ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-grab active:cursor-grabbing'
                : 'text-slate-300 cursor-default'
            }`}
          >
            <GripVertical className="w-4 h-4" />
          </button>

          <span className="font-semibold text-slate-500 tabular-nums">#{index + 1}</span>

          {isInvoiceOnly ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              Invoice Only
            </span>
          ) : isInventoryLinked ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              Inventory Linked
            </span>
          ) : null}
        </div>

        {totalCount > 1 && onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="text-slate-400 hover:text-rose-600 transition p-1"
            title="Remove row"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {children}

      {/* Clear bottom drop indicator line when dragging downward over this card */}
      {showDropBelow && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-2 left-2 right-2 h-0.5 rounded-full bg-slate-900 flex items-center justify-between z-20"
        >
          <span className="w-2 h-2 rounded-full bg-slate-900 -ml-1" />
          <span className="w-2 h-2 rounded-full bg-slate-900 -mr-1" />
        </div>
      )}
    </div>
  );
}
