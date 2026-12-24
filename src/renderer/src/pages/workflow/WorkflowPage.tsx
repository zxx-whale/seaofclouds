import {
  useEffect,
  useMemo,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { ImagePlus, ClipboardList, X } from 'lucide-react';
import { matchesShortcut, DEFAULT_SUBMIT_SHORTCUT } from '../../../../shared/shortcuts';
import { useT } from '../../i18n/I18nProvider';
import { isActiveDemand } from '../../lib/demand';
import {
  apiErrorDetail,
  apiErrorMessage,
  type DemandDto,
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
import { ImageLightbox } from '../../components/demand/ImageLightbox';
import { hasRole } from '../../../../shared/agentRoles';
import { ActiveDemandPanel } from './ActiveDemandPanel';
import { DemandsPage } from '../demands/DemandsPage';

type WorkflowTab = 'current' | 'history';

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
  const demands = useDemandStore((s) => s.demands);
  const demandsLoading = useDemandStore((s) => s.loading);
  const refreshDemands = useDemandStore((s) => s.refresh);
  const createDemand = useDemandStore((s) => s.create);

  const [tab, setTab] = useState<WorkflowTab>('current');
  const [projectId, setProjectId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [requirement, setRequirement] = useState('');
  const [images, setImages] = useState<PendingImage[]>([]);
  const [previewImage, setPreviewImage] = useState<PendingImage | null>(null);
  const [projectError, setProjectError] = useState(false);
  const [requirementError, setRequirementError] = useState(false);
  const [apiError, setApiError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const [trackedIds, setTrackedIds] = useState<Set<string>>(() => new Set());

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
    void refreshDemands().catch(notifyError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshProjects, loadAgents, refreshDemands]);

  const executorAgents = useMemo(
    () => agents.filter((agent) => agent.enabled && Array.isArray(agent.roles) && hasRole(agent, 'execute')),
    [agents],
  );

  useEffect(() => {
    if (executorAgents.length === 0) {
      if (agentId !== '') setAgentId('');
      return;
    }
    if (agentId && executorAgents.some((agent) => agent.id === agentId)) return;
    const project = projects.find((item) => item.id === projectId);
    const preferred = project?.defaultAgentId
      ? executorAgents.find((agent) => agent.id === project.defaultAgentId)
      : undefined;
    const fallback =
      preferred ?? executorAgents.find((agent) => agent.isDefault) ?? executorAgents[0];
    setAgentId(fallback?.id ?? '');
  }, [agents, executorAgents, projects, projectId, agentId]);

  const projectOptions: SelectOption[] = [
    { value: '', label: t('workflow.project.placeholder') },
    ...projects.map((project) => ({
      value: project.id,
      label: project.pathExists
        ? project.name
        : t('workflow.project.missing', { name: project.name }),
      disabled: !project.pathExists,
    })),
  ];

  const agentOptions: SelectOption[] =
    executorAgents.length > 0
      ? executorAgents.map((agent) => ({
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
    const project = projects.find((item) => item.id === value);
    const preferred = project?.defaultAgentId
      ? executorAgents.find((agent) => agent.id === project.defaultAgentId)
      : undefined;
    const fallback =
      preferred ?? executorAgents.find((agent) => agent.isDefault) ?? executorAgents[0];
    if (fallback) setAgentId(fallback.id);
  };

  const submit = async () => {
    if (submitting || executorAgents.length === 0) return;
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
      await createDemand({
        projectId,
        agentId: agentId || undefined,
        requirement: requirement.trim(),
        ...(payloadImages.length > 0 ? { images: payloadImages } : {}),
      });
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

  const removeImage = (id: string) => {
    setImages((previous) => previous.filter((image) => image.id !== id));
  };

  // Keep demands from this session visible after they reach FAILED/SUCCESS/ABORTED
  // so the terminal state notice remains on the workflow page.
  useEffect(() => {
    setTrackedIds((previous) => {
      let changed = false;
      const next = new Set(previous);
      for (const demand of demands) {
        if (isActiveDemand(demand) && !next.has(demand.id)) {
          next.add(demand.id);
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [demands]);

  const displayDemands = useMemo<DemandDto[]>(
    () =>
      [...demands]
        .filter((demand) => isActiveDemand(demand) || trackedIds.has(demand.id))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [demands, trackedIds],
  );

  const isHistory = tab === 'history';

  return (
    <section
      aria-label={isHistory ? t('nav.demands') : t('nav.requirements')}
      className="workflow-page"
    >
      <div className="workflow-tabs">
        <SegmentedControl<WorkflowTab>
          label={t('workflow.tabs.label')}
          value={tab}
          options={[
            { value: 'current', label: t('nav.requirements') },
            { value: 'history', label: t('nav.demands') },
          ]}
          onChange={setTab}
        />
      </div>
      {isHistory ? (
        <DemandsPage />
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
            <h2 className="section-card-title">{t('workflow.form.title')}</h2>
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
                  disabled={executorAgents.length === 0}
                  onChange={(event) => {
                    setAgentId(event.target.value);
                    setApiError(null);
                  }}
                  hint={
                    executorAgents.length === 0 ? t('workflow.agent.noExecutor') : undefined
                  }
                />
              </div>
              {projects.length === 0 ? (
                <p className="form-note">{t('workflow.noProjects')}</p>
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
                <div className="workflow-attachments">
                  {images.length > 0 ? (
                    <ul className="image-thumb-list" aria-label={t('demand.images.title')}>
                      {images.map((image) => (
                        <li key={image.id} className="image-thumb-item">
                          <button
                            type="button"
                            className="image-thumb"
                            aria-label={t('demand.images.open', { name: image.name })}
                            title={image.name}
                            onClick={() => setPreviewImage(image)}
                          >
                            <img src={image.dataUrl} alt={image.name} />
                          </button>
                          <button
                            type="button"
                            className="image-thumb-remove"
                            aria-label={t('demand.images.remove')}
                            title={t('demand.images.remove')}
                            onClick={() => removeImage(image.id)}
                          >
                            <X size={12} strokeWidth={1.5} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <span className="workflow-paste-hint">
                    <ImagePlus size={14} strokeWidth={1.5} aria-hidden="true" />
                    {t('workflow.attachment.pasteHint')}
                  </span>
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting || executorAgents.length === 0}
                >
                  {submitting ? t('workflow.submitting') : t('workflow.submit')}
                </Button>
              </div>
            </div>
          </form>

          <ImageLightbox
            open={previewImage !== null}
            onOpenChange={(open) => {
              if (!open) setPreviewImage(null);
            }}
            src={previewImage?.dataUrl ?? ''}
            name={previewImage?.name ?? ''}
          />

          <section className="workflow-active" aria-label={t('workflow.active.title')}>
            <div className="workflow-active-header">
              <ClipboardList size={16} strokeWidth={1.5} className="workflow-active-icon" aria-hidden="true" />
              <h2 className="section-card-title">{t('workflow.active.title')}</h2>
            </div>
            {displayDemands.length > 0 ? (
              <div className="workflow-active-list">
                {displayDemands.map((demand) => (
                  <ActiveDemandPanel key={demand.id} demand={demand} />
                ))}
              </div>
            ) : demandsLoading ? (
              <div className="workflow-empty">
                <p className="form-note" role="status">
                  {t('common.loading')}
                </p>
              </div>
            ) : (
              <div className="workflow-empty">
                <p className="workflow-empty-title">{t('workflow.empty.title')}</p>
                <p className="form-note">{t('workflow.empty.description')}</p>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
