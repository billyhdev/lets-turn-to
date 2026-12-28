import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TUTORIAL, placeCard, spotlight } from './tutorialSteps';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const view = { width: 1100, height: 760 };
const card = { width: 340, height: 220 };

describe('tutorial steps', () => {
  it('only points at parts of the window that exist', () => {
    const windowSource = read('./App.tsx') + read('./Picker.tsx');
    const settingsSource = read('./Settings.tsx') + read('./Updates.tsx');
    for (const step of TUTORIAL) {
      if (!step.target) continue;
      const source = step.tab ? settingsSource : windowSource;
      // Voice commands are drawn from a list, so that name is not a plain attribute.
      const marked = source.includes(`data-tutorial="${step.target}"`) || new RegExp(`data-tutorial=\\{[^}]*'${step.target}'`).test(source);
      expect(marked, `${step.title}: ${step.target}`).toBe(true);
    }
  });
  it('visits every Settings tab', () => {
    const ids = [...read('./Settings.tsx').matchAll(/\{ id: '(\w+)', label:/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(TUTORIAL.flatMap((s) => s.tab ?? []))).toEqual(new Set(ids));
  });
});

describe('spotlight', () => {
  it('covers several parts at once', () => {
    const boxes = [
      { left: 100, top: 100, width: 50, height: 20 },
      { left: 200, top: 90, width: 50, height: 20 },
    ];
    expect(spotlight(boxes, view, 0)).toEqual({ left: 100, top: 90, width: 150, height: 30 });
  });
  it('stays inside the window', () => {
    expect(spotlight([{ left: 0, top: -50, width: 2000, height: 2000 }], view)).toEqual({ left: 0, top: 0, ...view });
  });
  it('is empty when the part is missing, hidden or scrolled out of view', () => {
    expect(spotlight([], view)).toBeNull();
    expect(spotlight([{ left: 0, top: 0, width: 0, height: 0 }], view)).toBeNull();
    expect(spotlight([{ left: 10, top: 900, width: 50, height: 50 }], view)).toBeNull();
  });
});

describe('card position', () => {
  it('is centred with nothing to point at', () => {
    expect(placeCard(null, card, view)).toEqual({ left: 380, top: 270 });
  });
  it('never covers the highlighted part when there is room beside it', () => {
    const holes = [
      { left: 10, top: 8, width: 400, height: 40 }, // top left
      { left: 960, top: 8, width: 130, height: 40 }, // top right
      { left: 10, top: 100, width: 1080, height: 90 }, // full width
      { left: 10, top: 500, width: 1080, height: 200 }, // full width, low down
      { left: 560, top: 200, width: 530, height: 550 }, // right half
    ];
    for (const h of holes) {
      const c = placeCard(h, card, view);
      const apart = c.left >= h.left + h.width || c.left + card.width <= h.left || c.top >= h.top + h.height || c.top + card.height <= h.top;
      expect(apart, JSON.stringify(h)).toBe(true);
    }
  });
  it('stays in the window when the highlighted part fills it', () => {
    expect(placeCard({ left: 0, top: 0, ...view }, card, view)).toEqual({ left: 748, top: 528 });
  });
});
