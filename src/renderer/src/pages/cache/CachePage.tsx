import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  MessageSquare,
  Package,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button, Dialog, ErrorNotice, useToast } from '../../components/ui';
import { CacheSettingsRows } from '../../components/cache/CacheSettingsRows';
import { useT } from '../../i18n/I18nProvider';
import { formatBytes } from '../../../../shared/i18n/format';
import type { MessageKey } from '../../../../shared/i18n';
import {
  apiErrorDetail,
  apiErrorMessage,
  cache,
  pickFolder,
  CACHE_CATEGORIES,
  type CacheCategory,
  type CacheCategoryDto,
  type CacheStatsDto,
} from '../../lib/ipc';

const CATEGORY_META: Record<
  CacheCategory,
  { icon: LucideIcon; labelKey: MessageKey; descKey: MessageKey }
> = {
  logs: {
    icon: FileText,
    labelKey: 'cache.category.logs',
    descKey: 'cache.category.logs.desc',
  },
  sessions: {
    icon: MessageSquare,
    labelKey: 'cache.category.sessions',
    descKey: 'cache.category.sessions.desc',
  },
  responses: {
    icon: Sparkles,
    labelKey: 'cache.category.responses',
    descKey: 'cache.category.responses.desc',
  },
  artifacts: {
    icon: Package,
    labelKey: 'cache.category.artifacts',
    descKey: 'cache.category.artifacts.desc',
  },
};

type CleanTarget = { kind: 'all' } | { kind: 'category'; key: CacheCategory };
type DirStage = 'migrate' | 'cleanOld' | null;

