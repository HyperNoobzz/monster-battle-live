// Writes playtest-report/<timestamp>/report.json and report.md, and prints the console summary.
const fs = require('fs');
const path = require('path');

const ms = v => (v == null ? '–' : v + 'ms');
const mb = b => (b == null ? '–' : (b / 1048576).toFixed(1) + 'MB');
const clock = t => new Date(t).toISOString().slice(11, 19);
const oneLine = s => String(s).replace(/\s+/g, ' ').replace(/\|/g, '\\|');

function buildMarkdown(r, dir) {
  const rel = p => (p ? path.relative(dir, p) : '');
  const L = [];
  L.push(`# Playtest report — ${r.result.violations ? `${r.result.violations} violation(s)` : 'clean'}`, '');
  L.push(`- seed \`${r.options.seed}\`, ${r.options.minutes} min${r.options.fast ? ' (fast)' : ''}, player \`${r.options.player}\`, base HP ${r.options.hp}${r.options.appDir ? `, app dir \`${r.options.appDir}\`` : ''}${r.options.only ? `, only: ${r.options.only.join(', ')}` : ''}`);
  L.push(`- started ${r.startedAt}, ran ${Math.round(r.durationMs / 1000)}s, ${r.audience.viewers} viewers, ${r.audience.events} events sent`);
  L.push(`- phases: ${r.phases.map(p => `${p.name} ${Math.round(p.ms / 1000)}s`).join(' → ')}`, '');

  L.push('## Violations', '');
  if (!r.violations.length) L.push('None.', '');
  else {
    L.push('| type | count | first seen | phase | first details |', '|---|---:|---|---|---|');
    for (const g of r.violations) {
      const f = g.examples[0];
      L.push(`| ${g.type} | ${g.count} | ${clock(f.t)} | ${f.phase} | ${oneLine(f.details).slice(0, 220)} |`);
    }
    L.push('');
    for (const g of r.violations) {
      L.push(`### ${g.type} (${g.count})`, '');
      for (const e of g.examples) L.push(`- ${clock(e.t)} [${e.phase}] ${oneLine(e.details).slice(0, 400)}${e.screenshot ? ` — ![](${rel(e.screenshot)})` : ''}`);
      L.push('');
    }
  }

  const s = r.stats;
  L.push('## Attack → HP reaction', '');
  L.push(`Probes (accepted \`A\` from a viewer on a team): ${s.probes.sent} sent, ${s.probes.ok} reacted, ${s.probes.failed} failed, ${s.probes.skipped} not judgeable (knockout, round change, simultaneous heal).`, '');
  L.push('| sample | n | p50 | p95 | max |', '|---|---:|---:|---:|---:|');
  for (const k of ['clean', 'all']) { const x = s.latency[k]; L.push(`| ${k} | ${x.n} | ${ms(x.p50)} | ${ms(x.p95)} | ${ms(x.max)} |`); }
  L.push('', '"clean" = no other attack from the same team within ±1.5s and no gift animation in progress.', '');

  L.push('## Rounds', '', `${s.rounds.completed} round(s) completed.`, '');
  for (const [ph, lens] of Object.entries(s.rounds.lengthsSecByPhase)) L.push(`- ${ph}: ${lens.map(x => x + 's').join(', ')}`);
  L.push('');

  const en = s.engagement || {}, au = r.audience;
  L.push('## Engagement', '', `${en.intermissions || 0} intermission(s); ${au.giftsInBreak || 0} gift(s) and ${au.joinsInBreak || 0} join(s) sent during an intermission (gifts must still be thanked: see gift-accounting); ${en.greetings || 0} greeting(s) shown (${en.greetingsAsToast || 0} as a toast) for ${au.byType.member || 0} arrivals.`, '');

  L.push('## Songs', '', `${s.songs.requested} requests (${Object.entries(s.songs.byKind).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}), ${s.songs.played} became "now playing"${Object.keys(s.songs.playedByKind || {}).length ? ` (${Object.entries(s.songs.playedByKind).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''}. Not-found and too-soon requests never play; a blocked request shows briefly while the game tries each result.`, '');

  const h = r.heap;
  L.push('## Memory', '');
  if (h && h.baseline) {
    L.push('| | JS heap | DOM nodes | listeners |', '|---|---:|---:|---:|');
    L.push(`| baseline (after GC) | ${mb(h.baseline.JSHeapUsedSize)} | ${h.baseline.Nodes} | ${h.baseline.JSEventListeners} |`);
    L.push(`| peak | ${mb(h.peak.JSHeapUsedSize)} | ${h.peak.Nodes} | ${h.peak.JSEventListeners} |`);
    L.push(`| end (after GC) | ${mb(h.end.JSHeapUsedSize)} | ${h.end.Nodes} | ${h.end.JSEventListeners} |`);
  } else L.push('Not measured.');
  L.push('');

  L.push('## Audience', '', '| event | sent |', '|---|---:|');
  for (const [k, v] of Object.entries(r.audience.byType)) L.push(`| ${k} | ${v} |`);
  L.push('', '| persona | viewers |', '|---|---:|');
  for (const [k, v] of Object.entries(r.audience.byPersona)) L.push(`| ${k} | ${v} |`);
  L.push('');
  if (Object.keys(r.externalRequests).length) L.push('Blocked outside requests: ' + Object.entries(r.externalRequests).map(([h, n]) => `${h} ×${n}`).join(', '), '');
  return L.join('\n');
}

function writeReport(report, dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(dir, 'report.md'), buildMarkdown(report, dir));
}

function printSummary(r, dir) {
  const s = r.stats, out = [];
  out.push('', `Playtest: seed ${r.options.seed}, ${Math.round(r.durationMs / 1000)}s, ${r.audience.viewers} viewers, ${r.audience.events} events, ${s.rounds.completed} rounds`);
  out.push(`  A→HP latency (clean): p50 ${ms(s.latency.clean.p50)}  p95 ${ms(s.latency.clean.p95)}  (n=${s.latency.clean.n}; all: p50 ${ms(s.latency.all.p50)} p95 ${ms(s.latency.all.p95)})`);
  out.push(`  probes: ${s.probes.ok} ok / ${s.probes.failed} failed / ${s.probes.skipped} skipped;  songs: ${s.songs.played}/${s.songs.requested} played`);
  const en = s.engagement || {};
  out.push(`  intermissions: ${en.intermissions || 0} (gifts during them: ${r.audience.giftsInBreak || 0}, joins: ${r.audience.joinsInBreak || 0});  greetings: ${en.greetings || 0} for ${r.audience.byType.member || 0} arrivals`);
  if (r.heap && r.heap.baseline) out.push(`  heap: ${mb(r.heap.baseline.JSHeapUsedSize)} → ${mb(r.heap.end.JSHeapUsedSize)} (peak ${mb(r.heap.peak.JSHeapUsedSize)}), DOM nodes ${r.heap.baseline.Nodes} → ${r.heap.end.Nodes}`);
  if (!r.violations.length) out.push('  ✔ no violations');
  else {
    out.push(`  ✘ ${r.result.violations} violation(s):`);
    for (const g of r.violations) out.push(`    ${String(g.count).padStart(4)} × ${g.type.padEnd(22)} ${oneLine(g.examples[0].details).slice(0, 150)}`);
  }
  out.push(`  report: ${path.join(dir, 'report.md')}`, '');
  console.log(out.join('\n'));
}

module.exports = { writeReport, printSummary };
