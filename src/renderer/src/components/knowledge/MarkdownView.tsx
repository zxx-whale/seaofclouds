import type { CSSProperties, ReactNode } from 'react';
import { useMemo } from 'react';
import { imageRelFromWikiLink, isExternalLink } from '../../lib/knowledge';

export interface MarkdownViewProps {
  source: string;
  docId?: string;
  highlightLine?: number | null;
  onWikiLink?: (target: string) => void;
  onOpenLink?: (url: string) => void;
}

interface InlineContext {
  docId?: string;
  onWikiLink?: (target: string) => void;
  onOpenLink?: (url: string) => void;
}

function parseInlineLink(
  text: string,
  start: number,
): { text: string; url: string; end: number } | null {
  // 要求 text[start] === '['，仅解析同一行内最简 [文字](url)。
  if (text[start] !== '[') return null;
  const close = text.indexOf(']', start + 1);
  if (close < 0 || text[close + 1] !== '(') return null;
  const endParen = text.indexOf(')', close + 2);
  if (endParen < 0) return null;
  const label = text.slice(start + 1, close);
  const url = text.slice(close + 2, endParen).trim();
  if (!url || label.includes('\n') || url.includes('\n')) return null;
  return { text: label, url, end: endParen + 1 };
}

function resolveImageSrc(rel: string, docId: string | undefined): string | null {
  const trimmed = rel.trim();
  if (!trimmed) return null;
  if (isExternalLink(trimmed)) return trimmed;
  if (!docId) return null;
  const cleaned = trimmed
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  if (!cleaned) return null;
  const encoded = cleaned
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `sof-kb://doc/${encodeURIComponent(docId)}/${encoded}`;
}

function renderImage(
  key: string,
  alt: string,
  rel: string,
  ctx: InlineContext,
): ReactNode {
  const src = resolveImageSrc(rel, ctx.docId);
  if (src) {
    return (
      <img
        key={key}
        className="kb-md-image"
        src={src}
        alt={alt || rel}
        loading="lazy"
      />
    );
  }
  return (
    <span key={key} className="kb-md-image-fallback">
      {alt || rel}
    </span>
  );
}

