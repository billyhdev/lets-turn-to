// The single source of truth, broadcast to both windows. Shared with the UI as types only.

import type { Confidence, VerseRef } from '../parser/shared/types';

export type CardText = {
  lang: 'en' | 'ko';
  translation: string; // code, e.g. 'WEB'
  translationName: string; // display name, e.g. '개역한글'
  /** label: shown instead of the number when verses are joined, e.g. "16–18" (The Message). */
  verses: { verse: number; text: string; label?: string }[];
  /** API.Bible text only: still being fetched. The projector shows nothing until it arrives. */
  loading?: boolean;
  /** The credit or copyright notice shown under the verse: every API.Bible text, and 개역한글. */
  notice?: string;
  /** API.Bible text only: footnotes, for the control window. */
  footnotes?: { verse: number; text: string }[];
  /** API.Bible text only: token reported to FUMS each time this text is displayed. */
  fumsToken?: string;
};

export type Card = {
  ref: VerseRef;
  /** "John 3:16" and "요한복음 3:16" */
  label: { en: string; ko: string };
  texts: CardText[]; // in the chosen on-screen order
  heardAs: string;
  confidence: Confidence;
};

export type EngineStatus = 'off' | 'connecting' | 'live' | 'reconnecting' | 'error';

export type AppState = {
  listening: boolean;
  engineStatus: EngineStatus;
  mode: 'auto' | 'ask';
  translations: string[]; // codes shown on screen, top to bottom, e.g. ['WEB', 'KRV']
  transcriptTail: string; // last ~200 characters
  context: { book: number; chapter: number | null } | null;
  pending: Card | null;
  live: (Card & { page: number; pages: number; shownAt: number }) | null; // shownAt: when it went live, to tell displays apart
  blanked: boolean;
  history: VerseRef[]; // most recent first, max 20
  notices: string[]; // newest last, max 5
  inputLevel: number; // 0..1, for the meter
  outputDisplayMissing: boolean;
  /** Why the app can't hear the sermon, and what to do. Shown as a banner in the control window. */
  listenProblem: string | null;
  /** Why Start listening had no Deepgram key to use: none is saved, or the saved one can't be opened. */
  keyProblem: 'missing' | 'locked' | null;
  /** The version that is running, such as "0.4.2". */
  appVersion: string;
  update: UpdateState;
  /** The operator pressed "Later", so the update window stays away. Settings still shows the update. */
  updateDismissed: boolean;
};

export type UpdateState = {
  /** idle: nothing to tell. downloading: the operator asked for it; a download by itself in the background stays "available". */
  phase: 'idle' | 'checking' | 'upToDate' | 'failed' | 'available' | 'downloading' | 'downloadFailed' | 'ready';
  /** The newer version, such as "0.5.0". */
  version: string | null;
  /** How much is downloaded, 0 to 100. */
  percent: number;
  /** False where the app can't replace itself (Macs), so the operator downloads it from the website. */
  canInstall: boolean;
};

export const initialState = (): AppState => ({
  listening: false,
  engineStatus: 'off',
  mode: 'auto',
  translations: ['WEB', 'KRV'],
  transcriptTail: '',
  context: null,
  pending: null,
  live: null,
  blanked: false,
  history: [],
  notices: [],
  inputLevel: 0,
  outputDisplayMissing: false,
  listenProblem: null,
  keyProblem: null,
  appVersion: '',
  update: { phase: 'idle', version: null, percent: 0, canInstall: false },
  updateDismissed: false,
});

/** Messages from the windows to the main process. */
export type UiCommand =
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'setMode'; mode: 'auto' | 'ask' }
  | { type: 'lookup'; text: string }
  | { type: 'showRef'; ref: VerseRef }
  | { type: 'show' }
  | { type: 'dismiss' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'blank' }
  | { type: 'clear' }
  | { type: 'showHistory'; index: number }
  | { type: 'setTranslations'; codes: string[] }
  | { type: 'testOutput' }
  | { type: 'pages'; pages: number; pageStarts: number[] }
  | { type: 'level'; level: number }
  | { type: 'micFailed'; message: string }
  | { type: 'dismissUpdate' }
  | { type: 'checkForUpdate' }
  | { type: 'installUpdate' }
  | { type: 'cancelUpdate' }
  | { type: 'restartToUpdate' };
