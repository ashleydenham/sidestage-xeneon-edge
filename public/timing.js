// How lyrics move. Most timed lyrics only say when each line starts, so the pace inside a line
// is an estimate from its syllables. When a song has a time for every word, that is used instead.

export function syllables(word) {
  const cjk = word.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g);
  if (cjk) return cjk.length;
  const w = word.toLowerCase().normalize('NFD').replace(/[^a-z\u0400-\u04ff]/g, '');
  const groups = w.replace(/([^l])e$/, '$1').match(/[aeiouy\u0430\u0435\u0438\u043e\u0443\u044b\u044d\u044e\u044f]+/g);
  return Math.max(1, groups?.length || 0);
}

/** Syllables in a line. Lines spelled out in English letters come with their own count. */
const lineSyllables = (line) => (line.say ? line.say.reduce((n, w) => n + w.beats, 0)
  : line.text.split(/\s+/).filter(Boolean).reduce((n, w) => n + syllables(w), 0));

/** When the singing of line i finishes. */
export function lineEnd(lines, i) {
  const line = lines[i];
  const gap = (lines[i + 1]?.t ?? line.t + 8) - line.t;
  if (line.words?.length) return Math.min(line.t + gap, line.words.at(-1).t + 0.8);
  const natural = 0.6 + lineSyllables(line) * 0.34;
  // Close lines are sung right up to the next one. After a long gap, assume a natural pace.
  return line.t + (gap <= natural * 1.8 ? gap * 0.94 : natural * 1.2);
}

export function lineProgress(lines, i, t) {
  const start = lines[i].t;
  return Math.max(0, Math.min(1, (t - start) / Math.max(0.1, lineEnd(lines, i) - start)));
}

/** How full each word is, 0 to 1, when the line is p of the way through. */
export function wordFill(words, p, beats = words.map(syllables)) {
  const weights = beats.map((b) => Math.max(b, 0.01));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let before = 0;
  return weights.map((w) => {
    const fill = (p * total - before) / w;
    before += w;
    return Math.max(0, Math.min(1, fill));
  });
}

export function stampedFill(words, end, t) {
  return words.map((w, i) => {
    const stop = words[i + 1]?.t ?? end;
    return Math.max(0, Math.min(1, (t - w.t) / Math.max(0.05, stop - w.t)));
  });
}

/** Adds end, pace and singer to each sung line, and drops the empty ones. */
export function prepare(lines) {
  const out = [];
  let singer = 0;
  let run = 0;
  lines.forEach((line, i) => {
    if (!line.text) return;
    const prev = out.at(-1);
    const end = lineEnd(lines, i);
    const brokenOff = prev && line.t - prev.end > 3;
    if (prev && (run >= 4 || (brokenOff && run >= 2))) { singer = 1 - singer; run = 0; }
    run += 1;
    out.push({ ...line, end, singer, pace: lineSyllables(line) / Math.max(0.5, end - line.t) });
  });
  return out;
}

/** The line to show at time t: the one being sung, or the next one during a break. */
export function lineAt(lines, t) {
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1].t <= t) i += 1;
  if (i < 0) return 0;
  const next = lines[i + 1];
  if (next && t > lines[i].end + 0.7 && next.t - lines[i].end > 1.5) return i + 1;
  return i;
}
