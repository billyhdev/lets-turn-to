// Every release, newest first. The home page shows the newest entry that is not marked upcoming,
// and /releases lists them all. To publish a release: add an entry at the top, fill in the
// download links once the installers have a public URL. Mark an entry `upcoming: true` to list it
// without making it the latest, or `retired: true` to stop offering its downloads.
window.RELEASES = [
  {
    version: '0.3.0',
    date: '22 December 2026',
    downloads: {
      macArm: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.3.0/letsturnto-0.3.0-mac-arm64.dmg', // 145 MB (145,328,739 bytes)
      macIntel: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.3.0/letsturnto-0.3.0-mac-x64.dmg', // 151 MB (151,347,451 bytes)
      windows: 'https://github.com/billyhdev/lets-turn-to/releases/download/v0.3.0/letsturnto-0.3.0-win-x64.exe', // 144 MB (143,595,771 bytes)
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
];
