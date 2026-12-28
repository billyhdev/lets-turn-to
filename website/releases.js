// Every release, newest first. The home page shows the newest entry that is not marked upcoming,
// and /releases lists them all. To publish a release: add an entry at the top, fill in the
// download links once the installers have a public URL. Mark an entry `upcoming: true` to list it
// without making it the latest, or `retired: true` to stop offering its downloads.
window.RELEASES = [
  {
    version: '0.4.2',
    date: '28 December 2026',
    downloads: {
      macArm: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.2/letsturnto-0.4.2-mac-arm64.dmg', // 147 MB (147,031,436 bytes)
      macIntel: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.2/letsturnto-0.4.2-mac-x64.dmg', // 153 MB (153,032,741 bytes)
      windows: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.4.2/letsturnto-0.4.2-win-x64.exe', // 145 MB (144,855,926 bytes)
    },
    changes: [
      { type: 'fix', text: 'When the pastor moves to a different book, the app now switches to it, even with other words before the chapter.' },
      { type: 'fix', text: 'Korean sermons: the app now understands verse numbers that the speech service writes as 두 장 세 절, and shows them as 2장 3절 in the transcript.' },
      { type: 'fix', text: 'Stutters and repeated words no longer make the app miss a verse, in English and Korean.' },
      { type: 'fix', text: 'Windows: installing a newer version now replaces the old one.' },
      { type: 'new', text: 'A small window now tells you when an update is available. On Windows it downloads and installs it for you; on a Mac it opens the download page. Settings has a new Updates tab with your version and a Check for updates button.' },
      { type: 'new', text: 'If no Deepgram key is saved, Start listening now explains what to do.' },
      { type: 'change', text: 'Your Mac may ask for your password once after updating. Choose Always Allow.' },
    ],
  },
];
