import { useEffect, useRef, useState } from 'react';
import { useT, type I18nContextValue } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { DEMAND_LOG_CODE_KEY } from '../../lib/demand';
import type { LogLine } from '../../lib/ipc';
import { useDemandStore } from '../../stores/demandStore';
import { Button, ErrorNotice } from '../ui';
import { CollapsiblePanel } from './CollapsiblePanel';

const EMPTY_LINES: LogLine[] = [];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatClock(ts: string): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return ts;
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function renderLogText(t: I18nContextValue['t'], line: LogLine): string {
  if (line.source === 'app') {
    const key = line.code ? DEMAND_LOG_CODE_KEY[line.code] : undefined;
    if (key) return t(key, line.args);
    return line.text ?? line.code ?? '';
  }
  return line.text ?? '';
}

export interface LogPanelProps {
  attemptId: string;
  className?: string;
}

export function LogPanel({ attemptId, className }: LogPanelProps) {
  const { t } = useT();
  const lines = useDemandStore((s) => s.logs[attemptId]) ?? EMPTY_LINES;
  const meta = useDemandStore((s) => s.logMeta[attemptId]);
  const ensureLogs = useDemandStore((s) => s.ensureLogs);
  const loadEarlierLogs = useDemandStore((s) => s.loadEarlierLogs);

  const bodyRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const [open, setOpen] = useState(true);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void ensureLogs(attemptId).catch((err) => {
      if (!cancelled) setError(err);
    });
    return () => {
      cancelled = true;
    };
  }, [attemptId, ensureLogs]);

  const lastSeq = lines.length > 0 ? lines[lines.length - 1].seq : 0;

  useEffect(() => {
    if (!following || !open) return;
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastSeq, following, open]);

  const handleScroll = () => {
    const el = bodyRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setFollowing(distance <= 32);
  };

  const jumpToLatest = () => {
    setFollowing(true);
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  const handleLoadEarlier = async () => {
    setFollowing(false);
    const el = bodyRef.current;
    const previousHeight = el?.scrollHeight ?? 0;
    setError(null);
    try {
      await loadEarlierLogs(attemptId);
      requestAnimationFrame(() => {
        const current = bodyRef.current;
        if (current) current.scrollTop += current.scrollHeight - previousHeight;
      });
    } catch (err) {
      setError(err);
    }
  };

  const waitingInitialLoad = !meta?.loaded && lines.length === 0;

  return (
    <CollapsiblePanel
      title={t('log.title')}
      defaultOpen
      onOpenChange={setOpen}
      className={cn('log-panel', className)}
      actions={
        !following ? (
          <Button size="sm" variant="ghost" onClick={jumpToLatest}>
            {t('log.jumpLatest')}
          </Button>
        ) : null
      }
    >
      {meta?.hasMore ? (
        <div className="log-earlier-row">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleLoadEarlier()}
            disabled={meta.loadingEarlier}
          >
            {meta.loadingEarlier ? t('log.loadingEarlier') : t('log.loadEarlier')}
          </Button>
        </div>
      ) : null}
      <ErrorNotice error={error} />
      <div
        ref={bodyRef}
        className="log-body"
        role="log"
        aria-label={t('log.title')}
        tabIndex={0}
        onScroll={handleScroll}
      >
        {waitingInitialLoad ? (
          <p className="log-empty">{t('common.loading')}</p>
        ) : lines.length === 0 ? (
          <p className="log-empty">{t('log.empty')}</p>
        ) : (
          lines.map((line) => (
            <div
              key={line.seq}
              className={cn('log-line', `log-line--${line.level}`, `log-line--${line.source}`)}
            >
              <span className="log-time">{formatClock(line.ts)}</span>
              <span className="log-text">{renderLogText(t, line)}</span>
            </div>
          ))
        )}
      </div>
    </CollapsiblePanel>
  );
}
