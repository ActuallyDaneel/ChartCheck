# Which model reviews charts best?

Run on 24 December 2026 through OpenRouter, with drawn charts added on 26 December. Total cost $5.99.

**Pick: Claude Sonnet 5.6.** It made no mistakes on either set, in about 3 to 4 seconds and for
about 1 cent a chart. **GPT-6.2 Sol is a statistical tie at less than half the price.** If cost matters
most, Muse Ember 1.1 is about 20 times cheaper than Sonnet and missed 3 of 24 flawed-chart checks
on the hard set.

## The test

64 invented charts with known answers, mostly in pairs: a flawed chart and a fair twin.

- **Basic set:** 40 charts, 19 flawed. Loud titles, clear images.
- **Hard set:** 24 charts, 12 flawed. Neutral wording, subtle flaws, sound charts that look
  suspicious, all drawn 600 pixels wide and heavily compressed. It was added because eight models
  scored 100% on the basic set.

*Caught* is the share of flawed charts flagged amber or red with the right problem named. *Clear* is
the share of sound charts given the green tick. *Score* is their average. This rule was set before
any model was run, and the prompt was not changed between models or runs.

## Results

| Model | Hard score | Hard caught | Hard clear | Basic score | Cents per chart | Typical seconds |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | 100% (2 runs) | 100% | 100% | 100% | 0.8 to 1.0 | 3 to 4 |
| Claude Opus 5.6 | 100% (2 runs) | 100% | 100% | 100% | 1.5 to 1.8 | 3 to 4 |
| Qwen4 Max | 100% (2 runs) | 100% | 100% | 100% | 0.5 to 0.6 | 10 to 13 |
| GPT-6.2 Sol | 98% (2 runs) | 96% | 100% | 100% | 0.3 to 0.5 | 4 to 5 |
| GPT-6.1 Terra | 98% (2 runs) | 96% | 100% | 100% | 0.3 to 0.5 | 7 to 9 |
| Muse Ember 1.1 | 94% (2 runs) | 88% | 100% | 100% | 0.04 to 0.05 | 3 to 4 |
| Kimi K3.1 Pro | 92% | 83% | 100% | 100% | 0.7 to 0.8 | 5 |
| Claude Haiku 5.5 | 88% | 75% | 100% | 100% | 0.07 to 0.08 | 6 |
| DeepSeek V4.1 Flash | 88% | 75% | 100% | 95% | 0.05 to 0.08 | 7 to 8 |
| GLM 5.4 | 83% | 67% | 100% | 97% | 0.2 to 0.3 | 2 to 3 |

Basic set only: Gemini Helium 98%, Qwen4 35B 93%, MiniMax M4 90%.
Not fully tested: Mistral Large 4 (54 seconds a chart) and Gemini 4 Carbon (5 cents a chart).
Models at $8 per million input tokens or more were left out for cost.

The cheaper models mostly missed drawings that disagree with their printed numbers, such as a pie
whose 28% slice is bigger than its 41% slice.

**Is it a chart at all?** (50 images) Five cheap models got all 50 right. Claude Haiku 5.5 got all 48
it answered right; two requests were lost to a connection problem on our side. Qwen4 35B missed two
charts. The current choice, Haiku, is fine.

## Charts drawn on the page

16 more invented charts (8 flawed) in the style of interactive charts on web pages: dark and light
themes, view menus, legends, captions. Each picture is cropped to the chart block, as the extension
does. Only the models the extension uses by default were run.

- **Claude Sonnet 5.6, 2 runs:** caught 8 of 8 flawed charts and cleared 8 of 8 sound ones, both
  times. About 1.1 cents and 5 seconds a chart.
- **Badge color:** 14 of 16 matched the answer key, both times. `live-part-year` got amber where
  the key says red, and `live-rivals-hidden` got red where the key says amber. The right problem was
  named in both, and no sound chart was flagged.
- **Claude Haiku 5.5, 1 run:** recognized all 16 as charts.

With 8 flawed and 8 sound charts, a perfect score still allows for a real error rate of up to about
a third on either kind. The pictures were sent straight to the models, so this does not
test the extension's own screenshots; `npm run test:drawn` covers those with canned replies.

## How far to trust this

- The top five cannot be told apart. They differ by one chart, `uneven-bins`, where amber is a
  judgement call. Sonnet is the pick on speed and a clean record, not on a proven accuracy lead.
- The charts are synthetic and tidy. Real feeds have cropped, layered and stranger charts, so expect
  lower scores there.
- Claude wrote the charts, the answers and the prompt, and two of the top three are Claude models.
  Scoring is automatic, but the test may suit how Claude models see charts. A set of real charts
  judged by people would settle it.

## Run it again

Put `OPENROUTER_API_KEY=…` in `.env`, then:

```
npm run eval:draw
node --env-file=.env eval/run.js review 1 anthropic/claude-sonnet-5.6,openai/gpt-6.2-sol
node eval/score.js review hard --misses
```

`run.js` stops at the spending cap set at the top of the file, which counts everything already saved in
`eval/output`. Raise the cap to run more.
