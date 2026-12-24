import { useEffect, useState } from 'react';
import { Bot, Plus, RefreshCw } from 'lucide-react';
import {
  Button,
  Dialog,
  EmptyState,
  Switch,
  useToast,
} from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  apiErrorMessage,
  pickFile,
  type AgentCapabilities,
  type AgentDto,
  type AgentTestResult,
} from '../../lib/ipc';
import type { MessageKey } from '../../../../shared/i18n';
import { useAgentStore } from '../../stores/agentStore';

const KIND_KEY: Record<string, MessageKey> = {
  'claude-code': 'agents.kind.claudeCode',
  codex: 'agents.kind.codex',
  opencode: 'agents.kind.openCode',
  dsh: 'agents.kind.dsh',
  workbuddy: 'agents.kind.workbuddy',
  hermes: 'agents.kind.hermes',
  custom: 'agents.kind.custom',
};

const SUGGESTION_KEY: Record<string, MessageKey> = {
  path: 'agents.suggestion.path',
  env: 'agents.suggestion.env',
  auth: 'agents.suggestion.auth',
};

const PERMISSION_ITEMS: readonly { key: keyof AgentCapabilities; labelKey: MessageKey }[] = [
  { key: 'streamingJson', labelKey: 'agents.capability.streaming' },
  { key: 'structuredOutput', labelKey: 'agents.capability.toolCall' },
  { key: 'readonlyPlan', labelKey: 'agents.capability.readonlyPlan' },
  { key: 'permissionHook', labelKey: 'agents.capability.permissionHook' },
];

