# Kinema engineering specification

**Revision 1 · Milestones 0 and 1 · Primary target iPhone Safari**

Kinema is a client-side instrument for measuring planar motion and timing acoustic impacts from local video. The user must be able to trace every reported quantity back to a source frame or sample, a calibration, a time basis, and the assumptions used to derive it.

## 1. Scope and release boundaries

| Stage | Deliverable | Exit condition |
| --- | --- | --- |
| M0 · Foundation | Strict TypeScript, React, Vite, Vitest, static Pages pipeline, PWA shell | Clean install, tests and type-checked production build succeed. Assets resolve from a subdirectory. |
| M1 · Workspace | English mobile UI, local file selection and drop, inline player, preview details, bundled example videos, offline shell | The user can load, scrub and close a clip, recover from an invalid file, reopen the same file and preview offline after installation. |
| Later · Time and space | Indexed decoding, verified frame stepping, time evidence and two-point calibration | A test grid and timestamped clips reproduce known distances and times with uncertainty. |
| Later · Events and positions | Waveform, transient detection, manual points and worker tracking | Synthetic impacts and translations are recovered. The user can audit and override each result. |
| Later · Measurement and export | Smoothed kinematics, energy, restitution, charts, trajectory and export | Analytical fixtures pass. Exported data reproduces the displayed results and limitations. |

M0–1 provide preview only. “Ready” means ready to select a clip. The preview shows intrinsic display dimensions and elapsed duration rounded down to whole seconds. The bundled silent simulations have known 60 fps presentation cadence. Their motion is illustrative and does not establish physical scale or capture timing. Imported files show unknown FPS. Native player scrubbing is approximate. No calibrated measurements are available in this release.

The remaining measurement sections define contracts for subsequent work. Create domain directories when their first implementation and tests land.

## 2. System boundaries

- Run entirely in the browser. Serve static files over HTTPS. No backend, remote processing, external API, analytics, telemetry, CDN dependency, or video upload. Keep file contents, names, sample data, coordinates, exports and errors out of network requests and logs.
- React and React DOM are the only direct runtime packages. Use Vite, the React plugin, strict TypeScript and Vitest for development. Prefer browser primitives, typed arrays, SVG and Canvas. Justify and measure any future dependency, including demuxers, for bundle size, memory, license and offline behavior. Lazy-load heavy code locally.
- Target Safari 16.4+ syntax and feature-detect optional APIs individually. Support Safari tabs and standalone Home Screen windows. A missing capability disables only dependent actions. Never send a clip elsewhere to resolve compatibility.
- One active clip per workspace. Keep user data in volatile memory. Closing, replacing or refreshing discards the session. A future save feature requires an explicit user action, a versioned schema and a local delete control. Never cache user media or blob URLs.
- Treat files, container lengths, rotation tags, timestamps, dimensions and exported strings as untrusted. Validate sizes before allocating. Render names as text. No raw HTML. Report unsupported formats and recoverable errors in English.

### Module map

| Path | Owns | Boundary |
| --- | --- | --- |
| `src/App.tsx` | Session lifecycle, file picker, drag and drop, help, status | Owns selection. Delegates decoding and numerical work. |
| `src/video/` | File validation, object URL lifetime, native preview, later sample index, timing evidence and frame provider | Exposes display-space rasters, timestamps and verification state. |
| `src/audio/` | Web Audio extraction, aligned sample windows, waveform pyramid and impact candidates | Exposes millisecond events and quality flags. |
| `src/calibration/` | Display transforms, touch loupe, two endpoints and scale | Exposes a scale, origin, axis convention and covariance. |
| `src/tracking/` | Template, search region, worker messages, NCC and manual edits | Emits raw pixel observations. Never smooth inside the tracker. |
| `src/physics/` | Pure SI transformations, local polynomial fits, derivatives, energies, restitution and propagation | Accepts validated data without DOM or React dependencies. |
| `src/ui/` | Instrument styles, icons, controls, future overlays, linked charts and local exports | Converts to display units at the last step. |
| `public/`, `sw.js`, `vite.config.ts` | Install assets, static samples and cache revisions | All paths are deployment-relative. |

### Lifecycle and invalidation

