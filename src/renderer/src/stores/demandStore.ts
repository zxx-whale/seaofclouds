import { create } from 'zustand';
import {
  abortDemand,
  acceptDemand,
  approveDemandPlan,
  cancelQueuedDemand,
  createDemand,
  errorCodeOf,
  getDemand,
  getDemandDiff,
  getDemandLogs,
  listDemands,
  onDemandLog,
  onDemandUpdated,
  rejectDemandAcceptance,
  rejectDemandPlan,
  retryDemand,
  rollbackDemand,
  type CreateDemandInput,
  type DemandDetail,
  type DemandDto,
  type DiffDto,
  type LogLine,
} from '../lib/ipc';

export const MAX_LOG_LINES = 2000;
const LOG_INITIAL_PAGE = 2000;
const LOG_EARLIER_PAGE = 500;

interface LogMeta {
  loaded: boolean;
  loading: boolean;
  loadingEarlier: boolean;
  hasMore: boolean;
  earlier: boolean;
}

const EMPTY_LOG_META: LogMeta = {
  loaded: false,
  loading: false,
  loadingEarlier: false,
  hasMore: false,
  earlier: false,
};

function mergeLogLines(existing: LogLine[] | undefined, incoming: LogLine[]): LogLine[] {
  const bySeq = new Map<number, LogLine>();
  for (const line of existing ?? []) bySeq.set(line.seq, line);
  for (const line of incoming) bySeq.set(line.seq, line);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

interface DemandState {
  demands: DemandDto[];
  loading: boolean;
  error: string | null;
  details: Record<string, DemandDetail>;
  detailLoading: Record<string, boolean>;
  detailErrors: Record<string, unknown>;
  logs: Record<string, LogLine[]>;
  logMeta: Record<string, LogMeta>;
  start: () => () => void;
  applyUpdated: (demand: DemandDto) => void;
  appendLogBatch: (attemptId: string, lines: LogLine[]) => void;
  refresh: () => Promise<void>;
  loadDetail: (id: string, force?: boolean) => Promise<void>;
  ensureLogs: (attemptId: string) => Promise<void>;
  loadEarlierLogs: (attemptId: string) => Promise<void>;
  create: (input: CreateDemandInput) => Promise<DemandDto>;
  approvePlan: (id: string) => Promise<DemandDto>;
  rejectPlan: (id: string, reason: string) => Promise<DemandDto>;
  abort: (id: string) => Promise<DemandDto>;
  retry: (id: string) => Promise<DemandDto>;
  cancelQueued: (id: string) => Promise<void>;
  accept: (id: string) => Promise<DemandDto>;
  rejectAcceptance: (id: string, reason: string) => Promise<DemandDto>;
  loadDiff: (id: string) => Promise<DiffDto>;
  rollback: (id: string) => Promise<DemandDto>;
}

export const useDemandStore = create<DemandState>()((set, get) => {
  const replaceDemand = (demand: DemandDto) => {
    set((state) => {
      const exists = state.demands.some((item) => item.id === demand.id);
      const demands = exists
        ? state.demands.map((item) => (item.id === demand.id ? demand : item))
        : [demand, ...state.demands];
      const cached = state.details[demand.id];
      const details = cached
        ? { ...state.details, [demand.id]: { ...cached, demand } }
        : state.details;
      return { demands, details, error: null };
    });
    if (get().details[demand.id]) {
      void get()
        .loadDetail(demand.id, true)
        .catch(() => {});
    }
  };

  const runOperation = async (operation: () => Promise<DemandDto>): Promise<DemandDto> => {
    try {
      const demand = await operation();
      replaceDemand(demand);
      return demand;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  };

  return {
    demands: [],
    loading: false,
    error: null,
    details: {},
    detailLoading: {},
    detailErrors: {},
    logs: {},
    logMeta: {},

    start: () => {
      const offUpdated = onDemandUpdated((demand) => get().applyUpdated(demand));
      const offLog = onDemandLog((payload) => get().appendLogBatch(payload.attemptId, payload.lines));
      return () => {
        offUpdated();
        offLog();
      };
    },

    applyUpdated: (demand) => {
      const state = get();
      const exists = state.demands.some((item) => item.id === demand.id);
      const demands = exists
        ? state.demands.map((item) => (item.id === demand.id ? demand : item))
        : [demand, ...state.demands];
      const cached = state.details[demand.id];
      const details = cached
        ? { ...state.details, [demand.id]: { ...cached, demand } }
        : state.details;
      set({ demands, details });
      if (cached) {
        void get()
          .loadDetail(demand.id, true)
          .catch(() => {});
      }
    },

    appendLogBatch: (attemptId, lines) => {
      if (lines.length === 0) return;
      set((state) => {
        const meta = state.logMeta[attemptId] ?? EMPTY_LOG_META;
        const merged = mergeLogLines(state.logs[attemptId], lines);
        // shortcut: live buffer caps at 2000 lines; explicit "load earlier" keeps up to 4000 while paused.
        const cap = meta.earlier ? MAX_LOG_LINES * 2 : MAX_LOG_LINES;
        const capped = merged.length > cap ? merged.slice(merged.length - cap) : merged;
        return { logs: { ...state.logs, [attemptId]: capped } };
      });
    },

    refresh: async () => {
      set({ loading: true, error: null });
      try {
        const demands = await listDemands();
        set({ demands, loading: false, error: null });
      } catch (err) {
        set({ loading: false, error: errorCodeOf(err) });
        throw err;
      }
    },

    loadDetail: async (id, force = false) => {
      const state = get();
      if (state.detailLoading[id] && !force) return;
      set((current) => ({
        detailLoading: { ...current.detailLoading, [id]: true },
        detailErrors: { ...current.detailErrors, [id]: undefined },
      }));
      try {
        const detail = await getDemand(id);
        set((current) => ({
          details: { ...current.details, [id]: detail },
          detailLoading: { ...current.detailLoading, [id]: false },
          detailErrors: { ...current.detailErrors, [id]: undefined },
        }));
      } catch (err) {
        set((current) => ({
          detailLoading: { ...current.detailLoading, [id]: false },
          detailErrors: { ...current.detailErrors, [id]: err },
          error: errorCodeOf(err),
        }));
        throw err;
      }
    },

    ensureLogs: async (attemptId) => {
      const meta = get().logMeta[attemptId];
      if (meta?.loaded || meta?.loading) return;
      set((state) => ({
        logMeta: {
          ...state.logMeta,
          [attemptId]: { ...EMPTY_LOG_META, loading: true },
        },
      }));
      try {
        const fetched = await getDemandLogs(attemptId);
        set((state) => {
          const merged = mergeLogLines(state.logs[attemptId], fetched);
          const capped =
            merged.length > MAX_LOG_LINES ? merged.slice(merged.length - MAX_LOG_LINES) : merged;
          return {
            logs: { ...state.logs, [attemptId]: capped },
            logMeta: {
              ...state.logMeta,
              [attemptId]: {
                loaded: true,
                loading: false,
                loadingEarlier: false,
                hasMore: fetched.length >= LOG_INITIAL_PAGE,
                earlier: false,
              },
            },
          };
        });
      } catch (err) {
        set((state) => ({
          logMeta: { ...state.logMeta, [attemptId]: EMPTY_LOG_META },
          error: errorCodeOf(err),
        }));
        throw err;
      }
    },

    loadEarlierLogs: async (attemptId) => {
      const state = get();
      if (state.logMeta[attemptId]?.loadingEarlier) return;
      const existing = state.logs[attemptId] ?? [];
      const firstSeq = existing[0]?.seq;
      if (firstSeq === undefined) return;
      set((current) => ({
        logMeta: {
          ...current.logMeta,
          [attemptId]: { ...(current.logMeta[attemptId] ?? EMPTY_LOG_META), loadingEarlier: true },
        },
      }));
      try {
        const fetched = await getDemandLogs(attemptId, {
          beforeSeq: firstSeq,
          limit: LOG_EARLIER_PAGE,
        });
        set((current) => {
          const merged = mergeLogLines(current.logs[attemptId], fetched);
          const cap = MAX_LOG_LINES * 2;
          const capped = merged.length > cap ? merged.slice(-cap) : merged;
          return {
            logs: { ...current.logs, [attemptId]: capped },
            logMeta: {
              ...current.logMeta,
              [attemptId]: {
                loaded: true,
                loading: false,
                loadingEarlier: false,
                hasMore: fetched.length >= LOG_EARLIER_PAGE,
                earlier: true,
              },
            },
          };
        });
      } catch (err) {
        set((current) => ({
          logMeta: {
            ...current.logMeta,
            [attemptId]: { ...(current.logMeta[attemptId] ?? EMPTY_LOG_META), loadingEarlier: false },
          },
          error: errorCodeOf(err),
        }));
        throw err;
      }
    },

    create: async (input) => {
      try {
        const demand = await createDemand(input);
        set((state) => ({
          demands: [demand, ...state.demands.filter((item) => item.id !== demand.id)],
          error: null,
        }));
        return demand;
      } catch (err) {
        set({ error: errorCodeOf(err) });
        throw err;
      }
    },

    approvePlan: (id) => runOperation(() => approveDemandPlan(id)),
    rejectPlan: (id, reason) => runOperation(() => rejectDemandPlan(id, reason)),
    abort: (id) => runOperation(() => abortDemand(id)),
    retry: (id) => runOperation(() => retryDemand(id)),
    accept: (id) => runOperation(() => acceptDemand(id)),
    rejectAcceptance: (id, reason) => runOperation(() => rejectDemandAcceptance(id, reason)),

    cancelQueued: async (id) => {
      try {
        await cancelQueuedDemand(id);
        set((state) => {
          const demands = state.demands.filter((item) => item.id !== id);
          const details = { ...state.details };
          delete details[id];
          const detailErrors = { ...state.detailErrors };
          delete detailErrors[id];
          return { demands, details, detailErrors, error: null };
        });
      } catch (err) {
        set({ error: errorCodeOf(err) });
        throw err;
      }
    },

    loadDiff: async (id) => {
      try {
        const diff = await getDemandDiff(id);
        set((state) => {
          const cached = state.details[id];
          if (!cached) return { error: null };
          return {
            details: { ...state.details, [id]: { ...cached, diff } },
            error: null,
          };
        });
        return diff;
      } catch (err) {
        set({ error: errorCodeOf(err) });
        throw err;
      }
    },

    rollback: (id) => runOperation(() => rollbackDemand(id)),
  };
});
