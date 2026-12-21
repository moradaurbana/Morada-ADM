import { useState, useEffect, useCallback } from 'react';

export type ViewMode = 'cards' | 'table';
export type ViewDensity = 'comfortable' | 'compact';

export function useDebouncedValue<T>(value: T, delayMs = 200): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

function safeReadStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/access errors
  }
}

export function useViewPreferences(
  pageKey: string,
  defaultMode: ViewMode = 'table',
  defaultDensity: ViewDensity = 'comfortable'
) {
  const modeKey = `morada_view_mode_${pageKey}`;
  const densityKey = `morada_view_density_${pageKey}`;

  const [viewMode, setViewModeState] = useState<ViewMode>(() => {
    const saved = safeReadStorage(modeKey);
    return saved === 'cards' || saved === 'table' ? saved : defaultMode;
  });

  const [density, setDensityState] = useState<ViewDensity>(() => {
    const saved = safeReadStorage(densityKey);
    return saved === 'comfortable' || saved === 'compact' ? saved : defaultDensity;
  });

  const setViewMode = useCallback(
    (mode: ViewMode) => {
      setViewModeState(mode);
      safeWriteStorage(modeKey, mode);
    },
    [modeKey]
  );

  const setDensity = useCallback(
    (next: ViewDensity) => {
      setDensityState(next);
      safeWriteStorage(densityKey, next);
    },
    [densityKey]
  );

  const toggleDensity = useCallback(() => {
    setDensityState(prev => {
      const next: ViewDensity = prev === 'compact' ? 'comfortable' : 'compact';
      safeWriteStorage(densityKey, next);
      return next;
    });
  }, [densityKey]);

  const cellPadding = density === 'compact' ? 'px-3 py-2' : 'px-4 py-3';
  const rowText = density === 'compact' ? 'text-xs' : 'text-sm';

  return { viewMode, setViewMode, density, setDensity, toggleDensity, cellPadding, rowText };
}

export function normalizeSearchText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function onlyDigitsSearch(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

/**
 * Busca multi-campo insensível a acentos, maiúsculas e pontuação de CPF/CNPJ/telefone.
 */
export function matchesMultiFieldSearch(
  rawQuery: string,
  fields: Array<string | number | undefined | null>
): boolean {
  const query = normalizeSearchText(rawQuery);
  if (!query) return true;

  const queryDigits = onlyDigitsSearch(query);
  const terms = query.split(/\s+/).filter(Boolean);

  return terms.every(term => {
    const termDigits = onlyDigitsSearch(term);
    return fields.some(field => {
      if (field === undefined || field === null || field === '') return false;
      const norm = normalizeSearchText(field);
      if (norm.includes(term)) return true;
      if (termDigits.length >= 3 && queryDigits.length >= 3) {
        return onlyDigitsSearch(field).includes(termDigits);
      }
      return false;
    });
  });
}