1. Start idle. Selecting a file creates a fresh session. Canceling the picker leaves the workspace unchanged. Metadata loading leads to preview or a dismissible error. Close returns to idle.
2. In analysis builds, index tracks before enabling precise steps. Calibration and audio detection may proceed independently. Tracking requires a verified frame and a manual seed. Pixel-space review remains available without scale.
3. Tag asynchronous tasks with a session ID and increasing revision. Ignore stale callbacks and worker responses. Cancel pending seeks, terminate workers, detach the player, close frame handles and audio contexts, revoke object URLs and release buffers on replacement or teardown. Make cleanup safe under React Strict Mode.
4. A point edit invalidates dependent automatic points through the next manual anchor, local fit windows and dependent metrics. Scale changes preserve pixel observations. Time-map edits invalidate physical time, derivatives and event alignment. Mass changes affect energy only. Keep raw observations separate from derived caches.
5. Suspend decoding on backgrounding. Resume only after revalidating the session and current position. Never advance measurement time from wall-clock delay.

## 3. Data contracts for analysis

Use finite double precision internally. Distinguish missing values (`null`) from zero. Never serialize NaN or Infinity. Use zero-based indices, seconds for media and physical time, milliseconds for event readouts, metres, kilograms and radians for calculations. Uncertainties are one standard deviation unless marked otherwise. Store raw timestamp ticks for audit. Preserve integer ticks as decimal strings if values exceed safe integer precision.

```ts
type Vec2 = { x: number, y: number }
type Cov2 = { xx: number, xy: number, yy: number }
type Estimate = { value: number, sigma: number | null }
type Rate = {
  kind: 'constant' | 'variable' | 'unknown'
  fps: number | null
  evidence: 'sample-table' | 'decoded-pts' | 'observed' | 'none'
  intervals: number
  reason: string | null
}
type TimeSegment = {
  startMediaS: number, endMediaS: number, startPhysicalS: number
  physicalPerMedia: Estimate
  source: 'verified' | 'user'
}
type Frame = {
  index: number, ptsTicks: string, mediaS: number, durationS: number | null
  physicalS: Estimate | null, seek: 'verified' | 'approximate' | 'unavailable'
}
type Video = {
  widthPx: number, heightPx: number, rotationDeg: 0 | 90 | 180 | 270
  durationS: number | null, ticksPerSecond: number, presentation: Rate
  captureFps: Estimate | null, timeMap: TimeSegment[]
}
type Calibration = {
  frame: number, aPx: Vec2, bPx: Vec2, covA: Cov2, covB: Cov2
  lengthM: Estimate, scaleMPerPx: Estimate, originPx: Vec2
}
type Observation = {
  frame: number, pointPx: Vec2 | null, covariancePx2: Cov2 | null
  source: 'manual' | 'ncc' | 'missing'
  ncc: number | null, runnerUpNcc: number | null
  review: 'accepted' | 'uncertain' | 'rejected'
}
type Impact = {
  sample: number, sampleRateHz: number, mediaMs: Estimate
  physicalMs: Estimate | null, amplitude: number
  source: 'detector' | 'manual', flags: string[]
}
type Fit = { degree: number, windowFrames: number, splitAtFrames: number[] }
type VectorEstimate = { value: Vec2, covariance: Cov2 | null }
type Result = {
  frame: number, positionM: VectorEstimate | null
  velocityMps: VectorEstimate | null, accelerationMps2: VectorEstimate | null
  kineticJ: Estimate | null, potentialJ: Estimate | null, flags: string[]
}
type Collision = {
  beforeFrames: number[], afterFrames: number[], normal: Vec2
  restitution: Estimate | null, flags: string[]
}
type SessionV1 = {
  schemaVersion: 1, revision: number, id: string, video: Video, frames: Frame[]
  calibration: Calibration | null, observations: Observation[], impacts: Impact[]
  fit: Fit | null, massKg: Estimate | null, gravityMps2: Estimate | null
  results: Result[], collisions: Collision[], warnings: string[]
}
```

A session is a logical model. Store large tables in typed arrays or paged blocks. Keep File, PCM, images, worker handles and blob URLs outside the serializable record. Require sorted unique frame keys, nonnegative sigmas, positive semidefinite covariance and valid references. Record processing parameters, decoder evidence, shared input uncertainties, algorithm version and user overrides with results so recomputation remains possible. Unknown covariance must remain unknown. Reject incompatible schema versions with a readable error.

