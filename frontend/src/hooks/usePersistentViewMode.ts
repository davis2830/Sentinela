import { useState } from 'react';

/**
 * Custom hook to persist view mode ('grid' | 'table') in localStorage per module.
 *
 * @param moduleKey - Unique identifier for the module (e.g., 'ssl', 'monitoring', 'dns')
 * @param defaultMode - Default view mode if none is stored ('grid' | 'table', default: 'grid')
 * @returns [viewMode, setViewMode]
 */
export function usePersistentViewMode(
  moduleKey: string,
  defaultMode: 'grid' | 'table' = 'grid'
): ['grid' | 'table', (mode: 'grid' | 'table') => void] {
  const storageKey = `sentinel_view_mode_${moduleKey}`;

  const [viewMode, setViewModeState] = useState<'grid' | 'table'>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === 'grid' || saved === 'table') {
        return saved;
      }
    } catch {
      // Ignore localStorage access errors (e.g., private mode)
    }
    return defaultMode;
  });

  const setViewMode = (mode: 'grid' | 'table') => {
    setViewModeState(mode);
    try {
      localStorage.setItem(storageKey, mode);
    } catch {
      // Ignore localStorage write errors
    }
  };

  return [viewMode, setViewMode];
}

export default usePersistentViewMode;

export function usePersistentDensity(
  moduleKey: string,
  defaultDensity: 'compact' | 'comfortable' = 'compact'
): ['compact' | 'comfortable', (density: 'compact' | 'comfortable') => void] {
  const storageKey = `sentinel_table_density_${moduleKey}`;

  const [density, setDensityState] = useState<'compact' | 'comfortable'>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === 'compact' || saved === 'comfortable') {
        return saved;
      }
    } catch {
      // Ignore localStorage access errors
    }
    return defaultDensity;
  });

  const setDensity = (next: 'compact' | 'comfortable') => {
    setDensityState(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Ignore localStorage write errors
    }
  };

  return [density, setDensity];
}
