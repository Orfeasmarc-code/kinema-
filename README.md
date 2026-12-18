# Kinema

A local, mobile-first video workspace for iPhone Safari. This foundation supports importing, previewing and scrubbing video, plus three silent simulated clips. Measurement tools are specified in [SPEC.md](SPEC.md) for subsequent milestones.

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