## 4. Video and time

**Selection.** Use a user-initiated file input accepting video and common MOV/MP4 extensions. Omit the capture attribute so Photos and Files remain available. Handle empty MIME types, export transcoding, zero-byte files, audio-only files, protected content and unsupported codecs. Prefer local object URLs, inline playback and metadata preload. Do not copy entire videos to base64 or read them eagerly.

**Indexing.** For supported MOV/MP4 use bounded File slices to read track timescales, sample durations, composition offsets, sync samples, edit lists and display transform. Decode order can differ from presentation order. Apply edits and sort by presentation time. Preserve original precision, orientation, clean aperture and pixel aspect. Reject malformed or out-of-range table entries. Surface unsupported edits explicitly.

**Rate evidence.** Compute adjacent presentation intervals from complete, consecutive samples within a continuous segment. Exclude discontinuities from a cadence fit and expose gaps. Require at least eight good intervals before classifying a measured rate. Test a constant-period model against accumulated timestamps allowing one container tick of quantization. Report the measured rational rate, including fractional rates such as 30000/1001. If genuine interval variation exceeds quantization, report variable rate and use actual times. Sparse, contradictory, duplicated or nonmonotone evidence requires review or unknown status.

- Inspect 30, 60, 120 and 240 fps iPhone clips and slow-motion edits. A Photos export may flatten a 240 fps capture into 30 fps playback. A nominal header, screen refresh, `timeupdate`, frame count divided by duration, or dropped compositor callbacks cannot prove capture FPS. Never substitute 30.
- A `requestVideoFrameCallback` media timestamp can confirm the presented frame. Display cadence alone is weak evidence on a 60 Hz device. Track gaps and report estimates separately. Preserve manual overrides and their source.
- Map each half-open media segment by `t = t0 + r (m − m0)`. For one output frame per captured frame, `r = playbackFPS / captureFPS`. Thus eight seconds of 30 fps presentation from 240 fps capture represent one physical second. Do not apply this ratio to interpolated or duplicated frames. Do not correct twice for edits. Require evidence or user confirmation for real-time mapping. Missing mapping permits media-time plots only. Split derivatives at cuts and changes in rate.

**Stepping.** Step by presentation index. Seek to an interior point of the target presentation interval, await seek completion and verify decoded media time against the indexed sample within timestamp precision. Ignore old callbacks. Serialize seeks, coalesce scrubs and bound retries. If necessary and supported, use WebCodecs with a local demuxer to decode from the preceding sync sample and match output PTS. Close unused VideoFrames immediately. When verification fails label the step approximate, disable frame-exact operations and offer manual preview. Never promise frame accuracy from currentTime alone.

**Memory.** Keep one active decoder, one in-flight request and a byte-limited working set. Initial target for app-owned raster buffers is 32 MiB. One 3840 × 2160 RGBA frame costs about 31.6 MiB. Crop or downsample before allocating tracking buffers. Keep transforms back to native pixels. Use transferable buffers, release ImageBitmaps, shrink unused canvases and evict least-recently-used entries. Reduce resolution or constrain the selection before exceeding the budget. The browser's decoder memory is additional. Test on hardware.

## 5. Acoustics

1. On a user gesture, resume a local AudioContext. Detect audio availability and track offset. Decode short, bounded audio with Web Audio. Budget PCM as `4 × channels × samples` bytes plus decode copies. Use the actual AudioBuffer sample rate after resampling. For long clips, demux bounded windows with overlap and a supported local decoder, or request a shorter clip. Keep video analysis available when audio is missing or unsupported.
2. Remove DC per window. Compute waveform min/max bins at multiple display resolutions. Retain the original sample indices. Detect on per-channel magnitudes or energy to avoid stereo phase cancellation. Never time a peak from chart pixels.
3. Define onset strength as the positive increase of short-window RMS energy amplitude. Estimate local background by median and median absolute deviation. Use a documented noise floor, configurable multiplier and refractory period. Merge adjacent detections, retain the strongest candidate, then refine within the original samples to the first significant rise or absolute peak. Label the chosen event definition. Flag clipping, echoes and weak signals. Allow manual adjustment.
4. For sample index `i` and effective rate `fs`, compute `mediaMs = 1000 × (trackStartS + i/fs − primingS)` after accounting for edits and decoder trimming exactly once. Align to the video origin and apply the time map separately. A sample at 48 kHz spans 0.02083 ms. Sample resolution permits sub-frame timing. Actual accuracy includes synchronization, onset width, resampling, codec delay and sound travel. For known path length `d` and speed `c`, reduce arrival time by `d/c` in physical seconds and propagate both uncertainties. If sync is unknown, report audio-relative timing only.

