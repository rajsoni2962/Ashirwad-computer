'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Search, Plus, Check, X } from 'lucide-react';
import { DEFAULT_INVOICE_UNITS, getMergedUnits } from '@/lib/units';

interface UnitSearchSelectProps {
  value: string;
  onChange: (unit: string) => void;
  customUnits?: string[];
  onUnitCreated?: (unit: string) => void;
  className?: string;
}

export default function UnitSearchSelect({
  value,
  onChange,
  customUnits = [],
  onUnitCreated,
  className = '',
}: UnitSearchSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [customMode, setCustomMode] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [saveReusable, setSaveReusable] = useState(true);
  const [savingCustom, setSavingCustom] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);

  const defaultSet = useMemo(
    () => new Set(DEFAULT_INVOICE_UNITS.map((u) => u.toLowerCase())),
    []
  );

  const allUnits = useMemo(() => {
    const merged = getMergedUnits(customUnits);
    const current = (value || '').trim();
    if (current && !merged.some((u) => u.toLowerCase() === current.toLowerCase())) {
      return [...merged, current];
    }
    return merged;
  }, [customUnits, value]);

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allUnits;
    return allUnits.filter((u) => u.toLowerCase().includes(q));
  }, [allUnits, search]);

  const exactMatchExists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return allUnits.some((u) => u.toLowerCase() === q);
  }, [allUnits, search]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setCustomMode(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (open) {
      setHighlightedIndex(0);
      setTimeout(() => {
        if (customMode) customInputRef.current?.focus();
        else searchInputRef.current?.focus();
      }, 20);
    }
  }, [open, customMode]);

  const handleSelectUnit = (unit: string) => {
    const clean = unit.trim();
    if (!clean) return;
    onChange(clean);
    setOpen(false);
    setCustomMode(false);
    setSearch('');
    setCustomInput('');
  };

  const handleApplyCustom = async (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;

    if (saveReusable && !defaultSet.has(clean.toLowerCase())) {
      setSavingCustom(true);
      try {
        const res = await fetch('/api/settings/units', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unit: clean }),
        });
        const json = await res.json();
        if (json.success && onUnitCreated) {
          onUnitCreated(clean);
        }
      } catch {
        // Non-fatal: still apply custom unit to the invoice line
      } finally {
        setSavingCustom(false);
      }
    } else if (onUnitCreated && !defaultSet.has(clean.toLowerCase())) {
      onUnitCreated(clean);
    }

    handleSelectUnit(clean);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setCustomMode(false);
      return;
    }
    if (customMode) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredUnits.length > 0 ? (prev + 1) % filteredUnits.length : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredUnits.length > 0
          ? (prev - 1 + filteredUnits.length) % filteredUnits.length
          : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredUnits.length > 0 && highlightedIndex < filteredUnits.length) {
        handleSelectUnit(filteredUnits[highlightedIndex]);
      } else if (search.trim()) {
        handleApplyCustom(search);
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 font-medium text-xs flex items-center justify-between gap-1.5 hover:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:border-slate-900 transition"
        title="Select or create unit"
      >
        <span className="truncate">{value || 'Pcs'}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          onKeyDown={handleKeyDown}
          className="absolute left-0 mt-1 w-56 bg-white rounded-xl shadow-xl border border-slate-200 z-50 overflow-hidden"
        >
          {!customMode ? (
            <>
              {/* Search Box */}
              <div className="p-2 border-b border-slate-100 bg-slate-50/80">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    placeholder="Search or type unit..."
                    className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
              </div>

              {/* Units List */}
              <div className="max-h-48 overflow-y-auto py-1">
                {filteredUnits.map((unit, idx) => {
                  const isSelected = (value || 'Pcs').toLowerCase() === unit.toLowerCase();
                  const isCustom = !defaultSet.has(unit.toLowerCase());
                  return (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => handleSelectUnit(unit)}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition ${
                        isSelected
                          ? 'bg-slate-900 text-white font-semibold'
                          : idx === highlightedIndex
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{unit}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {isCustom && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${
                              isSelected
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 text-slate-500 border border-slate-200'
                            }`}
                          >
                            Custom
                          </span>
                        )}
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}

                {filteredUnits.length === 0 && !search.trim() && (
                  <div className="px-3 py-3 text-center text-[11px] text-slate-400">
                    No units found
                  </div>
                )}
              </div>

              {/* Inline quick-add when typed query is new */}
              {search.trim() && !exactMatchExists && (
                <div className="p-2 border-t border-slate-100 bg-slate-50 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer px-1">
                    <input
                      type="checkbox"
                      checked={saveReusable}
                      onChange={(e) => setSaveReusable(e.target.checked)}
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                    />
                    <span>Save for future invoices</span>
                  </label>
                  <button
                    type="button"
                    disabled={savingCustom}
                    onClick={() => handleApplyCustom(search)}
                    className="w-full px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition disabled:opacity-60"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="truncate">
                      {savingCustom ? 'Saving...' : `Use "${search.trim()}"`}
                    </span>
                  </button>
                </div>
              )}

              {/* Other / Custom Trigger */}
              <div className="border-t border-slate-100 p-1.5 bg-slate-50/50">
                <button
                  type="button"
                  onClick={() => {
                    setCustomInput(search.trim());
                    setCustomMode(true);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg flex items-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-500" />
                  <span>Other / Custom Unit...</span>
                </button>
              </div>
            </>
          ) : (
            /* Custom Unit Entry Mode */
            <div className="p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
                  Custom Unit
                </span>
                <button
                  type="button"
                  onClick={() => setCustomMode(false)}
                  className="text-slate-400 hover:text-slate-700 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                ref={customInputRef}
                type="text"
                maxLength={32}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyCustom(customInput);
                  }
                }}
                placeholder="e.g. Bundle, Strip, Sq.Ft"
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
              <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveReusable}
                  onChange={(e) => setSaveReusable(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>Save as reusable unit in Settings</span>
              </label>
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setCustomMode(false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!customInput.trim() || savingCustom}
                  onClick={() => handleApplyCustom(customInput)}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition disabled:opacity-50"
                >
                  {savingCustom ? 'Saving...' : 'Apply'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
