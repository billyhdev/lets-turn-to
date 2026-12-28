import type { VoiceCommands } from './commands';
// Types shared by every language pack, the controller and the UI.
// Nothing in parser/ may import Electron, Node or the DOM.

export type VerseRef = { book: number; chapter: number; verseStart: number; verseEnd: number };

export type Token = {
  text: string;
  num?: number;
  startMs: number;
  endMs: number;
  final: boolean;
  /** Id of the paused segment the word belongs to (segments end at speech_final). */
  segment?: number;
  /** True once the speaker has paused after this segment. */
  segmentClosed?: boolean;
  /** Number of words in the whole paused segment, once it has closed. */
  segmentSize?: number;
};

export type Confidence = 'high' | 'low';

export type Intent =
  | { kind: 'reference'; ref: VerseRef; confidence: Confidence; heardAs: string; startMs: number; endMs: number }
  // The place turned to, without a verse. chapter is null when only the book was named, and both are null when a
  // book was named but not one we can tell: nothing may be looked up in the book before it.
  | { kind: 'context'; book: number | null; chapter: number | null; confidence: Confidence; startMs: number; endMs: number }
  | { kind: 'navigate'; action: 'next' | 'previous'; startMs: number; endMs: number }
  | { kind: 'verseInContext'; book: number; chapter: number; verseStart: number; verseEnd: number; confidence: Confidence; heardAs: string; startMs: number; endMs: number }
  | { kind: 'correction'; replacement: Intent; startMs: number; endMs: number };

export type ParserContext = {
  book: number | null;
  chapter: number | null;
  lastVerse: number | null;
  /** True when the context came from a low-confidence (unconfirmed) reference; verses in it stay low. */
  low?: boolean;
  /** Spoken command phrases (Settings); the built-in defaults when absent. */
  commands?: Pick<VoiceCommands, 'nextVerse' | 'previousVerse' | 'correction'>;
};

/** Chapter and verse counts, so the parser can validate without touching SQLite. */
export interface Counts {
  /** Number of chapters in the book, or 0 if the book is unknown. */
  chapters(book: number): number;
  /** Number of verses in the chapter, or 0 if the chapter does not exist. */
  verses(book: number, chapter: number): number;
}

/** The rolling transcript window handed to a language pack. */
export type TranscriptWindow = Token[];

export interface LanguagePack {
  code: 'en' | 'ko';
  keyterms: string[];
  parse(window: TranscriptWindow, ctx: ParserContext, bible: Counts): Intent[];
  formatReference(ref: VerseRef): string;
  /** The transcript as the operator should see it, when that differs from the engine's words. */
  showTranscript?(text: string): string;
}
