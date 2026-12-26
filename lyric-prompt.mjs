// No user metadata, file bytes or history are sent anywhere. This generic
// prompt is copied only when the user presses the dedicated button.
export const LYRIC_TRANSCRIPTION_PROMPT=`Transcribe the lyrics of the audio recording I attach, using only the supplied recording and any text I supply. Produce a valid UTF-8 .ttml file for the Music app (TTML, Apple-style word timing). Do not fetch another recording, invent missing words, or assume timing from a different recording.

ACCURACY
- The timeline starts at 00:00.000 of the exact attached audio, including its introduction. Listen to the actual recording, check anchors near the beginning, middle, and end, and correct offset or drift.
- Retain the words as sung, correct spelling/case where clearly heard, preserve repeated lines, and omit improvised non-lexical sounds unless I explicitly ask to include them.
- For each sung phrase use one <p> with its actual beginning and ending. Add a <span> per word (or syllable/timed fragment) with accurate start AND end times. Use absolute media-clock timestamps throughout, in MM:SS.mmm (or HH:MM:SS.mmm), measured from the start of this recording, not relative to the line. Keep normal spaces between words and XML-escape &, < and >.
- Do not fabricate precise word times. If you cannot listen or verify precise word boundaries, explicitly disclose the limitation outside the file, and use verified line-level timing (a <p> with text, no estimated spans) instead. Mark uncertain words for review outside the file.
- For overlapping lead/background vocals, use separate <p> cues with their own intervals even if times overlap, sorted by start. Preserve simultaneous words rather than serializing them. Give each cue a complete bounded interval.
- Leave instrumental intros, breaks, and outros as actual time gaps between cues, with no placeholder lyric or ellipsis. Music itself displays three dots during gaps. Never insert strings such as "...", "•••", "[instrumental]" or fabricated words as lyrics. Do not extend a cue through a musical break.
- Deliver this exact-format .ttml file directly (not a screenshot or text-only code block); if possible also provide a standard line-timed .lrc as a fallback. Include a short separate note about any uncertainty. Preview the timestamps against the recording before delivery.

FORMAT SAMPLE (invented text/timing only; do not copy these lines into my file):
<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word" xml:lang="en">
  <body><div>
    <p begin="00:02.000" end="00:04.000"><span begin="00:02.000" end="00:03.000">Silver </span><span begin="00:03.000" end="00:04.000">lanterns</span></p>
    <p begin="00:10.000" end="00:12.000"><span begin="00:10.000" end="00:11.000">Blue </span><span begin="00:11.000" end="00:12.000">water</span></p>
  </div></body>
</tt>
In this example the instrumental interval is 00:04.000–00:10.000; there is deliberately no cue during it. Follow this structure using the real recording, not the example's words or timestamps.`;
