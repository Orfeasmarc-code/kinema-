# Kinema

Kinema is a mobile-first, client-side PWA for reviewing motion and acoustic impacts on iPhone Safari. See [SPEC.md](SPEC.md) for the measurement and verification contracts.

## Milestone 2 workspace

- **Video** shows the zero-based frame index, total frame count and media timestamp. The MOV/MP4 index uses the video track’s sample and composition tables, preserving variable and fractional timing. A manual capture rate maps constant playback to physical time only when you confirm one captured frame per playback frame. For unindexed files, a manual rate enables an approximate preview grid.
- **Calibrate** pauses on a verified frame. Tap two points, hold to magnify and drag, or use the arrow buttons for one-pixel nudges. Enter the reference length in metres or centimetres. Both scales include the contribution of independent 1.5 px endpoint estimates at one standard deviation. Ruler tolerance and perspective errors remain separate.
- **Audio** decodes a short clip on demand. Tap or drag the waveform to seek, pinch or use the zoom buttons, and select an impact to adjust its timestamp in milliseconds or by one sample. Peaks are absolute extrema in 2 ms windows selected by a rise in RMS energy. The detector uses a local 100 ms median and median absolute deviation, a −54 dBFS minimum and a default 35 ms separation. Unknown synchronization is reported as audio-relative timing.
- **Track** and **Analysis** are placeholders.

### Limits

Indexing reads bounded slices with an 8 MiB movie metadata limit and up to 500,000 video samples. One continuous edit with an optional leading gap is supported. Fragmented files, multiple video tracks and unsupported edits fall back to preview. A native decoded timestamp or a matching WebCodecs output is required for verification. The local AVC/HEVC fallback depends on browser codec support and a usable sync sample. If neither path verifies the frame, calibration stays unavailable.

Audio decoding accepts clips up to 60 seconds and 64 MiB with a 32 MiB decoded PCM budget. Files without a supported audio track still work in Video and Calibrate. Sample spacing gives editing resolution. Sound travel, synchronization and codec delay can limit accuracy.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

## Verify and preview production

```sh
npm test
npm run build
npm run preview
```

The service worker runs in production builds. Visit once online on localhost or HTTPS and let installation finish before testing offline. In Safari, use Share → Add to Home Screen and launch once online. Imported files are never uploaded or cached. Closing a clip or reloading clears the session.

## GitHub Pages

Select **GitHub Actions** under **Settings → Pages → Build and deployment**. Pushes to `main` run the test suite, build and deploy `dist/`. Relative URLs support `/kinema-/` and other project paths.

The three samples are original illustrations rendered for Kinema. Their 60 fps playback rate describes presentation time only. Inter is bundled under the [SIL Open Font License](public/inter-LICENSE.txt).