// 行内解析完全输出 React 节点，所有原文只作为文本子节点渲染（React 自动转义），
// 不拼 HTML 字符串、不使用 dangerouslySetInnerHTML，原始 HTML 标签也只是普通文字。
function renderInline(text: string, ctx: InlineContext, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let buffer = '';
  let index = 0;
  let key = 0;

  const flush = () => {
    if (buffer) {
      nodes.push(buffer);
      buffer = '';
    }
  };
  const nextKey = () => `${keyPrefix}-${key++}`;

  while (index < text.length) {
    // ![[图片名|尺寸]]
    if (text.startsWith('![[', index)) {
      const end = text.indexOf(']]', index + 3);
      if (end > index + 3) {
        flush();
        const raw = text.slice(index + 3, end);
        const name = raw.split('|')[0].trim() || 'image';
        const rel = imageRelFromWikiLink(raw);
        nodes.push(renderImage(nextKey(), name, rel, ctx));
        index = end + 2;
        continue;
      }
    }

    // ![alt](rel)
    if (text[index] === '!' && text[index + 1] === '[') {
      const parsed = parseInlineLink(text, index + 1);
      if (parsed) {
        flush();
        const alt = parsed.text.trim() || parsed.url.split('/').pop() || '';
        nodes.push(renderImage(nextKey(), alt, parsed.url, ctx));
        index = parsed.end;
        continue;
      }
    }

    // `行内代码`
    if (text[index] === '`') {
      const end = text.indexOf('`', index + 1);
      if (end > index + 1) {
        flush();
        nodes.push(<code key={nextKey()}>{text.slice(index + 1, end)}</code>);
        index = end + 1;
        continue;
      }
    }

    // [[wikilink]] 或 [[target|alias]]：点击跳转到已索引文档
    if (text.startsWith('[[', index)) {
      const end = text.indexOf(']]', index + 2);
      if (end > index + 2) {
        flush();
        const raw = text.slice(index + 2, end);
        const [targetPart, aliasPart] = raw.split('|');
        const target = (targetPart ?? '').trim();
        const label = (aliasPart ?? '').trim() || target;
        nodes.push(
          <a
            key={nextKey()}
            href="#"
            title={target}
            onClick={(event) => {
              event.preventDefault();
              if (target) ctx.onWikiLink?.(target);
            }}
          >
            {label}
          </a>,
        );
        index = end + 2;
        continue;
      }
    }

    // **粗体** / __粗体__
    if (text.startsWith('**', index) || text.startsWith('__', index)) {
      const marker = text.slice(index, index + 2);
      const end = text.indexOf(marker, index + 2);
      if (end > index + 2) {
        flush();
        nodes.push(
          <strong key={nextKey()}>
            {renderInline(text.slice(index + 2, end), ctx, `${keyPrefix}-b${key}`)}
          </strong>,
        );
        index = end + 2;
        continue;
      }
    }

    // *斜体* / _斜体_（避免把蛇形命名里的下划线当成强调）
    const ch = text[index];
    if (
      (ch === '*' || ch === '_') &&
      text[index + 1] !== ch &&
      text[index + 1] !== undefined &&
      text[index + 1] !== ' ' &&
      !(ch === '_' && /[A-Za-z0-9]/.test(text[index - 1] ?? ''))
    ) {
      const end = text.indexOf(ch, index + 1);
      if (end > index + 1) {
        flush();
        nodes.push(
          <em key={nextKey()}>
            {renderInline(text.slice(index + 1, end), ctx, `${keyPrefix}-i${key}`)}
          </em>,
        );
        index = end + 1;
        continue;
      }
    }

    // [文字](http(s)://...)：外部链接交给主进程 shell.openExternal
    if (ch === '[' && text[index + 1] !== '[') {
      const parsed = parseInlineLink(text, index);
      if (parsed && isExternalLink(parsed.url)) {
        flush();
        nodes.push(
          <a
            key={nextKey()}
            href={parsed.url}
            onClick={(event) => {
              event.preventDefault();
              ctx.onOpenLink?.(parsed.url);
            }}
          >
            {renderInline(parsed.text, ctx, `${keyPrefix}-a${key}`)}
          </a>,
        );
        index = parsed.end;
        continue;
      }
    }

    if (ch === '\n') {
      flush();
      nodes.push(<br key={nextKey()} />);
      index += 1;
      continue;
    }

    buffer += ch;
    index += 1;
  }

  flush();
  return nodes;
}

