// 知识库渲染侧 DTO 与纯函数（供页面/组件与单测共用）。字段名与冻结契约 §2.2 对齐；
// 这里本地声明一份类型，避免与 main/shared 的并行改动耦合。

export type KbSourceKind = 'dir' | 'bundled';
export type KbSourceStatus = 'unknown' | 'ok' | 'error';

export interface KbSourceDto {
  id: string;
  name: string;
  path: string;
  kind: KbSourceKind;
  enabled: boolean;
  docCount: number;
  sectionCount: number;
  lastScanAt: string | null;
  lastStatus: KbSourceStatus;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KbDocDto {
  id: string;
  sourceId: string;
  path: string;
  title: string;
  size: number;
  mtime: string | null;
  sectionCount: number;
  missing: boolean;
  updatedAt: string;
}

export interface KbSectionHit {
  sectionId: string;
  docId: string;
  heading: string;
  docTitle: string;
  docPath: string;
  startLine: number;
  snippet: string;
}

export interface KbDocSection {
  id: string;
  heading: string;
  level: number;
  line: number;
}

export interface KbDocDetail {
  id: string;
  title: string;
  path: string;
  size: number;
  mtime: string | null;
  body: string;
  sections: KbDocSection[];
  marks?: KbMarkDto[];
}

export type KbMarkStyle = 'highlight' | 'bold' | 'underline';
export type KbMarkColor = 'red' | 'orange' | 'yellow';

export interface KbMarkDto {
  id: string;
  docId: string;
  sectionId: string | null;
  line: number;
  quote: string;
  prefix: string;
  style: KbMarkStyle;
  color: KbMarkColor;
  note: string;
  stale: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KbMarkInput {
  id?: string;
  docId: string;
  quote: string;
  prefix?: string;
  line: number;
  style: KbMarkStyle;
  color?: KbMarkColor;
  note?: string;
}

export interface KbMarkPatch {
  note?: string;
  color?: KbMarkColor;
  style?: KbMarkStyle;
}

export interface KbMarksExport {
  markdown: string;
  count: number;
}

export interface KbScanResult {
  added: number;
  updated: number;
  removed: number;
  unchanged: number;
  sections: number;
}

export interface KbDocListResult {
  items: KbDocDto[];
  total: number;
}

export interface KbSearchResult {
  items: KbSectionHit[];
  total: number;
}

export interface KbEvent {
  scope: 'sources' | 'docs';
  sourceId?: string;
}

export interface KbFindEvent {
  matches: number;
  activeMatchOrdinal: number;
}

export interface KbSourceInput {
  name: string;
  path: string;
  includeSubdirs?: boolean;
}

export interface KbSourcePatch {
  name?: string;
  enabled?: boolean;
}

/** 正斜杠、去重复斜杠、去 `./` 前缀的展示路径。 */
export function displayPath(path: string): string {
  const normalized = (path ?? '').trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  return normalized.replace(/^\.\//, '');
}

const SIZE_UNITS = ['KB', 'MB', 'GB', 'TB'] as const;

// 与 locale 无关的稳定大小格式，便于单测断言；B/KB/MB/GB/TB，10 以下保留一位小数。
export function formatSize(size: number): string {
  const bytes = Number.isFinite(size) && size > 0 ? Math.floor(size) : 0;
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = value < 10 ? value.toFixed(1) : String(Math.round(value));
  return `${text} ${SIZE_UNITS[unit]}`;
}

export interface KbTocItem {
  id: string;
  heading: string;
  line: number;
}

/** 从文档 sections 提取 H2 目录，按行号排序。 */
export function buildToc(sections: readonly KbDocSection[]): KbTocItem[] {
  return (sections ?? [])
    .filter((section) => section.level === 2 && section.heading.trim() !== '')
    .slice()
    .sort((a, b) => a.line - b.line)
    .map((section) => ({
      id: section.id,
      heading: section.heading.trim(),
      line: section.line,
    }));
}

export interface SnippetPart {
  text: string;
  hit: boolean;
}

/** 把摘要按命中词（忽略大小写）切段，供列表高亮。 */
export function splitSnippet(snippet: string, query: string): SnippetPart[] {
  const text = snippet ?? '';
  const keyword = (query ?? '').trim();
  if (!text) return [];
  if (!keyword) return [{ text, hit: false }];
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(escaped, 'gi');
  const parts: SnippetPart[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(text)) !== null) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), hit: false });
    parts.push({ text: match[0], hit: true });
    last = match.index + match[0].length;
    if (match[0].length === 0) matcher.lastIndex += 1;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}

/** 在纯文本里找出所有命中区间（大小写不敏感，返回 [{start,end}]）。 */
export function findTextRanges(text: string, query: string): { start: number; end: number }[] {
  const source = text ?? '';
  const needle = (query ?? '').trim();
  if (!source || !needle) return [];
  const haystack = source.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const ranges: { start: number; end: number }[] = [];
  let from = 0;
  while (from <= haystack.length - lowerNeedle.length) {
    const index = haystack.indexOf(lowerNeedle, from);
    if (index < 0) break;
    ranges.push({ start: index, end: index + lowerNeedle.length });
    from = index + lowerNeedle.length;
  }
  return ranges;
}

/** 把命中列表映射成 active 序号：从 current 往后找下一个（循环）。 */
export function nextMatchIndex(total: number, current: number, forward: boolean): number {
  const count = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  if (count <= 0) return 0;
  const cur = Number.isFinite(current) ? Math.floor(current) : -1;
  if (forward) return (((cur + 1) % count) + count) % count;
  return (((cur - 1) % count) + count) % count;
}

