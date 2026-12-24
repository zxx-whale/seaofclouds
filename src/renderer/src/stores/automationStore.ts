import { create } from 'zustand';
import {
  confirmAutomationFlow,
  errorCodeOf,
  getAutomationJobRuns,
  getAutomationMissed,
  getAutomationStatus,
  listAutomationJobs,
  listFlowRuns,
  listFlowTemplates,
  onAutomationUpdated,
  removeAutomationJob,
  removeFlowTemplate,
  resolveAutomationMissed,
  resumeAutomationFlow,
  runAutomationFlow,
  saveAutomationJob,
  saveFlowTemplate,
  setAutomationJobEnabled,
  type AutomationEvent,
  type AutomationStatus,
  type FlowRunDto,
  type FlowRunInput,
  type FlowTemplateDto,
  type FlowTemplateInput,
  type JobRunDto,
  type MissedInfo,
  type ScheduledJobDto,
  type ScheduledJobInput,
} from '../lib/ipc';

const EMPTY_MISSED: MissedInfo = { count: 0, jobs: [] };
const EMPTY_STATUS: AutomationStatus = { pausedAll: false, activeJobIds: [] };

interface AutomationState {
  jobs: ScheduledJobDto[];
  jobRuns: Record<string, JobRunDto[]>;
  templates: FlowTemplateDto[];
  flowRuns: FlowRunDto[];
  missed: MissedInfo;
  status: AutomationStatus;
  jobsLoading: boolean;
  templatesLoading: boolean;
  flowRunsLoading: boolean;
  error: string | null;
  start: () => () => void;
  refreshJobs: () => Promise<void>;
  refreshJobRuns: (jobId: string) => Promise<JobRunDto[]>;
  refreshTemplates: () => Promise<void>;
  refreshFlowRuns: () => Promise<void>;
  refreshMissed: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  saveJob: (input: ScheduledJobInput) => Promise<ScheduledJobDto>;
  removeJob: (id: string) => Promise<void>;
  setJobEnabled: (id: string, enabled: boolean) => Promise<ScheduledJobDto>;
  saveTemplate: (input: FlowTemplateInput) => Promise<FlowTemplateDto>;
  removeTemplate: (id: string) => Promise<void>;
  runFlow: (input: FlowRunInput) => Promise<FlowRunDto>;
  confirmFlow: (runId: string, allow: boolean) => Promise<FlowRunDto>;
  resumeFlow: (runId: string) => Promise<FlowRunDto>;
  resolveMissed: (run: boolean) => Promise<void>;
  handleEvent: (event: AutomationEvent) => Promise<void>;
}

function upsertRun(runs: FlowRunDto[], run: FlowRunDto): FlowRunDto[] {
  const exists = runs.some((item) => item.id === run.id);
  return exists ? runs.map((item) => (item.id === run.id ? run : item)) : [run, ...runs];
}

