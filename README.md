# Dismantle website

The website of [Dismantle](https://github.com/KamilKozera/dismantle), a Windows app that dims everything on the
screen except what you're reading. The page works like the app: it dims itself and keeps the sentence under the
mouse bright, so visitors try the idea before they download anything.

Address after publishing: https://kamilkozera.github.io/dismantle-website/

## Files

| File | What |
|---|---|
| `index.html` | the page; the English text lives here |
| `assets/strings.js` | Polish texts and the messages the demo shows |
| `assets/dismantle.js` | the dimming demo |
| `assets/style.css` | styles |
| `assets/*.png`, `assets/logo.svg` | logo, icons, social preview, settings screenshots |

No build step, no external requests, no cookies, no tracking. The language and the dimming settings are
remembered in the browser's `localStorage`.

## The demo

`assets/dismantle.js` follows the app closely:

- a WebGL overlay with the same math as the app's shader (rounded rectangles with a soft edge, `Overlay.hlsl`);
  without WebGL it falls back to Canvas 2D, and in Windows high contrast mode it stays off;
- the app's default profiles: spotlight 760 x 200, ruler 96 px high, text, element and active window
  (here: the section under the mouse);
- sentence rectangles built like `TextLayout.MakeSentence` (at most three per sentence, no gaps between lines);
- the Dismantle key: tap Right Ctrl to toggle, hold to peek, Right Ctrl + M for the next mode,
  Right Ctrl + arrows for the next or previous piece, Right Ctrl + wheel for bigger or smaller;
- on touch screens the sentence at the reading line stays bright while you scroll; a tap moves the line;
- keyboard focus always stays bright; `prefers-reduced-motion` turns off the animations.

## Try it locally

```powershell
python -m http.server 8000
```

Then open http://localhost:8000.

## Publishing on GitHub Pages

Settings > Pages > Build and deployment: Deploy from a branch, `main`, `/ (root)`. The empty `.nojekyll` file
turns off Jekyll. If the address changes, update `og:url`, `og:image` and `canonical` in `index.html`.

## Screenshots

`assets/settings-profiles-en.png` and `-pl.png` come from the app:
`dismantle ui snapshot <folder> --lang en --theme light` (and `--lang pl`).
