# Colour finder

A tiny camera app that tells you the colour of whatever you point it at.

1. Open `index.html` in your phone's browser and allow the camera.
2. Line the thing up inside the circle (use the slider or pinch to zoom).
   With a photo, drag anywhere to move the circle, or tap to jump it to a spot.
3. Press the button. The screen fills with that colour and shows its hex code,
   name, a short description, and RGB/HSL values in the bottom-left corner.
   The text is black, or white when the colour is dark.
4. Tap the hex code to copy it. Tap anywhere else to scan again.

The button also shows the colour under the circle live, before you press it.

Browsers only allow the camera on `https://` pages (or `localhost`), so host the
file somewhere like GitHub Pages to use it on a phone. If the camera isn't
available, the button opens your phone's camera/photo picker instead.
