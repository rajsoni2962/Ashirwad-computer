'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Search, Check } from 'lucide-react';
import {
  HsnMappingEntry,
  parseHsnMappings,
  findHsnMappingForCategory,
} from '@/lib/hsn';

interface HsnSearchInputProps {
  value: string;
  onChange: (code: string, isManualEdit: boolean) => void;
  category?: string | null;
  mappings?: HsnMappingEntry[];
  placeholder?: string;
  className?: string;
}

export default function HsnSearchInput({
  value,
  onChange,
  category,
  mappings,
  placeholder = 'HSN / SAC',
  className = '',
}: HsnSearchInputProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const effectiveMappings = useMemo(
    () => (mappings && mappings.length > 0 ? mappings : parseHsnMappings(null)),
    [mappings]
  );

  const categorySuggestion = useMemo(
    () => findHsnMappingForCategory(category, effectiveMappings),
    [category, effectiveMappings]
  );

  const filteredMappings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return effectiveMappings;
    return effectiveMappings.filter(
      (m) =>
        m.category.toLowerCase().includes(q) ||
        m.codes.some((c) => c.toLowerCase().includes(q)) ||
        m.aliases?.some((a) => a.toLowerCase().includes(q))
    );
  }, [effectiveMappings, search]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchRef.current?.focus(), 20);
    }
  }, [open]);

  const handleSelectCode = (code: string) => {
    onChange(code, true);
    setOpen(false);
    setSearch('');
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          type="text"
          value={value || ''}
          onChange={(e) => onChange(e.target.value, true)}
          placeholder={placeholder}
          className="w-full pl-3 pr-7 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 font-mono text-xs tabular-nums focus:outline-none focus:ring-1 focus:ring-slate-900 focus:border-slate-900"
        />
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="absolute right-1.5 p-1 text-slate-400 hover:text-slate-700 rounded transition"
          title="Browse default HSN suggestions"
          tabIndex={-1}
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Inline multi-code quick selector (e.g. LAN Cable: 854442 / 854449) */}
      {categorySuggestion && categorySuggestion.codes.length > 1 && (
        <div className="flex flex-wrap items-center gap-1 mt-1">
          <span className="text-[10px] text-slate-500">Suggested:</span>
          {categorySuggestion.codes.map((code) => {
            const active = (value || '').trim() === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => onChange(code, true)}
                className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border transition ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                {code}
              </button>
            );
          })}
        </div>
      )}

      {open && (
        <div className="absolute left-0 mt-1 w-64 bg-white rounded-xl shadow-xl border border-slate-200 z-50 overflow-hidden">
          {/* Search Bar */}
          <div className="p-2 border-b border-slate-100 bg-slate-50/80">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setOpen(false);
                  }
                }}
                placeholder="Search category or HSN..."
                className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          {/* Suggested for Selected Category */}
          {categorySuggestion && !search.trim() && (
            <div className="px-2.5 py-2 bg-slate-50 border-b border-slate-100">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Suggested for {categorySuggestion.category}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categorySuggestion.codes.map((code) => {
                  const active = (value || '').trim() === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => handleSelectCode(code)}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-semibold rounded-md border transition ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      <span>{code}</span>
                      {active && <Check className="w-3 h-3" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Full Mapping List */}
          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
            {filteredMappings.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                No matching HSN suggestions. Type any code directly in the field.
              </div>
            ) : (
              filteredMappings.map((entry) => (
                <div
                  key={entry.category}
                  className="px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-700 font-medium truncate">
                    {entry.category}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {entry.codes.map((code) => {
                      const active = (value || '').trim() === code;
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => handleSelectCode(code)}
                          className={`px-1.5 py-0.5 font-mono text-[11px] font-semibold rounded border transition ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-900 hover:text-white'
                          }`}
                        >
                          {code}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-400">
            Default suggestions only — verify applicable HSN.
          </div>
        </div>
      )}
    </div>
  );
}
