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

## 22 December — Metro polish, Media Session and private statistics

- 390 × 844 Chromium UI test used generated tagged MP3/FLAC audio with a 300 × 300 colored embedded image and very long artist/album tags. Verified document scroll width equals viewport, visual viewport scale remains 1, circular play button dimensions match, and the artwork is passed to MediaMetadata as a 512 × 512 data URL. Verified dynamic accent, expanded player and imported library; Android lock-screen drawing itself not device-tested.
- Linked folder scan now uses a bounded 12-file pool and batched IndexedDB writes, skips common non-audio files and reuses unchanged metadata; results render progressively. OPFS handles simulated the picker and exercised reloading the linked directory.
- Lyrics and Cover Art Archive adapters tested with mock API responses; LRCLIB public sample request returned a successful CORS-enabled response. Actual MusicBrainz lookup from this test environment returned HTTP 403; cover requests fail gracefully and are not guaranteed. No content was uploaded.
- Played tagged audio, paused, opened stats, exported text history and verified title/duration fields in the file. Reload restored listening history. Node tag fixtures passed; actual generated FLAC file returned embedded image and metadata.

## Linked-library quick discovery / v0.5

- Real Chromium OPFS directory handles used as a picker simulation, with every getFile call deliberately delayed by 1 second. All 18 song filenames were visible in 63 ms (on the test machine) before any tags were displayed. On reload, the same 18 paths were checked without any getFile calls. Actual Android directory enumeration speed still depends on its provider, but the audio file opening is no longer on the critical path.
- Verified a generated blue embedded cover produced a blue accent rgb(55,129,230). Artwork newly enriched for the currently playing track updates both color and media session. Monochrome artwork uses a neutral contrast-preserving accent.
- Existing manual imports and linked references are compared by exact SHA-256 for plausible duplicates up to 24 MiB, after discovery; only identical content is hidden from the visible library. File originals and retained copies are never deleted.

## v0.6 — Music title, grouped recordings and sorting

- 390 × 844 Chromium touch viewport: removed the LOCAL MUSIC eyebrow; the large music title exceeds 100 CSS px in font size without horizontal overflow.
- Imported four actual synthetic MP3 files: filenames 0009 and 0011 plus two differently encoded tracks tagged with the same song/artist/album. The visible songs are 0009, 0011, 9 to 5 in that order. The grouped track lists both versions; selecting the longer version played the corresponding four-second file. No source files were removed.

## v0.7 — reliable PWA cache migration and folder permissions

- Served v0.6 to Chromium with its service worker active, replaced assets with v0.7, and navigated using a new version query. Even while the prior worker was controlling the tab, the versioned JS and CSS loaded correctly: 0009, 0011, 9 to 5 (one row) and the title measured over 150 CSS px in a 390 px viewport.
- Simulated a lost directory grant with persisted directory handles from OPFS. The saved library remained visible without a recurring Reconnect banner. After a linked track had played and been cached, it played again after a simulated permission expiry without issuing a new permission request.
- Verified that v0.7's new worker controls and reloads the shell and linked metadata while offline. Android's actual permission picker and Chrome's persistent grant policy are browser/device-controlled and were not directly tested.

## v0.8 — faster playback and duplicate reconciliation

- Browser QA on a 390 × 844 touch viewport with four synthetic MP3s. With filesystem getFile artificially delayed 900 ms, an initial cold tap took about 970–980 ms, while a prepared Next tap took 61–63 ms. Tested both sequential and shuffle playback; Next did not reopen the prepared file. This is a controlled browser test, not a physical Android benchmark.
- Confirmed Songs and Stats only; utility and theme buttons align with pivots, title remains large without horizontal overflow, expanded player has no online lookup controls. Stats export, theme switching and offline reload remain functional.
- Simulated two already-linked overlapping directories using a real OPFS handle, and separately imported a byte-identical track under a new filename. The scanner reconciled aliases, kept distinct versions, retained original data, and displayed three expected song rows. Exact content/entry comparison, not song title alone, drives alias identification.

## v0.9 — gesture and queue QA

- Chromium 390 × 844 touch viewport, actual OPFS directory handles and 17 synthetic tagged MP3s. Search Baskara, tap a result, shuffle; queue contains only the three matching recordings, in a stable order. Search Harry Rusli while Baskara plays and use two actual CDP touch swipes on the results: both appear in insertion order ahead of the established shuffle queue, without stopping current playback. Next honors this queue and it persists after reload.
- Artificial 900 ms getFile delay: first search result prepared during typing and tap-to-playing measured 82 ms after preparation (controlled test, not Android hardware). Other cold songs may still take the provider's full opening latency.
- Checked browser Back, left artwork swipe, and mini-player horizontal swipe while audio remained playing; held art triggers playbackRate 2 and release restores 1. Double taps seek ±10 seconds. Now Playing scroll is independent of background and no page runtime errors occurred. Main library status and version badges hidden.

## v0.10 — player polish

- Chromium mobile 390 × 844, real OPFS-backed synthetic MP3s with embedded artwork. Up Next begins below the first viewport. The former expanded-player border is absent. Current rows have animated three-bar indicators, and manually inserted tracks appear in a separate section preceding the source queue; no per-song playing/next labels.
- Actual CDP touch gestures: both mini-player swipe directions stop and clear playback, hide the player, and remain dismissed after reload; library still contains all five test recordings. Tested resuming another song, swipe dismissal in the other direction, and preserving music data.
- Edge double tap seeks ten seconds and displays directional neutral overlay inside actual album artwork; hold engages 2× and release restores original speed. No page runtime errors in test. Physical Android status-bar rendering remains OS-controlled.

## v0.11 — nearby shuffle and queue history

- Chromium 390 × 844 with 80 synthetic numbered Henry Rusli records and two manual-add fixtures. Started track 040, enabled shuffle, verified first 30 upcoming tracks are exactly 025–039 and 041–055 in randomized order. After Next, 040 remains above the new current row.
- Changed Nearby shuffle from 30 to 10 in Settings; confirmed next ten are nearest unplayed records to the current track in source order. Swiped two manually inserted tracks into Play Next; historical rows remain, manual FIFO precedes automatic tail, and both queue and setting persist after reload. No uncaught page errors.

## v0.12 — pinned Home, visual stats and embedded lyrics

- Chromium 390 × 844 touch viewport with five actual synthetic tagged MP3s and OPFS-backed directory handles. Verified Home/Songs/Artists/Albums/Stats pivots scroll independently from Settings/theme, one song/artist/album pinned to Home, opening a pinned artist lists its three tracks, and pins remain after reload.
- Played a real MP3 containing long USLT text, opened lyric overlay via artwork icon, scrolled it with CDP touch without scrolling the player, and toggled it closed. Played a second MP3 containing millisecond SYLT; at 12 s the correct line was highlighted. Existing parser fixtures: node tests/tags.mjs and node tests/lyrics.mjs. No network lookup.
- Seeded synthetic historical listening records including an absent track. Visual top-song art/card and proportional bars rendered; text export was last and contained historical records. Removed a synthetic linked song, reloaded/scanned (five to four tracks), and confirmed its listening statistics and unavailable pin persisted. Removed repetitive settings and stats explanatory text. No uncaught runtime errors.