export const useAutomationStore = create<AutomationState>()((set, get) => ({
  jobs: [],
  jobRuns: {},
  templates: [],
  flowRuns: [],
  missed: EMPTY_MISSED,
  status: EMPTY_STATUS,
  jobsLoading: false,
  templatesLoading: false,
  flowRunsLoading: false,
  error: null,

  start: () => {
    const off = onAutomationUpdated((event) => {
      void get()
        .handleEvent(event)
        .catch(() => {});
    });
    void get()
      .refreshMissed()
      .catch(() => {});
    void get()
      .refreshStatus()
      .catch(() => {});
    return off;
  },

  handleEvent: async (event) => {
    switch (event.scope) {
      case 'jobs':
        await Promise.allSettled([get().refreshJobs(), get().refreshStatus()]);
        break;
      case 'jobRuns':
        if (event.jobId && get().jobRuns[event.jobId]) {
          await get().refreshJobRuns(event.jobId);
        }
        break;
      case 'templates':
        await get().refreshTemplates();
        break;
      case 'flows':
        await get().refreshFlowRuns();
        break;
      case 'missed':
        await get().refreshMissed();
        break;
      case 'status':
        await get().refreshStatus();
        break;
      default:
        break;
    }
  },

  refreshJobs: async () => {
    set({ jobsLoading: true, error: null });
    try {
      const jobs = await listAutomationJobs();
      set({ jobs, jobsLoading: false, error: null });
    } catch (err) {
      set({ jobsLoading: false, error: errorCodeOf(err) });
      throw err;
    }
  },

  refreshJobRuns: async (jobId) => {
    try {
      const runs = await getAutomationJobRuns(jobId);
      set((state) => ({ jobRuns: { ...state.jobRuns, [jobId]: runs }, error: null }));
      return runs;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  refreshTemplates: async () => {
    set({ templatesLoading: true, error: null });
    try {
      const templates = await listFlowTemplates();
      set({ templates, templatesLoading: false, error: null });
    } catch (err) {
      set({ templatesLoading: false, error: errorCodeOf(err) });
      throw err;
    }
  },

  refreshFlowRuns: async () => {
    set({ flowRunsLoading: true, error: null });
    try {
      const flowRuns = await listFlowRuns();
      set({ flowRuns, flowRunsLoading: false, error: null });
    } catch (err) {
      set({ flowRunsLoading: false, error: errorCodeOf(err) });
      throw err;
    }
  },

  refreshMissed: async () => {
    try {
      const missed = await getAutomationMissed();
      set({ missed, error: null });
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  refreshStatus: async () => {
    try {
      const status = await getAutomationStatus();
      set({ status, error: null });
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  saveJob: async (input) => {
    try {
      const job = await saveAutomationJob(input);
      set((state) => {
        const exists = state.jobs.some((item) => item.id === job.id);
        const jobs = exists
          ? state.jobs.map((item) => (item.id === job.id ? job : item))
          : [job, ...state.jobs];
        return { jobs, error: null };
      });
      return job;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  removeJob: async (id) => {
    try {
      await removeAutomationJob(id);
      set((state) => {
        const jobRuns = { ...state.jobRuns };
        delete jobRuns[id];
        return {
          jobs: state.jobs.filter((item) => item.id !== id),
          jobRuns,
          error: null,
        };
      });
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  setJobEnabled: async (id, enabled) => {
    try {
      const job = await setAutomationJobEnabled(id, enabled);
      set((state) => ({
        jobs: state.jobs.map((item) => (item.id === id ? job : item)),
        error: null,
      }));
      return job;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  saveTemplate: async (input) => {
    try {
      const template = await saveFlowTemplate(input);
      set((state) => {
        const exists = state.templates.some((item) => item.id === template.id);
        const templates = exists
          ? state.templates.map((item) => (item.id === template.id ? template : item))
          : [template, ...state.templates];
        return { templates, error: null };
      });
      return template;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  removeTemplate: async (id) => {
    try {
      await removeFlowTemplate(id);
      set((state) => ({
        templates: state.templates.filter((item) => item.id !== id),
        flowRuns: state.flowRuns.filter((run) => run.templateId !== id),
        error: null,
      }));
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  runFlow: async (input) => {
    try {
      const run = await runAutomationFlow(input);
      set((state) => ({ flowRuns: upsertRun(state.flowRuns, run), error: null }));
      return run;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  confirmFlow: async (runId, allow) => {
    try {
      const run = await confirmAutomationFlow(runId, allow);
      set((state) => ({ flowRuns: upsertRun(state.flowRuns, run), error: null }));
      return run;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  resumeFlow: async (runId) => {
    try {
      const run = await resumeAutomationFlow(runId);
      set((state) => ({ flowRuns: upsertRun(state.flowRuns, run), error: null }));
      return run;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  resolveMissed: async (run) => {
    try {
      await resolveAutomationMissed(run);
      set({ missed: EMPTY_MISSED, error: null });
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },
}));
