// Projector overlay. Fully transparent until a verse is live; then a dark scrim over the slide
// with the bilingual card centred. Auto-fits text and pages at verse boundaries.

import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import type { AppState, Card, Settings } from '../shared/api';
import { backgroundDim, useBackgroundImage } from '../shared/background';
import { useAppState } from '../shared/useAppState';

type LiveCard = NonNullable<AppState['live']>;
type Layout = { pages: number[][]; sizes: number[] }; // verse numbers per page, font px per page

const DEFAULT_FADE_MS = 250;

export function Output() {
  const state = useAppState();
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    void window.stv.getSettings().then(setSettings);
    window.stv.onSettings(setSettings);
  }, []);

  // Wait until every API.Bible text has arrived, so a card never appears half filled.
  const live = state?.live && !state.live.texts.some((t) => t.loading) ? state.live : null;
  const layout = useLayout(live, settings);
  const key = live ? `${live.label.en}|${live.texts.map((t) => t.translation).join(',')}` : '';

  // Report pages back so the operator's Next and read-along can step through them.
  const reported = useRef('');
  useEffect(() => {
    if (!live || !layout) return;
    const sig = `${key}:${layout.pages.length}`;
    if (reported.current === sig) return;
    reported.current = sig;
    window.stv.send({ type: 'pages', pages: layout.pages.length, pageStarts: layout.pages.map((p) => p[0]!) });
  }, [key, layout, live]);

  const pageIdx = live && layout ? Math.min(live.page, layout.pages.length) - 1 : 0;
  const visible = live && layout ? { card: live, verses: layout.pages[pageIdx]!, size: layout.sizes[pageIdx]!, page: pageIdx + 1, pages: layout.pages.length } : null;
  const shownKey = visible ? `${key}#${visible.page}` : '';
  const fadeMs = settings && Number.isFinite(settings.fadeMs) && settings.fadeMs >= 0 ? settings.fadeMs : DEFAULT_FADE_MS;
  const fading = useFadeOut(visible, shownKey, fadeMs);

  const { url: picture } = useBackgroundImage(settings?.backgroundImage);

  if (!state || !settings) return null;
  // A picture covers the slides completely, darkened for the white text; without one, a see-through colour.
  const dim = `rgba(0, 0, 0, ${backgroundDim(settings.backgroundDim)})`;
  const scrim: CSSProperties = picture
    ? { background: `linear-gradient(${dim}, ${dim}), url("${picture}") center / cover no-repeat ${settings.background}` }
    : { background: hexToRgba(settings.background, settings.scrimOpacity) };

  return (
    <div className={picture ? 'stage on-picture' : 'stage'} style={{ '--fade': `${fadeMs}ms` } as CSSProperties}>
      {state.blanked && <div className="blank" />}
      {!state.blanked && (visible || fading) && <div className={`scrim ${visible ? 'in' : 'out'}`} style={scrim} />}
      {!state.blanked && fading && <CardFace key={`out-${fading.key}`} {...fading.v} className="out" />}
      {!state.blanked && visible && <CardFace key={shownKey} {...visible} className="in" />}
    </div>
  );
}

type Visible = { card: LiveCard; verses: number[]; size: number; page: number; pages: number };

function CardFace({ card, verses, size, page, pages, className }: Visible & { className: string }) {
  const hasKo = card.texts.some((t) => t.lang === 'ko');
  return (
    <div className={`card ${className}`} style={{ fontSize: size }}>
      <CardBody card={card} verses={verses} />
      <div className="reference">
        <span>{card.label.en}</span>
        {hasKo && <span className="ko"> · {card.label.ko}</span>}
        <span className="translations">{card.texts.map((t) => t.translationName).join(' · ')}</span>
        {pages > 1 && (
          <span className="pager">
            {page}/{pages}
          </span>
        )}
      </div>
      {card.texts.some((t) => t.notice) && (
        <div className="notice">
          {card.texts
            .filter((t) => t.notice)
            .map((t) => (
              <div key={t.translation}>{t.notice}</div>
            ))}
        </div>
      )}
    </div>
  );
}

function CardBody({ card, verses }: { card: Card; verses: number[] }) {
  const set = new Set(verses);
  const multi = card.ref.verseEnd > card.ref.verseStart;
  return (
    <>
      {card.texts.map((t, i) => (
        <div key={t.translation}>
          {i > 0 && <hr />}
          <p className={`text ${t.lang}`} lang={t.lang}>
            {t.verses
              .filter((v) => set.has(v.verse))
              .map((v) => (
                <span key={v.verse}>
                  {(multi || v.label) && <sup>{v.label ?? v.verse}</sup>}
                  {v.text}{' '}
                </span>
              ))}
          </p>
        </div>
      ))}
    </>
  );
}