export function isExternalLink(url: string): boolean {
  return /^https?:\/\//i.test((url ?? '').trim());
}

function normalizeDocKey(value: string): string {
  return (value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\.md$/i, '')
    .toLowerCase();
}

export function basenameOf(path: string): string {
  const parts = (path ?? '').replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

/** `[[target|alias]]` / `[[dir/target#heading]]` → 在已索引文档中按路径/basename/标题匹配。 */
export function resolveWikiTarget<T extends Pick<KbDocDto, 'id' | 'path' | 'title'>>(
  name: string,
  docs: readonly T[],
): T | null {
  const raw = (name ?? '').split('|')[0].split('#')[0].trim();
  if (!raw) return null;
  const key = normalizeDocKey(raw);
  if (!key) return null;
  const list = docs ?? [];
  const fullPath = list.find((doc) => normalizeDocKey(doc.path) === key);
  if (fullPath) return fullPath;
  const byBase = list.find((doc) => normalizeDocKey(basenameOf(doc.path)) === key);
  if (byBase) return byBase;
  if (!raw.includes('/')) {
    const byTitle = list.find((doc) => normalizeDocKey(doc.title) === key);
    if (byTitle) return byTitle;
  }
  return null;
}

/** `![[name.png|300]]` → 相对路径（去别名、统一斜杠、去前导 `./` 与 `/`）。 */
export function imageRelFromWikiLink(name: string): string {
  const raw = (name ?? '').split('|')[0].trim();
  const normalized = raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  return normalized.replace(/\/{2,}/g, '/');
}

/** 解析阅读窗口 `#/reader?doc=<id>&section=<id?>`。 */
export function parseReaderHash(hash: string): { docId: string; sectionId: string } {
  const raw = (hash ?? '').replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  if (queryIndex < 0) return { docId: '', sectionId: '' };
  const params = new URLSearchParams(raw.slice(queryIndex + 1));
  return {
    docId: (params.get('doc') ?? '').trim(),
    sectionId: (params.get('section') ?? '').trim(),
  };
}

const MARK_COLOR_LABEL: Record<KbMarkColor, string> = {
  red: '红',
  orange: '橙',
  yellow: '黄',
};

const MARK_DOT_COLOR: Record<KbMarkColor, string> = {
  red: 'var(--danger)',
  orange: 'var(--warning)',
  yellow: 'var(--accent)',
};

/** 颜色 → 导出标签（红/橙/黄）。 */
export function markColorLabel(color: KbMarkColor): string {
  return MARK_COLOR_LABEL[color] ?? MARK_COLOR_LABEL.yellow;
}

/** 颜色 → 列表色点用语义令牌（不硬编码色值）。 */
export function markDotColor(color: KbMarkColor): string {
  return MARK_DOT_COLOR[color] ?? MARK_DOT_COLOR.yellow;
}

/** 样式 → 渲染元素标签（highlight/bold/underline）。 */
export function markElementTag(style: KbMarkStyle): 'mark' | 'strong' | 'u' {
  if (style === 'bold') return 'strong';
  if (style === 'underline') return 'u';
  return 'mark';
}

/** 样式+颜色+stale → 正文包裹元素 className（与契约 §4 逐字一致）。 */
export function markClassName(mark: Pick<KbMarkDto, 'style' | 'color' | 'stale'>): string {
  let base: string;
  if (mark.style === 'bold') base = 'kb-mark kb-mark--bold';
  else if (mark.style === 'underline') base = 'kb-mark kb-mark--underline';
  else base = `kb-mark kb-mark--${mark.color}`;
  return mark.stale ? `${base} kb-mark--stale` : base;
}

/** 样式+颜色+stale → 导出 Markdown 里的行标签。 */
export function markExportLabel(mark: Pick<KbMarkDto, 'style' | 'color' | 'stale'>): string {
  const base =
    mark.style === 'bold'
      ? '加粗'
      : mark.style === 'underline'
        ? '下划线'
        : `高亮(${markColorLabel(mark.color)})`;
  return mark.stale ? `${base} · 原文已变` : base;
}

/**
 * 界面侧 Markdown 导出兜底（与主进程 `kb:marks:export` 输出格式一致）：
 * `# 知识库标注导出 <ISO 时间>` + `## <标题>（<相对路径>）` + `> 第 N 行 · 标签 —— 原文` + 可选 `批注：...`。
 */
export function buildMarkdownExport(
  marks: readonly KbMarkDto[],
  doc: Pick<KbDocDetail, 'title' | 'path'> | null | undefined,
  generatedAt?: string,
): string {
  const stamp = generatedAt ?? new Date().toISOString();
  const header = `# 知识库标注导出 ${stamp}`;
  const sorted = [...(marks ?? [])].sort((a, b) => a.line - b.line);
  if (!doc || sorted.length === 0) return header;
  const title = (doc.title ?? '').trim() || basenameOf(doc.path ?? '') || '';
  const rel = displayPath(doc.path ?? '');
  const sectionHeading = rel ? `## ${title}（${rel}）` : `## ${title}`;
  const entries = sorted.map((mark) => {
    const quote = (mark.quote ?? '').replace(/\r?\n/g, ' ').trim();
    const lines = [`> 第 ${mark.line} 行 · ${markExportLabel(mark)} —— ${quote}`];
    const note = (mark.note ?? '').trim();
    if (note) lines.push(`批注：${note}`);
    return lines.join('\n');
  });
  return [header, sectionHeading, entries.join('\n\n')].join('\n\n');
}
