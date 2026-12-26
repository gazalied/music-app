// This generic prompt is copied on demand. The app sends no audio or private data.
export const LYRIC_TRANSCRIPTION_PROMPT=`Transcribe the lyrics of the exact audio recording I attach, using only that recording and any text I supply. Produce a valid UTF-8 .ttml file for Music (word-synchronized Apple-style TTML). Do not fetch another recording, invent missing words, or borrow timestamps from another version.

TIMING AND ACCURACY
- Time 00:00.000 is the start of this exact recording, including its instrumental introduction. Listen and check anchors near the beginning, middle, and end. Correct any offset or drift.
- Keep the words as sung, including repeats. Omit invented words, translation and improvised non-lexical sounds unless I request them. Disclose uncertain transcription or timing separately.
- Use the Apple lyric profile exactly as in the example: namespace xmlns:itunes="http://music.apple.com/lyric-ttml-internal" and itunes:timing="Word". ALL begin/end clocks, including nested <span> clocks, must be ABSOLUTE MEDIA TIME from the audio start. Use MM:SS.mmm or HH:MM:SS.mmm consistently. Do not add a parent start to an absolute child clock.
- One <p> per sung phrase with its actual begin/end; one <span> per word or syllabic fragment with its actual begin/end. Each span must satisfy parent.begin <= span.begin <= span.end <= parent.end. Keep spaces, syllable joins and punctuation as sung; XML-escape special characters. A sustained note keeps its own end even when another voice starts. Do not shorten or redistribute word timing.
- If precise word boundaries cannot be checked, use verified line-level begin/end only, and explain the limitation outside the file. Do not interpolate word timestamps and call them exact.
- Music also accepts W3C media-time TTML with parent-relative timing and begin/end/dur, including s/ms offset expressions. For this deliverable prefer the explicit Apple absolute-clock profile; never mix parent-relative clocks into an absolute file.
- For different singers, declare ttm:agent IDs in <head><metadata>, then use ttm:agent="v1", "v2", etc. on each <p>. Overlapping lines must be separate independently timed <p> cues, sorted by beginning; do not serialize concurrent vocals. Mark a true backing vocal with ttm:role="x-bg" (not merely another lead singer). Keep the actual start/end and word boundaries for each voice.
- Leave the real instrumental intro, interludes and outro as intervals with no cue. End each phrase when vocals stop. Do not insert "...", "•••", "• • •", "[instrumental]" or placeholder words; Music automatically displays progressive three dots for meaningful gaps and suppresses dots for brief breaths. Don't infer gaps if timing is unknown.
- Before delivering, validate every parent/child interval and both absolute/relative timing conventions. Repair genuine inconsistencies against the actual audio, not by blindly clamping or shifting valid words. Deliver the .ttml file directly, plus standard LRC if requested, and a separate concise uncertainty note. No fabricated timestamp precision.

FORMAT EXAMPLE (invented text/timing only; do not include these example lyrics in my file):
<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word" xml:lang="en">
  <head><metadata><ttm:agent xml:id="v1" type="person"/><ttm:agent xml:id="v2" type="person"/></metadata></head>
  <body><div>
    <p begin="00:02.000" end="00:04.000" ttm:agent="v1"><span begin="00:02.000" end="00:03.000">Silver </span><span begin="00:03.000" end="00:04.000">lanterns</span></p>
    <p begin="00:03.500" end="00:05.000" ttm:agent="v2" ttm:role="x-bg"><span begin="00:03.500" end="00:05.000">Glowing</span></p>
    <p begin="00:10.000" end="00:12.000" ttm:agent="v1"><span begin="00:10.000" end="00:11.000">Blue </span><span begin="00:11.000" end="00:12.000">water</span></p>
  </div></body>
</tt>
In this example the first singer and backing singer overlap at 00:03.500–00:04.000. The break is 00:05.000–00:10.000, with no cue. Follow this structure using the actual attached recording, not the sample's words or times.`;