/** Keeps the previous card on screen for one fade after it changes or disappears. */
function useFadeOut(v: Visible | null, key: string, fadeMs: number): { v: Visible; key: string } | null {
  const prev = useRef<{ v: Visible; key: string } | null>(null);
  const [fading, setFading] = useState<{ v: Visible; key: string } | null>(null);
  useEffect(() => {
    const old = prev.current;
    prev.current = v ? { v, key } : null;
    if (old && old.key !== key) {
      setFading(old);
      const t = setTimeout(() => setFading(null), fadeMs);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [key, v, fadeMs]);
  return fading;
}

/**
 * Auto-fit: start at the configured size and step down until the passage fits.
 * Below the minimum size, split into pages at verse boundaries (same verses in every language),
 * then fit each page on its own.
 */
function useLayout(live: LiveCard | null, settings: Settings | null): Layout | null {
  const fontsReady = useFontsReady();
  const sig = live ? `${live.label.en}|${live.texts.map((t) => t.translation).join(',')}` : '';
  const fontSize = settings?.fontSize;
  const minFontSize = settings?.minFontSize;
  return useMemo(
    () => (live && fontSize && minFontSize ? computeLayout(live, fontSize, minFontSize) : null),
    // Recompute when the passage, the sizes or the fonts change; live's identity changes on every broadcast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig, fontSize, minFontSize, fontsReady],
  );
}

function useFontsReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void document.fonts.ready.then(() => setReady(true));
  }, []);
  return ready;
}

let measurerEl: HTMLDivElement | null = null;
function measurer(): HTMLDivElement {
  if (!measurerEl) {
    measurerEl = document.createElement('div');
    measurerEl.className = 'card measure';
    document.body.appendChild(measurerEl);
  }
  return measurerEl;
}

function computeLayout(live: LiveCard, fontSize: number, minFontSize: number): Layout {
  const el = measurer();
  const scale = window.innerHeight / 1080;
  const max = Math.round(fontSize * scale);
  const min = Math.round(minFontSize * scale);
  const verseNums = live.texts[0]?.verses.map((v) => v.verse) ?? [];
  const fits = (verses: number[], size: number) => {
    el.style.fontSize = `${size}px`;
    el.innerHTML = renderHtml(live, verses);
    return el.scrollHeight <= el.clientHeight + 1;
  };
  const bestSize = (verses: number[]) => {
    for (let s = max; s >= min; s -= 2) if (fits(verses, s)) return s;
    return null;
  };
  const whole = bestSize(verseNums);
  if (whole !== null || verseNums.length <= 1) return { pages: [verseNums], sizes: [whole ?? min] };
  const pages: number[][] = [];
  let cur: number[] = [];
  for (const v of verseNums) {
    const next = [...cur, v];
    if (cur.length && !fits(next, min)) {
      pages.push(cur);
      cur = [v];
    } else cur = next;
  }
  if (cur.length) pages.push(cur);
  const balanced = balance(live, verseNums, pages.length, (v) => fits(v, min));
  const final = balanced ?? pages;
  return { pages: final, sizes: final.map((p) => bestSize(p) ?? min) };
}

/** Re-splits into n pages of similar length (by characters), if every page still fits. */
function balance(live: LiveCard, verseNums: number[], n: number, fits: (v: number[]) => boolean): number[][] | null {
  const len = new Map<number, number>();
  for (const t of live.texts) for (const v of t.verses) len.set(v.verse, (len.get(v.verse) ?? 0) + v.text.length);
  const total = verseNums.reduce((a, v) => a + (len.get(v) ?? 0), 0);
  const pages: number[][] = [];
  let cur: number[] = [];
  let acc = 0;
  for (const [i, v] of verseNums.entries()) {
    cur.push(v);
    acc += len.get(v) ?? 0;
    const left = verseNums.length - i - 1;
    if (pages.length < n - 1 && left > 0 && acc >= (total * (pages.length + 1)) / n) {
      pages.push(cur);
      cur = [];
    }
  }
  if (cur.length) pages.push(cur);
  return pages.length === n && pages.every(fits) ? pages : null;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Same markup as CardFace, for measuring. */
function renderHtml(card: Card, verses: number[]): string {
  const set = new Set(verses);
  const multi = card.ref.verseEnd > card.ref.verseStart;
  const body = card.texts
    .map(
      (t, i) =>
        `<div>${i > 0 ? '<hr/>' : ''}<p class="text ${t.lang}" lang="${t.lang}">${t.verses
          .filter((v) => set.has(v.verse))
          .map((v) => `<span>${multi || v.label ? `<sup>${esc(v.label ?? String(v.verse))}</sup>` : ''}${esc(v.text)} </span>`)
          .join('')}</p></div>`,
    )
    .join('');
  return `${body}<div class="reference"><span>${esc(card.label.en)}</span><span class="translations">x</span></div>`;
}

function hexToRgba(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return `rgba(0,0,0,${a})`;
  return `rgba(${parseInt(m[1]!, 16)},${parseInt(m[2]!, 16)},${parseInt(m[3]!, 16)},${a})`;
}
