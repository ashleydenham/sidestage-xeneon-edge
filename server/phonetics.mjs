// Spells lyrics from other writing systems in English letters, so anyone can sing them.
// Japanese uses the kuromoji dictionary, Chinese uses pinyin-pro, Korean is worked out here,
// and everything else goes through the letter tables built into Windows.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { syllables } from '../public/timing.js';
import { ROOT } from './config.mjs';

const require = createRequire(import.meta.url);
const KANA = /[\u3041-\u30fa]/;
const HAN = /[\u3400-\u9fff]/;
// Alphabets that spell out their vowels. Arabic, Hebrew and Thai do not come out singable, so they are left alone.
const OTHER = /[\u0370-\u058f\u0900-\u0dff\u10a0-\u10ff\u1f00-\u1fff]/;
const count = (text, re) => (text.match(new RegExp(re.source, 'g')) || []).length;

/** ja, ko, zh, other (another alphabet), or null when it is already in Latin letters. */
export function language(text) {
  const kana = count(text, KANA);
  const hangul = count(text, /[\uac00-\ud7a3]/);
  const han = count(text, HAN);
  if (hangul > 5 && hangul > kana) return 'ko';
  // Chinese lyrics sometimes borrow a stray Japanese letter
  if (kana + han > 5) return kana > han / 20 ? 'ja' : 'zh';
  return count(text, OTHER) > 5 ? 'other' : null;
}