export function LocalAgentsPanel() {
  const { t } = useT();
  const { toast } = useToast();
  const agents = useAgentStore((s) => s.agents);
  const loading = useAgentStore((s) => s.loading);
  const load = useAgentStore((s) => s.load);
  const detect = useAgentStore((s) => s.detect);
  const addManual = useAgentStore((s) => s.addManual);
  const test = useAgentStore((s) => s.test);
  const setEnabled = useAgentStore((s) => s.setEnabled);
  const setPermissions = useAgentStore((s) => s.setPermissions);
  const setDefault = useAgentStore((s) => s.setDefault);
  const remove = useAgentStore((s) => s.remove);

  const [manualBusy, setManualBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [permissionBusyIds, setPermissionBusyIds] = useState<Set<string>>(() => new Set());
  const [testResults, setTestResults] = useState<Record<string, AgentTestResult>>({});
  const [removeTarget, setRemoveTarget] = useState<AgentDto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    void load().catch((err) => {
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const handleDetect = async () => {
    try {
      const list = await detect();
      toast({
        title: t('agents.detect.success'),
        description: t('agents.detect.count', { count: list.length }),
      });
    } catch (err) {
      notifyError(err);
    }
  };

  const handleManual = async () => {
    setManualBusy(true);
    try {
      const path = await pickFile();
      if (!path) return;
      await addManual(path);
      toast({ title: t('agents.addManual.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setManualBusy(false);
    }
  };

  const handleTest = async (agent: AgentDto) => {
    setTestingId(agent.id);
    try {
      const result = await test(agent.id);
      setTestResults((prev) => ({ ...prev, [agent.id]: result }));
      if (result.ok) {
        toast({
          title: result.version
            ? t('agents.test.successVersion', { version: result.version })
            : t('agents.test.success'),
        });
      } else {
        toast({
          title: t('agent.test.failed'),
          description: result.error?.detail,
          variant: 'error',
        });
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setTestingId(null);
    }
  };

  const handleToggle = async (agent: AgentDto, enabled: boolean) => {
    setBusyId(agent.id);
    try {
      await setEnabled(agent.id, enabled);
      toast({ title: t('agents.enable.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handlePermissionToggle = async (
    agent: AgentDto,
    key: keyof AgentCapabilities,
    checked: boolean,
  ) => {
    const next: AgentCapabilities = {
      streamingJson: Boolean(agent.capabilities?.streamingJson),
      structuredOutput: Boolean(agent.capabilities?.structuredOutput),
      readonlyPlan: Boolean(agent.capabilities?.readonlyPlan),
      permissionHook: Boolean(agent.capabilities?.permissionHook),
      [key]: checked,
    };
    setPermissionBusyIds((prev) => new Set(prev).add(agent.id));
    try {
      await setPermissions(agent.id, next);
      toast({ title: t('agents.permissions.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setPermissionBusyIds((prev) => {
        const nextIds = new Set(prev);
        nextIds.delete(agent.id);
        return nextIds;
      });
    }
  };

  const handleSetDefault = async (agent: AgentDto) => {
    setBusyId(agent.id);
    try {
      await setDefault(agent.id);
      toast({ title: t('agents.defaultSet.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    setRemoveBusy(true);
    try {
      await remove(removeTarget.id);
      toast({ title: t('agents.remove.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setRemoveBusy(false);
      setRemoveTarget(null);
    }
  };

  const renderTestStatus = (agent: AgentDto) => {
    const live = testResults[agent.id];
    if (live) {
      if (live.ok) {
        return (
          <p className="inline-message inline-message--success" role="status">
            {live.version
              ? t('agents.test.successVersion', { version: live.version })
              : t('agents.test.success')}
          </p>
        );
      }
      const suggestion = live.error?.suggestion
        ? SUGGESTION_KEY[live.error.suggestion]
        : undefined;
      return (
        <div className="inline-message inline-message--error" role="alert">
          <p>{t('agent.test.failed')}</p>
          {live.error?.detail ? (
            <p>{t('agents.test.reason', { detail: live.error.detail })}</p>
          ) : null}
          {suggestion ? (
            <p>{t('agents.test.suggestion', { suggestion: t(suggestion) })}</p>
          ) : null}
        </div>
      );
    }
    if (agent.lastTestStatus === 'SUCCESS') {
      return (
        <p className="inline-message inline-message--success" role="status">
          {agent.version
            ? t('agents.test.successVersion', { version: agent.version })
            : t('agents.test.success')}
        </p>
      );
    }
    if (agent.lastTestStatus === 'FAILED') {
      return (
        <div className="inline-message inline-message--error" role="alert">
          <p>{t('agent.test.failed')}</p>
          {agent.lastTestError ? (
            <p>{t('agents.test.reason', { detail: agent.lastTestError })}</p>
          ) : null}
        </div>
      );
    }
    return (
      <p className="inline-message inline-message--muted">{t('agents.test.notTested')}</p>
    );
  };

  return (
    <section aria-label={t('agents.tabs.local')}>
      <div className="page-toolbar">
        <div className="page-toolbar-actions">
          <Button
            variant="secondary"
            onClick={() => void handleDetect()}
            disabled={loading || testingId !== null || busyId !== null}
          >
            <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
            {loading ? t('common.loading') : t('agents.detect')}
          </Button>
          <Button
            variant="primary"
            className="btn--icon"
            onClick={() => void handleManual()}
            disabled={manualBusy || loading}
            aria-label={t('agents.manual')}
            title={t('agents.manual')}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {agents.length === 0 ? (
        loading ? (
          <p className="status-text page-status" role="status">
            {t('common.loading')}
          </p>
        ) : (
          <EmptyState
            icon={Bot}
            title={t('agents.empty.title')}
            description={t('agents.empty.description')}
          />
        )
      ) : (
        <ul className="data-list">
          {agents.map((agent) => {
            const kindKey = KIND_KEY[agent.kind];
            const busy = busyId === agent.id;
            const testing = testingId === agent.id;
            const permissionBusy = permissionBusyIds.has(agent.id);
            return (
              <li key={agent.id} className="data-row">
                <div className="data-row-main">
                  <div className="data-row-title-line">
                    <span className="data-row-title">{agent.name}</span>
                    <span className="tag">{kindKey ? t(kindKey) : agent.kind}</span>
                    {agent.isDefault ? (
                      <span className="tag tag--accent">{t('agents.defaultBadge')}</span>
                    ) : null}
                  </div>
                  <ul className="permission-list" aria-label={t('agents.permission.label')}>
                    {PERMISSION_ITEMS.map((item) => (
                      <li key={item.key} className="permission-item">
                        <span className="permission-label">{t(item.labelKey)}</span>
                        <Switch
                          checked={Boolean(agent.capabilities?.[item.key])}
                          onCheckedChange={(checked) =>
                            void handlePermissionToggle(agent, item.key, checked)
                          }
                          disabled={permissionBusy || busy || testing}
                          aria-label={t('agents.permission.toggle', {
                            name: agent.name,
                            permission: t(item.labelKey),
                          })}
                        />
                      </li>
                    ))}
                  </ul>
                  {renderTestStatus(agent)}
                </div>
                <div className="data-row-actions">
                  <div className="switch-field">
                    <span className="meta-label">{t('agents.enabled')}</span>
                    <Switch
                      checked={agent.enabled}
                      onCheckedChange={(checked) => void handleToggle(agent, checked)}
                      disabled={busy || testing}
                      aria-label={t('agents.enableLabel', { name: agent.name })}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleTest(agent)}
                    disabled={testing || busy}
                  >
                    {testing ? t('agents.test.running') : t('agents.test.button')}
                  </Button>
                  {!agent.isDefault ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleSetDefault(agent)}
                      disabled={busy || testing}
                    >
                      {t('agents.setDefault')}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setRemoveTarget(agent)}
                    disabled={busy || testing}
                  >
                    {t('common.delete')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !removeBusy) setRemoveTarget(null);
        }}
        title={t('agents.remove.title')}
        description={t('agent.remove.confirm')}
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
              {removeBusy ? t('common.loading') : t('common.delete')}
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