## 6. Spatial calibration

Work on a stationary camera with a reference in the plane of motion. A scalar calibration assumes negligible distortion, perspective variation and out-of-plane motion. Warn that panning, changing zoom, rolling shutter or a tilted reference can bias results. Require recalibration after any geometry change.

- Use upright display raster coordinates with top-left origin, x right and y down. Pixel centres are half a pixel from image edges. Map touch points through the inverse pan, zoom, letterbox and rotation transforms. Device pixel ratio affects backing stores only. Reject touches in bars. Check round trips at portrait and landscape corners.
- Collect endpoints A and B on one verified frame. Show an offset magnified crop with target crosshair on pointer down and drag. Flip above, below or beside the finger at viewport edges, keep the target visible, clamp the crop and preserve the true crosshair. Provide nudge controls, undo, endpoint labels, numeric length and units. Commit on release and restore on cancellation.
- Convert reference length L to metres. Set `D = ‖B − A‖`, `u = (B − A)/D`, `s = L/D`. Require positive finite L and D. Reject indistinguishable points and warn for short baselines. With independent endpoint covariances, `σD² = uᵀ(CA + CB)u`. For independent L, `σs² = σL²/D² + L² σD²/D⁴`. Obtain localization uncertainty from repeated placements or a disclosed user estimate. Never invent zero error.
- Default the physical origin to A. For pixel point P and origin O, `q = s diag(1,−1)(P − O)`. Use a user-confirmed vertical axis for gravity or rotate into that basis before energy calculations. The reference line sets scale and need not be horizontal. If O shares A, propagate their dependence.

## 7. Tracking

Seed a fixed-size textured template on a verified frame. Convert template and search crop to a consistent luminance format. Run matching off the UI thread in a dedicated module Web Worker. Supply only bounded crops and transferable ArrayBuffers. Retain the full-resolution coordinate transform.

For template T and candidate patch I at displacement d, over the same N pixels,

```text
aᵢ = Tᵢ − mean(T)                 bᵢ = Iᵢ(d) − mean(I(d))
NCC(d) = Σ aᵢ bᵢ / sqrt(Σ aᵢ² × Σ bᵢ²)
```

Reject near-zero variance and incomplete windows. Limit numerical roundoff to [−1, 1]. Use the highest score and the margin over the strongest spatially distinct runner-up. Suppress the winner's immediate neighbourhood before ranking alternatives. Confidence is a similarity and ambiguity indication. It needs independent calibration before it can represent a probability or position sigma. Validate score and margin thresholds on labelled fixtures. Flag boundary maxima, occlusion, repeated patterns, abrupt jumps and low texture for human review. Keep missing points missing.

| Request or response | Required payload in addition to session ID, revision and request ID |
| --- | --- |
| seed | Frame index, template dimensions, luma buffer, anchor pixel |
| search | Frame index, crop origin and dimensions, resolution ratio, luma buffer |
| match | Frame index, native pixel coordinate or null, best/second scores, reason flags |
| cancel / error | Canceled request or stable error code and recoverability |

Limit outstanding searches to one. Break long scans into cancellable blocks or terminate the worker. Never allow late results to overwrite a manual correction. Manual points remain locked during reruns unless explicitly unlocked. Re-seed from a correction, keep the original measurement history and permit per-frame undo. Avoid auto-updating a template across uncertain frames.

## 8. Kinematics, energetics and error

Fit x and y independently against actual physical seconds. Keep raw, smoothed and derived series distinct. Never bridge missing data, impacts, time discontinuities or unaccepted observations.

### Local polynomial and derivatives

Use Savitzky–Golay smoothing. Start with an odd seven-sample window and degree three for continuous segments. Expose both parameters. Require degree ≥ 2 for acceleration and more samples than coefficients. At target time tᵢ, centre and scale times by a positive span h for conditioning.

