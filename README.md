# Colour finder

A tiny camera app that tells you the colour of whatever you point it at.

**Open it:** https://ovanderstruys-alt.github.io/colour-finder/
**Android app:** https://github.com/ovanderstruys-alt/colour-finder/releases/latest/download/colour-finder.apk

## Using it

1. Allow the camera.
2. Line the thing up inside the circle (use the slider or pinch to zoom).
   With a photo, drag anywhere to move the circle, or tap to jump it to a spot.
3. Press the button. The screen fills with that colour and shows its hex code,
   name, a short description, and RGB/HSL values in the bottom-left corner.
   The text is black, or white when the colour is dark.
4. Tap the hex code to copy it. Tap anywhere else to scan again.

The button also shows the colour under the circle live, before you press it.

## Installing

- **iPhone / iPad:** open the link above in Safari, tap Share, then
  **Add to Home Screen**. It opens full screen and the camera works.
- **Android:** download the APK above and open it (allow installing from your
  browser when asked), or open the link in Chrome and choose **Install app**.

## How it's built

- `index.html` is the whole app. `manifest.webmanifest`, `sw.js` and `icons/`
  let it install to the home screen and work offline.
- The site is served by GitHub Pages from the `gh-pages` branch.
- `.github/workflows/android-apk.yml` wraps the app in an Android project with
  Capacitor, builds the APK and attaches it to a release every time `gh-pages`
  is updated. `android-assets/` holds the Android icon layers.
