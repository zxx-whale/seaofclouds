import { create } from 'zustand';
import {
  errorCodeOf,
  onPermissionRequested,
  respondPermission,
  type PermissionDto,
} from '../lib/ipc';

interface PermissionState {
  queue: PermissionDto[];
  busy: boolean;
  error: unknown;
  enqueue: (permission: PermissionDto) => void;
  respond: (allowed: boolean) => Promise<void>;
}

export const usePermissionStore = create<PermissionState>()((set, get) => ({
  queue: [],
  busy: false,
  error: null,

  enqueue: (permission) => {
    set((state) =>
      state.queue.some((item) => item.id === permission.id)
        ? state
        : { queue: [...state.queue, permission], error: null },
    );
  },

  respond: async (allowed) => {
    const current = get().queue[0];
    if (!current || get().busy) return;
    set({ busy: true, error: null });
    try {
      await respondPermission(current.id, allowed);
      set((state) => ({
        queue: state.queue.filter((item) => item.id !== current.id),
        busy: false,
      }));
    } catch (err) {
      if (errorCodeOf(err) === 'permission.notFound') {
        set((state) => ({
          queue: state.queue.filter((item) => item.id !== current.id),
          busy: false,
        }));
      } else {
        set({ busy: false, error: err });
      }
    }
  },
}));

// Subscribe during module load so requests replayed on did-finish-load are buffered
// before the first React commit mounts the dialog.
if (typeof window !== 'undefined') {
  onPermissionRequested((permission) => usePermissionStore.getState().enqueue(permission));
}
