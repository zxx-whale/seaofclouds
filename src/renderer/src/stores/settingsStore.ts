import { create } from 'zustand';
import {
  applySettingsSnapshot,
  getSettings,
  updateSettings,
  type AppSettings,
  type SettingsSnapshot,
} from '../lib/ipc';

interface SettingsState {
  snapshot: SettingsSnapshot | null;
  loading: boolean;
  error: string | null;
  initialize: () => Promise<void>;
  applySnapshot: (snap: SettingsSnapshot) => void;
  update: (patch: Partial<AppSettings>) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  snapshot: null,
  loading: false,
  error: null,

  initialize: async () => {
    if (get().loading) return;
    set({ loading: true, error: null });
    try {
      const snap = await getSettings();
      applySettingsSnapshot(snap);
      set({ snapshot: snap, loading: false, error: null });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'settings load failed',
      });
    }
  },

  applySnapshot: (snap) => {
    applySettingsSnapshot(snap);
    set({ snapshot: snap, error: null });
  },

  update: async (patch) => {
    const snap = await updateSettings(patch);
    applySettingsSnapshot(snap);
    set({ snapshot: snap, error: null });
  },
}));
