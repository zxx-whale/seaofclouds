import { create } from 'zustand';
import {
  addProject,
  checkProjectPaths,
  detectProjectGit,
  errorCodeOf,
  listProjects,
  removeProject,
  updateProject,
  type ProjectDto,
  type ProjectPatch,
} from '../lib/ipc';

interface ProjectState {
  projects: ProjectDto[];
  loading: boolean;
  error: string | null;
  refresh: (checkPaths?: boolean) => Promise<void>;
  add: (path: string) => Promise<ProjectDto>;
  update: (id: string, patch: ProjectPatch) => Promise<ProjectDto>;
  remove: (id: string) => Promise<void>;
  detectGit: (id: string) => Promise<string | null>;
}

export const useProjectStore = create<ProjectState>()((set, get) => ({
  projects: [],
  loading: false,
  error: null,

  refresh: async (checkPaths = true) => {
    set({ loading: true, error: null });
    try {
      const projects = checkPaths ? await checkProjectPaths() : await listProjects();
      set({ projects, loading: false, error: null });
    } catch (err) {
      set({ loading: false, error: errorCodeOf(err) });
      throw err;
    }
  },

  add: async (path) => {
    set({ error: null });
    try {
      const project = await addProject(path);
      await get().refresh(false);
      return project;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  update: async (id, patch) => {
    set({ error: null });
    try {
      const project = await updateProject(id, patch);
      await get().refresh(false);
      return project;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  remove: async (id) => {
    set({ error: null });
    try {
      await removeProject(id);
      await get().refresh(false);
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },

  detectGit: async (id) => {
    set({ error: null });
    try {
      const { branch } = await detectProjectGit(id);
      set((state) => ({
        projects: state.projects.map((project) =>
          project.id === id ? { ...project, gitBranch: branch } : project,
        ),
      }));
      return branch;
    } catch (err) {
      set({ error: errorCodeOf(err) });
      throw err;
    }
  },
}));
