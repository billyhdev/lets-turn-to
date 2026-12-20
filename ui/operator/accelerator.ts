// Recording and showing the hide shortcut (Electron accelerator syntax).

/** Turns a key press into an Electron accelerator such as CommandOrControl+Shift+H. Null for a lone modifier. */
export function acceleratorFromKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): string | null {
  if (['Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'Fn'].includes(e.key)) return null;
  const named: Record<string, string> = {
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', ' ': 'Space', Escape: 'Escape', Enter: 'Return',
    PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
  };
  let key = named[e.key];
  if (!key && /^F\d{1,2}$/.test(e.key)) key = e.key;
  // e.code is the physical key, so Option or Shift do not turn H into ˙ or a capital.
  if (!key && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  if (!key && /^Digit\d$/.test(e.code)) key = e.code.slice(5);
  if (!key) return null;
  const mods = [e.metaKey ? 'CommandOrControl' : e.ctrlKey ? 'Control' : '', e.metaKey && e.ctrlKey ? 'Control' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''];
  return [...mods.filter(Boolean), key].join('+');
}

/** How an accelerator reads on a Mac keyboard, e.g. ⌘⇧H. */
export function showAccelerator(a: string): string {
  const sym: Record<string, string> = { CommandOrControl: '⌘', Command: '⌘', Control: '⌃', Alt: '⌥', Option: '⌥', Shift: '⇧' };
  return a
    .split('+')
    .map((p) => sym[p] ?? p)
    .join('');
}
