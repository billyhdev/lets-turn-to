// Every release, newest first. The home page shows the newest entry that is not marked upcoming,
// and /releases lists them all. To publish a release: add an entry at the top, fill in the
// download links once the installers have a public URL. Mark an entry `upcoming: true` to list it
// without making it the latest, or `retired: true` to stop offering its downloads.
window.RELEASES = [
  {
    version: '0.3.0',
    date: '22 December 2026',
    downloads: {
      macArm: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.3.0/letsturnto-0.3.0-mac-arm64.dmg', // 145 MB (145,328,293 bytes)
      macIntel: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.3.0/letsturnto-0.3.0-mac-x64.dmg', // 151 MB (151,347,289 bytes)
      windows: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.3.0/letsturnto-0.3.0-win-x64.exe', // 144 MB (143,595,232 bytes)
    },
    changes: [
      { type: 'change', text: 'The app is now called Let’s Turn To. It was Speech to Verse. Your settings and keys carry over. On a Mac, delete the old Speech to Verse app after you install this one, or both can open when you log in. Your Mac may also ask for your login password so the new version can read your saved keys: enter it and choose Always Allow.' },
      { type: 'new', text: 'A guided tutorial opens the first time you open this version, also if you are updating. Press Tutorial at the bottom of the window to see it again.' },
      { type: 'new', text: 'The app warns you when it can’t hear the sermon and says why: the sound stopped, Deepgram refused the key, or the Deepgram account is out of credit.' },
      { type: 'new', text: 'The app tells you when a newer version is out. It asks GitHub once a day, and you can turn this off in Settings.' },
      { type: 'new', text: 'Paste your API.Bible key and every English and Korean version it includes appears in Settings, ready to tick. The page now explains how to get a key. A few versions that number verses differently are left out.' },
      { type: 'new', text: 'Show Korean verses from the Korean Living Bible (KLB) with your own API.Bible key, if the key is licensed for it.' },
      { type: 'change', text: 'The built-in Korean Bible (개역한글) has been removed, because its copyright status was never confirmed. If you had it on screen, the app takes it off and tells you.' },
      { type: 'change', text: 'Your Deepgram key is checked when you save it, so a wrong key shows up before the service.' },
      { type: 'fix', text: 'Closing the control window no longer stops the microphone without warning. The app asks whether to keep listening.' },
    ],
  },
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
