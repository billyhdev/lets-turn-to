// Every release, newest first. The home page shows the newest entry that is not marked upcoming,
// and /releases lists them all. To publish a release: add an entry at the top, fill in the
// download links once the installers have a public URL. Mark an entry `upcoming: true` to list it
// without making it the latest, or `retired: true` to stop offering its downloads.
window.RELEASES = [
  {
    version: '0.2.0',
    date: '22 December 2026',
    downloads: {
      macArm: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.2.0/Speech-to-Verse-0.2.0-mac-arm64.dmg', // 147 MB (146,696,917 bytes)
      macIntel: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.2.0/Speech-to-Verse-0.2.0-mac-x64.dmg', // 153 MB (152,827,854 bytes)
      windows: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.2.0/Speech-to-Verse-0.2.0-win-x64.exe', // 145 MB (144,826,795 bytes)
    },
    changes: [
      { type: 'new', text: 'Say "all of Psalm 98" or "the whole of John 3" to show every verse of a chapter, paged on screen.' },
      { type: 'new', text: 'Use a picture from your computer (JPG, PNG, WebP or GIF) as the verse background, with a preview and a slider to darken it.' },
      { type: 'new', text: 'A setting to let Deepgram use your audio to improve its models. It is off by default.' },
      { type: 'fix', text: 'The app now tells Deepgram not to use your audio for training unless you turn that setting on. Version 0.1.0 did not, so please update.' },
    ],
  },
  {
    version: '0.1.0',
    date: '20 December 2026',
    retired: true, // no longer offered: it did not send Deepgram's training opt-out
    downloads: {
      macArm: '', // Speech-to-Verse-0.1.0-mac-arm64.dmg (147 MB)
      macIntel: '', // Speech-to-Verse-0.1.0-mac-x64.dmg (153 MB)
      windows: '', // Speech-to-Verse-0.1.0-win-x64.exe (145 MB)
    },
    changes: [
      { type: 'new', text: 'First release. Listens for Bible references spoken in English and shows the verse in English and Korean over your slides.' },
      { type: 'new', text: 'Built-in World English Bible, King James Version and 개역한글. NIV, NLT and The Message with an API.Bible key.' },
      { type: 'new', text: 'Auto and Ask modes, the presentation clicker pages through long passages and hides the verse, and an emergency hide shortcut.' },
      { type: 'new', text: 'Pick a verse by book, chapter and verse when speech misses it.' },
    ],
  },
];