```text
τⱼ = (tⱼ − tᵢ)/h
Vⱼₖ = τⱼᵏ, k = 0 … degree
β = argmin Σⱼ wⱼ (qⱼ − Σₖ Vⱼₖ βₖ)²
position = β₀       velocity = β₁/h       acceleration = 2β₂/h²
```

Solve by QR or an equivalently stable factorization. Uniform sample spacing and fixed weights permit precomputed convolution rows. Refit on actual timestamps for irregular samples. Use equal weights unless validated localization variances support weighting. Near segment ends use a full one-sided window and flag it. Report missing when support is inadequate or the system is ill-conditioned. Do not smooth through a collision. Show the effect of the window on short events.

### Derived measurements

| Quantity | Definition and guard |
| --- | --- |
| Speed | `‖v‖` in m/s. Require physical time and scale. |
| Kinetic energy | `K = m (vx² + vy²)/2`. Require mass m > 0 in kg. Translational component only. |
| Gravitational potential | `U = m g (y − y₀)`. Disclose reference, vertical alignment and g. Suggested standard gravity is 9.80665 m/s². |
| Mechanical energy | `K + U` under the stated model. Do not imply conservation. |
| Restitution | For unit contact normal n, let `u = (v₁ − v₂) · n`. Use fits on opposite sides of the event, extrapolated to contact. `e = −u_after/u_before`. For a fixed surface set v₂ = 0. Require approach before and separation or rest after. |

Reject restitution if approach speed is indistinguishable from zero. Never clamp unexpected values into [0, 1]. Flag inconsistent geometry, timing or an unmodelled energy input. Omit unsupported outputs and state what information is missing.

### Propagation and reporting

Carry covariance for localization, common scale, origin, time map, frame timestamps, impact alignment, mass and gravity. State independence assumptions. For differentiable output f with Jacobian J, use `Cout = J Cin Jᵀ`. A fit row H gives `H Cq Hᵀ` for fixed timing. Include cross terms for overlapping windows and shared parameters. Scale error is common to every point. It does not average away over frames.

- For fixed independent timing and scale, `q = s p` gives `Cq = s² Cp + p pᵀ σs²`. For time stretch r, velocity scales as `1/r` and acceleration as `1/r²`.
- Kinetic energy has gradient `(‖v‖²/2, m vx, m vy)` with respect to `(m,vx,vy)`. For restitution with `a = u_before`, `b = u_after`, the gradient in `(a,b)` is `(b/a², −1/a)`. Shared scale cancels in that ratio.
- For timing variance, perturb source timestamps and refit or differentiate the full fit. Use seeded Monte Carlo for strongly nonlinear cases with declared distributions. Never use an unstable denominator. Keep systematic limitations such as parallax separate from random error.
- Round uncertainty to one or two significant digits and value to the same decimal place for display. Retain full precision in exports. Mark unknown bounds as unavailable.

## 9. Interaction and output

Use dark surfaces, high-contrast type, quiet status, consistent SI labels and colour-independent state cues. Honour safe areas, browser zoom, reduced motion and keyboard focus. Primary controls need at least 44 × 44 CSS pixels. Preserve native video controls in preview. Announce loading, errors, lost tracks and unavailable measurements. Keep user text local.

Synchronize a frame cursor across the player, waveform, time-series charts and trajectory. Scrub or drag for selection, pinch to zoom, and provide keyboard and button alternatives. Show sample points, manual edits, confidence warnings, gaps and uncertainty bands. Decimate only for display. Map overlays using the same display transform as the loupe and recalculate on rotation or resize.

- CSV export uses UTF-8, stable English headers with units, decimal points, quoted strings, escaped quotes, blank missing cells and one row per presentation frame. Include frame index, media and physical time, raw pixels, source, confidence, positions, velocity, acceleration, uncertainty and flags. Include calibration, event alignment, fit settings and version in companion metadata. Prevent spreadsheet formula injection in free-text fields.
- Export a locally composited PNG with selected frame, trajectory, units, scale bar, time basis, legend and uncertainty. Use Canvas toBlob and user-initiated download or the supported iOS share sheet. Limit canvas resolution and release temporary URLs. Never share automatically.

