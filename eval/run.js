// Sends the test charts to vision models through OpenRouter and saves every reply.
//   node --env-file=.env eval/run.js review <pass> <model,model,…> [basic | hard | live | chart,chart,…]
//   node --env-file=.env eval/run.js triage <pass> <model,model,…> [live]
// Finished replies are kept, so running it again only fills gaps.
import { appendFile, readFile, readdir } from 'node:fs/promises';
import { CRITIQUE_PROMPT, CRITIQUE_SCHEMA, LIVE_NOTE, TRIAGE_PROMPT, TRIAGE_SCHEMA } from '../src/rubric.js';
import { CHARTS, LIVE_CHARTS, NOT_CHARTS } from './charts.js';

const OUT = 'eval/output';
const SPEND_CAP = 6.3; // dollars, over every run saved in eval/output
const AT_ONCE = 50; // requests at once over all models. 280 swamped the connection
const TIMEOUT = 100_000;

const [job, pass, modelList, only] = process.argv.slice(2);
const review = job === 'review';
const cases = review ? [...CHARTS, { id: 'example', post: 'Model 7 jump on the internal tests.' }] : [...CHARTS, ...NOT_CHARTS];
const wanted = only === 'live' ? LIVE_CHARTS : !only ? cases : cases.filter((c) => (only === 'hard' ? c.hard : only === 'basic' ? !c.hard : only.split(',').includes(c.id)));

const saved = [];
for (const file of await readdir(OUT)) {
  if (file.endsWith('.jsonl')) saved.push(...(await readFile(`${OUT}/${file}`, 'utf8')).trim().split('\n').map((l) => JSON.parse(l)));
}
let spent = saved.reduce((sum, r) => sum + (r.cost ?? 0), 0);
const done = new Set(saved.filter((r) => !r.error).map((r) => `${r.job}|${r.pass}|${r.model}|${r.id}`));

const files = new Map();
for (const file of await readdir(`${OUT}/charts`)) {
  const type = file.endsWith('.jpg') ? 'jpeg' : 'png';
  files.set(file.replace(/\.\w+$/, ''), `data:image/${type};base64,${(await readFile(`${OUT}/charts/${file}`)).toString('base64')}`);
}

function body(model, c) {
  const words = review
    ? `${c.live ? `${LIVE_NOTE}\n` : ''}Review this chart. Material posted with it, as JSON:\n${JSON.stringify({ post_text: c.post, alt_text: '' })}`
    : 'Classify this image.';
  return {
    model,
    max_tokens: review ? 12000 : 2000,
    reasoning: { effort: review ? 'medium' : 'low' },
    usage: { include: true },
    provider: { require_parameters: true },
    response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: review ? CRITIQUE_SCHEMA : TRIAGE_SCHEMA } },
    messages: [
      { role: 'system', content: review ? CRITIQUE_PROMPT : TRIAGE_PROMPT },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: files.get(c.id) } }, { type: 'text', text: words }] },
    ],
  };
}

async function ask(model, c) {
  const row = { job, pass, model, id: c.id };
  for (let attempt = 0; ; attempt++) {
    const start = performance.now();
    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify(body(model, c)),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      const reply = await response.json();
      const problem = reply.error ?? reply.choices?.[0]?.error;
      if (!response.ok || problem) throw Object.assign(new Error(JSON.stringify(problem ?? reply).slice(0, 400)), { retry: response.status === 429 || response.status >= 500 || /in_flight/.test(JSON.stringify(problem)) });
      row.ms = Math.round(performance.now() - start);
      row.cost = reply.usage?.cost ?? 0;
      spent += row.cost;
      row.tokens = [reply.usage?.prompt_tokens, reply.usage?.completion_tokens];
      const content = reply.choices[0].message.content ?? '';
      try { row.raw = JSON.parse(content); } catch { row.badReply = `${reply.choices[0].finish_reason}: ${content.slice(0, 200)}`; }
      return row;
    } catch (error) {
      if ((error.retry || error.message === 'fetch failed') && attempt < 3) { await new Promise((r) => setTimeout(r, 3000 * 2 ** attempt)); continue; }
      return { ...row, error: error.message };
    }
  }
}

const models = modelList.split(',');
const tally = Object.fromEntries(models.map((m) => [m, { ok: 0, bad: 0, errors: 0, cost: 0, sample: '' }]));
// Chart by chart rather than model by model, so every model sees the same load.
const todo = wanted.filter((c) => c.id !== 'example' || files.has(c.id)).flatMap((c) => models.filter((m) => !done.has(`${job}|${pass}|${m}|${c.id}`)).map((m) => [m, c]));
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (todo.length && spent < SPEND_CAP) {
    const [model, c] = todo.shift();
    const row = await ask(model, c);
    await appendFile(`${OUT}/${job}.jsonl`, `${JSON.stringify(row)}\n`);
    const t = tally[model];
    if (row.error || row.badReply) t.sample = (row.error ?? row.badReply).slice(0, 160);
    t[row.error ? 'errors' : row.badReply ? 'bad' : 'ok']++;
    t.cost += row.cost ?? 0;
  }
}));
for (const [m, t] of Object.entries(tally)) console.log(`${m}: ${t.ok} ok, ${t.bad} unusable, ${t.errors} errors, $${t.cost.toFixed(4)} ${t.sample}`);
if (todo.length) console.log(`${todo.length} requests not sent: spending cap reached.`);
console.log(`Total spent so far: $${spent.toFixed(3)} of $${SPEND_CAP}`);
