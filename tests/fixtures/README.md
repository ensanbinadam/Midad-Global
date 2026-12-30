# Synthetic video fixtures
Generated locally with FFmpeg using its color and sine filters; no third-party video or music. Blue frames, a 440 Hz test tone, or no audio. Formats: MP4/PCM (12 s), MKV/PCM (2 s), MP4/AAC (2 s), WebM/Opus (2 s), MP4/no audio (1 s). The PCM files allow testing the actual reader even in Node without WebCodecs; the compressed files test container/packet identification, and can also be tried in modern browsers.

Two additional synthetic 440 Hz audio-only fixtures (MP3 and AAC/M4A, 2 seconds) are used for browser URL tests.
