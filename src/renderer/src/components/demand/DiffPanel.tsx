import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { formatDateTime } from '../../../../shared/i18n/format';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { CHANGE_TYPE_KEY } from '../../lib/demand';
import {
  apiErrorDetail,
  apiErrorMessage,
  type DemandDto,
  type DiffDto,
  type FileChangeDto,
} from '../../lib/ipc';
import { useDemandStore } from '../../stores/demandStore';
import { Button, Dialog, ErrorNotice, useToast } from '../ui';

type PatchLineKind = 'meta' | 'add' | 'del' | 'context';

function classifyPatchLine(line: string): PatchLineKind {
  if (
    line.startsWith('diff --git') ||
    line.startsWith('index ') ||
    line.startsWith('@@') ||
    line.startsWith('--- ') ||
    line.startsWith('+++ ') ||
    line.startsWith('new file') ||
    line.startsWith('deleted file') ||
    line.startsWith('similarity ') ||
    line.startsWith('rename ') ||
    line.startsWith('Binary files')
  ) {
    return 'meta';
  }
  if (line.startsWith('+')) return 'add';
  if (line.startsWith('-')) return 'del';
  return 'context';
}

function changeTone(changeType: FileChangeDto['changeType']): string {
  if (changeType === 'ADDED' || changeType === 'MODIFIED') return 'diff-file--success';
  if (changeType === 'DELETED') return 'diff-file--danger';
  return 'diff-file--neutral';
}

export interface DiffPanelProps {
  demand: DemandDto;
  className?: string;
}

export function DiffPanel({ demand, className }: DiffPanelProps) {
  const { t, locale } = useT();
  const { toast } = useToast();
  const loadDiff = useDemandStore((s) => s.loadDiff);
  const rollback = useDemandStore((s) => s.rollback);

  const [diff, setDiff] = useState<DiffDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [rollbackError, setRollbackError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void loadDiff(demand.id)
      .then((result) => {
        if (!cancelled) setDiff(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demand.id, demand.rolledBackAt, loadDiff]);

  const handleRollback = async () => {
    setRollbackBusy(true);
    setRollbackError(null);
    try {
      await rollback(demand.id);
      toast({ title: t('demand.action.rollbackSuccess') });
      setConfirmOpen(false);
    } catch (err) {
      setRollbackError(err);
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    } finally {
      setRollbackBusy(false);
    }
  };

  const patchLines = diff?.patch ? diff.patch.split(/\r?\n/) : [];
  const canRollback =
    Boolean(diff?.isGit) && (diff?.files.length ?? 0) > 0 && !demand.rolledBackAt;

  return (
    <div className={cn('diff-panel', className)}>
      <div className="panel-header">
        <h3 className="panel-title">{t('diff.title')}</h3>
        {demand.rolledBackAt ? (
          <span className="diff-rolled-back">
            {t('demand.action.rollbackDone', {
              time: formatDateTime(locale, demand.rolledBackAt),
            })}
          </span>
        ) : null}
      </div>

      {loading && !diff ? (
        <p className="form-note" role="status">
          {t('common.loading')}
        </p>
      ) : null}
      <ErrorNotice error={error} />

      {diff ? (
        <>
          {!diff.isGit ? (
            <div className="diff-notice" role="note">
              {t('diff.nonGitNotice')}
            </div>
          ) : null}

          {diff.files.length === 0 ? (
            <p className="form-note">{t('diff.empty')}</p>
          ) : (
            <section className="diff-section">
              <div className="diff-section-header">
                <h4 className="panel-subtitle">
                  {t('diff.files', { count: diff.files.length })}
                </h4>
                {canRollback ? (
                  <Button size="sm" variant="danger" onClick={() => setConfirmOpen(true)}>
                    <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                    {t('demand.action.rollback')}
                  </Button>
                ) : null}
              </div>
              <ul className="diff-file-list">
                {diff.files.map((file) => (
                  <li
                    key={`${file.path}-${file.changeType}`}
                    className={cn('diff-file', changeTone(file.changeType))}
                  >
                    <div className="diff-file-main">
                      <span className="diff-file-change">{t(CHANGE_TYPE_KEY[file.changeType])}</span>
                      <span className="diff-file-path">{file.path}</span>
                      {file.isBinary ? (
                        <span className="tag">{t('diff.binary')}</span>
                      ) : null}
                    </div>
                    <div className="diff-file-stats">
                      <span className="diff-add-stat">{t('diff.additions', { count: file.additions })}</span>
                      <span className="diff-del-stat">{t('diff.deletions', { count: file.deletions })}</span>
                    </div>
                    {file.oldPath && file.changeType === 'RENAMED' ? (
                      <p className="diff-file-old">
                        {t('diff.renamedFrom', { oldPath: file.oldPath })}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {diff.isGit ? (
            <section className="diff-section">
              <h4 className="panel-subtitle">{t('diff.patch')}</h4>
              {patchLines.length > 0 ? (
                <pre className="diff-patch" tabIndex={0}>
                  <code>
                    {patchLines.map((line, index) => (
                      <span
                        key={index}
                        className={cn('diff-line', `diff-line--${classifyPatchLine(line)}`)}
                      >
                        {line.length > 0 ? line : ' '}
                      </span>
                    ))}
                  </code>
                </pre>
              ) : (
                <p className="form-note">{t('diff.patchEmpty')}</p>
              )}
            </section>
          ) : null}
        </>
      ) : null}

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!rollbackBusy) {
            setConfirmOpen(open);
            if (!open) setRollbackError(null);
          }
        }}
        title={t('demand.action.rollbackDialog.title')}
        description={t('demand.action.rollbackDialog.description')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={rollbackBusy}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void handleRollback()} disabled={rollbackBusy}>
              {rollbackBusy ? t('common.loading') : t('demand.action.rollbackDialog.confirm')}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <p className="config-value">{demand.title}</p>
          <ErrorNotice error={rollbackError} />
        </div>
      </Dialog>
    </div>
  );
}
