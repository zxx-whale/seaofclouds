#!/usr/bin/env node
// Pure Node i18n checker: key parity, empty values, placeholders, plural pairs,
// unused keys (warning), optional hardcoded-Chinese scan (warning).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = join(root, 'src', 'shared', 'i18n', 'locales');
const zhPath = join(localesDir, 'zh-CN.json');
const enPath = join(localesDir, 'en-US.json');
const args = new Set(process.argv.slice(2));
const strict = args.has('--strict');
const skipZhScan = args.has('--no-zh-scan');

const errors = [];
const warnings = [];
const PLACEHOLDER_RE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
const PLURAL_RE = /\.(zero|one|two|few|many|other)$/;

function fail(message) {
  errors.push(message);
}

function warn(message) {
  warnings.push(message);
}

function readLocale(path, label) {
  if (!existsSync(path)) {
    fail(`Missing locale file: ${label} (${path})`);
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      fail(`${label} must be a flat JSON object`);
      return null;
    }
    return parsed;
  } catch (error) {
    fail(`Invalid JSON in ${label}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function placeholders(text) {
  const found = new Set();
  let match;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((match = PLACEHOLDER_RE.exec(text)) !== null) found.add(match[1]);
  return [...found].sort();
}

function sameList(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function walk(dir, filter, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git') continue;
      walk(full, filter, out);
    } else if (filter(full)) {
      out.push(full);
    }
  }
  return out;
}

const zh = readLocale(zhPath, 'zh-CN.json');
const en = readLocale(enPath, 'en-US.json');

if (zh && en) {
  const zhKeys = Object.keys(zh);
  const enKeys = Object.keys(en);
  const zhSet = new Set(zhKeys);
  const enSet = new Set(enKeys);

  for (const key of zhKeys) {
    if (!enSet.has(key)) fail(`Key missing in en-US.json: ${key}`);
  }
  for (const key of enKeys) {
    if (!zhSet.has(key)) fail(`Key missing in zh-CN.json: ${key}`);
  }

  for (const [localeLabel, table] of [
    ['zh-CN', zh],
    ['en-US', en],
  ]) {
    for (const [key, value] of Object.entries(table)) {
      if (typeof value !== 'string') {
        fail(`Non-string value in ${localeLabel}.json: ${key}`);
      } else if (value.trim().length === 0) {
        fail(`Empty value in ${localeLabel}.json: ${key}`);
      }
    }
  }

  for (const key of zhKeys) {
    if (!enSet.has(key)) continue;
    const zhValue = zh[key];
    const enValue = en[key];
    if (typeof zhValue !== 'string' || typeof enValue !== 'string') continue;
    const zhPlaceholders = placeholders(zhValue);
    const enPlaceholders = placeholders(enValue);
    if (!sameList(zhPlaceholders, enPlaceholders)) {
      fail(
        `Placeholder mismatch for ${key}: zh-CN [${zhPlaceholders.join(', ')}] vs en-US [${enPlaceholders.join(', ')}]`,
      );
    }
  }

  const allKeys = new Set([...zhKeys, ...enKeys]);
  const pluralBases = new Set();
  for (const key of allKeys) {
    const match = PLURAL_RE.exec(key);
    if (match) pluralBases.add(key.slice(0, -match[0].length));
  }
  for (const base of pluralBases) {
    for (const suffix of ['.one', '.other']) {
      for (const [localeLabel, table] of [
        ['zh-CN', zh],
        ['en-US', en],
      ]) {
        if (!Object.prototype.hasOwnProperty.call(table, base + suffix)) {
          fail(`Plural variant missing in ${localeLabel}.json: ${base}${suffix} (paired .one/.other required for ${base})`);
        }
      }
    }
    if (!allKeys.has(base)) {
      fail(`Plural base key missing: ${base} (variants require the base key as fallback)`);
    }
  }

  const srcDir = join(root, 'src');
  const sourceFiles = walk(srcDir, (file) => {
    const ext = extname(file);
    return ['.ts', '.tsx', '.js', '.jsx', '.mjs'].includes(ext) && !file.includes(`${localesDir}`);
  });
  const sourceText = sourceFiles.map((file) => readFileSync(file, 'utf8')).join('\n');
  const usedKeys = new Set();
  for (const key of zhKeys) {
    if (PLURAL_RE.test(key)) continue;
    const quoted = new RegExp(`['"\`]${escapeRegExp(key)}['"\`]`);
    if (quoted.test(sourceText)) usedKeys.add(key);
  }
  for (const key of zhKeys) {
    if (PLURAL_RE.test(key)) continue;
    if (!usedKeys.has(key)) warn(`Unused key (no quoted reference in src/): ${key}`);
  }

  if (!skipZhScan) {
    const cjkRe = /[\u4e00-\u9fff]/;
    const rendererDir = join(root, 'src', 'renderer');
    const tsxFiles = walk(rendererDir, (file) => file.endsWith('.tsx'));
    for (const file of tsxFiles) {
      const raw = readFileSync(file, 'utf8');
      const withoutComments = raw
        .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
        .replace(/\/\/[^\n]*/g, '');
      const lines = withoutComments.split('\n');
      for (let index = 0; index < lines.length; index += 1) {
        if (cjkRe.test(lines[index])) {
          const rel = relative(root, file).split('\\').join('/');
          warn(`Hardcoded Chinese in ${rel}:${index + 1}: ${lines[index].trim().slice(0, 120)}`);
        }
      }
    }
  }
}

for (const message of errors) console.error(`ERROR ${message}`);
for (const message of warnings) console.warn(`WARN  ${message}`);

const keyCount = zh ? Object.keys(zh).length : 0;
console.log(
  `i18n check: ${keyCount} keys, ${errors.length} error(s), ${warnings.length} warning(s)`,
);
if (errors.length > 0 || (strict && warnings.length > 0)) {
  console.error('Result: FAILED');
  process.exit(1);
}
console.log('Result: OK');
