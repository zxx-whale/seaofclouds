import { useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { Button, Dialog, ErrorNotice, Input, useToast } from '../ui';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage, pickFolder } from '../../lib/ipc';
import { basenameOf, displayPath, type KbSourceDto } from '../../lib/knowledge';
import { useKnowledgeStore } from '../../stores/knowledgeStore';

export interface SourceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (source: KbSourceDto) => void;
}

export function SourceDialog({ open, onOpenChange, onSaved }: SourceDialogProps) {
  const { t } = useT();
  const { toast } = useToast();
  const sources = useKnowledgeStore((s) => s.sources);
  const addSource = useKnowledgeStore((s) => s.addSource);
  const removeSource = useKnowledgeStore((s) => s.removeSource);
  const openDir = useKnowledgeStore((s) => s.openDir);

  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [picking, setPicking] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [apiError, setApiError] = useState<unknown>(null);
  const [removeTarget, setRemoveTarget] = useState<KbSourceDto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setPath('');
    setPicking(false);
    setSaveBusy(false);
    setApiError(null);
    setRemoveTarget(null);
    setRemoveBusy(false);
  }, [open]);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  const handlePickFolder = async () => {
    setPicking(true);
    try {
      const picked = await pickFolder();
      if (picked) {
        setPath(picked);
        if (!name.trim()) {
          const base = basenameOf(displayPath(picked));
          setName(base || picked);
        }
        setApiError(null);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setPicking(false);
    }
  };

  const handleOpenDir = async (sourceId?: string) => {
    try {
      await openDir(sourceId);
    } catch (err) {
      notifyError(err);
    }
  };

  const handleSave = async () => {
    if (saveBusy) return;
    const trimmedName = name.trim();
    const trimmedPath = path.trim();
    if (!trimmedName || !trimmedPath) return;
    setSaveBusy(true);
    setApiError(null);
    try {
      const saved = await addSource({ name: trimmedName, path: trimmedPath });
      toast({ title: t('knowledge.sources.saved') });
      onSaved?.(saved);
      setSaveBusy(false);
      onOpenChange(false);
    } catch (err) {
      setApiError(err);
      setSaveBusy(false);
      notifyError(err);
    }
  };

  const handleRemove = async () => {
    if (!removeTarget || removeBusy) return;
    setRemoveBusy(true);
    try {
      await removeSource(removeTarget.id);
      toast({ title: t('knowledge.sources.removed') });
      setRemoveBusy(false);
      setRemoveTarget(null);
    } catch (err) {
      setApiError(err);
      setRemoveBusy(false);
      setRemoveTarget(null);
      notifyError(err);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !saveBusy) onOpenChange(false);
        }}
        title={t('knowledge.sources.add')}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saveBusy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSave()}
              disabled={saveBusy || name.trim() === '' || path.trim() === ''}
            >
              {saveBusy ? t('common.loading') : t('common.save')}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <Input
            label={t('knowledge.sources.name')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
          <Input
            label={t('knowledge.sources.path')}
            value={path}
            onChange={(event) => setPath(event.target.value)}
          />
          <div className="page-toolbar-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handlePickFolder()}
              disabled={picking}
            >
              <FolderOpen size={16} strokeWidth={1.5} aria-hidden="true" />
              {t('knowledge.sources.pickFolder')}
            </Button>
          </div>
          <p className="kb-source-meta">{t('knowledge.sources.bundledHint')}</p>
          <div className="page-toolbar-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleOpenDir()}
            >
              <FolderOpen size={16} strokeWidth={1.5} aria-hidden="true" />
              {t('knowledge.sources.openDir')}
            </Button>
          </div>

          <ErrorNotice error={apiError} />

          {sources.length > 0 ? (
            <div className="kb-source-list">
              {sources.map((source) => (
                <div key={source.id} className="kb-source-card">
                  <div className="kb-doc-title">
                    <span>{source.name}</span>
                    {source.kind === 'bundled' ? (
                      <span className="kb-doc-meta">{t('knowledge.sources.bundled')}</span>
                    ) : null}
                  </div>
                  <div className="kb-source-meta">
                    <span>{displayPath(source.path)}</span>
                    <span>{t('knowledge.sources.docCount', { count: source.docCount })}</span>
                  </div>
                  <div className="kb-source-meta">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleOpenDir(source.id)}
                    >
                      {t('knowledge.sources.openDir')}
                    </Button>
                    {source.kind !== 'bundled' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setRemoveTarget(source)}
                      >
                        {t('knowledge.sources.remove')}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(next) => {
          if (!next && !removeBusy) setRemoveTarget(null);
        }}
        title={t('knowledge.sources.remove')}
        description={t('knowledge.sources.removeConfirm')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setRemoveTarget(null)}
              disabled={removeBusy}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void handleRemove()} disabled={removeBusy}>
              {removeBusy ? t('common.loading') : t('knowledge.sources.remove')}
            </Button>
          </>
        }
      >
        <p className="config-value">{removeTarget?.name}</p>
      </Dialog>
    </>
  );
}
