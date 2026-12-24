import { create } from 'zustand';
import {
  errorCodeOf,
  fetchProviderModels,
  listProviders,
  removeProvider,
  saveProvider,
  setProviderEnabled,
  testProvider,
  type ProviderDto,
  type ProviderInputWithModels,
  type ProviderTestInputWithModels,
  type ProviderTestResult,
} from '../lib/ipc';

interface ProviderState {
  providers: ProviderDto[];
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  save: (input: ProviderInputWithModels) => Promise<ProviderDto>;
  remove: (id: string) => Promise<void>;
  setEnabled: (id: string, enabled: boolean) => Promise<ProviderDto>;
  test: (input: ProviderTestInputWithModels) => Promise<ProviderTestResult>;
  fetchModels: (input: ProviderTestInputWithModels) => Promise<string[]>;
}

export const useProviderStore = create<ProviderState>()((set) => ({
  providers: [],
  loading: false,
  error: null,

  load: async () => {
    set({ loading: true, error: null });
    try {
      const providers = await listProviders();
      set({ providers, loading: false, error: null });
    } catch (err) {
      set({ loading: false, error: errorCodeOf(err) });
      throw err;
    }
  },

  save: async (input) => {
    set({ error: null });
    try {
      const saved = await saveProvider(input);
      const providers = await listProviders();
      set({ providers, error: null });
      return saved;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  remove: async (id) => {
    set({ error: null });
    try {
      await removeProvider(id);
      const providers = await listProviders();
      set({ providers, error: null });
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  setEnabled: async (id, enabled) => {
    set({ error: null });
    try {
      const updated = await setProviderEnabled(id, enabled);
      set((state) => ({
        providers: state.providers.map((item) => (item.id === updated.id ? updated : item)),
        error: null,
      }));
      return updated;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  test: async (input) => {
    try {
      const result = await testProvider(input);
      set({ error: null });
      return result;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  fetchModels: async (input) => {
    try {
      const models = await fetchProviderModels(input);
      set({ error: null });
      return models;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },
}));
