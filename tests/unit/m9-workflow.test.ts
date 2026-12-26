import { describe, expect, it } from 'vitest';
import { pickDefaultExecutor } from '../../src/shared/agentRoles';
import type { AgentDto } from '../../src/shared/types';

function makeAgent(overrides: Partial<AgentDto> & { id: string }): AgentDto {
  return {
    id: overrides.id,
    name: overrides.name ?? overrides.id,
    kind: overrides.kind ?? 'codex',
    version: overrides.version ?? null,
    executablePath: overrides.executablePath ?? '',
    roles: overrides.roles ?? ['execute'],
    capabilities: overrides.capabilities ?? {
      streamingJson: false,
      structuredOutput: false,
      readonlyPlan: false,
      permissionHook: false,
    },
    enabled: overrides.enabled ?? true,
    isDefault: overrides.isDefault ?? false,
    lastTestStatus: overrides.lastTestStatus ?? null,
    lastTestError: overrides.lastTestError ?? null,
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

describe('pickDefaultExecutor（2.1 默认 Agent）', () => {
  it('项目默认可执行 Agent 优先于全局默认', () => {
    const globalDefault = makeAgent({
      id: 'global',
      isDefault: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const projectDefault = makeAgent({
      id: 'project',
      createdAt: '2026-02-01T00:00:00.000Z',
    });
    expect(pickDefaultExecutor([globalDefault, projectDefault], 'project')?.id).toBe('project');
  });

  it('项目默认已停用或没有 execute 角色时回落到全局默认', () => {
    const disabledProjectDefault = makeAgent({ id: 'disabled', enabled: false });
    const plannerProjectDefault = makeAgent({ id: 'planner', roles: ['decide'] });
    const globalDefault = makeAgent({ id: 'global', isDefault: true });
    expect(
      pickDefaultExecutor([disabledProjectDefault, globalDefault], 'disabled')?.id,
    ).toBe('global');
    expect(
      pickDefaultExecutor([plannerProjectDefault, globalDefault], 'planner')?.id,
    ).toBe('global');
  });

  it('无项目默认时选全局 isDefault，再回落到最早创建的可用执行 Agent', () => {
    const laterDefault = makeAgent({
      id: 'default',
      isDefault: true,
      createdAt: '2026-03-01T00:00:00.000Z',
    });
    const earliest = makeAgent({ id: 'earliest', createdAt: '2026-01-01T00:00:00.000Z' });
    const later = makeAgent({ id: 'later', createdAt: '2026-04-01T00:00:00.000Z' });
    expect(pickDefaultExecutor([later, earliest, laterDefault])?.id).toBe('default');
    expect(pickDefaultExecutor([later, earliest])?.id).toBe('earliest');
  });

  it('停用或没有 execute 角色的 Agent 不参与候选，无可用时返回 null', () => {
    const disabled = makeAgent({ id: 'disabled', enabled: false });
    const verifier = makeAgent({ id: 'verify', roles: ['verify'] });
    expect(pickDefaultExecutor([disabled, verifier])).toBeNull();
    expect(pickDefaultExecutor([])).toBeNull();
  });
});
