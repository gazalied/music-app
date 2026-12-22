# Native Android edition

This edition reuses the look of the browser player but uses Android MediaStore to enumerate the entire indexed shared audio collection, including music and audio files in Downloads that Android has indexed. It requests READ_MEDIA_AUDIO on Android 13 and later, or READ_EXTERNAL_STORAGE on earlier Android versions; no all-files, network, write, or delete permission is required. It refreshes on launch/resume, on media changes, and on demand. App-private files and unindexed media are not accessible through this permission.

Music stays where it is. File data isn't copied into the PWA database, sent to a server, or included in the APK. Native MediaPlayer opens Android content URIs and plays local audio. Metadata from the index and embedded artwork are displayed by the locally bundled WebView UI. The browser PWA is unchanged.

Run `bash android/build.sh` with Android SDK API 35, Build Tools 35.0.0 and JDK 17+. The CI workflow provides a signed development APK. For persistent install upgrades, sign with the same private keystore via MUSIC_KEYSTORE and MUSIC_KEY_PASSWORD; do not check a key into Git. The CI development key is ephemeral; future builds cannot update an installed APK unless identically signed. System background/lock-screen behavior and the physical phone's media index require real-device testing.

Android reference: https://developer.android.com/training/data-storage/shared/media

The initial development APK is available as the music-android workflow artifact under [GitHub Actions](https://github.com/gazalied/music-app/actions) after the build succeeds. Android may request permission to install an APK from your browser; installation is a user action. Grant only the requested music/audio read permission when the app opens.

UI validation: a 390 × 800 Chromium mock of the Android bridge showed the indexed library immediately, selected and advanced tracks, then refreshed when a new indexed file appeared. This exercises the JavaScript adapter only, not Android MediaStore or native playback.
