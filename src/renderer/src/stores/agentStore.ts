import { create } from 'zustand';
import {
  addManualAgent,
  detectAgents,
  errorCodeOf,
  listAgents,
  removeAgent,
  setAgentDefault,
  setAgentEnabled,
  testAgent,
  type AgentDto,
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
  setEnabled: (id: string, enabled: boolean) => Promise<AgentDto>;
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
