import { describe, expect, it } from 'vitest';
import {
  buildMarkdownExport,
  buildToc,
  displayPath,
  findTextRanges,
  formatSize,
  imageRelFromWikiLink,
  isExternalLink,
  markClassName,
  markColorLabel,
  markDotColor,
  markElementTag,
  markExportLabel,
  nextMatchIndex,
  parseReaderHash,
  resolveWikiTarget,
  splitSnippet,
  type KbMarkDto,
} from '../../src/renderer/src/lib/knowledge';

describe('M10-v2 知识库渲染侧纯函数', () => {
  it('displayPath 统一正斜杠、去重复斜杠与前导 ./', () => {
    expect(displayPath('notes\\Guide.md')).toBe('notes/Guide.md');
    expect(displayPath('a//b///c.md')).toBe('a/b/c.md');
    expect(displayPath('./a/b.md')).toBe('a/b.md');
    expect(displayPath('  ./a/b.md  ')).toBe('a/b.md');
    expect(displayPath('')).toBe('');
  });

  it('formatSize 按 1024 进制格式化并兜底非法值', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(-10)).toBe('0 B');
    expect(formatSize(Number.NaN)).toBe('0 B');
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1024)).toBe('1.0 KB');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(10 * 1024)).toBe('10 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatSize(2 * 1024 * 1024 * 1024)).toBe('2.0 GB');
  });

  it('buildToc 只取 H2、去空标题、按行号排序', () => {
    expect(
      buildToc([
        { id: 's0', heading: '', level: 2, line: 1 },
        { id: 's2', heading: '  二  ', level: 2, line: 12 },
        { id: 's3', heading: '三级', level: 3, line: 6 },
        { id: 's1', heading: '一', level: 2, line: 5 },
        { id: 's4', heading: '   ', level: 2, line: 20 },
      ]),
    ).toEqual([
      { id: 's1', heading: '一', line: 5 },
      { id: 's2', heading: '二', line: 12 },
    ]);
    expect(buildToc([])).toEqual([]);
  });

  it('splitSnippet 按命中词切段并忽略大小写与正则特殊字符', () => {
    expect(splitSnippet('Foo bar foo', 'foo')).toEqual([
      { text: 'Foo', hit: true },
      { text: ' bar ', hit: false },
      { text: 'foo', hit: true },
    ]);
    expect(splitSnippet('abc', 'a.b')).toEqual([{ text: 'abc', hit: false }]);
    expect(splitSnippet('自动配置与手动配置', '配置')).toEqual([
      { text: '自动', hit: false },
      { text: '配置', hit: true },
      { text: '与手动', hit: false },
      { text: '配置', hit: true },
    ]);
    expect(splitSnippet('原文', '  ')).toEqual([{ text: '原文', hit: false }]);
    expect(splitSnippet('', 'x')).toEqual([]);
  });

  it('isExternalLink 只认 http/https', () => {
    expect(isExternalLink('http://example.com')).toBe(true);
    expect(isExternalLink('HTTPS://example.com/a')).toBe(true);
    expect(isExternalLink('  https://example.com  ')).toBe(true);
    expect(isExternalLink('ftp://example.com')).toBe(false);
    expect(isExternalLink('javascript:alert(1)')).toBe(false);
    expect(isExternalLink('notes/a.md')).toBe(false);
    expect(isExternalLink('')).toBe(false);
  });

  it('resolveWikiTarget 按路径、basename、标题匹配已索引文档', () => {
    const docs = [
      { id: 'd1', path: 'notes/Guide.md', title: '指南' },
      { id: 'd2', path: 'Deep/部署.md', title: '部署文档' },
      { id: 'd3', path: 'x/Deploy.md', title: 'Deploy' },
    ];
    expect(resolveWikiTarget('Guide', docs)?.id).toBe('d1');
    expect(resolveWikiTarget('guide#小节', docs)?.id).toBe('d1');
    expect(resolveWikiTarget('notes/Guide.md', docs)?.id).toBe('d1');
    expect(resolveWikiTarget('Guide|别名', docs)?.id).toBe('d1');
    expect(resolveWikiTarget('部署', docs)?.id).toBe('d2');
    expect(resolveWikiTarget('部署文档', docs)?.id).toBe('d2');
    expect(resolveWikiTarget('deploy', docs)?.id).toBe('d3');
    expect(resolveWikiTarget('missing', docs)).toBeNull();
    expect(resolveWikiTarget('', docs)).toBeNull();
    expect(resolveWikiTarget('Guide', [])).toBeNull();
  });

  it('imageRelFromWikiLink 去别名/尺寸、统一斜杠与前导路径标记', () => {
    expect(imageRelFromWikiLink('assets\\a.png|300')).toBe('assets/a.png');
    expect(imageRelFromWikiLink('./img.png')).toBe('img.png');
    expect(imageRelFromWikiLink('/a//b.png')).toBe('a/b.png');
    expect(imageRelFromWikiLink('  pic.png  ')).toBe('pic.png');
    expect(imageRelFromWikiLink('')).toBe('');
  });

  it('parseReaderHash 解析 #/reader?doc=&section=', () => {
    expect(parseReaderHash('#/reader?doc=abc&section=s1')).toEqual({
      docId: 'abc',
      sectionId: 's1',
    });
    expect(parseReaderHash('#/reader?section=s2&doc=abc')).toEqual({
      docId: 'abc',
      sectionId: 's2',
    });
    expect(parseReaderHash('#/reader?doc=abc')).toEqual({ docId: 'abc', sectionId: '' });
    expect(parseReaderHash('#/reader')).toEqual({ docId: '', sectionId: '' });
    expect(parseReaderHash('')).toEqual({ docId: '', sectionId: '' });
  });

  it('findTextRanges 大小写不敏感、空 query 与无命中返回空、重叠词不重复计', () => {
    expect(findTextRanges('Foo bar foo', 'foo')).toEqual([
      { start: 0, end: 3 },
      { start: 8, end: 11 },
    ]);
    expect(findTextRanges('自动配置与手动配置', '配置')).toEqual([
      { start: 2, end: 4 },
      { start: 7, end: 9 },
    ]);
    expect(findTextRanges('aaaa', 'aa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
    expect(findTextRanges('aaa', 'aa')).toEqual([{ start: 0, end: 2 }]);
    expect(findTextRanges('原文', '')).toEqual([]);
    expect(findTextRanges('原文', '   ')).toEqual([]);
    expect(findTextRanges('', 'x')).toEqual([]);
    expect(findTextRanges('原文', '不存在')).toEqual([]);
  });

  it('nextMatchIndex 前后移动并在首尾循环', () => {
    expect(nextMatchIndex(3, 0, true)).toBe(1);
    expect(nextMatchIndex(3, 2, true)).toBe(0);
    expect(nextMatchIndex(3, 0, false)).toBe(2);
    expect(nextMatchIndex(3, 1, false)).toBe(0);
    expect(nextMatchIndex(0, -1, true)).toBe(0);
    expect(nextMatchIndex(0, 0, false)).toBe(0);
  });
});

