import { useEffect, useState } from 'react';

export const DEFAULT_BACKGROUND_DIM = 0.5;

export const backgroundUrl = (name: string): string => `stv-background://image/${name}`;

/** 0 (picture as it is) to 1 (black). */
export function backgroundDim(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_BACKGROUND_DIM;
}

/**
 * The picture's URL once it has loaded and decoded, so it never pops in halfway through a fade.
 * Null when there is none or it cannot be shown: the plain colour is used instead.
 */
export function useBackgroundImage(name: string | null | undefined): { url: string | null; failed: boolean } {
  const [result, setResult] = useState<{ name: string; ok: boolean; image: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!name) return;
    let cancelled = false;
    const image = new Image();
    image.src = backgroundUrl(name);
    image.decode().then(
      () => !cancelled && setResult({ name, ok: true, image }), // holding the element keeps it in memory
      () => !cancelled && setResult({ name, ok: false, image }),
    );
    return () => {
      cancelled = true;
    };
  }, [name]);
  const current = name && result?.name === name ? result : null;
  return { url: current?.ok ? backgroundUrl(current.name) : null, failed: current?.ok === false };
}