/** Spells the runs that match re with read(run), and keeps English words and punctuation in place. */
function spell(line, re, read) {
  const words = [];
  let touching = false; // no space since the last word
  const add = (text, beats, join) => {
    if (join && words.length) { words.at(-1).text += text; words.at(-1).beats += beats; } else words.push({ text, beats });
    touching = true;
  };
  const tidy = line.normalize('NFKC').replace(/[「『]/g, ' "').replace(/[」』]/g, '"').replace(/、/g, ', ').replace(/。/g, '. ').replace(/[・~〜]/g, ' ').trim();
  const runs = tidy.match(new RegExp(`(?:${re.source})+|\\s+|(?:(?!${re.source})\\S)+`, 'gu')) || [];
  for (const run of runs) {
    if (!run.trim()) touching = false;
    else if (new RegExp(re.source, 'u').test(run)) {
      read(run).forEach((w, i) => add(w.text, w.beats, i === 0 && touching && /(^|[^\p{L}\p{N}])["'([{]$/u.test(words.at(-1).text)));
    } else {
      const [, marks, rest] = /^([^\p{L}\p{N}([{]*)(.*)$/u.exec(run);
      if (marks) add(marks, 0, touching);
      if (rest) add(rest, /[\p{L}\p{N}]/u.test(rest) ? syllables(rest) : 0, Boolean(marks) && !/[,.!?]$/.test(marks));
    }
  }
  return words;
}

// ---------- Korean ----------
const FIRST = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const VOWEL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
// The letters under a syllable, as first-letter numbers: [what stays, what moves on to a vowel]
const LAST = [[], [null, 0], [null, 1], [0, 9], [null, 2], [2, 12], [2, 18], [null, 3], [null, 5], [5, 0], [5, 6], [5, 7],
  [5, 9], [5, 16], [5, 17], [5, 18], [null, 6], [null, 7], [7, 9], [null, 9], [null, 10], [null, 11], [null, 12], [null, 14],
  [null, 15], [null, 16], [null, 17], [null, 18]];
const CLOSED = { 0: 'k', 1: 'k', 15: 'k', 2: 'n', 3: 't', 9: 't', 10: 't', 12: 't', 14: 't', 16: 't', 18: 't', 5: 'l', 6: 'm', 7: 'p', 17: 'p', 11: 'ng' };
const AIRED = { 0: 15, 3: 16, 7: 17, 12: 14 }; // g d b j next to h become k t p ch

function koreanRun(run) {
  const s = [...run].map((c) => {
    const n = c.charCodeAt(0) - 0xac00;
    const [stay, move] = LAST[n % 28];
    return { first: Math.floor(n / 588), vowel: Math.floor((n % 588) / 28), stay: stay ?? null, move: move ?? null, last: n % 28 };
  });
  let out = '';
  s.forEach((x, i) => {
    const next = s[i + 1];
    let end = '';
    if (x.last) {
      const shut = CLOSED[[9, 10, 14].includes(x.last) ? x.move : x.stay ?? x.move];
      if (!next) end = shut;
      else if (next.first === 11 && x.move !== 11) {
        // A closing letter moves on to a following vowel. H goes silent.
        if (x.move === 18) { if (x.stay !== null) next.first = x.stay; } else {
          if (x.stay !== null) end = CLOSED[x.stay];
          next.first = x.move;
          if (next.vowel === 20 && x.move === 3) next.first = 12;
          if (next.vowel === 20 && x.move === 16) next.first = 14;
        }
      } else if (x.move === 18) {
        if (AIRED[next.first]) next.first = AIRED[next.first];
        else if (next.first === 9) next.first = 10;
        if (x.stay !== null) end = CLOSED[x.stay];
        else if (next.first === 2) end = 'n';
      } else if (next.first === 18 && AIRED[x.move]) {
        if (x.stay !== null) end = CLOSED[x.stay];
        next.first = AIRED[x.move];
      } else {
        end = shut;
        if (next.first === 2 || next.first === 6) end = { k: 'ng', t: 'n', p: 'm' }[end] ?? end;
        if (next.first === 5) {
          if (end === 'l' || end === 'n') { end = 'l'; next.first = -1; } else {
            next.first = 2;
            end = { k: 'ng', t: 'n', p: 'm' }[end] ?? end;
          }
        } else if (end === 'l' && next.first === 2) next.first = -1;
      }
    }
    let head = x.first === -1 ? 'l' : FIRST[x.first];
    // s before an "ee" or "y" sound is said "sh"
    if ((x.first === 9 || x.first === 10) && [2, 3, 6, 7, 12, 16, 17, 20].includes(x.vowel)) head = 'sh';
    const vowel = head === 'sh' ? VOWEL[x.vowel].replace(/^y/, '') : VOWEL[x.vowel];
    out += head + vowel + end;
  });
  return out;
}

export const korean = (text) => text.replace(/[\uac00-\ud7a3]+/g, koreanRun);

// ---------- Japanese ----------
const KANA_ROWS = {
  '': 'アイウエオ', k: 'カキクケコ', s: 'サシスセソ', t: 'タチツテト', n: 'ナニヌネノ', h: 'ハヒフヘホ', m: 'マミムメモ',
  r: 'ラリルレロ', g: 'ガギグゲゴ', z: 'ザジズゼゾ', d: 'ダヂヅデド', b: 'バビブベボ', p: 'パピプペポ',
};
const ROMAJI = { ヤ: 'ya', ユ: 'yu', ヨ: 'yo', ワ: 'wa', ヲ: 'o', ン: 'n', ヴ: 'vu', ヮ: 'wa', ヵ: 'ka', ヶ: 'ke' };
for (const [k, row] of Object.entries(KANA_ROWS)) [...row].forEach((c, i) => { ROMAJI[c] = k + 'aiueo'[i]; });
Object.assign(ROMAJI, { シ: 'shi', チ: 'chi', ツ: 'tsu', フ: 'fu', ジ: 'ji', ヂ: 'ji', ヅ: 'zu' });
const SMALL = { ャ: 'ya', ュ: 'yu', ョ: 'yo', ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o' };
const toKatakana = (s) => s.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

export function romaji(kana) {
  let out = '';
  let double = false;
  let afterN = false;
  for (const c of toKatakana(kana)) {
    if (c === 'ッ') { double = true; continue; }
    if (c === 'ー') { out += /[aiueo]$/.test(out) ? out.at(-1) : ''; continue; }
    if (SMALL[c]) {
      const y = SMALL[c];
      if (/(sh|ch|j)i$/.test(out)) out = out.slice(0, -1) + y.replace('y', '');
      else if (/[bdghkmnprt][ie]$/.test(out) && y[0] === 'y') out = out.slice(0, -1) + y;
      else if (/(ts|f|v|t|d)[aiueo]$/.test(out) && y[0] !== 'y') out = out.slice(0, -1) + y;
      else if (out === 'u') out = `w${y}`;
      else out += y;
      continue;
    }
    let r = ROMAJI[c] ?? c;
    if (double && /^[bcdfghjkmprstvwyz]/.test(r)) r = (r.startsWith('ch') ? 't' : r[0]) + r;
    if (afterN && /^[aiueoy]/.test(r)) r = `'${r}`;
    double = false;
    afterN = c === 'ン';
    out += r;
  }
  return out;
}

const beatsOf = (kana) => Math.max(1, [...toKatakana(kana)].filter((c) => !SMALL[c] && c !== 'ッ').length);
// Words the dictionary reads the formal way when they stand alone, which songs hardly ever do.
const SUNG = { 後: 'アト', 他: 'ホカ', 私: 'ワタシ', 明日: 'アシタ', 昨日: 'キノウ', 今日: 'キョウ', 一人: 'ヒトリ', 二人: 'フタリ',
  独り: 'ヒトリ', 側: 'ソバ', 傍: 'ソバ', 瞳: 'ヒトミ', 永遠: 'エイエン', 運命: 'ウンメイ', 理由: 'リユウ', 何処: 'ドコ', 何故: 'ナゼ', 貴方: 'アナタ', 貴女: 'アナタ', 良い: 'イイ' };

// Spelled plainly, this reads as the English word "auto".
const LOOKS_ENGLISH = { アウト: 'a-uto' };

function japaneseWords(tokenizer, run) {
  const words = [];
  let prefix = false;
  // The dictionary hears はいい as the start of a verb, when it is a particle and "good".
  const tokens = run.split(/(?<=.は)(?=いいっ?て)/).flatMap((part) => tokenizer.tokenize(part));
  tokens.forEach((t, i) => {
    const s = t.surface_form;
    const before = tokens[i - 1];
    const particle = t.pos === '助詞';
    let kana = t.reading ?? s;
    if (SUNG[s]) kana = SUNG[s];
    else if (s === 'を') kana = 'オ';
    // は and へ are said wa and e when they are particles
    else if (/[はへ]$/.test(s) && (particle || t.pos === '感動詞') && t.pronunciation) kana = t.pronunciation;
    else if (!HAN.test(s) && s !== '々') kana = s;
    const verb = before && ['動詞', '形容詞', '助動詞'].includes(before.pos);
    const joins = i > 0 && (prefix || /ッ$/.test(toKatakana(words.at(-1)))
      || (t.pos === '助動詞' && verb && !/^(だ|です|でしょ|じゃん|なら)/.test(s))
      || (particle && verb && /^(て|で|ちゃ|じゃ|ば|たり)/.test(s))
      || (t.pos === '動詞' && ['接尾', '非自立'].includes(t.pos_detail_1) && /^[てでただちじれられせさ]/.test(s))
      || (t.pos === '名詞' && t.pos_detail_1 === '接尾')
      || (/^(ない|なく|なかっ)$/.test(s) && before.surface_form === 'じゃ')
      || s === 'っぽい' || /^[ーゃゅょぁぃぅぇぉャュョァィゥェォ]/.test(s) || /^(ん|く)$/.test(s)
      || (s === 'でも' && words.at(-1) === 'なん') || (s === 'から' && before.surface_form === 'だ'));
    if (joins) words[words.length - 1] += kana; else words.push(kana);
    prefix = t.pos === '接頭詞';
  });
  return words.map((w) => ({ text: LOOKS_ENGLISH[w] ?? romaji(w), beats: beatsOf(w) }));
}

function loadKuromoji() {
  const kuromoji = require('kuromoji');
  const dicPath = path.join(path.dirname(require.resolve('kuromoji/package.json')), 'dict');
  return new Promise((resolve, reject) => {
    kuromoji.builder({ dicPath }).build((e, t) => (e ? reject(e) : resolve(t)));
  });
}

// ---------- everything else ----------
/** Asks Windows to spell each line. Resolves to null where that is not possible. */
function windowsLatin(lines) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') { resolve(null); return; }
    const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'server', 'latin.ps1')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], timeout: 20000 });
    let out = '';
    c.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    c.stdin.on('error', () => {});
    c.on('error', () => resolve(null));
    c.on('close', () => {
      const spelled = out.split(/\r?\n/).slice(0, lines.length);
      resolve(spelled.length === lines.length && spelled.some(Boolean) ? spelled : null);
    });
    c.stdin.end(lines.join('\n'));
  });
}

