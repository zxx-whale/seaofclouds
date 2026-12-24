import { useEffect, useState } from 'react';
import { AlertCircle, FolderOpen, X } from 'lucide-react';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorNotice,
  Input,
  Select,
  useToast,
  type SelectOption,
} from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  apiErrorMessage,
  pickFolder,
  type ProjectDto,
} from '../../lib/ipc';
import { cn } from '../../lib/cn';
import { formatDateTime } from '../../../../shared/i18n/format';
import type { MessageKey } from '../../../../shared/i18n';
import { useAgentStore } from '../../stores/agentStore';
import { useProjectStore } from '../../stores/projectStore';

interface ConfigForm {
  description: string;
  techStack: string;
  defaultAgentId: string;
  ignoreDirs: string[];
}

export function ProjectsPage() {
  const { t, locale } = useT();
  const { toast } = useToast();
  const projects = useProjectStore((s) => s.projects);
  const loading = useProjectStore((s) => s.loading);
  const refresh = useProjectStore((s) => s.refresh);
  const add = useProjectStore((s) => s.add);
  const update = useProjectStore((s) => s.update);
  const remove = useProjectStore((s) => s.remove);
  const detectGit = useProjectStore((s) => s.detectGit);
  const agents = useAgentStore((s) => s.agents);
  const loadAgents = useAgentStore((s) => s.load);

  const [adding, setAdding] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ProjectDto | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameFieldError, setRenameFieldError] = useState<MessageKey | null>(null);
  const [renameError, setRenameError] = useState<unknown>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [configTarget, setConfigTarget] = useState<ProjectDto | null>(null);
  const [configForm, setConfigForm] = useState<ConfigForm | null>(null);
  const [configError, setConfigError] = useState<unknown>(null);
  const [configBusy, setConfigBusy] = useState(false);
  const [ignoreInput, setIgnoreInput] = useState('');
  const [branchBusy, setBranchBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<ProjectDto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    void refresh(true).catch((err) => {
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    });
    void loadAgents().catch((err) => {
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, loadAgents]);

  const handleAdd = async () => {
    setAdding(true);
    try {
      const path = await pickFolder();
      if (!path) return;
      await add(path);
      toast({ title: t('projects.add.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setAdding(false);
    }
  };

  const handleRefresh = async (silent = false) => {
    try {
      await refresh(true);
      if (!silent) toast({ title: t('projects.refresh.success') });
    } catch (err) {
      notifyError(err);
    }
  };

  const openRename = (project: ProjectDto) => {
    setRenameTarget(project);
    setRenameValue(project.name);
    setRenameFieldError(null);
    setRenameError(null);
  };

  const submitRename = async () => {
    if (!renameTarget) return;
    const name = renameValue.trim();
    if (!name) {
      setRenameFieldError('projects.rename.required');
      return;
    }
    setRenameBusy(true);
    setRenameError(null);
    try {
      await update(renameTarget.id, { name });
      toast({ title: t('projects.rename.success') });
      setRenameTarget(null);
    } catch (err) {
      setRenameError(err);
      notifyError(err);
    } finally {
      setRenameBusy(false);
    }
  };

  const openConfig = (project: ProjectDto) => {
    setConfigTarget(project);
    setConfigForm({
      description: project.description,
      techStack: project.techStack,
      defaultAgentId: project.defaultAgentId ?? '',
      ignoreDirs: [...project.ignoreDirs],
    });
    setConfigError(null);
    setIgnoreInput('');
  };

  const addIgnoreDir = () => {
    const dir = ignoreInput.trim();
    if (!dir) return;
    setConfigForm((prev) => {
      if (!prev || prev.ignoreDirs.includes(dir)) return prev;
      return { ...prev, ignoreDirs: [...prev.ignoreDirs, dir] };
    });
    setIgnoreInput('');
  };

  const removeIgnoreDir = (dir: string) => {
    setConfigForm((prev) =>
      prev ? { ...prev, ignoreDirs: prev.ignoreDirs.filter((item) => item !== dir) } : prev,
    );
  };

  const submitConfig = async () => {
    if (!configTarget || !configForm) return;
    setConfigBusy(true);
    setConfigError(null);
    try {
      await update(configTarget.id, {
        description: configForm.description.trim(),
        techStack: configForm.techStack.trim(),
        defaultAgentId: configForm.defaultAgentId ? configForm.defaultAgentId : null,
        ignoreDirs: configForm.ignoreDirs,
      });
      toast({ title: t('projects.config.success') });
      setConfigTarget(null);
    } catch (err) {
      setConfigError(err);
      notifyError(err);
    } finally {
      setConfigBusy(false);
    }
  };

  const handleDetectGit = async () => {
    if (!configTarget) return;
    setBranchBusy(true);
    try {
      await detectGit(configTarget.id);
    } catch (err) {
      notifyError(err);
    } finally {
      setBranchBusy(false);
    }
  };

  const submitRemove = async () => {
    if (!removeTarget) return;
    setRemoveBusy(true);
    try {
      await remove(removeTarget.id);
      toast({ title: t('projects.remove.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setRemoveBusy(false);
      setRemoveTarget(null);
    }
  };

  const configProject = configTarget
    ? projects.find((item) => item.id === configTarget.id) ?? configTarget
    : null;

  const agentOptions: SelectOption[] = [
    { value: '', label: t('projects.config.defaultAgent.global') },
    ...agents
      .filter((agent) => agent.enabled || agent.id === (configProject?.defaultAgentId ?? ''))
      .map((agent) => ({
        value: agent.id,
        label: agent.isDefault
          ? `${agent.name} (${t('agents.defaultBadge')})`
          : agent.name,
      })),
  ];

  return (
    <section aria-label={t('nav.projects')}>
      <div className="page-toolbar">
        <div className="page-toolbar-actions">
          <Button
            variant="secondary"
            onClick={() => void handleRefresh(false)}
            disabled={loading}
          >
            {loading ? t('common.loading') : t('common.refresh')}
          </Button>
          {projects.length > 0 ? (
            <Button variant="primary" onClick={() => void handleAdd()} disabled={adding}>
              {t('projects.add')}
            </Button>
          ) : null}
        </div>
      </div>

      {projects.length === 0 ? (
        loading ? (
          <p className="status-text page-status" role="status">
            {t('common.loading')}
          </p>
        ) : (
          <EmptyState
            icon={FolderOpen}
            title={t('projects.empty.title')}
            description={t('projects.empty.description')}
            action={
              <Button variant="primary" onClick={() => void handleAdd()} disabled={adding}>
                {t('projects.add')}
              </Button>
            }
          />
        )
      ) : (
        <ul className="data-list">
          {projects.map((project) => (
            <li
              key={project.id}
              className={cn('data-row', !project.pathExists && 'data-row--missing')}
            >
              <div className="data-row-main">
                <div className="data-row-title-line">
                  <span className="data-row-title">{project.name}</span>
                  {!project.pathExists ? (
                    <span className="tag tag--warning">
                      <AlertCircle size={12} strokeWidth={1.5} aria-hidden="true" />
                      {t('project.path.missing')}
                    </span>
                  ) : null}
                </div>
                <p className="data-row-path" title={project.path}>
                  {project.path}
                </p>
                <p className="data-row-meta">
                  <span>{t('projects.addedAt', { time: formatDateTime(locale, project.createdAt) })}</span>
                  <span>{t('projects.demandCount', { count: project.demandCount })}</span>
                  {project.gitBranch ? (
                    <span>{t('projects.gitBranchDisplay', { branch: project.gitBranch })}</span>
                  ) : null}
                </p>
              </div>
              <div className="data-row-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('projects.renameAria', { name: project.name })}
                  onClick={() => openRename(project)}
                >
                  {t('projects.rename')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('projects.configureAria', { name: project.name })}
                  onClick={() => openConfig(project)}
                >
                  {t('projects.configure')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  aria-label={t('projects.removeAria', { name: project.name })}
                  onClick={() => setRemoveTarget(project)}
                >
                  {t('projects.remove.action')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open && !renameBusy) setRenameTarget(null);
        }}
        title={t('projects.rename.title')}
        description={renameTarget?.path}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setRenameTarget(null)}
              disabled={renameBusy}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={() => void submitRename()} disabled={renameBusy}>
              {renameBusy ? t('common.loading') : t('common.save')}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <Input
            label={t('projects.rename.label')}
            value={renameValue}
            onChange={(event) => {
              setRenameValue(event.target.value);
              if (renameFieldError) setRenameFieldError(null);
            }}
            error={renameFieldError ? t(renameFieldError) : undefined}
            autoFocus
          />
          <ErrorNotice error={renameError} />
        </div>
      </Dialog>

      <Dialog
        open={configTarget !== null && configForm !== null}
        onOpenChange={(open) => {
          if (!open && !configBusy) setConfigTarget(null);
        }}
        title={t('projects.config.title')}
        description={configProject?.path}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfigTarget(null)}
              disabled={configBusy}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={() => void submitConfig()} disabled={configBusy}>
              {configBusy ? t('common.loading') : t('common.save')}
            </Button>
          </>
        }
      >
        {configForm ? (
          <div className="form-grid">
            <Select
              label={t('projects.config.defaultAgent')}
              value={configForm.defaultAgentId}
              options={agentOptions}
              onChange={(event) =>
                setConfigForm({ ...configForm, defaultAgentId: event.target.value })
              }
            />
            <div className="field">
              <label className="field-label" htmlFor="project-config-description">
                {t('projects.config.description')}
              </label>
              <textarea
                id="project-config-description"
                className="field-control field-textarea"
                value={configForm.description}
                onChange={(event) =>
                  setConfigForm({ ...configForm, description: event.target.value })
                }
              />
            </div>
            <Input
              label={t('projects.config.techStack')}
              value={configForm.techStack}
              onChange={(event) =>
                setConfigForm({ ...configForm, techStack: event.target.value })
              }
            />
            <div className="field">
              <span className="field-label">{t('projects.config.ignoreDirs')}</span>
              {configForm.ignoreDirs.length > 0 ? (
                <ul className="ignore-list">
                  {configForm.ignoreDirs.map((dir) => (
                    <li key={dir} className="ignore-item">
                      <span>{dir}</span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={t('projects.config.ignoreDirs.remove', { dir })}
                        onClick={() => removeIgnoreDir(dir)}
                      >
                        <X size={12} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-hint">{t('projects.config.ignoreDirs.empty')}</p>
              )}
              <div className="ignore-add-row">
                <Input
                  label={t('projects.config.ignoreDirs.inputLabel')}
                  placeholder={t('projects.config.ignoreDirs.placeholder')}
                  value={ignoreInput}
                  onChange={(event) => setIgnoreInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addIgnoreDir();
                    }
                  }}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={addIgnoreDir}
                  disabled={!ignoreInput.trim()}
                >
                  {t('projects.config.ignoreDirs.add')}
                </Button>
              </div>
            </div>
            <div className="field">
              <span className="field-label">{t('projects.config.gitBranch')}</span>
              <div className="meta-row">
                <span className="config-value">
                  {configProject?.gitBranch
                    ? configProject.gitBranch
                    : t('projects.config.gitBranch.none')}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleDetectGit()}
                  disabled={branchBusy}
                >
                  {t('projects.config.detectGit')}
                </Button>
              </div>
            </div>
            <ErrorNotice error={configError} />
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !removeBusy) setRemoveTarget(null);
        }}
        title={t('projects.remove.title')}
        description={t('project.remove.confirm')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setRemoveTarget(null)}
              disabled={removeBusy}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void submitRemove()} disabled={removeBusy}>
              {removeBusy ? t('common.loading') : t('projects.remove.confirmAction')}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <p className="config-value">{removeTarget?.name}</p>
          <p className="data-row-path">{removeTarget?.path}</p>
        </div>
      </Dialog>
    </section>
  );
}