export function CachePage() {
  const { t, locale } = useT();
  const { toast } = useToast();

  const [stats, setStats] = useState<CacheStatsDto | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<unknown>(null);
  const [cleanTarget, setCleanTarget] = useState<CleanTarget | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [pendingDir, setPendingDir] = useState<string | null>(null);
  const [dirStage, setDirStage] = useState<DirStage>(null);
  const [dirBusy, setDirBusy] = useState(false);
  const scanSeq = useRef(0);

  const notifyError = (err: unknown) => {
    toast({
      title: apiErrorMessage(t, err),
      description: apiErrorDetail(err),
      variant: 'error',
    });
  };

  const refresh = useCallback(async () => {
    const seq = ++scanSeq.current;
    setScanning(true);
    try {
      const next = await cache.scan();
      if (seq !== scanSeq.current) return;
      setStats(next);
      setScanError(null);
    } catch (err) {
      if (seq !== scanSeq.current) return;
      setScanError(err);
    } finally {
      if (seq === scanSeq.current) setScanning(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const categoryOf = (key: CacheCategory): CacheCategoryDto => {
    const found = stats?.categories.find((item) => item.key === key);
    return found ?? { key, bytes: 0, files: 0 };
  };

  const cleanBytes = cleanTarget
    ? cleanTarget.kind === 'all'
      ? stats?.totalBytes ?? 0
      : categoryOf(cleanTarget.key).bytes
    : 0;

  const confirmClean = async () => {
    if (!cleanTarget || cleaning) return;
    setCleaning(true);
    try {
      const result = await cache.clean(
        cleanTarget.kind === 'all' ? 'all' : [cleanTarget.key],
      );
      toast({
        title: t('cache.cleaned', { size: formatBytes(locale, result.freedBytes) }),
      });
      setCleanTarget(null);
      await refresh();
    } catch (err) {
      notifyError(err);
    } finally {
      setCleaning(false);
    }
  };

  const closeDirDialogs = () => {
    if (dirBusy) return;
    setDirStage(null);
    setPendingDir(null);
  };

  const handleChangeDir = async () => {
    if (dirBusy) return;
    setDirBusy(true);
    try {
      const picked = await pickFolder();
      if (!picked) return;
      setPendingDir(picked);
      setDirStage('migrate');
    } catch (err) {
      notifyError(err);
    } finally {
      setDirBusy(false);
    }
  };

  const applyDir = async (migrate: boolean, cleanOld: boolean) => {
    if (!pendingDir || dirBusy) return;
    setDirBusy(true);
    try {
      await cache.setDir({ dir: pendingDir, migrate, cleanOld });
      toast({ title: t('cache.dir.updated') });
      setDirStage(null);
      setPendingDir(null);
      await refresh();
    } catch (err) {
      setDirStage(null);
      setPendingDir(null);
      notifyError(err);
    } finally {
      setDirBusy(false);
    }
  };

  const hasAnyCache = Boolean(stats && (stats.totalFiles > 0 || stats.totalBytes > 0));

  return (
    <div className="settings-page cache-page">
      <section className="settings-card" aria-labelledby="cache-total-title">
        <div className="cache-summary">
          <div>
            <h2 id="cache-total-title" className="section-title">
              {t('cache.title')}
            </h2>
            <p className="cache-total">
              {stats
                ? t('cache.total', { size: formatBytes(locale, stats.totalBytes) })
                : t('common.loading')}
            </p>
            {stats ? (
              <p className="cache-summary-meta">
                {t('cache.files', { count: stats.totalFiles })}
              </p>
            ) : null}
          </div>
          <div className="page-toolbar-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refresh()}
              disabled={scanning}
            >
              <RefreshCw
                size={14}
                strokeWidth={1.5}
                className={scanning ? 'is-spinning' : undefined}
                aria-hidden="true"
              />
              {t('cache.refresh')}
            </Button>
          </div>
        </div>

        {scanError ? <ErrorNotice error={scanError} /> : null}

        {stats && !hasAnyCache ? (
          <p className="settings-section-hint cache-empty-hint">{t('cache.empty')}</p>
        ) : null}

        <div className="cache-category-list">
          {CACHE_CATEGORIES.map((key) => {
            const meta = CATEGORY_META[key];
            const Icon = meta.icon;
            const data = categoryOf(key);
            const empty = data.files === 0 && data.bytes === 0;
            return (
              <div key={key} className="cache-category-row">
                <div className="cache-category-main">
                  <span className="cache-category-name">
                    <Icon size={15} strokeWidth={1.5} aria-hidden="true" />
                    {t(meta.labelKey)}
                  </span>
                  <span className="cache-category-desc">{t(meta.descKey)}</span>
                </div>
                <div className="cache-category-side">
                  <div className="cache-category-stat">
                    <span className="cache-category-size">
                      {formatBytes(locale, data.bytes)}
                    </span>
                    <span className="cache-category-files">
                      {t('cache.files', { count: data.files })}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t('cache.clean')} ${t(meta.labelKey)}`}
                    onClick={() => setCleanTarget({ kind: 'category', key })}
                    disabled={scanning || cleaning || empty}
                  >
                    {t('cache.clean')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="cache-actions-row">
          <span className="settings-hint">{t('cache.auto.desc')}</span>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setCleanTarget({ kind: 'all' })}
            disabled={scanning || cleaning || !stats || !hasAnyCache}
          >
            <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
            {t('cache.cleanAll')}
          </Button>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="cache-settings-title">
        <h2 id="cache-settings-title" className="section-title">
          {t('cache.auto')}
        </h2>
        <p className="settings-section-hint">{t('cache.auto.desc')}</p>
        <div className="settings-rows">
          <CacheSettingsRows />
        </div>
      </section>

      <section className="settings-card" aria-labelledby="cache-dir-title">
        <h2 id="cache-dir-title" className="section-title">
          {t('cache.dir.title')}
        </h2>
        <p className="settings-section-hint">{t('cache.dir.desc')}</p>
        <div className="settings-rows">
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('cache.dir.title')}</span>
              <span className="cache-dir-path">{stats?.dir ?? '—'}</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleChangeDir()}
              disabled={dirBusy || scanning}
            >
              {t('cache.dir.change')}
            </Button>
          </div>
        </div>
      </section>

      <Dialog
        open={cleanTarget !== null}
        onOpenChange={(open) => {
          if (!open && !cleaning) setCleanTarget(null);
        }}
        title={t('cache.cleanConfirm.title')}
        description={t('cache.cleanConfirm.body', {
          size: formatBytes(locale, cleanBytes),
        })}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setCleanTarget(null)}
              disabled={cleaning}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void confirmClean()} disabled={cleaning}>
              {cleaning ? t('common.loading') : t('cache.clean')}
            </Button>
          </>
        }
      />

      <Dialog
        open={dirStage === 'migrate'}
        onOpenChange={(open) => {
          if (!open) closeDirDialogs();
        }}
        title={t('cache.migrate.confirm')}
        footer={
          <>
            <Button variant="secondary" onClick={closeDirDialogs} disabled={dirBusy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDirStage('cleanOld')}
              disabled={dirBusy}
            >
              {t('cache.migrate.skip')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void applyDir(true, false)}
              disabled={dirBusy}
            >
              {t('cache.migrate.action')}
            </Button>
          </>
        }
      >
        <div className="cache-dir-change">
          <span className="cache-dir-path">{stats?.dir ?? ''}</span>
          <span className="cache-dir-path cache-dir-path--new">{pendingDir ?? ''}</span>
        </div>
      </Dialog>

      <Dialog
        open={dirStage === 'cleanOld'}
        onOpenChange={(open) => {
          if (!open) closeDirDialogs();
        }}
        title={t('cache.dir.cleanOld.confirm')}
        footer={
          <>
            <Button variant="secondary" onClick={closeDirDialogs} disabled={dirBusy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void applyDir(false, false)}
              disabled={dirBusy}
            >
              {t('cache.dir.cleanOld.keep')}
            </Button>
            <Button
              variant="danger"
              onClick={() => void applyDir(false, true)}
              disabled={dirBusy}
            >
              {t('cache.dir.cleanOld.clean')}
            </Button>
          </>
        }
      >
        <div className="cache-dir-change">
          <span className="cache-dir-path">{stats?.dir ?? ''}</span>
          <span className="cache-dir-path cache-dir-path--new">{pendingDir ?? ''}</span>
        </div>
      </Dialog>
    </div>
  );
}
