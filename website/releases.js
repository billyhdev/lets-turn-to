// Every release, newest first. The home page shows the newest entry that is not marked upcoming,
// and /releases lists them all. To publish a release: add an entry at the top, fill in the
// download links once the installers have a public URL. Mark an entry `upcoming: true` to list it
// without making it the latest, or `retired: true` to stop offering its downloads.
window.RELEASES = [
  {
    version: '0.4.0',
    date: '22 December 2026',
    downloads: {
      macArm: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.0/letsturnto-0.4.0-mac-arm64.dmg', // 147 MB (146,904,772 bytes)
      macIntel: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.0/letsturnto-0.4.0-mac-x64.dmg', // 153 MB (152,917,648 bytes)
      windows: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.0/letsturnto-0.4.0-win-x64.exe', // 145 MB (144,750,250 bytes)
    },
    changes: [
      { type: 'new', text: 'Korean Bible translation (개역한글) added. Turn it on in Settings, under Bible versions.' },
      { type: 'new', text: 'The Korean Bible Society’s credit shows under Korean verses.' },
      { type: 'change', text: '개역한글 shows if the Korean Living Bible can’t load.' },
      { type: 'change', text: 'Your Mac may ask for your password once after updating. Choose Always Allow.' },
    ],
  },
];
