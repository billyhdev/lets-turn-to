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
      { type: 'new', text: 'The Korean Bible 개역한글 comes with the app again, and needs no API.Bible key. New installs show it under the English verse. If you are updating from 0.3.0, open Settings, choose Bible versions and tick 개역한글.' },
      { type: 'change', text: 'The Korean Bible Society’s credit appears under every 개역한글 verse. The text may still be under copyright outside Korea: see the Terms of Use.' },
      { type: 'fix', text: 'Known copying mistakes in 185 verses of the Korean text that came with 0.2.0 and earlier are corrected. If you find another, please tell us from the Contact page.' },
      { type: 'change', text: 'If the Korean Living Bible can’t be fetched from API.Bible, 개역한글 takes its place on the screen.' },
      { type: 'change', text: 'On a Mac, you may be asked for your login password once after updating, so the new version can read your saved keys. Enter it and choose Always Allow.' },
    ],
  },
];
