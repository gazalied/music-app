# Music v1.1 — local library

A local-only PWA inspired by Windows Phone 8.1 Xbox Music. It uses installed Segoe UI/Segoe UI Light when present; browsers without that font use the bundled, metrically compatible [Microsoft Selawik](https://github.com/microsoft/Selawik) (SIL OFL 1.1, license in fonts/LICENSE.txt). The app is not affiliated with Microsoft. Audio and the listening library stay local; current playback uses only local metadata and embedded artwork.

[Open the app](https://gazalied.github.io/music-app/). Run `python -m http.server 8080` here, then open http://localhost:8080. The install flow requires HTTPS or localhost and varies by browser; use the one-time library access dialog to grant read access to a permitted folder and its subfolders, or the file-picker fallback where needed. On compatible browsers the directory handle is stored locally in IndexedDB. The app checks directory names at startup, on return to the foreground and periodically while open. Newly discovered songs appear immediately by filename; metadata and covers are enriched afterward. Known paths do not reopen their audio files on every scan; content changes at the same path are checked when that track is played. The browser may require permission to be renewed. Linked songs are played from their original files, with metadata indexed locally. Manually selected files still use local copies. Clearing site data clears the local index. OS/browser storage quotas and eviction apply. Tap the current track to expand Now Playing. The app shell is cached after first load; imported music is available offline on the same origin.

MP3 ID3v2.2/2.3/2.4 and ID3v1 are read locally, with embedded JPEG/PNG/WebP/GIF where available. Other audio formats use a filename fallback; playback depends on the device's supported codecs. No legacy streaming or Microsoft services are emulated. Media Session actions are offered where the browser and OS expose them.

Tests: `node tests/tags.mjs`.

Design reference: [Windows Phone 8.1 and Xbox Music](https://blogs.windows.com/windowsexperience/2014/07/30/windows-phone-8-1-update-brings-cortana-to-new-markets-new-features/); [Microsoft Segoe UI](https://learn.microsoft.com/en-us/typography/font-list/segoe-ui).

## Browser permission boundary

Music is a PWA. Android browsers cannot enumerate all device storage without an explicit folder selection. Protected directories (including Downloads itself on some devices) may be unavailable; select a permitted subfolder instead. Where directory handles are unsupported, the one-shot folder-import fallback imports every audio file in the selected folder but cannot detect later additions. The archived Android experiment is not the active product and its build is manual-only. See [Chrome File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access).

## Playback experience and private statistics

The Metro-inspired pivots support swipe/slide transitions and the active album cover determines the accent color with theme-aware contrast. Embedded artwork is passed to the browser Media Session for Android's notification and lock-screen controls (presentation is controlled by the device). Embedded MP3 and FLAC artwork and metadata are read locally.

The **stats** pivot retains listening segments and playback durations in the device's IndexedDB. Export listening history as a plain-text file containing UTC daily totals, ranked artists/tracks and individual JSON Lines events. Play counts use a simple threshold of 30 seconds or half of a short track; seeking does not count as listening. The last few seconds of a session could be lost if Android kills the browser before the next checkpoint. Statistics are offline and are never uploaded by the app.

For library display, only verified byte-identical files or aliases of the same filesystem entry are grouped. Distinct audio files remain visible even when their metadata matches. A–Z sorting preserves literal leading zeros in numbered filenames rather than treating them as equivalent to an ordinary numeric song title.

## v1.1 polish

Album / track is the initial sort. Settings includes a local sleep timer (5-minute steps to 30 minutes, then 10-minute steps to 120). Its absolute deadline survives reload; playback pauses at expiry and preserves the queue, subject to browser background-execution limits. Cancel or restart at any time.

Tapping an upcoming song promotes it to immediately after the actual current track. Skipped entries remain upcoming; a failed file read does not reorder the queue. The metadata ellipsis opens the editor directly beside the title in Now Playing, and lyrics use a blurred translucent cover overlay with crisp text. Previously played tracks fold by default. Now Playing uses a native sticky transport with a stable height and the cover scrolls naturally out of view; the controls never reparent or reset the scroll position. Tap the compact title to scroll back to the cover. Hold for 2× playback and double-tap either edge to seek ±10 seconds on both covers and lyrics. Vertical panning remains native; the lyrics toggle does not trigger playback gestures.

## v1.1

- The installed app is named alarms; the internal Music interface is unchanged.
- A single naturally sticky playback control strip compacts below the header, with no duplicated buttons or seek bar.
- Next uses the latest search/artist/album browse context, Nearby uses the current library order, Nuts randomizes the whole library. Previously played/current/manual tracks stay put.
- MP3/FLAC metadata and manually supplied plain lyrics can be edited locally. Direct save asks for write permission; download is the fallback. Audio frames are preserved, unsupported tag layouts are rejected, and data never goes to a server.
- Cached cover/group lookup, debounced search, deferred duplicate audit, parallel database reads and direct file streaming reduce startup and playback work. Performance depends on the browser and storage provider.

## v1.0

- Four tabs: Songs, Artists, Albums, Stats. Home and pins are retired.
- Local folder linking, import and metadata progress, artist/album shuffle, embedded lyrics, and listening-history export.
- Separate manual Play next and Add to queue gestures, queue removal, and Continue here / Nearby / Go wild automatic queue choices.
- Scroll-linked compact player, shuffle, repeat all, repeat one, and stop after the current song.
- Reset Music clears local app data only after explicit confirmation; original audio files remain untouched. Updating to v1.0 removes only the retired pins preference, not the library or stats.

Run the tests from the repository root: `node tests/tags.mjs`, `node tests/lyrics.mjs`, `node tests/reset.cjs`, `node tests/progress.mjs`, `node tests/repeat.mjs`, `node tests/queue.mjs`, `node tests/v1.mjs`.

## Release history (pre-v1.0)

### PWA v0.7 — updates and access

HTML now uses explicit versioned stylesheet, script and module URLs; the service worker caches exact release URLs to avoid a new layout running old sorting logic. If the installed app still has an old worker, open [the latest build](https://gazalied.github.io/music-app/?v=1.1) rather than clearing local data.

Android may suspend/revoke browser file access even when the folder contents have not changed. The saved library index stays visible; renewed access can be requested via the utility menu or when opening an uncached track. Recent played linked audio is held in a bounded private browser cache (96 MiB total, 32 MiB per track) where storage permits, without copying the full library. Browser permissions and eviction still apply. Choose persistent permission if the browser offers it; the PWA cannot override the Android permission system.

## PWA v0.8 — playback and simpler library

Songs and Stats are the only visible pivots; theme and library access sit on the same row. Album/artist browsing, the queue view and online album/lyrics controls are removed. The internal playback sequence and shuffle/repeat remain. The decoder starts before the list is repainted or a recent copy is saved. The next track (including shuffle) is prepared in memory, up to 12 MiB, while the current track plays. Background metadata batches yield to playback. First access to an uncached linked file can still depend on Android's file provider. Duplicate reconciliation compares filesystem handles across overlapping folder roots and compares actual bytes for plausible same-size copies; it retains source files and treats distinct recordings as versions. No duplicate claim is made based on tags alone.

## PWA v0.9 — Now Playing and local queue

Tapping a search result establishes a queue scoped to those results. Shuffle randomizes the remaining queue once; searching afterward does not replace playback. Swipe a song row right (or Shift+Enter on desktop) to put it in the upcoming priority block; multiple additions play in insertion order, ahead of the rest. The queue is shown below the Now Playing controls, persists locally, and autoplay continues only within the queue. No external recommendations or online lyric/cover lookup.

The full-screen player has its own scrolling surface and browser Back returns to Songs. Swiping the mini-player left/right advances/restarts or returns to a previous track without exiting the app. Hold the album art for 2× playback; release returns to the prior rate. Double tap the left/right artwork edge to seek −/+ 10 seconds. Swipe left on the artwork or non-control area to go back.

Search anticipates the first result after a short typing pause. It reads at most one candidate into memory, bounded to 12 MiB, and never prompts for permission in advance. A cold file not yet cached or prepared still depends on Android's storage provider; recent songs and the next queued song retain v0.8's fast path. The library count lives in the settings dialog; duplicate version indicators are hidden without deleting files. The viewport discourages pinch/double-tap zoom (user accessibility overrides may still apply).

MP3 supports embedded lyrical metadata through ID3v2 USLT (plain text) and SYLT (timestamped text). This app does not display lyrics in v0.9. See [ID3v2.4 frames](https://id3.org/id3v2.4.0-frames).

## PWA v0.10 — player polish

Horizontal swipes on the mini-player dismiss the playback session, including the current queue, without deleting tracks, cached source files, or statistics. With no session the bottom player is hidden. Buttons still advance or go back. Now Playing keeps the cover and controls on the initial viewport and reveals Up Next only by scrolling. Explicit Play Next additions are distinguished from the source queue by section dividers, and a theme-accent animated equalizer marks the current song instead of per-song labels. Neutral curved cover overlays indicate edge seeking; hold shows 2× in the artwork and releases back to the original rate.

## PWA v0.11 — nearby shuffle and queue history

Up Next retains earlier queue entries above the highlighted current song. Very long histories page earlier entries and upcoming songs without losing queue order. Settings (gear icon) now includes Nearby shuffle: the nearest 30 unplayed songs in the original active search/sort list are randomized first; subsequent distance groups follow. Choose 10, 20, 30, 50, 100 or All songs. If fewer songs remain, shuffle all remaining. Explicit Play Next additions stay ahead of automatic songs in FIFO order. Changing the setting reranks only the unplayed automatic tail; past entries, current song, and manual queue are preserved. The preference and playback queue persist locally.

## PWA v0.12 — Home, pins, visual statistics and embedded lyrics

Home, Songs, Artists, Albums and Stats share a horizontally scrollable Metro pivot row while Settings and theme stay fixed. Pin a song, artist or album to Home using its pin icon. Pins persist locally; if a matching recording/group disappears, its pin remains visible as unavailable rather than silently selecting another recording. Artists and albums open grouped song lists. Songs remains the default until Home contains pins.

Stats now use artwork and proportional listening bars, with export at the bottom and no explanatory clutter. Listening records are stored in a separate IndexedDB store and retain their historical metadata; removing/replacing audio files or linking another folder does not remove history. Re-tagged or renamed recordings may appear as separate historical entries if their title/artist/album change. Export a text backup before clearing browser/site data; deleting the local application data can remove the history.

When a track has embedded lyrics, a circular three-line icon appears on its Now Playing artwork. The lyrics scroll independently inside the cover. ID3v2.2/2.3/2.4 USLT plain text and millisecond SYLT lyrics are read locally; timestamped lines highlight as playback proceeds. FLAC LYRICS/UNSYNCEDLYRICS comments also support plain lyrics. Existing indexed tracks are checked when played, with no full-library reindex or external lyrics API. Files without usable lyric tags do not show the icon.

## v1.1 — synchronized lyric files and Now Playing navigation

- The existing album-cover lyric view now supports imported **LRC, SRT and WebVTT** files. Open the three dots beside the track title, choose a lyrics file, then apply it locally or use the existing metadata save/download actions. Enhanced LRC and timestamped WebVTT fragments use supplied word timing; ordinary LRC/SRT use line timing. No words or timing are generated automatically. In the cover, lightweight text, faded adjacent lines and progressive per-word ink follow the real playback clock; ordinary cover gestures and playback controls remain intact.
- Applying locally stores a fingerprint-bound lyric sidecar in Music's IndexedDB settings. It works for playable formats even when their audio tags cannot be rewritten, survives reloads, and is cleared by Reset Music. It does not modify the original file. For MP3/FLAC, Save to original (when supported and permission granted) or Download edited copy embeds lyric data. MP3 uses standard USLT/SYLT and structured timing metadata; FLAC uses LYRICS and a structured Vorbis comment. Existing plain lyric edits remain available under the optional plain lyrics section. The same exact timing is verified before replacing an original, and unsupported/protected tag layouts are refused. A player without this custom structured-timing field may interpret the standard embedded lyrics differently.
- Tapping the current artist or album opens that existing library page and refreshes the automatic source queue immediately. The current track continues, the earlier played items and explicit manual queue remain intact, and the source is the selected group. With shuffle off, the next automatic track follows the group's ordering; shuffle preserves the existing nearby behavior. The existing next / nearby / nuts choices and latest-search behavior remain available.
- All lyric parsing and playback are local. The update retains the v1.1 display name and the existing history/library database. The new cache revision only refreshes application assets.

## v1.1 — TTML, transcription prompt and lyric gaps

The synced-lyrics file picker accepts **TTML (.ttml, .dfxp or .xml)** in addition to LRC, SRT and WebVTT. The lyric-focused parser supports Apple-style absolute media clocks (including nested timed words), and common standard TTML media-time offset/clock, frame and tick timings. It preserves explicit cue and word boundaries, concurrent paragraphs, and explicitly marked background vocal spans; it rejects malformed/unsupported timing and DTD/entity declarations without loading any external resources. TTML is parsed to the same normalized local and embedded MP3/FLAC lyric representation as other imports; no singer-role labels or full TTML layout/style are preserved.

The small `prompt` text action beside the file chooser copies an offline, generic multimodal-transcription prompt with a valid Apple-style TTML example. It requests real recording-specific word boundaries and separate simultaneous cues, allows a line-timed fallback when exact word timing cannot be verified, and explicitly forbids writing placeholder dots into the lyric text. The app never sends the song or private library data to a model.

The album-cover player shows three softly pulsing dots when no cue is active, and displays overlapping cues simultaneously. Enhanced LRC trailing final-word timestamps and timestamp-only or legacy three-dot gap markers end the preceding unbounded cue; ordinary LRC without known end times remains highlighted until its next line. There is no fabricated instrumental timing. Seeking changes both the lyric highlights and gap state immediately. Local and embedded lyrics, queue behavior, gesture controls, stats, and the v1.1 label are retained.

Validation: parser and timeline tests cover overlapping TTML/WebVTT cues, exact word ends, gaps, LRC compatibility, XML safety, frame/tick offsets, and the copied prompt sample. Mobile-size Chromium exercised the actual import dialog, clipboard, active cue/word highlighting, seeking into and out of dots, edited FLAC download, persistence and offline reload. Physical Android playback has not been independently measured.

## v1.1 — robust TTML timing profiles and multi-vocal playback

Some lyric TTML files contain nested absolute media-clock timestamps written as full HH:MM:SS.mmm clocks without declaring the Apple lyric namespace. The prior parser interpreted those clocks as W3C parent-relative times, adding the paragraph start twice and rejecting the first child interval. The parser now honors an explicit Apple or W3C profile and, for an unlabelled document with containment errors, compares whole-document relative/absolute-clock interpretations using valid cue/word containment. It adopts a different interpretation only when it strictly improves valid timing and reduces errors; it does not silently switch individual spans. Apple clock and offset expressions, standard media-time offsets, begin/end/dur, inherited containers and frame/tick expressions remain supported. Unsupported non-media and malformed/unsafe XML remain rejected. A maximum 1 ms boundary tolerance handles representation error, rather than arbitrary clamping.

Recoverable timing problems are isolated at the affected cue: a malformed paragraph can be skipped, while invalid child text in an otherwise valid line can remain untimed. The metadata sheet displays a timing profile and a warning report containing XML line, reason, parent interval, child interval, and recovery action. Valid cues can still be applied. Explicit overlapping vocalists (`ttm:agent`) and backing vocal roles (`ttm:role="x-bg"`) remain independent, are saved in the structured metadata field in MP3/FLAC, and render simultaneously; backing vocals are slightly smaller and lighter. The interval tree selects all active voices, and word highlighting uses each row's explicit start/end and actual audio clock, including during seeks and playback-rate changes.

Instrumental dots are inferred from known cue gaps (minimum 2.5 seconds) and from known track duration at the outro. They progressively illuminate before the next vocal and breathe in the outro. Short pauses stay quiet; existing manual ellipsis markers are recognized without duplicated lyric text. Unknown unbounded endings remain unknown, not guessed. Explicit seeks scroll directly to the relevant lyrics; normal cue changes retain smooth motion.

The built-in multimodal prompt includes an explicit Apple absolute-clock example with overlapping lead and backing vocals, parent/child containment instructions, and a line-timing fallback when exact word timing cannot be verified. No real song text, private lyric files or audio is included in this repository. Tests use invented fixtures. A separately provided private TTML file was also tested locally, with its imported normalized timing and vocalist identities verified against embedded readback, using a silent audio clock rather than claiming transcription timing validation.

### v1.1 playback resilience and balanced shuffle
- Nearby shuffle is deliberately local to the selected sorting/search context (30 by default). All songs and `nuts` draw from the full eligible library. Fisher–Yates generates an unbiased permutation before a short, local recent-offer rotation balances the first few results of consecutive shuffles. Each candidate occurs once; manual priority, exclusions and the active track are retained.
- Media Session play is idempotent and pause is explicit. Current title, artwork, paused state and position are retained, with one foreground recovery attempt after an unexpected interruption. Manual pauses, stop and sleep timer are respected. A browser-restored page stays paused at its latest checkpoint until the user presses Play.
- Current playback can use the bounded recent-file cache even if linked-folder permission is subsequently lost. No full-library copy or server data is required.
- Android/Chrome own the quick-settings media card, notification lifetime, autoplay and background audio focus. A web app cannot guarantee that the card remains visible after pausing, another application claims audio focus, or the process is killed. No silent audio or background keepalive is used.