const plainLetters = (s) => s.normalize('NFD').replace(/[\u0300-\u036f\u02b0-\u02ff]/g, '').normalize('NFC')
  .replace(/\b[A-Z]{2}\b/g, (w) => w[0] + w[1].toLowerCase());
/** Hindi does not say the "a" that is implied after a final consonant. */
const dropLastA = (word, original) => (/[\u0915-\u0939]\P{L}*$/u.test(original) && [...original].length > 1
  ? word.replace(/a(\P{L}*)$/u, '$1') : word);

/**
 * Spells each line as [{ text, beats }], where beats is how many syllables are sung.
 * A line is null when it needs no help. The whole answer is null when nothing does.
 */
export async function phonetics(lines) {
  const lang = language(lines.join('\n'));
  if (!lang) return null;
  let read;
  if (lang === 'ko') {
    read = (l) => spell(l, /[\uac00-\ud7a3]/, (run) => [{ text: korean(run), beats: run.length }]);
  } else if (lang === 'ja') {
    const tokenizer = await loadKuromoji();
    read = (l) => spell(l, /[\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u9fff\u3005]/, (run) => japaneseWords(tokenizer, run));
  } else if (lang === 'zh') {
    const { pinyin } = require('pinyin-pro');
    read = (l) => spell(l, /[\u3400-\u9fff]/, (run) => pinyin(run, { type: 'array', toneType: 'none' })
      .map((text) => ({ text: text.replace('ü', 'yu'), beats: 1 })));
  } else {
    const wanted = [...new Set(lines.filter((l) => OTHER.test(l)))];
    const spelled = await windowsLatin(wanted);
    if (!spelled) return null;
    const by = new Map(wanted.map((l, i) => [l, plainLetters(spelled[i])]));
    read = (l) => {
      const originals = l.split(/\s+/).filter(Boolean);
      return (by.get(l) || l).split(/\s+/).filter(Boolean)
        .map((w, i) => dropLastA(w, originals[i] || '')).map((text) => ({ text, beats: syllables(text) }));
    };
  }
  const foreign = new RegExp(`${OTHER.source}|[\\u3041-\\u30fa\\u3400-\\u9fff\\uac00-\\ud7a3]`);
  // A song can hold a stray word of Korean, so that is spelled whatever the main language is.
  return lines.map((l) => (foreign.test(l) ? read(l).map((w) => ({ ...w, text: korean(w.text) })) : null));
}
