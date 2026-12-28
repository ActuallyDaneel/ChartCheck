# ChartCheck

A Chrome and Edge extension that finds charts in your feed and puts a badge on each one.

| Badge | Meaning |
| --- | --- |
| Green ✓ | No presentation problems found. Point at the tick to see the words. Small notes may be in the details. |
| Amber ! | Read with care: missing context, or an unusual choice the chart does state. |
| Red ✕ | A serious distortion the chart does not mention, such as a cut-off bar axis. |
| Grey ? or – | Too small to read (?), or not checked (–). |

Click a badge for the evidence and what the chart does support. A tick means the chart is
drawn fairly. It does **not** mean the numbers are true.

## Try it

1. `npm install`, then `npm run build`.
2. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick `dist`.
3. The settings page opens. Paste an OpenRouter key or a Claude API key and save.
4. Open X, Reddit, LinkedIn, Facebook, Instagram, Threads or Bluesky.

## How it works

1. `content.js` waits until an image stays near the screen, then passes on its address and the post text.
2. `background.js` shrinks the image and drops most photos locally (`looksDrawn` in `images.js`).
3. Claude Haiku 5.5 answers one question: is this a data chart?
4. Claude Sonnet 5.6 (or Opus 5.6) goes through the checks in `rubric.js` and lists what it finds.
   If its safety filter declines a chart, the Claude API retries on another Claude model. With an
   OpenRouter key there is no retry, and the badge is a grey –.
5. Charts the page draws itself (SVG or canvas) have no image to fetch. `drawn.js` waits until one is
   still, fully on screen and not covered, then `background.js` takes a screenshot and crops it to the
   chart with its title, legend and caption. Switching views checks the new view, up to 6 per chart
   and visit. Hovering, resizing and live updates do not. This needs **Run on every website** to be on.
6. `toVerdict` in `rubric.js` turns the findings into a badge using fixed rules.

Keys starting with `sk-or-` go to OpenRouter, all others to the Claude API. The differences are in
`serviceOptions` in `claude.js`.

To change what counts as misleading, edit `rubric.js`, then raise `CACHE_VERSION` in
`background.js` so old results are not reused.

## Tests

- `npm test`: the verdict rules and image helpers.
- `npm run test:browser`: the built extension in real Chrome, on a pretend feed with canned API
  replies. It does not measure how good the reviews are.
- `npm run test:drawn`: the same for charts drawn by the page.
- `eval/`: 80 charts with known answers, for comparing models. Results are in
  [eval/RESULTS.md](eval/RESULTS.md).

## Known gaps

- Review quality is measured on invented charts only, not on charts from real feeds.
  See [eval/RESULTS.md](eval/RESULTS.md).
- Charts embedded from another site (in a frame, such as Datawrapper) and video are skipped.
- A drawn chart taller than the window is never fully on screen, so it is not checked.
- Reviews of drawn charts were right on all 16 invented test charts, but have not been measured on
  charts from real websites.
- Each user needs their own API key. A public release would need a server that holds the key.
