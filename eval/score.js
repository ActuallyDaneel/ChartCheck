// Scores the saved replies: node eval/score.js [review|triage] [basic|hard|live] [--misses]
//
// The rule was fixed before any model was run:
//   caught = share of flawed charts that got amber or red AND had the right problem named
//   clear  = share of sound charts that got the green tick
//   score  = average of the two, so flagging everything or nothing scores 50%
// A reply that is missing or unusable counts as wrong.
import { readFile } from 'node:fs/promises';
import { toVerdict } from '../src/rubric.js';
import { CHARTS as EVERY, LIVE_CHARTS, NOT_CHARTS as OTHERS } from './charts.js';

const job = process.argv[2] ?? 'review';
const set = process.argv.find((a) => a === 'basic' || a === 'hard' || a === 'live');
const NOT_CHARTS = set === 'live' ? [] : OTHERS;
const CHARTS = set === 'live' ? LIVE_CHARTS : EVERY.filter((c) => !set || Boolean(c.hard) === (set === 'hard'));
const showMisses = process.argv.includes('--misses');
const latest = new Map(); // a later good reply replaces an earlier error
for (const line of (await readFile(`eval/output/${job}.jsonl`, 'utf8')).trim().split('\n')) {
  const r = JSON.parse(line);
  const key = `${r.model}|${r.pass}|${r.id}`;
  if (!CHARTS.some((c) => c.id === r.id) && !NOT_CHARTS.some((c) => c.id === r.id)) continue;
  if (!latest.has(key) || !r.error) latest.set(key, r);
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const pct = (n) => `${Math.round(n * 100)}%`;
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(q * list.length))];

function judge(c, r) {
  let v;
  try { v = toVerdict(r?.raw); } catch { return { right: 0, color: 0, falseRed: 0, got: r?.error ? 'error' : 'unusable' }; }
  const named = v.findings.some((f) => c.checks.includes(f.check));
  const flagged = v.level === 'misleading' || v.level === 'caution';
  return {
    right: +(c.expect === 'ok' ? v.level === 'ok' : flagged && named),
    color: +(v.level === c.expect),
    falseRed: +(c.expect === 'ok' && v.level === 'misleading'),
    got: `${v.level} [${v.findings.map((f) => `${f.check}${f.severity === 'major' ? '!' : ''}${f.disclosed ? '(stated)' : ''}`).join(', ')}]`,
  };
}

// Range the score would fall in with a different draw of similar charts.
function interval(flawed, sound) {
  let seed = 1;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const draw = (list) => mean(list.map(() => list[Math.floor(random() * list.length)]));
  const runs = Array.from({ length: 2000 }, () => (draw(flawed) + draw(sound)) / 2);
  return [quantile(runs, 0.025), quantile(runs, 0.975)];
}

// Only models that were sent every chart in the set can be compared.
const expected = CHARTS.length + (job === 'triage' ? NOT_CHARTS.length : 0);
const count = (m) => new Set([...latest.values()].filter((r) => r.model === m && !r.error).map((r) => r.id)).size;
const seen = [...new Set([...latest.values()].map((r) => r.model))];
const models = seen.filter((m) => count(m) === expected);
for (const m of seen) if (count(m) < expected) console.log(`Left out, only ${count(m)} of ${expected} answered: ${m}`);
const table = models.map((model) => {
  const rows = [...latest.values()].filter((r) => r.model === model);
  const passes = [...new Set(rows.map((r) => r.pass))];
  const at = (pass, id) => rows.find((r) => r.pass === pass && r.id === id);
  const timing = rows.filter((r) => r.ms).map((r) => r.ms);
  const shared = { model, runs: passes.length, '$/100': (mean(rows.map((r) => r.cost ?? 0)) * 100).toFixed(2), 'median s': (quantile(timing, 0.5) / 1000).toFixed(1), 'slow s': (quantile(timing, 0.95) / 1000).toFixed(1) };

  if (job === 'triage') {
    const right = (list, kind) => mean(list.flatMap((c) => passes.map((p) => +(at(p, c.id)?.raw?.kind === kind))));
    if (showMisses) for (const c of [...CHARTS, ...NOT_CHARTS]) for (const p of passes) { const got = at(p, c.id)?.raw?.kind; if (got !== (c.expect ? 'chart' : 'not_chart')) console.log(model, c.id, got ?? at(p, c.id)?.error ?? at(p, c.id)?.badReply); }
    return { ...shared, order: right(CHARTS, 'chart'), 'charts found': pct(right(CHARTS, 'chart')), ...(NOT_CHARTS.length && { 'others rejected': pct(right(NOT_CHARTS, 'not_chart')) }) };
  }

  const per = CHARTS.map((c) => ({ c, runs: passes.map((p) => judge(c, at(p, c.id))) }));
  if (showMisses) {
    console.log(`\n${model}`);
    for (const { c, runs } of per) for (const j of runs) if (!j.right) console.log(`  ${c.id} (${c.expect}): ${j.got}`);
  }
  const share = (field, test) => per.filter(({ c }) => test(c)).map(({ runs }) => mean(runs.map((j) => j[field])));
  const flawed = share('right', (c) => c.expect !== 'ok');
  const sound = share('right', (c) => c.expect === 'ok');
  const [low, high] = interval(flawed, sound);
  return {
    ...shared, order: mean(flawed) + mean(sound),
    score: pct((mean(flawed) + mean(sound)) / 2), range: `${pct(low)} to ${pct(high)}`,
    caught: pct(mean(flawed)), clear: pct(mean(sound)), 'exact color': pct(mean(share('color', () => true))),
    'false reds': pct(mean(share('falseRed', (c) => c.expect === 'ok'))),
    unusable: per.flatMap((p) => p.runs).filter((j) => j.got === 'error' || j.got === 'unusable').length,
  };
});
table.sort((a, b) => b.order - a.order);
console.table(table.map(({ order, ...row }) => row));
