import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import { useSettingsStore } from '../stores/settingsStore';
import { PageHeader } from './PageHeader';
import { Sidebar } from './Sidebar';
import { getRouteTitleKey } from './routes';

export function AppShell() {
  const location = useLocation();
  const { t } = useT();
  const snapshot = useSettingsStore((s) => s.snapshot);
  if (snapshot && !snapshot.onboardingDone) {
    return <Navigate to="/onboarding" replace />;
  }
  return (
    <div className="app-frame">
      <div className="titlebar" aria-hidden="true" />
      <div className="app-shell">
        <Sidebar />
        <main className="app-main">
          <PageHeader title={t(getRouteTitleKey(location.pathname))} />
          <div className="page-scroll">
            <div className="page-content page-enter" key={location.pathname}>
              <Outlet />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
