// The guided tour: dims the window, highlights one part at a time and explains it on a card.
// Runs by itself until it is finished or skipped once, and again from the Tutorial button. The words are in tutorialSteps.ts.

import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TUTORIAL, type Box, placeCard, spotlight } from './tutorialSteps';
import { isTyping } from './typing';

type Layout = { hole: Box | null; card: { left: number; top: number } };

const targets = (name: string | undefined): Element[] =>
  name ? [...document.querySelectorAll(`[data-tutorial="${name}"]`)] : [];

const px = (b: Box): CSSProperties => ({ left: b.left, top: b.top, width: b.width, height: b.height });

/** The four areas around the highlighted part, or the whole window. They stop clicks reaching anything else. */
function covers(hole: Box | null): CSSProperties[] {
  if (!hole) return [{ inset: 0 }];
  return [
    { left: 0, right: 0, top: 0, height: hole.top },
    { left: 0, right: 0, top: hole.top + hole.height, bottom: 0 },
    { left: 0, width: hole.left, top: hole.top, height: hole.height },
    { left: hole.left + hole.width, right: 0, top: hole.top, height: hole.height },
  ];
}

export function Tutorial({ index, onMove, onClose }: { index: number; onMove: (index: number) => void; onClose: (seen: boolean) => void }) {
  const step = TUTORIAL[index];
  const last = index === TUTORIAL.length - 1;
  const target = step?.target;
  const [layout, setLayout] = useState<Layout | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  // Follow the highlighted part every frame: Settings loads late, scrolls, and grows as it is used.
  useLayoutEffect(() => {
    let frame = 0;
    let scrolled = false;
    let previous = '';
    const measure = () => {
      const card = cardRef.current;
      const found = targets(target);
      if (found[0] && !scrolled) {
        scrolled = true;
        found[0].scrollIntoView({ block: 'center' });
      }
      if (card) {
        const view = { width: window.innerWidth, height: window.innerHeight };
        const hole = spotlight(found.map((el) => el.getBoundingClientRect()), view);
        const next: Layout = { hole, card: placeCard(hole, { width: card.offsetWidth, height: card.offsetHeight }, view) };
        const sig = JSON.stringify([next.hole, next.card]);
        if (sig !== previous) {
          previous = sig;
          setLayout(next);
        }
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [target, index]);

  // The card is hidden until it is first placed, and a hidden button can't take focus.
  const placed = layout !== null;
  useEffect(() => {
    if (placed) nextRef.current?.focus();
  }, [index, placed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return; // already handled, e.g. Esc that cancelled recording a shortcut
      if (e.key === 'Escape') onClose(false);
      else if (isTyping()) return;
      else if (e.key === 'ArrowRight' && !last) onMove(index + 1);
      else if (e.key === 'ArrowLeft' && index > 0) onMove(index - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, last, onMove, onClose]);

  if (!step) return null;
  const hole = layout?.hole ?? null;
  // Drawn outside the app's own element, which is switched off (inert) while the tutorial runs.
  return createPortal(
    <div className="tutorial">
      {covers(hole).map((style, i) => (
        <div key={i} className={hole ? 'tutorial-cover' : 'tutorial-cover dim'} style={style} />
      ))}
      {hole && <div className="tutorial-hole" style={px(hole)} />}
      <div
        ref={cardRef}
        className="tutorial-card"
        role="dialog"
        aria-label="Tutorial"
        aria-describedby="tutorial-text"
        style={layout ? layout.card : { visibility: 'hidden' }}
      >
        <div id="tutorial-text" aria-live="polite">
          <h2>{step.title}</h2>
          {step.text.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
        <div className="row">
          <span className="hint">
            {index + 1} of {TUTORIAL.length}
          </span>
          {!last && (
            <button className="link" onClick={() => onClose(true)}>
              Skip tutorial
            </button>
          )}
          <div className="spacer" />
          {index > 0 && <button onClick={() => onMove(index - 1)}>Back</button>}
          <button ref={nextRef} className="primary" onClick={() => (last ? onClose(true) : onMove(index + 1))}>
            {index === 0 ? 'Start tour' : last ? 'Finish' : 'Next'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
