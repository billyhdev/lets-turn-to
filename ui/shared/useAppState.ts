import { useEffect, useState } from 'react';
import type { AppState } from './api';

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => window.stv.onState((s) => setState(structuredClone(s))), []);
  return state;
}
