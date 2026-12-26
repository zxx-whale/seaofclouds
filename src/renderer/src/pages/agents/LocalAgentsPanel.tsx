import { useEffect, useState, type KeyboardEvent } from 'react';
import { Bot, Check, MoreHorizontal, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  Button,
  Dialog,
  EmptyState,
  Switch,
  useToast,
} from '../../components/ui';
import { ContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  apiErrorMessage,
  pickFile,
  type AgentDto,
  type AgentRole,
} from '../../lib/ipc';
import { AGENT_ROLES } from '../../../../shared/agentRoles';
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

const ROLE_LABEL_KEY: Record<AgentRole, MessageKey> = {
  decide: 'agents.role.decide',
  deploy: 'agents.role.deploy',
  execute: 'agents.role.execute',
  verify: 'agents.role.verify',
};

const ROLE_TITLE_KEY: Record<AgentRole, MessageKey> = {
  decide: 'agents.roleTitle.decide',
  deploy: 'agents.roleTitle.deploy',
  execute: 'agents.roleTitle.execute',
  verify: 'agents.roleTitle.verify',
};

function normalizeRoles(roles: readonly AgentRole[]): AgentRole[] {
  return AGENT_ROLES.filter((role) => roles.includes(role));
}

function sameRoles(a: readonly AgentRole[], b: readonly AgentRole[]): boolean {
  return a.length === b.length && AGENT_ROLES.every((role) => a.includes(role) === b.includes(role));
}

