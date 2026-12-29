import { Navigate, Route, Routes, HashRouter } from 'react-router-dom';
import { AgentsPage } from '../pages/agents/AgentsPage';
import { AutomationPage } from '../pages/automation/AutomationPage';
import { CachePage } from '../pages/cache/CachePage';
import { KnowledgePage } from '../pages/knowledge/KnowledgePage';
import { KnowledgeReaderPage } from '../pages/knowledge/KnowledgeReaderPage';
import { OnboardingPage } from '../pages/onboarding/OnboardingPage';
import { ProjectsPage } from '../pages/projects/ProjectsPage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { WorkflowPage } from '../pages/workflow/WorkflowPage';
import { AppShell } from './AppShell';

export function AppRouter() {
  return (
    <HashRouter>
      <Routes>
        <Route path="onboarding" element={<OnboardingPage />} />
        <Route path="reader" element={<KnowledgeReaderPage />} />
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/workflow" replace />} />
          <Route path="workflow" element={<WorkflowPage />} />
          <Route path="demands" element={<Navigate to="/workflow" replace />} />
          <Route path="automation" element={<AutomationPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="knowledge" element={<KnowledgePage />} />
          <Route path="cache" element={<CachePage />} />
          <Route path="usage" element={<Navigate to="/agents?tab=providers" replace />} />
          <Route path="balance" element={<Navigate to="/agents?tab=providers" replace />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/workflow" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
