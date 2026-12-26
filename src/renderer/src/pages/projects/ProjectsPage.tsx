import { useEffect, useRef, useState } from 'react';
import { AlertCircle, FolderOpen, Pencil, Plus, X } from 'lucide-react';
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

interface ReadmeResultDto {
  status: 'ok' | 'missing' | 'tooLarge' | 'failed';
  description: string;
  techStack: string;
}

type ReadmeResponse =
  | { ok: true; data: ReadmeResultDto }
  | { ok: false; error: unknown };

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
  const [addingIgnore, setAddingIgnore] = useState(false);
  const [branchBusy, setBranchBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<ProjectDto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const configBaselineRef = useRef<{ description: string; techStack: string } | null>(null);
  const configFormRef = useRef<ConfigForm | null>(null);
  const ignoreInputRef = useRef<HTMLInputElement>(null);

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

  const updateConfigForm = (updater: (previous: ConfigForm) => ConfigForm) => {
    setConfigForm((previous) => {
      if (!previous) return previous;
      const next = updater(previous);
      configFormRef.current = next;
      return next;
    });
  };

  const openConfig = (project: ProjectDto) => {
    const initial: ConfigForm = {
      description: project.description,
      techStack: project.techStack,
      defaultAgentId:
        project.defaultAgentId ?? agents.find((agent) => agent.isDefault)?.id ?? '',
      ignoreDirs: [...project.ignoreDirs],
    };
    setConfigTarget(project);
    configBaselineRef.current = {
      description: project.description,
      techStack: project.techStack,
    };
    configFormRef.current = initial;
    setConfigForm(initial);
    setConfigError(null);
    setIgnoreInput('');
    setAddingIgnore(false);
  };

  // 打开配置弹窗时读取项目 README.md，只预填原本为空且用户尚未改动的字段，不自动保存。
  useEffect(() => {
    if (!configTarget) return;
    const targetId = configTarget.id;
    const bridge = window.api.projects as unknown as {
      readReadme?: (id: string) => Promise<ReadmeResponse>;
    };
    if (typeof bridge.readReadme !== 'function') return;
    let active = true;
    void bridge
      .readReadme(targetId)
      .then((result) => {
        if (!active || !result || !result.ok) return;
        const data = result.data;
        if (data.status !== 'ok') return;
        const baseline = configBaselineRef.current;
        const current = configFormRef.current;
        if (!baseline || !current) return;
        let next = current;
        let filled = false;
        if (
          data.description &&
          baseline.description.trim() === '' &&
          current.description === baseline.description
        ) {
          next = { ...next, description: data.description };
          filled = true;
        }
        if (
          data.techStack &&
          baseline.techStack.trim() === '' &&
          current.techStack === baseline.techStack
        ) {
          next = { ...next, techStack: data.techStack };
          filled = true;
        }
        if (filled) {
          configFormRef.current = next;
          setConfigForm(next);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [configTarget]);

  useEffect(() => {
    if (addingIgnore) ignoreInputRef.current?.focus();
  }, [addingIgnore]);

  const addIgnoreDir = () => {
    const dir = ignoreInput.trim();
    if (!dir) return;
    updateConfigForm((prev) => {
      if (prev.ignoreDirs.includes(dir)) return prev;
      return { ...prev, ignoreDirs: [...prev.ignoreDirs, dir] };
    });
    setIgnoreInput('');
  };

  const removeIgnoreDir = (dir: string) => {
    updateConfigForm((prev) => ({
      ...prev,
      ignoreDirs: prev.ignoreDirs.filter((item) => item !== dir),
    }));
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

  const agentOptions: SelectOption[] = agents
    .filter((agent) => agent.enabled || agent.id === (configProject?.defaultAgentId ?? ''))
    .map((agent) => ({
      value: agent.id,
      label: agent.isDefault
        ? `${agent.name} (${t('agents.defaultBadge')})`
        : agent.name,
    }));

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
                  className="btn--icon"
                  aria-label={t('projects.renameAria', { name: project.name })}
                  title={t('projects.rename')}
                  onClick={() => openRename(project)}
                >
                  <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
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
          <>
            <div className="form-grid">
              <Select
                label={t('projects.config.defaultAgent')}
                value={configForm.defaultAgentId}
                options={agentOptions}
                onChange={(event) => {
                  const value = event.target.value;
                  updateConfigForm((prev) => ({ ...prev, defaultAgentId: value }));
                }}
              />
              <div className="field">
                <label className="field-label" htmlFor="project-config-description">
                  {t('projects.config.description')}
                </label>
                <textarea
                  id="project-config-description"
                  className="field-control field-textarea"
                  value={configForm.description}
                  onChange={(event) => {
                    const value = event.target.value;
                    updateConfigForm((prev) => ({ ...prev, description: value }));
                  }}
                />
              </div>
              <Input
                label={t('projects.config.techStack')}
                value={configForm.techStack}
                onChange={(event) => {
                  const value = event.target.value;
                  updateConfigForm((prev) => ({ ...prev, techStack: value }));
                }}
              />
              <div className="field">
                <div
                  className="ignore-head"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span className="field-label">{t('projects.config.ignoreDirs')}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="btn--icon ignore-add-btn"
                    aria-label={t('projects.config.ignoreDirs.add')}
                    title={t('projects.config.ignoreDirs.add')}
                    aria-expanded={addingIgnore}
                    aria-controls="project-ignore-add-row"
                    onClick={() => setAddingIgnore((value) => !value)}
                  >
                    <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </div>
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
                {addingIgnore ? (
                  <div id="project-ignore-add-row" className="ignore-add-row">
                    <Input
                      ref={ignoreInputRef}
                      label={t('projects.config.ignoreDirs.inputLabel')}
                      placeholder={t('projects.config.ignoreDirs.placeholder')}
                      value={ignoreInput}
                      onChange={(event) => setIgnoreInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          addIgnoreDir();
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          setAddingIgnore(false);
                          setIgnoreInput('');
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
                ) : null}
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
          </>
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
        </div>
      </Dialog>
    </section>
  );
}
