import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';

export function ErrorNotice({ error }: { error: unknown }) {
  const { t } = useT();
  if (!error) return null;
  const detail = apiErrorDetail(error);
  return (
    <div className="form-error" role="alert">
      <span>{apiErrorMessage(t, error)}</span>
      {detail ? <span className="form-error-detail">{detail}</span> : null}
    </div>
  );
}
