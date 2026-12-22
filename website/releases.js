// Every release, newest first. The home page shows the newest entry that is not marked upcoming,
// and /releases lists them all. To publish a release: add an entry at the top, fill in the
// download links once the installers have a public URL. Mark an entry `upcoming: true` to list it
// without making it the latest, or `retired: true` to stop offering its downloads.
window.RELEASES = [
  {
    version: '0.4.1',
    date: '22 December 2026',
    downloads: {
      macArm: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.1/letsturnto-0.4.1-mac-arm64.dmg', // 147 MB (146,909,304 bytes)
      macIntel: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.1/letsturnto-0.4.1-mac-x64.dmg', // 153 MB (152,929,330 bytes)
      windows: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.1/letsturnto-0.4.1-win-x64.exe', // 145 MB (144,756,546 bytes)
    },
    changes: [
      { type: 'fix', text: 'Korean sermons: the app recognizes more of the ways pastors say a verse.' },
      { type: 'fix', text: 'Korean sermons: a misheard book name or a hymn number no longer shows the wrong verse.' },
      { type: 'change', text: 'Korean book names are now sent to Deepgram as hints, which adds about 12 cents to a 90-minute Korean service.' },
      { type: 'change', text: 'Your Mac may ask for your password once after updating. Choose Always Allow.' },
    ],
  },
];
