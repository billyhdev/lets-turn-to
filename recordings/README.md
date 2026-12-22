Test audio and saved transcripts. Not committed (sermon audio is the church's).

For each sermon `NAME`:

- `NAME.wav` 16 kHz mono 16-bit PCM (convert with `ffmpeg -i in.mp3 -ac 1 -ar 16000 -sample_fmt s16 NAME.wav`)
- `NAME.events.json` transcript events saved by `npm run capture -- recordings/NAME.wav` (uses the Deepgram key in `DEEPGRAM_API_KEY`)
- `NAME.labels.tsv` hand labels: one line per announced verse, `seconds<TAB>reference`, where seconds is when the pastor finished saying the reference, e.g. `754.2	John 3:16`

For a Korean sermon, end the name in `.ko` (`sermon1.ko.wav`). It is then transcribed and scored as Korean. Labels stay in English (`John 3:16`).

Then `npm run replay` scores every sermon that has both events and labels. Replaying is free.
