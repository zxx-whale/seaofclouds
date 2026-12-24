import { create } from 'zustand';
import {
  addManualAgent,
  checkAgents,
  detectAgents,
  errorCodeOf,
  listAgents,
  removeAgent,
  setAgentDefault,
  setAgentEnabled,
  setAgentPermissions,
  setAgentRoles,
  testAgent,
  type AgentCapabilities,
  type AgentDto,
  type AgentRole,
  type AgentTestResult,
} from '../lib/ipc';

interface AgentState {
  agents: AgentDto[];
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  detect: () => Promise<AgentDto[]>;
  addManual: (path: string) => Promise<AgentDto>;
  test: (id: string) => Promise<AgentTestResult>;
  check: () => Promise<AgentDto[]>;
  setEnabled: (id: string, enabled: boolean) => Promise<AgentDto>;
  setPermissions: (id: string, permissions: AgentCapabilities) => Promise<AgentDto>;
  setRoles: (id: string, roles: AgentRole[]) => Promise<AgentDto>;
  setDefault: (id: string) => Promise<AgentDto>;
  remove: (id: string) => Promise<void>;
}

export const useAgentStore = create<AgentState>()((set, get) => ({
  agents: [],
  loading: false,
  error: null,

  load: async () => {
    set({ loading: true, error: null });
    try {
      const agents = await listAgents();
      set({ agents, loading: false, error: null });
    } catch (err) {
      set({ loading: false, error: errorCodeOf(err) });
      throw err;
    }
  },

  detect: async () => {
    set({ loading: true, error: null });
    try {
      const agents = await detectAgents();
      set({ agents, loading: false, error: null });
      return agents;
    } catch (err) {
      set({ loading: false, error: errorCodeOf(err) });
      throw err;
    }
  },

  addManual: async (path) => {
    set({ error: null });
    try {
      const agent = await addManualAgent(path);
      await get().load();
      return agent;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  test: async (id) => {
    set({ error: null });
    try {
      const result = await testAgent(id);
      await get().load();
      return result;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  check: async () => {
    const agents = await checkAgents();
    set({ agents });
    return agents;
  },

  setEnabled: async (id, enabled) => {
    set({ error: null });
    try {
      const agent = await setAgentEnabled(id, enabled);
      await get().load();
      return agent;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  setPermissions: async (id, permissions) => {
    const target = get().agents.find((agent) => agent.id === id);
    const previousCapabilities = target?.capabilities;
    set({
      error: null,
      agents: get().agents.map((agent) =>
        agent.id === id ? { ...agent, capabilities: permissions } : agent,
      ),
    });
    try {
      const agent = await setAgentPermissions(id, permissions);
      set({
        agents: get().agents.map((item) => (item.id === id ? agent : item)),
      });
      return agent;
    } catch (err) {
      set({
        error: errorCodeOf(err),
        agents: get().agents.map((item) =>
          item.id === id && previousCapabilities
            ? { ...item, capabilities: previousCapabilities }
            : item,
        ),
      });
      throw err;
    }
  },

  setRoles: async (id, roles) => {
    const previousRoles = get().agents.find((agent) => agent.id === id)?.roles;
    set({
      error: null,
      agents: get().agents.map((agent) => (agent.id === id ? { ...agent, roles } : agent)),
    });
    try {
      const agent = await setAgentRoles(id, roles);
      set({
        agents: get().agents.map((item) => (item.id === id ? agent : item)),
      });
      return agent;
    } catch (err) {
      set({
        error: errorCodeOf(err),
        agents: get().agents.map((item) =>
          item.id === id && previousRoles ? { ...item, roles: previousRoles } : item,
        ),
      });
      throw err;
    }
  },

  setDefault: async (id) => {
    set({ error: null });
    try {
      const agent = await setAgentDefault(id);
      await get().load();
      return agent;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  remove: async (id) => {
    set({ error: null });
    try {
      await removeAgent(id);
      await get().load();
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },
}));
