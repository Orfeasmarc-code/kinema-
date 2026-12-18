# Kinema

Kinema is a mobile-first, client-side PWA for reviewing motion and acoustic impacts on iPhone Safari. See [SPEC.md](SPEC.md) for the measurement and verification contracts.

## v1.0.0 workspace

- **Video** shows the zero-based frame index, total frame count and media timestamp. The MOV/MP4 index uses the video track’s sample and composition tables, preserving variable and fractional timing. A manual capture rate maps constant playback to physical time only when you confirm one captured frame per playback frame. For unindexed files, a manual rate enables an approximate preview grid.
- **Calibrate** pauses on a verified frame. Tap two points, hold to magnify and drag, or use the arrow buttons for one-pixel nudges. Enter the reference length in metres or centimetres. Both scales include the contribution of independent 1.5 px endpoint estimates at one standard deviation. Ruler tolerance and perspective errors remain separate.
- **Audio** decodes a short clip on demand. Tap or drag the waveform to seek, pinch or use the zoom buttons, and select an impact to adjust its timestamp in milliseconds or by one sample. Peaks are absolute extrema in 2 ms windows selected by a rise in RMS energy. The detector uses a local 100 ms median and median absolute deviation, a −54 dBFS minimum and a default 35 ms separation. Unknown synchronization is reported as audio-relative timing.
- **Track** records a single object on verified frames. Tap, drag with the loupe or nudge to set a manual anchor. Auto-advance samples every 1, 2 or 5 frames. Auto-track uses every frame and stops at the next manual anchor. Choose a textured circle or square, including the outline if possible. For the projectile sample, try a 189 px circle centred on the ball. Correct a lost point manually and restart. Undo restores changes including invalidated automatic points.
- **Analysis** uses the first tracked point as origin with positive y upward. Select another point or rotate the axes in settings. Confirm real-time playback or supply the capture rate in Video before reading physical rates. Tap or drag in the plots to inspect values. Pinch or use the zoom buttons. Confirm vertical alignment for measured gravity and potential energy. Enter mass in kilograms for energy.
- **Export** saves a CSV row per indexed frame with missing values left blank. JSON contains raw observations, timing evidence, settings, calibration, impact samples, fits and derived measurements. PNG composites the current verified frame and trajectory with a scale bar. Files stay local unless you explicitly share them.

### Methods

Tracking uses a fixed luminance template in a module worker. Patches over 63 px are sampled at half or third resolution. The linear predictor uses the last displacement and timestamp interval ratio. The tracker pauses for low contrast, an NCC score below 0.72, a distinct runner-up within 0.06, abrupt jumps or boundary maxima. Confidence combines positive similarity with the runner-up margin. It is not a probability. Check motion blur, rotation and perspective manually.

Three-point differences use actual indexed times. Optional local polynomial smoothing defaults to seven samples and degree three. Segments split at missing observations, time gaps and aligned impacts. Global linear and projectile fits use raw points and start at the segment’s first time. The harmonic search tests 1–64 cycles with at least three intervals per cycle and requires R² ≥ 0.75 and improvement over a quadratic trend. Fit uncertainty includes independent 1.5 px placements and shared scale and origin contributions conditional on the time map. It excludes ruler tolerance, timestamp errors and model bias.

Acoustic analysis uses independent sample rounding plus optional extra timing uncertainty, accounting for the shared impact in adjacent intervals. Heights assume equal takeoff and landing elevation and standard gravity. Review detected peaks for echoes and unrelated sounds. Unknown synchronization permits audio-relative intervals only. Video restitution uses separate quadratic fits on either side of an aligned contact with a stationary horizontal surface.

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

The service worker runs in production builds. Visit once online on localhost or HTTPS and let installation finish before testing offline. In Safari, use Share → Add to Home Screen and launch once online. Navigation checks the network first. A complete versioned install provides the offline fallback. Activation claims clients and removes obsolete Kinema caches for this scope. Imported files are never uploaded or cached. Closing a clip or reloading clears the session.

## GitHub Pages

Select **GitHub Actions** under **Settings → Pages → Build and deployment**. Pushes to `main` run the test suite, build and deploy `dist/`. Relative URLs support `/kinema-/` and other project paths.

The three samples are original illustrations rendered for Kinema. Their 60 fps playback rate describes presentation time only. Inter is bundled under the [SIL Open Font License](public/inter-LICENSE.txt).