## 10. Installation, deployment and reliability

Vite uses `base: './'`. The manifest id, scope and start URL resolve relative to the deployed folder. Include normal 192 and 512 px icons, a maskable icon and a 180 px Apple touch icon. Host locally bundled fonts with license notices. Keep a single document entry without server rewrites.

The production build enumerates dist assets and hashes their paths, contents and worker logic. The worker installs the complete allowlist into a revisioned, scope-specific cache. A failed install must leave the previous version usable. Activate after previous clients close, delete only obsolete Kinema caches for that scope and serve the shell at the directory URL. Serve cached single-range media with inclusive HTTP bounds, 206 and Content-Range, or 416 when unsatisfiable. Ignore requests outside the static allowlist. No background sync. A first online visit and successful installation are required. iOS storage eviction can require another online visit.

Use Node 24 and the committed npm lockfile. Run `npm ci`, `npm test`, then `npm run build`. Vite development mode omits service worker registration. Check the production build on localhost and at a nested path such as `/kinema-/`. Enable GitHub Actions as the repository's Pages source. The workflow on pushes to main configures Pages, tests, builds and uploads dist, then deploys in the github-pages environment with contents read, Pages write and OIDC token write. Never include secrets or user media in the artifact.

## 11. Verification gates

**Every math, audio and tracking algorithm requires automated Vitest tests against known analytical results in the same change.** Test pure numerical kernels independently of React, workers and media decoders. Use deterministic synthetic inputs, derive expected values independently and assert units, bounds and tolerances. Include invalid input, numeric degeneracy and resource cancellation. Snapshots and visual inspection cannot establish numerical accuracy.

| Area | Required analytical checks as each feature lands |
| --- | --- |
| Preview and offline | 59.99 s displays 0:59, 60 displays 1:00. Missing metadata stays unknown. First two bytes of abcdef are ab with 206 and length 2. Reject a range starting at byte 6. |
| Timeline | Exact rational PTS for 30/60/120/240 and 30000/1001, variable intervals, out-of-order decode, dropped callbacks, edits, duplicate timestamps, insufficient data and 8× slow motion. Assert no invented capture rate. |
| Audio | At 48 kHz an impulse at index 6000 occurs at 125 ms. A 15 ms track offset gives 140 ms. Check silence, polarity reversal, opposite stereo channels, separated impulses, refractory merging, clipping, resampling and window boundaries. |
| Calibration | (0,0) to (300,400) px with L = 2 m yields 0.004 m/px. Independent 1 px endpoint sigmas and exact L yield σs = 0.0000113137 m/px. Test zero baseline, rotation and inverse loupe transforms. |
| Tracking | Translate a unique patch by (+3,−2) px. Positive gain and offset preserve NCC = 1. Intensity inversion gives −1. Flat patches, ties and occlusion require review. Check manual edit precedence. |
| Smoothing | Constant, linear, quadratic and cubic signals reproduced to floating-point tolerance with a cubic fit. For `x = 2 + 3t + 4t²`, expect `v = 3 + 8t`, `a = 8`, including irregular times and edges. Test rank failure and impact splits. |
| Mechanics | For 2 kg at (3,4) m/s expect 25 J. A −4 to +3 m/s bounce gives 0.75. Near-zero approach is invalid. Free flight follows `y = y₀ + v₀t − gt²/2`. |
| Uncertainty | Compare analytic Jacobians with independent finite differences. For 2 kg and speed 5 ± 0.1 m/s with exact mass, linearized σK is 1 J. Shared scale cancels from restitution. Test missing sigmas and correlated errors. |

Use absolute and relative tolerances justified by precision and conditioning. For well-scaled exact polynomial fixtures start at 1e−9 absolute. Specify sample-level acceptance for audio and pixel-level acceptance for tracking. Keep regression fixtures small, redistributable and free of private media.

Before a release, verify on iPhone Safari and Home Screen in portrait and landscape. Check Photos and Files, permission cancellation, local MOV/MP4 compatibility, corrupt files, repeated close/reopen, offline cold launch after installation, update recovery, storage pressure and background resume. Inspect network requests for absence of user data. Profile sustained high-resolution decoding and release of buffers on device. Desktop WebKit automation supplements this device pass.