export function LocalAgentsPanel() {
  const { t } = useT();
  const { toast } = useToast();
  const agents = useAgentStore((s) => s.agents);
  const loading = useAgentStore((s) => s.loading);
  const load = useAgentStore((s) => s.load);
  const detect = useAgentStore((s) => s.detect);
  const addManual = useAgentStore((s) => s.addManual);
  const test = useAgentStore((s) => s.test);
  const check = useAgentStore((s) => s.check);
  const setEnabled = useAgentStore((s) => s.setEnabled);
  const setRoles = useAgentStore((s) => s.setRoles);
  const setDefault = useAgentStore((s) => s.setDefault);
  const remove = useAgentStore((s) => s.remove);

  const [manualBusy, setManualBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AgentDto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [rolesDraft, setRolesDraft] = useState<Record<string, AgentRole[]>>({});
  const [rolesBusy, setRolesBusy] = useState(false);
  const [menu, setMenu] = useState<{ agent: AgentDto; x: number; y: number } | null>(null);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        await load();
      } catch (err) {
        if (active) {
          toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
        }
        return;
      }
      if (!active) return;
      // 先记录已落库状态，再静默巡检，只有 SUCCESS→FAILED 才提醒。
      const previous = new Map(useAgentStore.getState().agents.map((agent) => [agent.id, agent.lastTestStatus]));
      const checked = await check().catch(() => null);
      if (!active || !checked) return;
      for (const agent of checked) {
        if (previous.get(agent.id) === 'SUCCESS' && agent.lastTestStatus === 'FAILED') {
          toast({ title: t('agents.check.failed', { name: agent.name }), variant: 'error' });
        }
      }
    };
    void run();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, check]);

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
      if (result.ok) {
        toast({
          title: result.version
            ? t('agents.test.successVersion', { version: result.version })
            : t('agents.test.success'),
        });
      } else {
        const suggestion = result.error?.suggestion
          ? SUGGESTION_KEY[result.error.suggestion]
          : undefined;
        const description = [
          result.error?.detail,
          suggestion ? t('agents.test.suggestion', { suggestion: t(suggestion) }) : undefined,
        ]
          .filter(Boolean)
          .join(' · ');
        toast({
          title: t('agent.test.failed'),
          description: description || undefined,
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

  const openRolesDialog = () => {
    const draft: Record<string, AgentRole[]> = {};
    for (const agent of agents) draft[agent.id] = normalizeRoles(agent.roles ?? []);
    setRolesDraft(draft);
    setRolesOpen(true);
  };

  const toggleRole = (agentId: string, role: AgentRole, checked: boolean) => {
    setRolesDraft((prev) => {
      const current = prev[agentId] ?? [];
      const next = checked
        ? current.includes(role)
          ? current
          : [...current, role]
        : current.filter((item) => item !== role);
      return { ...prev, [agentId]: next };
    });
  };

  const handleSaveRoles = async () => {
    if (rolesBusy) return;
    const changed = agents
      .map((agent) => ({
        agent,
        roles: normalizeRoles(rolesDraft[agent.id] ?? agent.roles ?? []),
        original: normalizeRoles(agent.roles ?? []),
      }))
      .filter((item) => !sameRoles(item.roles, item.original));
    if (changed.length === 0) {
      toast({ title: t('agents.roles.success') });
      setRolesOpen(false);
      return;
    }
    setRolesBusy(true);
    try {
      for (const item of changed) {
        await setRoles(item.agent.id, item.roles);
      }
      toast({ title: t('agents.roles.success') });
      setRolesOpen(false);
    } catch (err) {
      notifyError(err);
    } finally {
      setRolesBusy(false);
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

  const openMenu = (agent: AgentDto, point: { x: number; y: number }) => {
    setMenu({ agent, x: point.x, y: point.y });
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLLIElement>, agent: AgentDto) => {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    openMenu(agent, { x: rect.left + 24, y: rect.top + 28 });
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

  const renderStatus = (agent: AgentDto) => {
    if (agent.lastTestStatus === 'SUCCESS') {
      return (
        <span className="tag tag--success">
          {agent.version ? `v${agent.version}` : t('agents.versionUnknown')}
        </span>
      );
    }
    if (agent.lastTestStatus === 'FAILED') {
      return (
        <>
          <span
            className="tag tag--danger"
            title={
              agent.lastTestError
                ? t('agents.test.reason', { detail: agent.lastTestError })
                : undefined
            }
          >
            {agent.version ? `v${agent.version}` : t('agents.versionUnknown')}
          </span>
          <span className="inline-message inline-message--error">
            {t('agents.test.failedHint')}
          </span>
        </>
      );
    }
    return (
      <span className="inline-message inline-message--muted">{t('agents.test.notTested')}</span>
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
        <div className="page-toolbar-actions">
          <Button
            variant="secondary"
            onClick={openRolesDialog}
            disabled={loading || agents.length === 0}
          >
            <ShieldCheck size={16} strokeWidth={1.5} aria-hidden="true" />
            {t('agents.roles.button')}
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
            const kindLabel = kindKey ? t(kindKey) : agent.kind;
            const showKind = kindLabel.trim() !== agent.name.trim();
            const busy = busyId === agent.id;
            const testing = testingId === agent.id;
            const roles = normalizeRoles(agent.roles ?? []);
            return (
              <li
                key={agent.id}
                className="data-row agent-row"
                onContextMenu={(event) => {
                  event.preventDefault();
                  openMenu(agent, { x: event.clientX, y: event.clientY });
                }}
                onKeyDown={(event) => handleRowKeyDown(event, agent)}
              >
                <div className="data-row-main">
                  <div className="data-row-title-line">
                    <span className="data-row-title">{agent.name}</span>
                    {renderStatus(agent)}
                    {showKind ? <span className="tag">{kindLabel}</span> : null}
                    {roles.map((role) => (
                      <span key={role} className="tag tag--role">
                        {t(ROLE_TITLE_KEY[role])}
                      </span>
                    ))}
                    {agent.isDefault ? (
                      <span className="tag tag--accent">{t('agents.defaultBadge')}</span>
                    ) : null}
                  </div>
                </div>
                <div className="data-row-actions">
                  <div className="switch-field">
                    <Switch
                      checked={agent.enabled}
                      onCheckedChange={(checked) => void handleToggle(agent, checked)}
                      disabled={busy || testing}
                      aria-label={t('agents.enableLabel', { name: agent.name })}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="btn--icon"
                    aria-label={t('agents.more')}
                    title={t('agents.more')}
                    aria-haspopup="menu"
                    aria-expanded={menu?.agent.id === agent.id}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMenu(agent, { x: rect.left, y: rect.bottom + 4 });
                    }}
                  >
                    <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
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
        open={rolesOpen}
        onOpenChange={(open) => {
          if (!open && !rolesBusy) setRolesOpen(false);
        }}
        title={t('agents.roles.dialog.title')}
        description={t('agents.roles.dialog.description')}
        contentClassName="dialog-content--wide"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRolesOpen(false)} disabled={rolesBusy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSaveRoles()}
              disabled={rolesBusy}
            >
              {rolesBusy ? t('common.loading') : t('agents.roles.save')}
            </Button>
          </>
        }
      >
        <div className="role-dialog">
          <ul className="role-agent-list">
            {agents.map((agent) => {
              const kindKey = KIND_KEY[agent.kind];
              const kindLabel = kindKey ? t(kindKey) : agent.kind;
              const showKind = kindLabel.trim() !== agent.name.trim();
              const selected = rolesDraft[agent.id] ?? [];
              return (
                <li key={agent.id} className="role-agent-row">
                  <div className="role-agent-head">
                    <span className="role-agent-name">{agent.name}</span>
                    {showKind ? <span className="tag">{kindLabel}</span> : null}
                  </div>
                  <div className="role-agent-options">
                    {AGENT_ROLES.map((role) => {
                      const optionId = `role-${agent.id}-${role}`;
                      return (
                        <label key={role} htmlFor={optionId} className="role-check">
                          <input
                            id={optionId}
                            type="checkbox"
                            className="role-checkbox"
                            checked={selected.includes(role)}
                            onChange={(event) => toggleRole(agent.id, role, event.target.checked)}
                            disabled={rolesBusy}
                            aria-label={t('agents.roles.toggleAria', {
                              name: agent.name,
                              role: t(ROLE_LABEL_KEY[role]),
                            })}
                          />
                          <span>{t(ROLE_LABEL_KEY[role])}</span>
                        </label>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="form-note role-note">{t('agents.roles.note')}</p>
        </div>
      </Dialog>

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

      <ContextMenu
        open={menu !== null}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        label={t('agents.menu.label')}
        items={
          menu
            ? ([
                {
                  key: 'test',
                  label: t('agents.test.button'),
                  disabled: testingId === menu.agent.id,
                  onSelect: () => void handleTest(menu.agent),
                },
                {
                  key: 'default',
                  label: t('agents.setDefault'),
                  icon: menu.agent.isDefault ? (
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                  ) : undefined,
                  disabled: menu.agent.isDefault,
                  onSelect: () => void handleSetDefault(menu.agent),
                },
              ] satisfies ContextMenuItem[])
            : []
        }
        onClose={() => setMenu(null)}
      />
    </section>
  );
}
