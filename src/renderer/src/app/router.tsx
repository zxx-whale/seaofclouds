import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import { AgentsPage } from '../pages/agents/AgentsPage';
import { AutomationPage } from '../pages/automation/AutomationPage';
import { CachePage } from '../pages/cache/CachePage';
import { OnboardingPage } from '../pages/onboarding/OnboardingPage';
import { ProjectsPage } from '../pages/projects/ProjectsPage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { WorkflowPage } from '../pages/workflow/WorkflowPage';
import { AppShell } from './AppShell';

const UsagePage = lazy(() =>
  import('../pages/usage/UsagePage').then((module) => ({ default: module.UsagePage })),
);
const BalancePage = lazy(() =>
  import('../pages/balance/BalancePage').then((module) => ({ default: module.BalancePage })),
);

function RouteFallback() {
  const { t } = useT();
  return (
    <p className="status-text page-status" role="status">
      {t('common.loading')}
    </p>
  );
}

export function AppRouter() {
  return (
    <HashRouter>
      <Routes>
        <Route path="onboarding" element={<OnboardingPage />} />
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/workflow" replace />} />
          <Route path="workflow" element={<WorkflowPage />} />
          <Route path="demands" element={<Navigate to="/workflow" replace />} />
          <Route path="automation" element={<AutomationPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="cache" element={<CachePage />} />
          <Route
            path="usage"
            element={
              <Suspense fallback={<RouteFallback />}>
                <UsagePage />
              </Suspense>
            }
          />
          <Route
            path="balance"
            element={
              <Suspense fallback={<RouteFallback />}>
                <BalancePage />
              </Suspense>
            }
          />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/workflow" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
