import { useT } from '../i18n/I18nProvider';
import { Dialog } from '../components/ui/Dialog';
import { useSettingsStore } from '../stores/settingsStore';
import type { MessageKey } from '../../../shared/i18n/types';

// 0.2.1 更新要点沿用原 settings.about.change.* 四个 key（文案由 Codex 同步为 0.2.1 内容）。
const ABOUT_CHANGE_KEYS: readonly MessageKey[] = [
  'settings.about.change.accent',
  'settings.about.change.dist',
  'settings.about.change.palette',
  'settings.about.change.commandPalette',
];

export interface AboutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AboutDialog({ open, onOpenChange }: AboutDialogProps) {
  const { t } = useT();
  const appVersion = useSettingsStore((s) => s.snapshot?.appVersion ?? '');
  const aboutLabel = t('menu.about');
  const dialogTitle = aboutLabel.toLowerCase().includes('seaofclouds')
    ? aboutLabel.replace(/…$/, '')
    : `${aboutLabel} seaofclouds`;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={dialogTitle}
    >
      <div className="settings-about">
        <p className="config-value">V{appVersion}</p>
        <ul className="settings-about-changes">
          {ABOUT_CHANGE_KEYS.map((key) => (
            <li key={key} className="form-note">
              {t(key)}
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
