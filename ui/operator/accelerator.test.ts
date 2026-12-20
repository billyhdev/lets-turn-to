import { describe, expect, it } from 'vitest';
import { acceleratorFromKey, showAccelerator } from './accelerator';

const k = (key: string, code: string, m: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {}) =>
  acceleratorFromKey({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...m });

describe('acceleratorFromKey', () => {
  it('records modifier combinations by physical key', () => {
    expect(k('H', 'KeyH', { metaKey: true, shiftKey: true })).toBe('CommandOrControl+Shift+H');
    expect(k('˙', 'KeyH', { altKey: true })).toBe('Alt+H');
    expect(k('ArrowRight', 'ArrowRight', { ctrlKey: true })).toBe('Control+Right');
    expect(k('F5', 'F5')).toBe('F5');
  });
  it('ignores a lone modifier', () => {
    expect(k('Shift', 'ShiftLeft', { shiftKey: true })).toBeNull();
  });
  it('shows Mac symbols', () => {
    expect(showAccelerator('CommandOrControl+Shift+H')).toBe('⌘⇧H');
  });
});
