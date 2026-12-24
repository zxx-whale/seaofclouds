import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Check, FolderOpen, RefreshCw } from 'lucide-react';
import { Button, SegmentedControl, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  apiErrorMessage,
  pickFolder,
} from '../../lib/ipc';
import type { MessageKey } from '../../../../shared/i18n';
import { cn } from '../../lib/cn';
import { useAgentStore } from '../../stores/agentStore';
import { useProjectStore } from '../../stores/projectStore';
import { useSettingsStore } from '../../stores/settingsStore';

const TOTAL_STEPS = 4;
const STEP_NUMBERS = Array.from({ length: TOTAL_STEPS }, (_, index) => index + 1);

const FLOW_KEYS: readonly MessageKey[] = [
  'onboarding.welcome.flow.requirement',
  'onboarding.welcome.flow.plan',
  'onboarding.welcome.flow.execute',
  'onboarding.welcome.flow.accept',
];

export function OnboardingPage() {
  const { t, locale } = useT();
  const { toast } = useToast();
  const navigate = useNavigate();

  const snapshot = useSettingsStore((s) => s.snapshot);
  const updateSettings = useSettingsStore((s) => s.update);
  const projects = useProjectStore((s) => s.projects);
  const refreshProjects = useProjectStore((s) => s.refresh);
  const addProject = useProjectStore((s) => s.add);
  const detectAgents = useAgentStore((s) => s.detect);

  const [step, setStep] = useState(1);
  const [picking, setPicking] = useState(false);
  const [addedName, setAddedName] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectedCount, setDetectedCount] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    void refreshProjects(false).catch(() => {});
  }, [refreshProjects]);

  if (snapshot?.onboardingDone) {
    return <Navigate to="/workflow" replace />;
  }

  const handleLanguageChange = (language: 'zh-CN' | 'en-US') => {
    void updateSettings({ language }).catch((err) => notifyError(err));
  };

  const handlePickProject = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const path = await pickFolder();
      if (!path) return;
      const project = await addProject(path);
      setAddedName(project.name);
    } catch (err) {
      notifyError(err);
    } finally {
      setPicking(false);
    }
  };

  const handleDetectAgents = async () => {
    if (detecting) return;
    setDetecting(true);
    try {
      const list = await detectAgents();
      setDetectedCount(list.length);
    } catch (err) {
      notifyError(err);
    } finally {
      setDetecting(false);
    }
  };

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      await updateSettings({ onboardingDone: true });
      setFinishing(false);
      navigate('/workflow', { replace: true });
    } catch (err) {
      setFinishing(false);
      notifyError(err);
    }
  };

  const displayedProjectName = addedName ?? projects[projects.length - 1]?.name ?? null;
  const projectCount = projects.length;

  return (
    <div className="onboarding-screen">
      <div className="titlebar" aria-hidden="true" />
      <header className="onboarding-topbar">
        <SegmentedControl<'zh-CN' | 'en-US'>
          label={t('onboarding.language')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settings.appearance.language.zhCN') },
            { value: 'en-US', label: t('settings.appearance.language.enUS') },
          ]}
          onChange={handleLanguageChange}
        />
      </header>

      <main className="onboarding-main">
        <section className="onboarding-card" aria-labelledby="onboarding-title">
          <div className="onboarding-progress">
            <span className="onboarding-step-text">
              {t('onboarding.step', { current: step, total: TOTAL_STEPS })}
            </span>
            <ol className="onboarding-dots" aria-label={t('onboarding.steps')}>
              {STEP_NUMBERS.map((number) => (
                <li
                  key={number}
                  className={cn(
                    'onboarding-dot',
                    number === step && 'onboarding-dot--active',
                    number < step && 'onboarding-dot--done',
                  )}
                  aria-current={number === step ? 'step' : undefined}
                >
                  <span className="onboarding-dot-mark" aria-hidden="true" />
                </li>
              ))}
            </ol>
          </div>

          {step === 1 ? (
            <div className="onboarding-step" key="welcome">
              <p className="onboarding-eyebrow">{t('app.name')}</p>
              <h1 id="onboarding-title" className="onboarding-title">
                {t('onboarding.welcome.title')}
              </h1>
              <p className="onboarding-description">{t('onboarding.welcome.description')}</p>
              <ol className="onboarding-flow">
                {FLOW_KEYS.map((key, index) => (
                  <li key={key} className="onboarding-flow-item">
                    <span className="onboarding-flow-index" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ol>
              <div className="onboarding-actions">
                <Button variant="primary" onClick={() => setStep(2)}>
                  {t('onboarding.next')}
                </Button>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="onboarding-step" key="project">
              <h1 id="onboarding-title" className="onboarding-title">
                {t('onboarding.project.title')}
              </h1>
              <p className="onboarding-description">{t('onboarding.project.description')}</p>
              <div className="onboarding-panel">
                <Button
                  variant="primary"
                  onClick={() => void handlePickProject()}
                  disabled={picking}
                >
                  {picking ? (
                    <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  {picking
                    ? t('onboarding.project.selecting')
                    : t('onboarding.project.select')}
                </Button>
                {displayedProjectName ? (
                  <div className="onboarding-result" role="status">
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {t('onboarding.project.added', { name: displayedProjectName })}
                    </span>
                  </div>
                ) : null}
                {projectCount > 1 ? (
                  <p className="onboarding-result-sub">
                    {t('onboarding.project.count', { count: projectCount })}
                  </p>
                ) : null}
              </div>
              <p className="form-note">{t('onboarding.project.hint')}</p>
              <div className="onboarding-actions">
                <Button variant="secondary" onClick={() => setStep(1)}>
                  {t('onboarding.back')}
                </Button>
                <Button variant="primary" onClick={() => setStep(3)}>
                  {t('onboarding.next')}
                </Button>
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="onboarding-step" key="agent">
              <h1 id="onboarding-title" className="onboarding-title">
                {t('onboarding.agent.title')}
              </h1>
              <p className="onboarding-description">{t('onboarding.agent.description')}</p>
              <div className="onboarding-panel">
                <Button
                  variant="primary"
                  onClick={() => void handleDetectAgents()}
                  disabled={detecting}
                >
                  <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
                  {detecting ? t('onboarding.agent.detecting') : t('onboarding.agent.detect')}
                </Button>
                {detectedCount !== null ? (
                  <div className="onboarding-result" role="status">
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {detectedCount > 0
                        ? t('onboarding.agent.count', { count: detectedCount })
                        : t('onboarding.agent.none')}
                    </span>
                  </div>
                ) : null}
              </div>
              <p className="form-note">{t('onboarding.agent.hint')}</p>
              <div className="onboarding-actions">
                <Button variant="secondary" onClick={() => setStep(2)}>
                  {t('onboarding.back')}
                </Button>
                <Button variant="primary" onClick={() => setStep(4)}>
                  {t('onboarding.next')}
                </Button>
              </div>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="onboarding-step" key="model">
              <h1 id="onboarding-title" className="onboarding-title">
                {t('onboarding.model.title')}
              </h1>
              <p className="onboarding-description">{t('onboarding.model.description')}</p>
              <div className="onboarding-panel">
                <p className="form-note">{t('onboarding.model.hint')}</p>
              </div>
              <div className="onboarding-actions">
                <Button variant="secondary" onClick={() => setStep(3)} disabled={finishing}>
                  {t('onboarding.back')}
                </Button>
                <Button variant="ghost" onClick={() => void finish()} disabled={finishing}>
                  {t('onboarding.skip')}
                </Button>
                <Button variant="primary" onClick={() => void finish()} disabled={finishing}>
                  {finishing ? t('onboarding.saving') : t('onboarding.finish')}
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