function isBlockStart(line: string): boolean {
  return (
    /^\s*(```+|~~~+)/.test(line) ||
    /^#{1,6}\s+/.test(line) ||
    /^\s*\|/.test(line) ||
    /^\s*>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line) ||
    /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)
  );
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell.trim()));
}

function parseAlign(cell: string): CSSProperties['textAlign'] | undefined {
  const trimmed = cell.trim();
  const left = trimmed.startsWith(':');
  const right = trimmed.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return undefined;
}

interface ListItem {
  text: string;
  task: boolean;
  checked: boolean;
}

function renderBlocks(source: string, ctx: InlineContext, highlightLine: number | null): ReactNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < lines.length) {
    const line = lines[index];
    const lineNo = index + 1;

    if (line.trim() === '') {
      index += 1;
      continue;
    }

    // 围栏代码块（未闭合时一直吃到文末，按原文等宽展示）
    const fence = /^\s*(`{3,}|~{3,})\s*([^\s`]*)\s*$/.exec(line);
    if (fence) {
      const fenceChar = fence[1].startsWith('`') ? '`' : '~';
      const fenceLen = fence[1].length;
      const closing = new RegExp(`^\\s*${fenceChar === '`' ? '`' : '~'}{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length) {
        if (closing.test(lines[index])) {
          index += 1;
          break;
        }
        codeLines.push(lines[index]);
        index += 1;
      }
      blocks.push(
        <pre key={`b${key++}`} className="kb-md-code">
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      const isTarget = highlightLine !== null && lineNo === highlightLine;
      blocks.push(
        <Tag
          key={`b${key++}`}
          data-line={lineNo}
          className={isTarget ? 'kb-md-heading--active' : undefined}
        >
          {renderInline(heading[2].trim(), ctx, `h${key}`)}
        </Tag>,
      );
      index += 1;
      continue;
    }

    // Github 风格表格
    if (/^\s*\|/.test(line) && line.includes('|')) {
      const tableLines: string[] = [];
      while (index < lines.length && /^\s*\|/.test(lines[index])) {
        tableLines.push(lines[index]);
        index += 1;
      }
      const rows = tableLines.map(splitTableRow);
      if (rows.length >= 2 && isSeparatorRow(rows[1])) {
        const header = rows[0];
        const aligns = rows[1].map(parseAlign);
        const body = rows.slice(2);
        const columnCount = Math.max(header.length, ...body.map((row) => row.length));
        const cellStyle = (column: number): CSSProperties | undefined => {
          const align = aligns[column];
          return align ? { textAlign: align } : undefined;
        };
        blocks.push(
          <table key={`b${key++}`} className="kb-md-table">
            <thead>
              <tr>
                {Array.from({ length: columnCount }, (_, column) => (
                  <th key={column} style={cellStyle(column)}>
                    {renderInline(header[column] ?? '', ctx, `th${key}-${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            {body.length > 0 ? (
              <tbody>
                {body.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {Array.from({ length: columnCount }, (_, column) => (
                      <td key={column} style={cellStyle(column)}>
                        {renderInline(row[column] ?? '', ctx, `td${key}-${rowIndex}-${column}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ) : null}
          </table>,
        );
      } else {
        blocks.push(
          <pre key={`b${key++}`} className="kb-md-code">
            <code>{tableLines.join('\n')}</code>
          </pre>,
        );
      }
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, ''));
        index += 1;
      }
      blocks.push(
        <blockquote key={`b${key++}`} className="kb-md-quote">
          {renderInline(quoteLines.join('\n'), ctx, `q${key}`)}
        </blockquote>,
      );
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: ListItem[] = [];
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) {
        const taskMatch = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(lines[index]);
        if (taskMatch) {
          items.push({
            text: taskMatch[2],
            task: true,
            checked: taskMatch[1].toLowerCase() === 'x',
          });
        } else {
          items.push({
            text: lines[index].replace(/^\s*[-*+]\s+/, ''),
            task: false,
            checked: false,
          });
        }
        index += 1;
      }
      const hasTask = items.some((item) => item.task);
      blocks.push(
        <ul key={`b${key++}`} className={hasTask ? 'kb-md-task' : undefined}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>
              {item.task ? (
                <>
                  <input type="checkbox" checked={item.checked} readOnly />
                  {' '}
                </>
              ) : null}
              {renderInline(item.text, ctx, `ul${key}-${itemIndex}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+[.)]\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ol key={`b${key++}`}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, ctx, `ol${key}-${itemIndex}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={`b${key++}`} />);
      index += 1;
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length && lines[index].trim() !== '' && !isBlockStart(lines[index])) {
      paragraphLines.push(lines[index].trimEnd());
      index += 1;
    }
    if (paragraphLines.length === 0) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    blocks.push(
      <p key={`b${key++}`}>
        {renderInline(paragraphLines.join('\n'), ctx, `p${key}`)}
      </p>,
    );
  }

  return blocks;
}

export function MarkdownView({
  source,
  docId,
  highlightLine,
  onWikiLink,
  onOpenLink,
}: MarkdownViewProps) {
  const nodes = useMemo(
    () =>
      renderBlocks(
        source ?? '',
        { docId, onWikiLink, onOpenLink },
        highlightLine ?? null,
      ),
    [source, docId, highlightLine, onWikiLink, onOpenLink],
  );
  return <div className="kb-md">{nodes}</div>;
}
