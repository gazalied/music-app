# Validation — 22 December 2026

- Node: ID3v2.4 UTF-8 title/artist/album/track and embedded APIC, ID3v1 fallback, and filename fallback passed (`node tests/tags.mjs`).
- Generated a synthetic, playable MP3 with ffmpeg and imported it through the native file input in a 390 × 800 Chromium touch viewport. Parsed metadata appeared in the local library, playback advanced, expanded Now Playing opened and closed, and the bundled Selawik font loaded.
- Reload restored the imported track from IndexedDB; the same local library was accessible during an offline reload after the service worker became active. No uncaught page errors observed.
- The source contains no real user music. No audio is uploaded to GitHub or another service. Android's actual Downloads picker, installed-app browser restrictions, background/lock-screen playback, large-library quotas, and non-MP3 codecs have not been tested on physical hardware.

Font provenance: unmodified Selawik Regular, Light, and Bold TTFs and OFL text distributed by Microsoft's WinJS Winstrap project (https://github.com/winjs/winstrap/tree/master/src/fonts). See fonts/LICENSE.txt.

## 22 December — PWA linked folders

- Tested the directory synchronizer in Chromium with actual serializable Origin Private File System directory handles supplied through a simulated picker: linked one directory, recursively indexed two tagged MP3 files, played from the original file handle, reloaded and recovered the handle from IndexedDB, then detected an added track and removed a missing track from the index. No actual Android filesystem picker or persistent permission grant was exercised.
- Existing manual MP3 import, playback, Now Playing, reload, and offline behavior checked separately.
- The PWA cannot inspect unrestricted Android storage. Android's browser may reject Downloads as a root or require reconnecting to a granted folder; fallback folder/file input is a one-time import, not continuous access.
