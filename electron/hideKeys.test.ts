import { describe, expect, it } from 'vitest';
import { HideKeys, type ShortcutApi } from './hideKeys';

function fake(taken: string[] = []) {
  const registered = new Map<string, () => void>();
  const api: ShortcutApi = {
    register: (a, cb) => {
      if (a === 'Bad+') throw new Error('bad accelerator');
      if (taken.includes(a) || registered.has(a)) return false;
      registered.set(a, cb);
      return true;
    },
    unregister: (a) => void registered.delete(a),
  };
  let hides = 0;
  const clicks: string[] = [];
  const problems: string[] = [];
  const keys = new HideKeys({
    shortcuts: api,
    onHide: () => hides++,
    onClicker: (d) => clicks.push(d),
    onProblem: (m) => problems.push(m),
  });
  return { keys, registered, press: (a: string) => registered.get(a)?.(), hides: () => hides, clicks, problems };
}

describe('HideKeys', () => {
  it('claims the clicker keys only while a verse is on screen', () => {
    const f = fake();
    f.keys.configure('clicker', 'CommandOrControl+Shift+H');
    expect([...f.registered.keys()]).toEqual(['CommandOrControl+Shift+H']);
    f.keys.sync(true);
    expect([...f.registered.keys()].sort()).toEqual(['CommandOrControl+Shift+H', 'PageDown', 'PageUp']);
    f.press('PageDown');
    f.press('PageUp');
    expect(f.clicks).toEqual(['forward', 'back']);
    f.keys.sync(false);
    expect([...f.registered.keys()]).toEqual(['CommandOrControl+Shift+H']);
  });

  it('the emergency shortcut always works', () => {
    const f = fake();
    f.keys.configure('shortcut', 'CommandOrControl+Shift+H');
    f.keys.sync(true);
    expect([...f.registered.keys()]).toEqual(['CommandOrControl+Shift+H']);
    f.press('CommandOrControl+Shift+H');
    expect(f.hides()).toBe(1);
  });

  it('switching the setting while a verse shows swaps the keys at once', () => {
    const f = fake();
    f.keys.configure('clicker', '');
    f.keys.sync(true);
    f.keys.configure('clickerArrows', '');
    expect([...f.registered.keys()].sort()).toEqual(['Down', 'Left', 'PageDown', 'PageUp', 'Right', 'Up']);
    f.keys.configure('shortcut', '');
    expect(f.registered.size).toBe(0);
  });

  it('changes the emergency shortcut and reports one that cannot be registered', () => {
    const f = fake(['Alt+X']);
    f.keys.configure('clicker', 'CommandOrControl+Shift+H');
    f.keys.configure('clicker', 'Alt+X');
    expect(f.registered.has('CommandOrControl+Shift+H')).toBe(false);
    expect(f.problems).toHaveLength(1);
    f.keys.configure('clicker', 'Bad+');
    expect(f.problems).toHaveLength(2);
    f.keys.configure('clicker', 'Control+F1');
    expect([...f.registered.keys()]).toEqual(['Control+F1']);
  });

  it('arrow keys map to forward and back', () => {
    const f = fake();
    f.keys.configure('clickerArrows', '');
    f.keys.sync(true);
    for (const k of ['Right', 'Down', 'Left', 'Up']) f.press(k);
    expect(f.clicks).toEqual(['forward', 'forward', 'back', 'back']);
  });

  it('skips a clicker key another app holds, and keeps the rest', () => {
    const f = fake(['PageUp']);
    f.keys.configure('clicker', '');
    f.keys.sync(true);
    expect(f.keys.active).toEqual(['PageDown']);
  });
});
