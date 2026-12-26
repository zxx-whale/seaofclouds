import {
  useEffect,
  useMemo,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { History } from 'lucide-react';
import { matchesShortcut, DEFAULT_SUBMIT_SHORTCUT } from '../../../../shared/shortcuts';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  apiErrorMessage,
} from '../../lib/ipc';
import { useAgentStore } from '../../stores/agentStore';
import { useDemandStore } from '../../stores/demandStore';
import { useProjectStore } from '../../stores/projectStore';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  Button,
  ErrorNotice,
  SegmentedControl,
  Select,
  useToast,
  type SelectOption,
} from '../../components/ui';
import { DemandsPage } from '../demands/DemandsPage';
import { AutomationPage } from '../automation/AutomationPage';

type WorkflowTab = 'current' | 'automation';

interface PendingImage {
  id: string;
  name: string;
  mime: string;
  dataUrl: string;
  size: number;
}

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_MB = 8;
const ALLOWED_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

function createImageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function extensionForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  const [, subtype] = mime.split('/');
  return subtype || 'png';
}

export function WorkflowPage() {
  const { t } = useT();
  const { toast } = useToast();

  const projects = useProjectStore((s) => s.projects);
  const refreshProjects = useProjectStore((s) => s.refresh);
  const agents = useAgentStore((s) => s.agents);
  const loadAgents = useAgentStore((s) => s.load);
  const createDemand = useDemandStore((s) => s.create);

  const [tab, setTab] = useState<WorkflowTab>('current');
  const [projectId, setProjectId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [requirement, setRequirement] = useState('');
  const [images, setImages] = useState<PendingImage[]>([]);
  const [outputDir, setOutputDir] = useState<string | null>(null);
  const [projectError, setProjectError] = useState(false);
  const [requirementError, setRequirementError] = useState(false);
  const [apiError, setApiError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  const submitShortcut = useSettingsStore((s) => {
    const shortcuts = (s.snapshot as unknown as {
      shortcuts?: { submitDemand?: string };
    } | null)?.shortcuts;
    return shortcuts?.submitDemand ?? DEFAULT_SUBMIT_SHORTCUT;
  });

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    void refreshProjects(true).catch(notifyError);
    void loadAgents().catch(notifyError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshProjects, loadAgents]);

  const project = useMemo(
    () => projects.find((item) => item.id === projectId),
    [projects, projectId],
  );

  const resolveDefaultAgent = (preferredId?: string | null) =>
    (preferredId ? agents.find((agent) => agent.id === preferredId) : undefined) ??
    agents.find((agent) => agent.isDefault) ??
    agents[0];

  const defaultAgent = useMemo(
    () => resolveDefaultAgent(project?.defaultAgentId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agents, project?.defaultAgentId],
  );

  useEffect(() => {
    if (agents.length === 0) {
      if (agentId !== '') setAgentId('');
      return;
    }
    // 当前选中项仍可用则保留；被删除或无选中时回落到项目默认 → 用户默认 Agent → 最早创建。
    if (agentId && agents.some((agent) => agent.id === agentId)) return;
    setAgentId(defaultAgent?.id ?? '');
  }, [agents, defaultAgent, agentId]);

  const projectOptions: SelectOption[] = [
    { value: '', label: t('workflow.project.placeholder') },
    ...projects.map((item) => ({
      value: item.id,
      label: item.pathExists
        ? item.name
        : t('workflow.project.missing', { name: item.name }),
      disabled: !item.pathExists,
    })),
  ];

  const agentOptions: SelectOption[] =
    agents.length > 0
      ? agents.map((agent) => ({
          value: agent.id,
          label: agent.isDefault
            ? `${agent.name} (${t('agents.defaultBadge')})`
            : agent.name,
        }))
      : [{ value: '', label: t('workflow.agent.noExecutor'), disabled: true }];

  const handleProjectChange = (value: string) => {
    setProjectId(value);
    setProjectError(false);
    setApiError(null);
    setOutputDir(null);
    const nextProject = projects.find((item) => item.id === value);
    const nextAgent = resolveDefaultAgent(nextProject?.defaultAgentId);
    setAgentId(nextAgent?.id ?? '');
  };

  const handlePickOutputDir = async () => {
    if (!project) return;
    try {
      // 现有 pickFolder IPC 支持可选标题（由主进程弹窗消费）；这里做兼容调用，不新增 IPC。
      const pick = window.api.app.pickFolder as unknown as (
        options?: { title?: string },
      ) => Promise<string | null>;
      const picked = await pick({ title: t('workflow.output.pickTitle') });
      if (picked) setOutputDir(picked);
    } catch (err) {
      notifyError(err);
    }
  };

  const submit = async () => {
    if (submitting || agents.length === 0) return;
    const missingProject = !projectId;
    const missingRequirement = requirement.trim().length === 0;
    setProjectError(missingProject);
    setRequirementError(missingRequirement);
    setApiError(null);
    if (missingProject || missingRequirement) return;

    setSubmitting(true);
    try {
      const payloadImages = images.map((image) => {
        const commaIndex = image.dataUrl.indexOf(',');
        return {
          name: image.name,
          mime: image.mime,
          dataBase64: commaIndex >= 0 ? image.dataUrl.slice(commaIndex + 1) : image.dataUrl,
        };
      });
      // CreateDemandInput 由共享层补充 outputDir；这里用交叉类型兼容共享层落盘时序。
      const payload: Parameters<typeof createDemand>[0] & { outputDir?: string } = {
        projectId,
        agentId: agentId || undefined,
        requirement: requirement.trim(),
        ...(payloadImages.length > 0 ? { images: payloadImages } : {}),
        ...(outputDir ? { outputDir } : {}),
      };
      await createDemand(payload);
      setRequirement('');
      setImages([]);
      setRequirementError(false);
    } catch (err) {
      setApiError(err);
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequirementKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (!matchesShortcut(event.nativeEvent, submitShortcut)) return;
    event.preventDefault();
    void submit();
  };

  const handleRequirementPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items || items.length === 0) return;
    const files: File[] = [];
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!item.type.startsWith('image/')) continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    if (files.length === 0) return;
    event.preventDefault();

    let remaining = Math.max(0, MAX_IMAGES - images.length);
    let invalid = false;
    let tooLarge = false;
    let tooMany = false;
    const accepted: File[] = [];
    for (const file of files) {
      if (!ALLOWED_IMAGE_MIMES.includes(file.type)) {
        invalid = true;
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        tooLarge = true;
        continue;
      }
      if (remaining <= 0) {
        tooMany = true;
        continue;
      }
      accepted.push(file);
      remaining -= 1;
    }
    if (invalid) {
      toast({ title: t('workflow.attachment.invalid'), variant: 'error' });
    }
    if (tooLarge) {
      toast({ title: t('workflow.attachment.tooLarge', { max: MAX_IMAGE_MB }), variant: 'error' });
    }
    if (tooMany) {
      toast({ title: t('workflow.attachment.tooMany', { max: MAX_IMAGES }), variant: 'error' });
    }

    for (const file of accepted) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        setImages((previous) => {
          if (previous.length >= MAX_IMAGES) return previous;
          const fallbackName = `screenshot-${previous.length + 1}.${extensionForMime(file.type)}`;
          return [
            ...previous,
            {
              id: createImageId(),
              name: file.name || fallbackName,
              mime: file.type,
              dataUrl,
              size: file.size,
            },
          ];
        });
      };
      reader.onerror = () => {
        toast({ title: t('workflow.attachment.invalid'), variant: 'error' });
      };
      reader.readAsDataURL(file);
    }
  };

  const currentOutputDir = outputDir ?? project?.path ?? '';
  const isAutomation = tab === 'automation';

  return (
    <section
      aria-label={isAutomation ? t('nav.automation') : t('nav.requirements')}
      className="workflow-page"
    >
      <div className="workflow-tabs">
        <SegmentedControl<WorkflowTab>
          label={t('workflow.tabs.label')}
          value={tab}
          options={[
            { value: 'current', label: t('nav.requirements') },
            { value: 'automation', label: t('nav.automation') },
          ]}
          onChange={setTab}
        />
      </div>
      {isAutomation ? (
        <AutomationPage />
      ) : (
        <>
          <form
            className="section-card workflow-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="form-grid">
              <div className="form-row workflow-selects">
                <Select
                  label={t('workflow.project.label')}
                  value={projectId}
                  options={projectOptions}
                  onChange={(event) => handleProjectChange(event.target.value)}
                  error={projectError ? t('demand.validation.projectRequired') : undefined}
                />
                <Select
                  label={t('workflow.agent.label')}
                  value={agentId}
                  options={agentOptions}
                  disabled={agents.length === 0}
                  onChange={(event) => {
                    setAgentId(event.target.value);
                    setApiError(null);
                  }}
                  hint={
                    agents.length === 0 ? t('workflow.agent.noExecutor') : undefined
                  }
                />
              </div>
              {projects.length === 0 ? (
                <p className="form-note">{t('workflow.noProjects')}</p>
              ) : null}

              {project ? (
                <div className="workflow-output">
                  <div className="workflow-output-info">
                    <span className="field-label">{t('workflow.output.label')}</span>
                    <span className="workflow-output-path" title={currentOutputDir}>
                      {currentOutputDir}
                    </span>
                    {outputDir ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setOutputDir(null)}
                      >
                        {t('workflow.output.reset')}
                      </Button>
                    ) : (
                      <span className="workflow-output-default">
                        {t('workflow.output.default')}
                      </span>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handlePickOutputDir()}
                  >
                    {t('workflow.output.change')}
                  </Button>
                </div>
              ) : null}

              <div className="field">
                <label className="field-label" htmlFor="workflow-requirement">
                  {t('workflow.requirement.label')}
                </label>
                <textarea
                  id="workflow-requirement"
                  className="field-control field-textarea workflow-textarea"
                  value={requirement}
                  placeholder={t('workflow.requirement.placeholder')}
                  onChange={(event) => {
                    setRequirement(event.target.value);
                    if (requirementError) setRequirementError(false);
                    if (apiError) setApiError(null);
                  }}
                  onKeyDown={handleRequirementKeyDown}
                  onPaste={handleRequirementPaste}
                  aria-invalid={requirementError ? true : undefined}
                  aria-describedby={requirementError ? 'workflow-requirement-error' : undefined}
                />
                {requirementError ? (
                  <p id="workflow-requirement-error" className="field-error" role="alert">
                    {t('demand.validation.requirementRequired')}
                  </p>
                ) : null}
              </div>

              <ErrorNotice error={apiError} />

              <div className="workflow-submit-row">
                <div className="workflow-attachment-note" role="status">
                  {images.length > 0 ? (
                    <>
                      <span>{t('workflow.attachment.count', { count: images.length })}</span>
                      <span aria-hidden="true"> · </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setImages([])}
                      >
                        {t('workflow.attachment.clear')}
                      </Button>
                    </>
                  ) : null}
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting || agents.length === 0}
                >
                  {submitting ? t('workflow.submitting') : t('workflow.submit')}
                </Button>
              </div>
            </div>
          </form>

          <section className="section-card workflow-history" aria-label={t('nav.demands')}>
            <div className="workflow-active-header">
              <History size={16} strokeWidth={1.5} className="workflow-active-icon" aria-hidden="true" />
              <h2 className="section-card-title">{t('nav.demands')}</h2>
            </div>
            <DemandsPage />
          </section>
        </>
      )}
    </section>
  );
}
