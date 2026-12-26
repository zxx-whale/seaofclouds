import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { CommandPalette } from '../components/CommandPalette';
import { useT } from '../i18n/I18nProvider';
import { useSettingsStore } from '../stores/settingsStore';
import { PageHeader } from './PageHeader';
import { Sidebar } from './Sidebar';
import { TopMenuBar } from './TopMenuBar';
import { getRouteTitleKey, shouldHidePageHeader } from './routes';

export function AppShell() {
  const location = useLocation();
  const { t } = useT();
  const snapshot = useSettingsStore((s) => s.snapshot);
  if (snapshot && !snapshot.onboardingDone) {
    return <Navigate to="/onboarding" replace />;
  }
  return (
    <div className="app-frame">
      <div className="titlebar">
        <TopMenuBar />
      </div>
      <div className="app-shell">
        <Sidebar />
        <main className="app-main">
          {shouldHidePageHeader(location.pathname) ? null : (
            <PageHeader title={t(getRouteTitleKey(location.pathname))} />
          )}
          <div className="page-scroll">
            <div className="page-content page-enter" key={location.pathname}>
              <Outlet />
            </div>
          </div>
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
