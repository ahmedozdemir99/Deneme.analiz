import { useCallback, useState } from 'react';

/** UI only: no student, exam, or sign-in information is saved with these preferences. */
export function useViewPreference<T extends string>(scope: string, choices: readonly T[], fallback: T) {
  const key = `deneme-view-v1:${scope}`;
  const [value, setValue] = useState<T>(() => {
    for (const kind of ['sessionStorage', 'localStorage'] as const) {
      try {
        const stored = window[kind].getItem(key);
        const allowed = choices.find(choice => choice === stored);
        if (allowed !== undefined) return allowed;
      } catch { /* Storage may be disabled or full. */ }
    }
    return fallback;
  });

  const select = useCallback((next: T) => {
    setValue(next);
    for (const kind of ['sessionStorage', 'localStorage'] as const) {
      try { window[kind].setItem(key, next); } catch { /* Keep the in-memory selection. */ }
    }
  }, [key]);

  return [value, select] as const;
}
