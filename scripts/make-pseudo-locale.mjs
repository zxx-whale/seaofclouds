#!/usr/bin/env node
// Dev-only pseudo-localization: wraps en-US strings in ⟦...⟧, accents Latin letters,
// and lengthens alphabetic runs by ~40% while keeping {{placeholders}} intact.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'src', 'shared', 'i18n', 'locales', 'en-US.json');
const defaultOut = join(root, 'src', 'shared', 'i18n', 'locales', 'pseudo-XA.json');

const outFlagIndex = process.argv.indexOf('--out');
const outPath =
  outFlagIndex !== -1 && process.argv[outFlagIndex + 1]
    ? resolve(process.cwd(), process.argv[outFlagIndex + 1])
    : defaultOut;

const ACCENTS = {
  a: 'á',
  c: 'ç',
  e: 'é',
  i: 'í',
  n: 'ñ',
  o: 'ö',
  s: 'š',
  u: 'ú',
  y: 'ÿ',
  z: 'ž',
};

const PLACEHOLDER_SPLIT = /(\{\{\s*[A-Za-z0-9_]+\s*\}\})/g;

function pseudoSegment(segment) {
  let letterIndex = 0;
  let out = '';
  for (const ch of segment) {
    const lower = ch.toLowerCase();
    if (/^[a-z]$/i.test(ch)) {
      const mapped = ACCENTS[lower];
      const accented = mapped ? (ch === lower ? mapped : mapped.toUpperCase()) : ch;
      out += accented;
      // Duplicate 2 of every 5 letters -> +40% letter length.
      if (letterIndex % 5 < 2) out += accented;
      letterIndex += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function pseudoText(text) {
  const parts = text.split(PLACEHOLDER_SPLIT);
  const joined = parts
    .map((part, index) => (index % 2 === 1 ? part : pseudoSegment(part)))
    .join('');
  return `⟦${joined}⟧`;
}

if (!existsSync(sourcePath)) {
  console.error(`Source locale not found: ${sourcePath}`);
  process.exit(1);
}

const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
const output = {};
let sourceChars = 0;
let bodyChars = 0;

for (const [key, value] of Object.entries(source)) {
  if (typeof value !== 'string') {
    console.error(`Non-string value in en-US.json: ${key}`);
    process.exit(1);
  }
  const pseudo = pseudoText(value);
  const sourcePlaceholders = value.match(PLACEHOLDER_SPLIT) ?? [];
  const pseudoPlaceholders = pseudo.match(PLACEHOLDER_SPLIT) ?? [];
  if (JSON.stringify(sourcePlaceholders) !== JSON.stringify(pseudoPlaceholders)) {
    console.error(`Placeholder changed while generating pseudo locale: ${key}`);
    process.exit(1);
  }
  output[key] = pseudo;
  sourceChars += value.length;
  bodyChars += pseudo.length - 2;
}

writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
const ratio = sourceChars > 0 ? bodyChars / sourceChars : 1;
console.log(
  `pseudo-XA: ${Object.keys(output).length} keys -> ${outPath} (body length x${ratio.toFixed(2)})`,
);
