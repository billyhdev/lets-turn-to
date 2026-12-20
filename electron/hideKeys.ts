// Keys that hide the verse on the projector: the clicker (by default) and the always-on emergency shortcut.
//
// A presentation clicker is a tiny keyboard: most send Page Down / Page Up, some send the arrow keys.
// The slideshow has focus (the overlay never takes it), so these keys are caught with global shortcuts.
// A global shortcut swallows the key, so the clicker keys are only claimed while a verse is on the
// projector. Forward keys turn the passage's pages and hide it after the last one; back keys go back a
// page and hide it from the first. Once it is hidden the keys are released and reach the slides as usual.

export type HideWith = 'clicker' | 'clickerArrows' | 'shortcut';

export const HIDE_WITH_KEYS: Record<HideWith, string[]> = {
  clicker: ['PageDown', 'PageUp'],
  clickerArrows: ['PageDown', 'PageUp', 'Right', 'Left', 'Down', 'Up'],
  shortcut: [],
};

const BACK_KEYS = new Set(['PageUp', 'Left', 'Up']);

/** The minimal part of Electron's globalShortcut used here, so this can be tested without Electron. */
export type ShortcutApi = {
  register: (accelerator: string, callback: () => void) => boolean;
  unregister: (accelerator: string) => void;
};

export type HideKeysOptions = {
  shortcuts: ShortcutApi;
  /** The emergency shortcut: hide at once. */
  onHide: () => void;
  /** A clicker key: forward turns the page or hides after the last; back goes back a page or hides. */
  onClicker: (direction: 'forward' | 'back') => void;
  onProblem: (message: string) => void;
};

export class HideKeys {
  private hideWith: HideWith = 'clicker';
  private emergency = '';
  private claimed: string[] = []; // clicker keys registered right now
  private onScreen = false;

  constructor(private readonly o: HideKeysOptions) {}

  /** Applies the settings now: the emergency shortcut is re-registered, the clicker keys follow the verse. */
  configure(hideWith: HideWith, emergencyShortcut: string): void {
    const nextHideWith = HIDE_WITH_KEYS[hideWith] ? hideWith : 'clicker';
    const nextEmergency = emergencyShortcut.trim();
    if (nextEmergency !== this.emergency) {
      if (this.emergency) this.o.shortcuts.unregister(this.emergency);
      this.emergency = '';
      if (nextEmergency) {
        if (this.tryRegister(nextEmergency)) this.emergency = nextEmergency;
        else this.o.onProblem(`Could not register the hide shortcut ${nextEmergency}. Another app may be using it.`);
      }
    }
    if (nextHideWith !== this.hideWith) {
      this.release();
      this.hideWith = nextHideWith;
      this.sync(this.onScreen);
    }
  }

  /** Call on every state change: claims the clicker keys while a verse is on the projector, releases them after. */
  sync(verseOnScreen: boolean): void {
    this.onScreen = verseOnScreen;
    if (verseOnScreen && this.claimed.length === 0) this.claim();
    else if (!verseOnScreen && this.claimed.length > 0) this.release();
  }

  private claim(): void {
    for (const key of HIDE_WITH_KEYS[this.hideWith]) {
      if (key === this.emergency) continue;
      const direction = BACK_KEYS.has(key) ? 'back' : 'forward';
      if (this.tryRegister(key, () => this.o.onClicker(direction))) this.claimed.push(key);
    }
  }

  private tryRegister(accelerator: string, callback: () => void = () => this.o.onHide()): boolean {
    try {
      return this.o.shortcuts.register(accelerator, callback);
    } catch {
      return false; // Electron throws on an accelerator it cannot parse
    }
  }

  private release(): void {
    for (const key of this.claimed) this.o.shortcuts.unregister(key);
    this.claimed = [];
  }

  /** Clicker keys registered right now (for tests). */
  get active(): readonly string[] {
    return this.claimed;
  }
}
