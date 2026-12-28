// What the tutorial says and points at, in order, and where its card goes on screen.
// A target is the data-tutorial name of one or more elements in App.tsx or Settings.tsx.

import type { SettingsTab } from './Settings';

export type TutorialStep = {
  title: string;
  /** One short paragraph each. */
  text: string[];
  /** Elements to point at. None: the card sits in the middle of the window. */
  target?: string;
  /** Settings is open at this tab during the step, and the highlighted part can be used. */
  tab?: SettingsTab;
};

export const TUTORIAL: TutorialStep[] = [
  {
    title: "Welcome to Let's Turn To",
    text: [
      'The app listens to the sermon. When the pastor names a Bible verse, it appears on the projector, over your slides.',
      'This tour shows you each part of this window, then helps you set up. You can leave at any time and take it again later.',
    ],
  },
  {
    title: 'Start and stop listening',
    target: 'listen',
    text: [
      'Press Start listening before the sermon, and Stop listening when it ends.',
      'The dot shows whether the app is listening. The bar moves when it hears sound. If it says “No signal”, check the microphone.',
    ],
  },
  {
    title: 'Auto or Ask',
    target: 'mode',
    text: [
      'Auto puts a verse on the projector as soon as the pastor names it.',
      'Ask makes every verse the app hears wait until you press Show. In both, a verse the app is unsure about waits for you.',
    ],
  },
  {
    title: 'Waiting for you',
    target: 'pending',
    text: [
      'Verses that need your OK appear here. Press Show (Enter) to put one on the projector, or Dismiss (Esc) to drop it.',
      'If the app misheard, “Wrong verse? Pick it…” lets you correct it.',
    ],
  },
  {
    title: 'On the projector',
    target: 'live',
    text: [
      'This is what the congregation sees now. “Slides only” means no verse is showing.',
      'Previous and Next, or the arrow keys, turn the pages of a long passage, then move to the verse before or after.',
    ],
  },
  {
    title: 'Show a verse yourself',
    target: 'find',
    text: [
      'Type a reference such as “john 3:16” in the top box and press Enter. Or pick the book, chapter and verse below it.',
      'Both go straight to the projector, and both work even when the app isn’t listening.',
    ],
  },
  {
    title: 'Transcript and history',
    target: 'record',
    text: [
      'Transcript shows the words the app is hearing, and any messages for you.',
      'History lists the verses already shown. Click one to put it back on the projector.',
    ],
  },
  {
    title: 'Clear the screen quickly',
    target: 'hide',
    text: [
      'Clear verse (C) takes the verse away and leaves your slides showing.',
      'Blank (B) turns the whole projector black. Press it again to bring the picture back.',
    ],
  },
  {
    title: 'Choose your microphone',
    target: 'microphone',
    tab: 'setup',
    text: [
      'Now the settings. You can change the highlighted part as you go, and it saves by itself.',
      'Pick the microphone or sound desk feed, then talk. The bar should move.',
    ],
  },
  {
    title: 'Choose the sermon language',
    target: 'language',
    tab: 'setup',
    text: ['Tell the app what it will hear: English, Korean, or a Korean sermon with an English interpreter.'],
  },
  {
    title: 'Choose the projector',
    target: 'projector',
    tab: 'setup',
    text: [
      'Automatic uses your second screen. If verses appear on the wrong screen, choose the right one here.',
      'Show a test verse puts John 3:16 on the projector. Clear it takes it away.',
    ],
  },
  {
    title: 'Add your speech key',
    target: 'speech-key',
    tab: 'setup',
    text: [
      'The app needs a key from Deepgram, the service that turns speech into text. Create an account at deepgram.com, make an API key and paste it here.',
      'No key yet? You can add it later. Showing a verse yourself works without one.',
    ],
  },
  {
    title: 'Choose Bible versions',
    target: 'versions',
    tab: 'versions',
    text: [
      'Tick the versions to show, in English, Korean or both. Drag them into the order you want on screen.',
      'The World English Bible, the King James Version and the Korean 개역한글 come with the app. Others, such as NIV and NLT, need your own key from API.Bible. The steps to get one are lower on this page.',
    ],
  },
  {
    title: 'Set how verses look',
    target: 'look',
    tab: 'display',
    text: ['Change the text size and background colour, or put your own picture behind the verse.'],
  },
  {
    title: 'Decide when a verse goes away',
    target: 'goes-away',
    tab: 'display',
    text: [
      'A verse stays up until someone hides it or a new verse replaces it.',
      'Tick this box if you want verses to hide on their own after they are read.',
    ],
  },
  {
    title: 'Use a clicker',
    target: 'clicker',
    tab: 'display',
    text: [
      'While a verse is showing, your presentation clicker turns its pages, then hides it. After that it moves your slides as usual.',
      'The keyboard shortcut here hides a verse from any app.',
    ],
  },
  {
    title: 'Voice commands',
    target: 'voice',
    tab: 'voice',
    text: [
      'The pastor can also steer by speaking, for example “next verse” or “다음 절”.',
      'Add or remove phrases for each command. Hide the verse has none until you add one.',
    ],
  },
  {
    title: 'Usage and schedule',
    target: 'automation',
    tab: 'advanced',
    text: [
      'Advanced shows how much of your Deepgram credit is left, and can stop listening after a set number of hours.',
      'Lower down, a schedule can start and stop listening for you at service times.',
    ],
  },
  {
    title: 'Updates',
    target: 'updates',
    tab: 'updates',
    text: [
      'Updates shows which version you have, and Check for updates looks for a newer one.',
      'When a new version comes out, a small window at the bottom right tells you. It never appears while the app is listening.',
    ],
  },
  {
    title: 'You’re ready',
    target: 'help',
    text: [
      'Before your first service, show a test verse with your slides running, and check that everyone can read it.',
      'To see this tour again, press Tutorial here at any time.',
    ],
  },
];

