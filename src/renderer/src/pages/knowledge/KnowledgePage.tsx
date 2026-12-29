import { useEffect, useState } from 'react';
import { BookOpen, Plus, RefreshCw, RotateCw, Search } from 'lucide-react';
import {
  Button,
  EmptyState,
  ErrorNotice,
  Input,
  Select,
  useToast,
  type SelectOption,
} from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';
import { cn } from '../../lib/cn';
import {
  displayPath,
  formatSize,
  splitSnippet,
  type KbDocDto,
  type KbSectionHit,
} from '../../lib/knowledge';
import { formatDateTime } from '../../../../shared/i18n/format';
import { useKnowledgeStore } from '../../stores/knowledgeStore';
import { SourceDialog } from '../../components/knowledge/SourceDialog';

export function KnowledgePage() {
  const { t, locale } = useT();
  const { toast } = useToast();

  const sources = useKnowledgeStore((s) => s.sources);
  const docs = useKnowledgeStore((s) => s.docs);
  const hits = useKnowledgeStore((s) => s.hits);
  const total = useKnowledgeStore((s) => s.total);
  const query = useKnowledgeStore((s) => s.query);
  const sourceFilter = useKnowledgeStore((s) => s.sourceFilter);
  const loading = useKnowledgeStore((s) => s.loading);
  const listLoading = useKnowledgeStore((s) => s.listLoading);
  const scanning = useKnowledgeStore((s) => s.scanning);
  const error = useKnowledgeStore((s) => s.error);

  const refresh = useKnowledgeStore((s) => s.refresh);
  const setQuery = useKnowledgeStore((s) => s.setQuery);
  const setSourceFilter = useKnowledgeStore((s) => s.setSourceFilter);
  const search = useKnowledgeStore((s) => s.search);
  const scan = useKnowledgeStore((s) => s.scan);
  const openReader = useKnowledgeStore((s) => s.openReader);
  const subscribe = useKnowledgeStore((s) => s.subscribe);

  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    const unsubscribe = subscribe();
    return unsubscribe;
  }, [subscribe]);

  useEffect(() => {
    void refresh().catch((err) => {
      notifyError(err);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const handleRefresh = async () => {
    try {
      await refresh();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleRescan = async () => {
    if (scanning) return;
    try {
      const summary = await scan(sourceFilter || undefined);
      toast({
        title: t('knowledge.sources.scanDone', {
          added: summary.added,
          updated: summary.updated,
          removed: summary.removed,
          unchanged: summary.unchanged,
        }),
      });
    } catch (err) {
      notifyError(err);
    }
  };

  const handleOpenDoc = (doc: KbDocDto) => {
    void openReader(doc.id).catch(notifyError);
  };

  const handleOpenHit = (hit: KbSectionHit) => {
    void openReader(hit.docId, hit.sectionId).catch(notifyError);
  };

  const keyword = query.trim();
  const isSearching = keyword !== '';

  const sourceOptions: SelectOption[] = [
    { value: '', label: t('knowledge.filter.all') },
    ...sources.map((source) => ({ value: source.id, label: source.name })),
  ];

  return (
    <section aria-label={t('nav.knowledge')}>
      <div className="page-toolbar kb-toolbar">
        <div className="page-toolbar-actions kb-toolbar-actions kb-toolbar-actions--start">
          <Button
            variant="secondary"
            onClick={() => void handleRescan()}
            disabled={scanning || loading || sources.length === 0}
          >
            <RotateCw size={16} strokeWidth={1.5} aria-hidden="true" />
            {scanning ? t('knowledge.sources.rescanning') : t('knowledge.sources.rescan')}
          </Button>
          <Button
            variant="primary"
            onClick={() => setSourceDialogOpen(true)}
            disabled={loading}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
            {t('knowledge.sources.add')}
          </Button>
        </div>
        <div className="page-toolbar-actions kb-toolbar-actions">
          <Button
            variant="secondary"
            onClick={() => void handleRefresh()}
            disabled={loading}
          >
            <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
            {loading ? t('common.loading') : t('common.refresh')}
          </Button>
        </div>
      </div>

      {error ? <ErrorNotice error={error} /> : null}

      <div className="kb-page">
        {sources.length === 0 ? (
          loading ? (
            <div className="kb-empty" role="status">
              {t('common.loading')}
            </div>
          ) : (
            <div className="kb-empty">
              <EmptyState
                icon={BookOpen}
                title={t('knowledge.empty.noSource.title')}
                description={t('knowledge.empty.noSource.description')}
                action={
                  <Button variant="primary" onClick={() => setSourceDialogOpen(true)}>
                    {t('knowledge.sources.add')}
                  </Button>
                }
              />
            </div>
          )
        ) : (
          <>
            <div className="kb-search-row">
              <Input
                label={t('knowledge.search.placeholder')}
                placeholder={t('knowledge.search.placeholder')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void search().catch(notifyError);
                  } else if (event.key === 'Escape' && query !== '') {
                    event.preventDefault();
                    setQuery('');
                    void search('').catch(notifyError);
                  }
                }}
              />
              <Select
                label={t('knowledge.sourceFilter.label')}
                value={sourceFilter}
                options={sourceOptions}
                onChange={(event) => {
                  void setSourceFilter(event.target.value).catch(notifyError);
                }}
              />
              <p className="kb-doc-meta" role="status">
                {t('knowledge.count', { count: total })}
              </p>
            </div>

            <div className="kb-list data-list">
              {listLoading && (isSearching ? hits.length === 0 : docs.length === 0) ? (
                <p className="kb-doc-meta" role="status">
                  {t('common.loading')}
                </p>
              ) : isSearching ? (
                hits.length === 0 ? (
                  <div className="kb-empty">
                    <EmptyState icon={Search} title={t('knowledge.search.empty')} />
                  </div>
                ) : (
                  hits.map((hit) => {
                    const parts = splitSnippet(hit.snippet, keyword);
                    return (
                      <button
                        key={hit.sectionId}
                        type="button"
                        className="kb-hit-row"
                        onClick={() => handleOpenHit(hit)}
                      >
                        <span className="kb-hit-title">
                          {hit.heading.trim() || t('knowledge.hit.intro')}
                        </span>
                        <span className="kb-hit-meta">
                          {hit.docTitle}
                          {' · '}
                          {t('knowledge.hit.line', { line: hit.startLine })}
                        </span>
                        <span className="kb-hit-snippet">
                          {parts.map((part, index) =>
                            part.hit ? (
                              <mark key={index}>{part.text}</mark>
                            ) : (
                              <span key={index}>{part.text}</span>
                            ),
                          )}
                        </span>
                      </button>
                    );
                  })
                )
              ) : docs.length === 0 ? (
                <div className="kb-empty">
                  <EmptyState
                    icon={BookOpen}
                    title={t('knowledge.empty.noDocs.title')}
                    description={t('knowledge.empty.noDocs.description')}
                  />
                </div>
              ) : (
                docs.map((doc) => {
                  const time = doc.mtime ?? doc.updatedAt;
                  const timeText = time ? formatDateTime(locale, time) : '';
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      className={cn('kb-doc-row', doc.missing && 'kb-doc-row--missing')}
                      onClick={() => handleOpenDoc(doc)}
                    >
                      <span className="kb-doc-title">{doc.title}</span>
                      <span className="kb-doc-meta">
                        <span>{displayPath(doc.path)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t('knowledge.doc.sectionCount', { count: doc.sectionCount })}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatSize(doc.size)}</span>
                        {timeText ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{timeText}</span>
                          </>
                        ) : null}
                        {doc.missing ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{t('knowledge.doc.missing')}</span>
                          </>
                        ) : null}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      <SourceDialog
        open={sourceDialogOpen}
        onOpenChange={setSourceDialogOpen}
        onSaved={(saved) => {
          void setSourceFilter(saved.id).catch(notifyError);
        }}
      />
    </section>
  );
}
