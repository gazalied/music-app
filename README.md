# Music — local library

A local-only PWA inspired by Windows Phone 8.1 Xbox Music. It uses installed Segoe UI/Segoe UI Light when present; browsers without that font use the bundled, metrically compatible [Microsoft Selawik](https://github.com/microsoft/Selawik) (SIL OFL 1.1, license in fonts/LICENSE.txt). The app is not affiliated with Microsoft. No metadata or audio is fetched from or sent to another service.

[Open the app](https://gazalied.github.io/music-app/). Run `python -m http.server 8080` here, then open http://localhost:8080. The install flow requires HTTPS or localhost and varies by browser; use Add Music to open Android Files or Downloads. Folder import depends on the browser's picker support. Audio blobs, extracted metadata and player state are stored in IndexedDB for this origin; clearing site data clears the library. OS/browser storage quotas and eviction apply. Tap the current track to expand Now Playing. The app shell is cached after first load; imported music is available offline on the same origin.

MP3 ID3v2.2/2.3/2.4 and ID3v1 are read locally, with embedded JPEG/PNG/WebP/GIF where available. Other audio formats use a filename fallback; playback depends on the device's supported codecs. No legacy streaming or Microsoft services are emulated. Media Session actions are offered where the browser and OS expose them.

Tests: `node tests/tags.mjs`.

Design reference: [Windows Phone 8.1 and Xbox Music](https://blogs.windows.com/windowsexperience/2014/07/30/windows-phone-8-1-update-brings-cortana-to-new-markets-new-features/); [Microsoft Segoe UI](https://learn.microsoft.com/en-us/typography/font-list/segoe-ui).

## Android native edition

See [Android](android/README.md) for an installable edition that can enumerate shared, indexed audio from the phone after one permission, without selecting each file. Music remains on the device. The browser edition cannot obtain blanket access to Android's media library.