export type Box = { left: number; top: number; width: number; height: number };
export type Size = { width: number; height: number };

const EDGE_PX = 12; // smallest gap between the card and the window's edge
const GAP_PX = 14; // between the highlighted part and the card

/** The box around all the given boxes, grown a little and kept inside the window. Null when nothing is visible. */
export function spotlight(boxes: Box[], view: Size, padPx = 6): Box | null {
  const seen = boxes.filter((b) => b.width > 0 && b.height > 0);
  if (!seen.length) return null;
  const left = Math.max(0, Math.min(...seen.map((b) => b.left)) - padPx);
  const top = Math.max(0, Math.min(...seen.map((b) => b.top)) - padPx);
  const right = Math.min(view.width, Math.max(...seen.map((b) => b.left + b.width)) + padPx);
  const bottom = Math.min(view.height, Math.max(...seen.map((b) => b.top + b.height)) + padPx);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

/** Where the card goes: beside the highlighted part where it fits, otherwise in the bottom right corner. */
export function placeCard(hole: Box | null, card: Size, view: Size): { left: number; top: number } {
  const maxLeft = Math.max(EDGE_PX, view.width - card.width - EDGE_PX);
  const maxTop = Math.max(EDGE_PX, view.height - card.height - EDGE_PX);
  if (!hole) return { left: Math.max(EDGE_PX, (view.width - card.width) / 2), top: Math.max(EDGE_PX, (view.height - card.height) / 2) };
  const keepIn = (n: number, max: number) => Math.min(Math.max(n, EDGE_PX), max);
  const right = hole.left + hole.width + GAP_PX;
  const below = hole.top + hole.height + GAP_PX;
  const leftOf = hole.left - GAP_PX - card.width;
  const above = hole.top - GAP_PX - card.height;
  if (right <= maxLeft) return { left: right, top: keepIn(hole.top, maxTop) };
  if (below <= maxTop) return { left: keepIn(hole.left, maxLeft), top: below };
  if (above >= EDGE_PX) return { left: keepIn(hole.left, maxLeft), top: above };
  if (leftOf >= EDGE_PX) return { left: leftOf, top: keepIn(hole.top, maxTop) };
  return { left: maxLeft, top: maxTop };
}
