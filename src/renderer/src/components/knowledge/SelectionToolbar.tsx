import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { useToast } from '../ui';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';
import type { KbDocDetail, KbMarkColor, KbMarkDto, KbMarkStyle } from '../../lib/knowledge';
import { useKnowledgeStore } from '../../stores/knowledgeStore';

interface SelectionSnapshot {
  quote: string;
  prefix: string;
  line: number;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  markIds: string[];
}

interface SelectionToolbarProps {
  doc: KbDocDetail;
  bodyRef: RefObject<HTMLDivElement | null>;
}

const TOOLBAR_GAP = 8;
const VIEWPORT_MARGIN = 8;

function locateSourceLine(body: string, quote: string, prefix: string): number {
  const source = body ?? '';
  let index = -1;
  if (prefix) {
    const at = source.indexOf(prefix + quote);
    if (at >= 0) index = at + prefix.length;
  }
  if (index < 0) index = source.indexOf(quote);
  if (index < 0) return 1;
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (source.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function readMarkIds(root: HTMLElement, range: Range): string[] {
  const ids: string[] = [];
  const wrapped = root.querySelectorAll<HTMLElement>('.kb-mark[data-mark-id]');
  for (const element of wrapped) {
    const id = element.getAttribute('data-mark-id');
    if (!id) continue;
    try {
      if (range.intersectsNode(element)) ids.push(id);
    } catch {
      // 元素已脱离文档时忽略
    }
  }
  return ids;
}

export function SelectionToolbar({ doc, bodyRef }: SelectionToolbarProps) {
  const { t } = useT();
  const { toast } = useToast();
  const addMark = useKnowledgeStore((s) => s.addMark);
  const updateMark = useKnowledgeStore((s) => s.updateMark);
  const removeMark = useKnowledgeStore((s) => s.removeMark);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const suppressUntilRef = useRef(0);
  const selectionRef = useRef<SelectionSnapshot | null>(null);

  const [selection, setSelection] = useState<SelectionSnapshot | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  // 新 key 由 Codex 并行补齐，渲染侧先做字符串断言避免并行期编译阻塞。
  const tKey = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      t(key as Parameters<typeof t>[0], params),
    [t],
  );

  const hide = useCallback(() => {
    selectionRef.current = null;
    setSelection(null);
    setNoteOpen(false);
    setNote('');
    setCoords(null);
  }, []);

  const captureSelection = useCallback((): { snapshot: SelectionSnapshot } | null => {
    const root = bodyRef.current?.querySelector<HTMLElement>('.kb-md') ?? bodyRef.current;
    if (!root) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (
      !root.contains(range.startContainer) ||
      !root.contains(range.endContainer) ||
      !root.contains(range.commonAncestorContainer)
    ) {
      return null;
    }
    const quote = range.toString().trim();
    if (!quote) return null;
    const rawRect = range.getBoundingClientRect();
    const rect =
      rawRect.width === 0 && rawRect.height === 0
        ? range.getClientRects()[0] ?? rawRect
        : rawRect;
    const preRange = document.createRange();
    preRange.selectNodeContents(root);
    preRange.setEnd(range.startContainer, range.startOffset);
    const prefix = preRange.toString().slice(-32);
    const snapshot: SelectionSnapshot = {
      quote,
      prefix,
      line: locateSourceLine(doc.body, quote, prefix),
      rect: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
      markIds: readMarkIds(root, range),
    };
    return { snapshot };
  }, [bodyRef, doc.body]);

  useEffect(() => {
    const onMouseUp = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && toolbarRef.current?.contains(target)) return;
      const captured = captureSelection();
      if (!captured) {
        hide();
        return;
      }
      selectionRef.current = captured.snapshot;
      setSelection(captured.snapshot);
      setNoteOpen(false);
      setNote('');
      setCoords(null);
    };
    const onSelectionChange = () => {
      if (Date.now() < suppressUntilRef.current) return;
      const active = document.activeElement;
      if (active && toolbarRef.current?.contains(active)) return;
      const captured = captureSelection();
      if (captured) {
        const prev = selectionRef.current;
        if (
          prev &&
          prev.quote === captured.snapshot.quote &&
          prev.prefix === captured.snapshot.prefix &&
          prev.line === captured.snapshot.line &&
          prev.markIds.join(',') === captured.snapshot.markIds.join(',')
        ) {
          return;
        }
        selectionRef.current = captured.snapshot;
        setSelection(captured.snapshot);
        setNoteOpen(false);
        setNote('');
        setCoords(null);
      } else if (!toolbarRef.current?.contains(document.activeElement)) {
        hide();
      }
    };
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [captureSelection, hide]);

  useEffect(() => {
    if (!selection) return;
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && toolbarRef.current?.contains(target)) {
        suppressUntilRef.current = Date.now() + 250;
        return;
      }
      hide();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      hide();
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selection, hide]);

  useEffect(() => {
    if (!noteOpen) return;
    const input = noteInputRef.current;
    if (!input) return;
    const frame = window.requestAnimationFrame(() => input.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [noteOpen]);

  // 视口内收：优先选区上方，空间不足时翻到下方。
  useLayoutEffect(() => {
    if (!selection) return;
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const width = toolbar.offsetWidth || 280;
    const height = toolbar.offsetHeight || 36;
    const { rect } = selection;
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.min(Math.max(VIEWPORT_MARGIN, left), maxLeft);
    let top = rect.top - height - TOOLBAR_GAP;
    if (top < VIEWPORT_MARGIN) top = rect.bottom + TOOLBAR_GAP;
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
    top = Math.min(Math.max(VIEWPORT_MARGIN, top), maxTop);
    setCoords((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
  }, [selection, noteOpen]);

  const currentMarks = useCallback((): KbMarkDto[] => {
    if (!selection) return [];
    const all = useKnowledgeStore.getState().marks;
    const ids = new Set(selection.markIds);
    return all.filter((mark) => ids.has(mark.id));
  }, [selection]);

  const runAction = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action();
        hide();
        window.getSelection()?.removeAllRanges();
      } catch (err) {
        toast({
          title: apiErrorMessage(t, err),
          description: apiErrorDetail(err),
          variant: 'error',
        });
      }
    },
    [hide, t, toast],
  );

  const applyStyle = useCallback(
    (style: KbMarkStyle, color?: KbMarkColor) => {
      if (!selection) return;
      const snapshot = selection;
      const existing = currentMarks();
      const target = existing.find((mark) => mark.style === style);
      void runAction(async () => {
        if (style === 'highlight' && target) {
          await updateMark(target.id, { style, color: color ?? target.color });
          return;
        }
        if (style !== 'highlight' && target) {
          // 已有同样式标记时不重复创建。
          return;
        }
        await addMark({
          docId: doc.id,
          quote: snapshot.quote,
          prefix: snapshot.prefix,
          line: snapshot.line,
          style,
          color,
        });
      });
    },
    [selection, currentMarks, runAction, updateMark, addMark, doc.id],
  );

  const saveNote = useCallback(() => {
    if (!selection) return;
    const snapshot = selection;
    const text = note.trim();
    const existing = currentMarks()[0];
    if (!existing && !text) {
      setNoteOpen(false);
      return;
    }
    void runAction(async () => {
      if (existing) {
        await updateMark(existing.id, { note: text });
        return;
      }
      await addMark({
        docId: doc.id,
        quote: snapshot.quote,
        prefix: snapshot.prefix,
        line: snapshot.line,
        style: 'highlight',
        color: 'yellow',
        note: text,
      });
    });
  }, [selection, note, currentMarks, runAction, updateMark, addMark, doc.id]);

  const clearSelectionMarks = useCallback(() => {
    if (!selection) return;
    const ids = [...selection.markIds];
    if (ids.length === 0) return;
    void runAction(async () => {
      for (const id of ids) {
        await removeMark(id);
      }
    });
  }, [selection, runAction, removeMark]);

  if (!selection) return null;

  const hasExisting = selection.markIds.length > 0;
  const style: CSSProperties = {
    left: coords?.left ?? selection.rect.left,
    top: coords?.top ?? selection.rect.top,
    visibility: coords ? 'visible' : 'hidden',
  };

  const colorOptions: Array<{ color: KbMarkColor; labelKey: string }> = [
    { color: 'red', labelKey: 'knowledge.marks.colors.red' },
    { color: 'orange', labelKey: 'knowledge.marks.colors.orange' },
    { color: 'yellow', labelKey: 'knowledge.marks.colors.yellow' },
  ];

  return (
    <div
      ref={toolbarRef}
      className="kb-mark-toolbar"
      role="toolbar"
      aria-label={tKey('knowledge.marks.title')}
      style={style}
      onMouseDown={() => {
        suppressUntilRef.current = Date.now() + 250;
      }}
    >
      {colorOptions.map(({ color, labelKey }) => (
        <button
          key={color}
          type="button"
          className={`kb-mark-toolbar-color kb-mark-toolbar-color--${color}`}
          aria-label={tKey(labelKey)}
          title={tKey(labelKey)}
          onClick={() => applyStyle('highlight', color)}
        />
      ))}
      <button type="button" onClick={() => applyStyle('bold')}>
        {tKey('knowledge.marks.bold')}
      </button>
      <button type="button" onClick={() => applyStyle('underline')}>
        {tKey('knowledge.marks.underline')}
      </button>
      <button
        type="button"
        aria-expanded={noteOpen}
        onClick={() => setNoteOpen((value) => !value)}
      >
        {tKey('knowledge.marks.note')}
      </button>
      {noteOpen ? (
        <input
          ref={noteInputRef}
          className="field-control kb-mark-toolbar-input"
          type="text"
          value={note}
          aria-label={tKey('knowledge.marks.note')}
          placeholder={tKey('knowledge.marks.notePlaceholder')}
          style={{ width: 160, height: 28, padding: '0 8px' }}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              saveNote();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setNoteOpen(false);
            }
          }}
        />
      ) : null}
      {hasExisting ? (
        <button type="button" onClick={clearSelectionMarks}>
          {tKey('knowledge.marks.clear')}
        </button>
      ) : null}
    </div>
  );
}
