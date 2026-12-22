# Music — local library

A local-only PWA inspired by Windows Phone 8.1 Xbox Music. It uses installed Segoe UI/Segoe UI Light when present; browsers without that font use the bundled, metrically compatible [Microsoft Selawik](https://github.com/microsoft/Selawik) (SIL OFL 1.1, license in fonts/LICENSE.txt). The app is not affiliated with Microsoft. No metadata or audio is fetched from or sent to another service.

[Open the app](https://gazalied.github.io/music-app/). Run `python -m http.server 8080` here, then open http://localhost:8080. The install flow requires HTTPS or localhost and varies by browser; use Link music folder to grant read access to a permitted folder (and its subfolders), or Add files for individual/multi-file import. On compatible browsers the directory handle is stored locally in IndexedDB. The app rescans at startup, on return to the foreground and periodically while open; the browser may require permission to be renewed. Linked songs are played from their original files, with metadata indexed locally. Manually selected files still use local copies. Clearing site data clears the local index. OS/browser storage quotas and eviction apply. Tap the current track to expand Now Playing. The app shell is cached after first load; imported music is available offline on the same origin.

MP3 ID3v2.2/2.3/2.4 and ID3v1 are read locally, with embedded JPEG/PNG/WebP/GIF where available. Other audio formats use a filename fallback; playback depends on the device's supported codecs. No legacy streaming or Microsoft services are emulated. Media Session actions are offered where the browser and OS expose them.

Tests: `node tests/tags.mjs`.

Design reference: [Windows Phone 8.1 and Xbox Music](https://blogs.windows.com/windowsexperience/2014/07/30/windows-phone-8-1-update-brings-cortana-to-new-markets-new-features/); [Microsoft Segoe UI](https://learn.microsoft.com/en-us/typography/font-list/segoe-ui).

## Browser permission boundary

Music is a PWA. Android browsers cannot enumerate all device storage without an explicit folder selection. Protected directories (including Downloads itself on some devices) may be unavailable; select a permitted subfolder instead. Where directory handles are unsupported, the one-shot folder-import fallback imports every audio file in the selected folder but cannot detect later additions. The archived Android experiment is not the active product and its build is manual-only. See [Chrome File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access).
