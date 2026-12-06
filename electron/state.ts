// The single source of truth, broadcast to both windows. Shared with the UI as types only.

import type { Confidence, VerseRef } from '../parser/shared/types';

export type CardText = {
  lang: 'en' | 'ko';
  translation: string; // code, e.g. 'WEB'
  translationName: string; // display name, e.g. '개역한글'
  verses: { verse: number; text: string }[];
};

export type Card = {
  ref: VerseRef;
  /** "John 3:16" and "요한복음 3:16" */
  label: { en: string; ko: string };
  texts: CardText[]; // English first, Korean beneath when available
  heardAs: string;
  confidence: Confidence;
};

export type EngineStatus = 'off' | 'connecting' | 'live' | 'reconnecting' | 'error';

export type AppState = {
  listening: boolean;
  engineStatus: EngineStatus;
  mode: 'auto' | 'ask';
  translation: string; // primary (English) code
  secondary: string | null; // Korean code, or null for none
  transcriptTail: string; // last ~200 characters
  context: { book: number; chapter: number } | null;
  pending: Card | null;
  live: (Card & { page: number; pages: number }) | null;
  blanked: boolean;
  history: VerseRef[]; // most recent first, max 20
  notices: string[]; // newest last, max 5
  inputLevel: number; // 0..1, for the meter
  outputDisplayMissing: boolean;
};

export const initialState = (): AppState => ({
  listening: false,
  engineStatus: 'off',
  mode: 'auto',
  translation: 'WEB',
  secondary: 'KRV',
  transcriptTail: '',
  context: null,
  pending: null,
  live: null,
  blanked: false,
  history: [],
  notices: [],
  inputLevel: 0,
  outputDisplayMissing: false,
});

/** Messages from the windows to the main process. */
export type UiCommand =
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'setMode'; mode: 'auto' | 'ask' }
  | { type: 'lookup'; text: string }
  | { type: 'show' }
  | { type: 'dismiss' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'blank' }
  | { type: 'clear' }
  | { type: 'showHistory'; index: number }
  | { type: 'setTranslation'; primary: string; secondary: string | null }
  | { type: 'testOutput' }
  | { type: 'pages'; pages: number; pageStarts: number[] }
  | { type: 'level'; level: number };
