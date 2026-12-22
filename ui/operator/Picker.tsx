// Pick a verse by hand when speech did not catch it, or caught the wrong one:
// a book dropdown that completes as you type, then chapter and verse text fields.
// Several verses: a range in the verse field ("16-18") or a last verse in the "to" field.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import type { VerseRef } from '../../parser/shared/types';
import { book as bookInfo, canonicalCounts } from '../../parser/shared/books';
import { filterBooks, parseVerses } from './pick';

/** Fills the fields from outside, e.g. "Wrong verse? Pick it…". A new nonce re-applies the same values. */
export type PickerFill = { ref: VerseRef; nonce: number };

export function VersePicker({
  bookInputRef,
  fill,
  onPick,
}: {
  bookInputRef: RefObject<HTMLInputElement | null>;
  fill: PickerFill | null;
  onPick: (ref: VerseRef) => void;
}) {
  const [bookText, setBookText] = useState('');
  const [bookId, setBookId] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [chapter, setChapter] = useState('');
  const [verse, setVerse] = useState('');
  const [toVerse, setToVerse] = useState('');
  const [error, setError] = useState('');
  const chapterRef = useRef<HTMLInputElement>(null);
  const verseRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** The chosen book, readable at once: choosing moves focus, and the blur that causes must not re-choose. */
  const chosenRef = useRef<number | null>(null);

  const b = bookId ? bookInfo(bookId) : null;
  const matches = useMemo(() => filterBooks(bookId ? '' : bookText), [bookId, bookText]);
  const chapterCount = b ? canonicalCounts.chapters(b.id) : 0;
  const chapterNum = Number(chapter);
  const verseCount = b && chapter && Number.isInteger(chapterNum) ? canonicalCounts.verses(b.id, chapterNum) : 0;

  // A new fill from outside replaces the fields (adjusted during render, as React recommends).
  const [appliedFill, setAppliedFill] = useState<PickerFill | null>(null);
  if (fill && fill !== appliedFill) {
    const { ref } = fill;
    setAppliedFill(fill);
    setBookId(ref.book);
    setBookText(bookInfo(ref.book).name);
    setChapter(String(ref.chapter));
    setVerse(String(ref.verseStart));
    setToVerse(ref.verseEnd > ref.verseStart ? String(ref.verseEnd) : '');
    setError('');
    setOpen(false);
  }
  useEffect(() => {
    if (!fill) return;
    chosenRef.current = fill.ref.book;
    verseRef.current?.focus();
    verseRef.current?.select();
  }, [fill]);

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const chooseBook = (id: number, moveOn: boolean) => {
    const info = bookInfo(id);
    if (bookId !== id) setChapter(info.chapters === 1 ? '1' : '');
    chosenRef.current = id;
    setBookId(id);
    setBookText(info.name);
    setOpen(false);
    setError('');
    if (moveOn) {
      const next = info.chapters === 1 ? verseRef.current : chapterRef.current;
      next?.focus();
      next?.select();
    }
  };

  const submit = () => {
    if (!b) {
      if (matches[0] && bookText.trim()) chooseBook(matches[0].id, true);
      else {
        setError('Choose a book.');
        bookInputRef.current?.focus();
      }
      return;
    }
    if (!Number.isInteger(chapterNum) || chapterNum < 1 || chapterNum > chapterCount) {
      setError(`${b.name} has chapters 1–${chapterCount}.`);
      chapterRef.current?.focus();
      return;
    }
    const range = parseVerses(verse, verseCount);
    if (!range) {
      setError(verse.trim() ? `${b.name} ${chapterNum} has verses 1–${verseCount}.` : 'Type a verse.');
      verseRef.current?.focus();
      return;
    }
    let end = range.end;
    if (toVerse.trim()) {
      const to = Number(toVerse.trim());
      if (!Number.isInteger(to) || to < range.start || to > verseCount) {
        setError(`"To" must be a verse from ${range.start} to ${verseCount}.`);
        return;
      }
      end = to;
    }
    setError('');
    onPick({ book: b.id, chapter: chapterNum, verseStart: range.start, verseEnd: end });
    setVerse('');
    setToVerse('');
    (document.activeElement as HTMLElement | null)?.blur();
  };

  /** Enter in any field shows the verse; the window's own Enter shortcut must not fire as well. */
  const enterSubmits = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      submit();
    }
  };

  return (
    <form
      className="picker-row"
      data-tutorial="find"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      aria-label="Pick a verse"
    >
      <div className="combo">
        <input
          ref={bookInputRef}
          value={bookText}
          placeholder="Book — start typing"
          aria-label="Book"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls="book-list"
          onFocus={(e) => {
            e.target.select();
            setOpen(true);
            setActive(0);
          }}
          onChange={(e) => {
            setBookText(e.target.value);
            chosenRef.current = null;
            setBookId(null);
            setOpen(true);
            setActive(0);
          }}
          onBlur={() => {
            // Leaving the field with text typed takes the best match.
            if (chosenRef.current === null && bookText.trim() && matches[0]) chooseBook(matches[0].id, false);
            setOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive((a) => Math.min(Math.max(a + step, 0), Math.max(matches.length - 1, 0)));
            } else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey && open && bookText.trim() && !bookId)) {
              const m = matches[active] ?? matches[0];
              if (open && m) {
                e.preventDefault();
                e.stopPropagation();
                chooseBook(m.id, true);
              } else enterSubmits(e);
            } else if (e.key === 'Escape' && open) {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {open && matches.length > 0 && (
          <ul id="book-list" role="listbox" ref={listRef} className="combo-list">
            {matches.map((m, i) => (
              <li
                key={m.id}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : ''}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep focus in the field until a book is chosen
                  chooseBook(m.id, true);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <span>{m.name}</span>
                <span className="ko">{m.ko}</span>
              </li>
            ))}
          </ul>
        )}
        {open && matches.length === 0 && <div className="combo-list none">No book matches “{bookText}”.</div>}
      </div>
      <input
        ref={chapterRef}
        className="num"
        value={chapter}
        inputMode="numeric"
        placeholder={b ? `Chapter 1–${chapterCount}` : 'Chapter'}
        aria-label="Chapter"
        onFocus={(e) => e.target.select()}
        onChange={(e) => setChapter(e.target.value.replace(/[^\d]/g, ''))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !verse.trim()) {
            e.preventDefault();
            e.stopPropagation();
            verseRef.current?.focus();
          } else enterSubmits(e);
        }}
      />
      <span className="sep">:</span>
      <input
        ref={verseRef}
        className="num"
        value={verse}
        inputMode="numeric"
        placeholder={verseCount ? `Verse 1–${verseCount}` : 'Verse'}
        aria-label="Verse, or a range like 16-18"
        onFocus={(e) => e.target.select()}
        onChange={(e) => setVerse(e.target.value.replace(/[^\d\s\-–~]/g, ''))}
        onKeyDown={enterSubmits}
      />
      <span className="sep">to</span>
      <input
        className="num"
        value={toVerse}
        inputMode="numeric"
        placeholder="Last verse"
        aria-label="Last verse (optional)"
        title="Optional: the last verse, to show several verses"
        onFocus={(e) => e.target.select()}
        onChange={(e) => setToVerse(e.target.value.replace(/[^\d]/g, ''))}
        onKeyDown={enterSubmits}
      />
      <button type="submit" className="primary">
        Show
      </button>
      {error && (
        <p className="picker-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
