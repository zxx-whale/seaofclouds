import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, FolderOpen, List, Search, X } from 'lucide-react';
import { Button, ErrorNotice, useToast } from '../../components/ui';
import { MarkdownView } from '../../components/knowledge/MarkdownView';
import { MarksPanel } from '../../components/knowledge/MarksPanel';
import { SelectionToolbar } from '../../components/knowledge/SelectionToolbar';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';
import { cn } from '../../lib/cn';
import {
  buildToc,
  displayPath,
  findTextRanges,
  markClassName,
  markElementTag,
  nextMatchIndex,
  parseReaderHash,
  resolveWikiTarget,
  type KbMarkDto,
  type KbTocItem,
} from '../../lib/knowledge';
import { useKnowledgeStore } from '../../stores/knowledgeStore';

export function KnowledgeReaderPage() {
  const { t } = useT();
  const { toast } = useToast();

  const route = useMemo(
    () => parseReaderHash(typeof window !== 'undefined' ? window.location.hash : ''),
    [],
  );
  const docId = route.docId;
  const sectionId = route.sectionId;

  const doc = useKnowledgeStore((s) => s.doc);
  const docs = useKnowledgeStore((s) => s.docs);
  const marks = useKnowledgeStore((s) => s.marks);
  const docLoading = useKnowledgeStore((s) => s.docLoading);
  const error = useKnowledgeStore((s) => s.error);
  const refresh = useKnowledgeStore((s) => s.refresh);
  const getDoc = useKnowledgeStore((s) => s.getDoc);
  const openReader = useKnowledgeStore((s) => s.openReader);
  const openDir = useKnowledgeStore((s) => s.openDir);
  const openLink = useKnowledgeStore((s) => s.openLink);
  const subscribe = useKnowledgeStore((s) => s.subscribe);

  const [tocOpen, setTocOpen] = useState(true);
  const [marksOpen, setMarksOpen] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(sectionId || null);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [findCounts, setFindCounts] = useState({ matches: 0, activeMatchOrdinal: 0 });

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const marksRef = useRef<HTMLElement[]>([]);
  const activeIndexRef = useRef(-1);
  const activeQueryRef = useRef('');

  // 新 key 由 Codex 并行补齐，渲染侧先做字符串断言避免并行期编译阻塞。
  const tKey = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      t(key as Parameters<typeof t>[0], params),
    [t],
  );

  const toc = useMemo(() => buildToc(doc?.sections ?? []), [doc]);

  useEffect(() => {
    const unsubscribe = subscribe();
    return unsubscribe;
  }, [subscribe]);

  useEffect(() => {
    if (!docId) return;
    void getDoc(docId).catch(() => {});
  }, [docId, getDoc]);

  useEffect(() => {
    void refresh().catch(() => {});
  }, [refresh]);

  const clearFindHighlights = useCallback(() => {
    for (const mark of marksRef.current) {
      const parent = mark.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark);
      parent.normalize();
    }
    marksRef.current = [];
    activeIndexRef.current = -1;
  }, []);

  useEffect(() => {
    clearFindHighlights();
    activeQueryRef.current = '';
    setFindCounts({ matches: 0, activeMatchOrdinal: 0 });
  }, [doc?.id, clearFindHighlights]);

  useEffect(() => () => clearFindHighlights(), [clearFindHighlights]);

  // ---------- 正文轻标注：text-node 后处理（与 kb-find-hit 同一套 TreeWalker 技术） ----------
  const clearMarkHighlights = useCallback(() => {
    const root = bodyRef.current?.querySelector<HTMLElement>('.kb-md') ?? bodyRef.current;
    if (!root) return;
    const wrapped = root.querySelectorAll<HTMLElement>('.kb-mark[data-mark-id]');
    for (const element of wrapped) {
      const parent = element.parentNode;
      if (!parent) continue;
      // 保留子节点（里面可能嵌着 kb-find-hit），只拆掉标注外壳。
      const fragment = document.createDocumentFragment();
      while (element.firstChild) fragment.appendChild(element.firstChild);
      parent.replaceChild(fragment, element);
      parent.normalize();
    }
  }, []);

  const applyMarkHighlights = useCallback(() => {
    clearMarkHighlights();
    const root = bodyRef.current?.querySelector<HTMLElement>('.kb-md') ?? bodyRef.current;
    if (!root || marks.length === 0) return;

    const collectText = () => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node: Node) {
          const parent = (node as Text).parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('script, style')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      const nodes: Text[] = [];
      let text = '';
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        nodes.push(node);
        text += node.data;
      }
      return { nodes, text };
    };

    const fullText = collectText().text;
    if (!fullText) return;

    for (const mark of marks) {
      const quote = mark.quote ?? '';
      if (!quote) continue;
      const prefix = mark.prefix ?? '';
      let start = -1;
      if (prefix) {
        const needle = prefix + quote;
        const at = fullText.indexOf(needle);
        if (at >= 0) start = at + prefix.length;
      }
      if (start < 0) start = fullText.indexOf(quote);
      if (start < 0) continue;
      const end = start + quote.length;

      const { nodes } = collectText();
      let offset = 0;
      const segments: Array<{ node: Text; start: number; end: number }> = [];
      for (const node of nodes) {
        const nodeStart = offset;
        const nodeEnd = offset + node.data.length;
        offset = nodeEnd;
        if (nodeEnd <= start || nodeStart >= end) continue;
        const localStart = Math.max(start, nodeStart) - nodeStart;
        const localEnd = Math.min(end, nodeEnd) - nodeStart;
        if (localEnd > localStart) segments.push({ node, start: localStart, end: localEnd });
      }
      // 从后往前切分，保持前面节点的字符偏移有效。
      for (let i = segments.length - 1; i >= 0; i -= 1) {
        const segment = segments[i];
        let node: Text = segment.node;
        if (segment.start > 0) node = node.splitText(segment.start);
        if (segment.end - segment.start < node.data.length) {
          node.splitText(segment.end - segment.start);
        }
        const element = document.createElement(markElementTag(mark.style));
        element.className = markClassName(mark);
        element.setAttribute('data-mark-id', mark.id);
        const note = (mark.note ?? '').trim();
        if (note) element.setAttribute('title', note);
        node.parentNode?.replaceChild(element, node);
        element.appendChild(node);
      }
    }
  }, [clearMarkHighlights, marks, bodyRef]);

  useEffect(() => {
    applyMarkHighlights();
    return () => clearMarkHighlights();
  }, [applyMarkHighlights, clearMarkHighlights, doc?.id, doc?.body]);

  useEffect(() => {
    setMarksOpen(false);
  }, [doc?.id]);

  const focusMark = useCallback((index: number) => {
    const marks = marksRef.current;
    const total = marks.length;
    if (total === 0) return;
    const next = ((index % total) + total) % total;
    for (let i = 0; i < total; i += 1) {
      marks[i].classList.toggle('kb-find-hit--active', i === next);
    }
    activeIndexRef.current = next;
    marks[next].scrollIntoView({ block: 'center' });
    setFindCounts({ matches: total, activeMatchOrdinal: next + 1 });
  }, []);

  const highlightMatches = useCallback(
    (query: string) => {
      clearFindHighlights();
      const root = bodyRef.current;
      const keyword = query.trim();
      activeQueryRef.current = keyword;
      if (!root || !keyword) {
        setFindCounts({ matches: 0, activeMatchOrdinal: 0 });
        applyMarkHighlights();
        return;
      }

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node: Node) {
          const parent = (node as Text).parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('script, style')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      const textNodes: Text[] = [];
      while (walker.nextNode()) textNodes.push(walker.currentNode as Text);

      const marks: HTMLElement[] = [];
      for (const node of textNodes) {
        if (!node.data) continue;
        const ranges = findTextRanges(node.data, keyword);
        if (ranges.length === 0) continue;
        const nodeMarks: HTMLElement[] = [];
        let current = node;
        // 从后往前切分，保持前面范围的字符偏移有效。
        for (let i = ranges.length - 1; i >= 0; i -= 1) {
          const range = ranges[i];
          if (current.data.length > range.end) current.splitText(range.end);
          const matched = current.splitText(range.start);
          const mark = document.createElement('mark');
          mark.className = 'kb-find-hit';
          matched.parentNode?.replaceChild(mark, matched);
          mark.appendChild(matched);
          nodeMarks.unshift(mark);
        }
        marks.push(...nodeMarks);
      }

      marksRef.current = marks;
      activeIndexRef.current = -1;
      if (marks.length === 0) {
        setFindCounts({ matches: 0, activeMatchOrdinal: 0 });
        applyMarkHighlights();
        return;
      }
      focusMark(0);
      applyMarkHighlights();
    },
    [clearFindHighlights, focusMark, applyMarkHighlights],
  );

  const scrollToLine = useCallback((line: number) => {
    const root = bodyRef.current;
    const target = root?.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (target) target.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, []);

  const handleJumpToMark = useCallback(
    (mark: KbMarkDto) => {
      const root = bodyRef.current;
      if (root) {
        const target = root.querySelector<HTMLElement>(
          `[data-mark-id="${CSS.escape(mark.id)}"]`,
        );
        if (target) {
          target.scrollIntoView({ block: 'center' });
          return;
        }
      }
      scrollToLine(mark.line);
    },
    [scrollToLine],
  );

  // 打开时若带 section，滚动并高亮该节标题。
  useEffect(() => {
    if (!doc || !sectionId) return;
    const section = doc.sections.find((item) => item.id === sectionId);
    if (!section) return;
    const timer = window.setTimeout(() => {
      setActiveSectionId(section.id);
      setHighlightLine(section.line);
      scrollToLine(section.line);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [doc, sectionId, scrollToLine]);

  // 当前节高亮：滚动位置计算（最后一个越过视口上沿的 H2）。
  useEffect(() => {
    if (!doc || toc.length === 0) return;
    let raf = 0;
    const compute = () => {
      raf = 0;
      const root = bodyRef.current;
      if (!root) return;
      let current: string | null = null;
      for (const item of toc) {
        const el = root.querySelector<HTMLElement>(`[data-line="${item.line}"]`);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= 140) current = item.id;
        else break;
      }
      if (current) setActiveSectionId(current);
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(compute);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    compute();
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [doc, toc]);

  const openFind = useCallback(() => {
    setFindOpen(true);
  }, []);

  const closeFind = useCallback(() => {
    clearFindHighlights();
    applyMarkHighlights();
    activeQueryRef.current = '';
    setFindOpen(false);
    setFindCounts({ matches: 0, activeMatchOrdinal: 0 });
    findInputRef.current?.blur();
  }, [clearFindHighlights, applyMarkHighlights]);

  useEffect(() => {
    if (!findOpen) return;
    const input = findInputRef.current;
    if (!input) return;
    const frame = window.requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [findOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        openFind();
        return;
      }
      if (event.key === 'Escape' && findOpen) {
        event.preventDefault();
        closeFind();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findOpen, openFind, closeFind]);

  const runFind = useCallback(
    (forward: boolean) => {
      const text = findText.trim();
      if (!text) {
        clearFindHighlights();
        applyMarkHighlights();
        activeQueryRef.current = '';
        setFindCounts({ matches: 0, activeMatchOrdinal: 0 });
        return;
      }
      if (activeQueryRef.current !== text || marksRef.current.length === 0) {
        highlightMatches(findText);
        if (!forward) {
          const total = marksRef.current.length;
          if (total > 0) focusMark(total - 1);
        }
        return;
      }
      focusMark(nextMatchIndex(marksRef.current.length, activeIndexRef.current, forward));
    },
    [findText, clearFindHighlights, applyMarkHighlights, highlightMatches, focusMark],
  );

  const handleFindInput = (value: string) => {
    setFindText(value);
    if (!value.trim()) {
      clearFindHighlights();
      applyMarkHighlights();
      activeQueryRef.current = '';
      setFindCounts({ matches: 0, activeMatchOrdinal: 0 });
      return;
    }
    highlightMatches(value);
  };

  const handleTocClick = (item: KbTocItem) => {
    setActiveSectionId(item.id);
    setHighlightLine(item.line);
    scrollToLine(item.line);
  };

  const handleOpenFolder = () => {
    const sourceId = docs.find((item) => item.id === docId)?.sourceId;
    void openDir(sourceId).catch((err) => {
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    });
  };

  const handleWikiLink = useCallback(
    (target: string) => {
      const resolved = resolveWikiTarget(target, docs);
      if (!resolved) {
        toast({ title: t('knowledge.reader.wikiNotFound', { name: target }) });
        return;
      }
      void openReader(resolved.id).catch((err) => {
        toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
      });
    },
    [docs, openReader, toast, t],
  );

  const handleOpenLink = useCallback(
    (url: string) => {
      void openLink(url);
    },
    [openLink],
  );

  return (
    <div className="kb-reader">
      <header className="kb-reader-head">
        <div className="kb-reader-title-group">
          <h1 className="kb-reader-title">{doc?.title ?? ''}</h1>
          {doc ? <span className="kb-reader-path">{displayPath(doc.path)}</span> : null}
        </div>
        <div className="kb-reader-actions">
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={marksOpen}
            onClick={() => setMarksOpen((value) => !value)}
            disabled={!doc}
          >
            <Bookmark size={16} strokeWidth={1.5} aria-hidden="true" />
            {tKey('knowledge.marks.title')} ({marks.length})
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={tocOpen}
            onClick={() => setTocOpen((value) => !value)}
          >
            <List size={16} strokeWidth={1.5} aria-hidden="true" />
            {t('knowledge.reader.toc')}
          </Button>
          <Button size="sm" variant="secondary" onClick={handleOpenFolder}>
            <FolderOpen size={16} strokeWidth={1.5} aria-hidden="true" />
            {t('knowledge.reader.openFolder')}
          </Button>
          <Button size="sm" variant="secondary" onClick={openFind}>
            <Search size={16} strokeWidth={1.5} aria-hidden="true" />
            {t('knowledge.reader.find')}
          </Button>
        </div>
      </header>

      <nav
        className={cn('kb-reader-toc', !tocOpen && 'kb-reader-toc--collapsed')}
        aria-label={t('knowledge.reader.toc')}
      >
        {toc.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cn(
              'kb-reader-toc-item',
              item.id === activeSectionId && 'kb-reader-toc-item--active',
            )}
            aria-current={item.id === activeSectionId ? 'true' : undefined}
            onClick={() => handleTocClick(item)}
          >
            {item.heading}
          </button>
        ))}
      </nav>

      <main className="kb-reader-main">
        {error && !doc ? <ErrorNotice error={error} /> : null}
        {docLoading && !doc ? (
          <p className="kb-reader-body" role="status">
            {t('common.loading')}
          </p>
        ) : doc ? (
          <div className="kb-reader-body" ref={bodyRef}>
            <MarkdownView
              source={doc.body}
              docId={doc.id}
              highlightLine={highlightLine}
              onWikiLink={handleWikiLink}
              onOpenLink={handleOpenLink}
            />
          </div>
        ) : !error ? (
          <p className="kb-reader-body" role="status">
            {t('knowledge.reader.notFound')}
          </p>
        ) : null}

        {findOpen ? (
          <div className="kb-find-bar" role="search">
            <input
              ref={findInputRef}
              className="field-control"
              type="text"
              value={findText}
              aria-label={t('knowledge.find.placeholder')}
              placeholder={t('knowledge.find.placeholder')}
              onChange={(event) => handleFindInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  runFind(!event.shiftKey);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  closeFind();
                }
              }}
            />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runFind(false)}
              disabled={!findText.trim()}
            >
              {t('knowledge.find.prev')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runFind(true)}
              disabled={!findText.trim()}
            >
              {t('knowledge.find.next')}
            </Button>
            <span className="kb-find-count" aria-live="polite">
              {findCounts.activeMatchOrdinal}/{findCounts.matches}
            </span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('knowledge.find.close')}
              title={t('knowledge.find.close')}
              onClick={closeFind}
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </main>

      {doc ? <SelectionToolbar doc={doc} bodyRef={bodyRef} /> : null}
      {doc && marksOpen ? (
        <MarksPanel
          docId={doc.id}
          onClose={() => setMarksOpen(false)}
          onJump={handleJumpToMark}
        />
      ) : null}
    </div>
  );
}
