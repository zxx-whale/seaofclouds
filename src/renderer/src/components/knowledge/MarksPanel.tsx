import { useCallback, useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useToast } from '../ui';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';
import { cn } from '../../lib/cn';
import { markDotColor, type KbMarkDto } from '../../lib/knowledge';
import { useKnowledgeStore } from '../../stores/knowledgeStore';

interface MarksPanelProps {
  docId: string;
  onJump: (mark: KbMarkDto) => void;
  onClose: () => void;
}

const HEAD_STYLE = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
} as const;

const JUMP_STYLE = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flex: '1 1 auto',
  minWidth: 0,
  padding: 0,
  border: 0,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
} as const;

const NOTE_INPUT_STYLE = {
  height: 28,
  padding: '0 8px',
} as const;

interface MarkRowProps {
  mark: KbMarkDto;
  onJump: (mark: KbMarkDto) => void;
}

function MarkRow({ mark, onJump }: MarkRowProps) {
  const { t } = useT();
  const { toast } = useToast();
  const updateMark = useKnowledgeStore((s) => s.updateMark);
  const removeMark = useKnowledgeStore((s) => s.removeMark);
  const [draft, setDraft] = useState(mark.note);

  // 新 key 由 Codex 并行补齐，渲染侧先做字符串断言避免并行期编译阻塞。
  const tKey = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      t(key as Parameters<typeof t>[0], params),
    [t],
  );

  useEffect(() => {
    setDraft(mark.note);
  }, [mark.id, mark.note]);

  const commitNote = () => {
    if (draft === mark.note) return;
    void updateMark(mark.id, { note: draft }).catch((err) => {
      setDraft(mark.note);
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    });
  };

  const handleDelete = () => {
    void removeMark(mark.id).catch((err) => {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    });
  };

  return (
    <div className={cn('kb-marks-panel-row', mark.stale && 'kb-marks-panel-stale')}>
      <div className="kb-marks-panel-head" style={HEAD_STYLE}>
        <button
          type="button"
          className="kb-marks-panel-jump"
          title={t('knowledge.hit.line', { line: mark.line })}
          style={JUMP_STYLE}
          onClick={() => onJump(mark)}
        >
          <span
            className={cn('status-dot', `kb-marks-panel-color--${mark.color}`)}
            style={{ background: markDotColor(mark.color) }}
            aria-hidden="true"
          />
          <span className="kb-marks-panel-quote">{mark.quote}</span>
        </button>
        <button
          type="button"
          className="icon-btn kb-marks-panel-delete"
          aria-label={t('common.delete')}
          title={t('common.delete')}
          onClick={handleDelete}
        >
          <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      {mark.stale ? (
        <span className="kb-marks-panel-quote">{tKey('knowledge.marks.stale')}</span>
      ) : null}

      <input
        className="field-control kb-marks-panel-note-input"
        type="text"
        value={draft}
        aria-label={tKey('knowledge.marks.note')}
        placeholder={tKey('knowledge.marks.notePlaceholder')}
        style={NOTE_INPUT_STYLE}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitNote}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

export function MarksPanel({ docId, onJump, onClose }: MarksPanelProps) {
  const { t } = useT();
  const { toast } = useToast();
  const marks = useKnowledgeStore((s) => s.marks);
  const exportMarks = useKnowledgeStore((s) => s.exportMarks);
  const [exporting, setExporting] = useState(false);

  const tKey = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      t(key as Parameters<typeof t>[0], params),
    [t],
  );

  const handleExport = async () => {
    setExporting(true);
    try {
      const result = await exportMarks({ docId });
      await navigator.clipboard.writeText(result.markdown);
      toast({ title: tKey('knowledge.marks.exportDone', { count: result.count }) });
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <aside className="kb-marks-panel" aria-label={tKey('knowledge.marks.title')}>
      <div
        className="kb-marks-panel-row"
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
      >
        <strong>
          {tKey('knowledge.marks.title')} ({marks.length})
        </strong>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={onClose}
        >
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      {marks.length === 0 ? (
        <div className="kb-marks-panel-row">
          <span className="kb-marks-panel-quote">{tKey('knowledge.marks.empty')}</span>
        </div>
      ) : (
        marks.map((mark) => <MarkRow key={mark.id} mark={mark} onJump={onJump} />)
      )}

      <div className="kb-marks-panel-actions">
        <button type="button" onClick={() => void handleExport()} disabled={exporting}>
          {tKey('knowledge.marks.export')}
        </button>
      </div>
    </aside>
  );
}