function makeMark(overrides: Partial<KbMarkDto> & Pick<KbMarkDto, 'id'>): KbMarkDto {
  return {
    docId: 'doc-1',
    sectionId: null,
    line: 1,
    quote: '原文',
    prefix: '',
    style: 'highlight',
    color: 'yellow',
    note: '',
    stale: false,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

describe('M11 轻标注渲染侧纯函数', () => {
  it('buildMarkdownExport 按行排序并输出含批注/不含批注/stale', () => {
    const marks: KbMarkDto[] = [
      makeMark({
        id: 'm2',
        line: 5,
        quote: '手动配置',
        style: 'bold',
      }),
      makeMark({
        id: 'm3',
        line: 8,
        quote: '已删除的句子',
        style: 'underline',
        stale: true,
      }),
      makeMark({
        id: 'm1',
        line: 3,
        quote: '自动配置',
        style: 'highlight',
        color: 'red',
        note: '重点',
      }),
    ];
    const markdown = buildMarkdownExport(
      marks,
      { title: '指南', path: 'notes\\Guide.md' },
      '2026-12-29T00:00:00.000Z',
    );
    expect(markdown).toBe(
      [
        '# 知识库标注导出 2026-12-29T00:00:00.000Z',
        '',
        '## 指南（notes/Guide.md）',
        '',
        '> 第 3 行 · 高亮(红) —— 自动配置',
        '批注：重点',
        '',
        '> 第 5 行 · 加粗 —— 手动配置',
        '',
        '> 第 8 行 · 下划线 · 原文已变 —— 已删除的句子',
      ].join('\n'),
    );
  });

  it('buildMarkdownExport 无标注或无文档时只输出头部', () => {
    expect(buildMarkdownExport([], { title: '指南', path: 'a.md' }, '2026-12-29T00:00:00.000Z')).toBe(
      '# 知识库标注导出 2026-12-29T00:00:00.000Z',
    );
    expect(
      buildMarkdownExport([makeMark({ id: 'm1' })], null, '2026-12-29T00:00:00.000Z'),
    ).toBe('# 知识库标注导出 2026-12-29T00:00:00.000Z');
  });

  it('颜色与样式映射与契约 §4 一致', () => {
    expect(markElementTag('highlight')).toBe('mark');
    expect(markElementTag('bold')).toBe('strong');
    expect(markElementTag('underline')).toBe('u');

    expect(markClassName(makeMark({ id: 'a', style: 'highlight', color: 'red' }))).toBe(
      'kb-mark kb-mark--red',
    );
    expect(markClassName(makeMark({ id: 'b', style: 'highlight', color: 'orange' }))).toBe(
      'kb-mark kb-mark--orange',
    );
    expect(markClassName(makeMark({ id: 'c', style: 'highlight', color: 'yellow' }))).toBe(
      'kb-mark kb-mark--yellow',
    );
    expect(markClassName(makeMark({ id: 'd', style: 'bold' }))).toBe(
      'kb-mark kb-mark--bold',
    );
    expect(markClassName(makeMark({ id: 'e', style: 'underline' }))).toBe(
      'kb-mark kb-mark--underline',
    );
    expect(markClassName(makeMark({ id: 'f', style: 'highlight', color: 'red', stale: true }))).toBe(
      'kb-mark kb-mark--red kb-mark--stale',
    );

    expect(markColorLabel('red')).toBe('红');
    expect(markColorLabel('orange')).toBe('橙');
    expect(markColorLabel('yellow')).toBe('黄');

    expect(markExportLabel(makeMark({ id: 'g', style: 'highlight', color: 'red' }))).toBe('高亮(红)');
    expect(markExportLabel(makeMark({ id: 'h', style: 'bold' }))).toBe('加粗');
    expect(markExportLabel(makeMark({ id: 'i', style: 'underline' }))).toBe('下划线');
    expect(
      markExportLabel(makeMark({ id: 'j', style: 'highlight', color: 'orange', stale: true })),
    ).toBe('高亮(橙) · 原文已变');

    expect(markDotColor('red')).toBe('var(--danger)');
    expect(markDotColor('orange')).toBe('var(--warning)');
    expect(markDotColor('yellow')).toBe('var(--accent)');
  });
});
