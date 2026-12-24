import { useEffect, useState } from 'react';
import { Button, Dialog, ErrorNotice, Input, Select, useToast, type SelectOption } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  apiErrorMessage,
  errorMessageKey,
  type ProviderDto,
  type ProviderInput,
  type ProviderTestInput,
  type ProviderTestResult,
  type TFunction,
} from '../../lib/ipc';
import type { MessageKey } from '../../../../shared/i18n';
import { providerPresets } from '../../../../shared/providerPresets';
import type { ProviderPreset } from '../../../../shared/types';
import { useProviderStore } from '../../stores/providerStore';

const PRESET_LABEL_KEY: Record<string, MessageKey> = {
  deepseek: 'providers.preset.deepseek',
  dashscope: 'providers.preset.dashscope',
  zhipu: 'providers.preset.zhipu',
  moonshot: 'providers.preset.moonshot',
  openai: 'providers.preset.openai',
  custom: 'providers.preset.custom',
};

interface ProviderForm {
  id?: string;
  presetId: string;
  kind: string;
  name: string;
  protocol: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  enabled: boolean;
  hasKey: boolean;
  maskedKey: string;
}

interface FormErrors {
  name?: MessageKey;
  protocol?: MessageKey;
  baseUrl?: MessageKey;
}

function isCustomPreset(preset: ProviderPreset): boolean {
  return preset.id === 'custom' || preset.kind === 'custom';
}

function getPresetBaseUrl(preset: ProviderPreset): string {
  const extended = preset as ProviderPreset & { defaultBaseUrl?: string };
  return extended.defaultBaseUrl ?? preset.baseUrl ?? '';
}

function resolvePresetLabel(t: TFunction, preset: ProviderPreset): string {
  const key = PRESET_LABEL_KEY[preset.id];
  return key ? t(key) : preset.name;
}

function defaultPreset(): ProviderPreset | undefined {
  return providerPresets.find((preset) => preset.id === 'deepseek') ?? providerPresets[0];
}

function buildFormFromPreset(t: TFunction, preset: ProviderPreset | undefined): ProviderForm {
  if (!preset) {
    return {
      id: undefined,
      presetId: 'custom',
      kind: 'custom',
      name: '',
      protocol: '',
      baseUrl: '',
      apiKey: '',
      model: '',
      enabled: true,
      hasKey: false,
      maskedKey: '',
    };
  }
  const custom = isCustomPreset(preset);
  return {
    id: undefined,
    presetId: preset.id,
    kind: preset.kind || (custom ? 'custom' : 'cloud'),
    name: custom ? '' : resolvePresetLabel(t, preset),
    protocol: custom ? '' : preset.protocol || 'openai-compatible',
    baseUrl: getPresetBaseUrl(preset),
    apiKey: '',
    model: preset.model ?? '',
    enabled: true,
    hasKey: false,
    maskedKey: '',
  };
}

function matchPresetId(provider: ProviderDto): string {
  const extended = provider as ProviderDto & { presetId?: string };
  if (extended.presetId && providerPresets.some((preset) => preset.id === extended.presetId)) {
    return extended.presetId;
  }
  if (provider.kind === 'custom') {
    return providerPresets.find(isCustomPreset)?.id ?? 'custom';
  }
  const byUrl = providerPresets.find((preset) => {
    const url = getPresetBaseUrl(preset);
    return url.length > 0 && url === provider.baseUrl;
  });
  if (byUrl) return byUrl.id;
  return providerPresets[0]?.id ?? 'custom';
}

export function ProvidersPanel() {
  const { t } = useT();
  const { toast } = useToast();
  const providers = useProviderStore((s) => s.providers);
  const loading = useProviderStore((s) => s.loading);
  const load = useProviderStore((s) => s.load);
  const save = useProviderStore((s) => s.save);
  const remove = useProviderStore((s) => s.remove);
  const test = useProviderStore((s) => s.test);
  const fetchModels = useProviderStore((s) => s.fetchModels);

  const [form, setForm] = useState<ProviderForm>(() => buildFormFromPreset(t, defaultPreset()));
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<unknown>(null);
  const [testOutcome, setTestOutcome] = useState<ProviderTestResult | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<unknown>(null);
  const [modelsFetched, setModelsFetched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProviderDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  const resetTransient = () => {
    setFormErrors({});
    setFormError(null);
    setTestOutcome(null);
    setModels([]);
    setModelsError(null);
    setModelsFetched(false);
  };

  const resetForm = () => {
    setForm(buildFormFromPreset(t, defaultPreset()));
    resetTransient();
  };

  useEffect(() => {
    void load().catch((err) => {
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const patchForm = (patch: Partial<ProviderForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setTestOutcome(null);
    setFormError(null);
  };

  const clearError = (key: keyof FormErrors) => {
    setFormErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handlePresetChange = (presetId: string) => {
    const preset = providerPresets.find((item) => item.id === presetId);
    setForm(buildFormFromPreset(t, preset));
    resetTransient();
  };

  const handleEdit = (provider: ProviderDto) => {
    setForm({
      id: provider.id,
      presetId: matchPresetId(provider),
      kind: provider.kind,
      name: provider.name,
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      apiKey: '',
      model: provider.model,
      enabled: provider.enabled,
      hasKey: provider.hasKey,
      maskedKey: provider.maskedKey,
    });
    resetTransient();
  };

  const validateEndpoint = (): boolean => {
    const next: FormErrors = {};
    if (!form.protocol) next.protocol = 'providers.validation.protocolRequired';
    if (!form.baseUrl.trim()) next.baseUrl = 'providers.validation.baseUrlRequired';
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  const buildTestInput = (): ProviderTestInput => ({
    providerId: form.id,
    name: form.name.trim() || undefined,
    protocol: form.protocol,
    baseUrl: form.baseUrl.trim(),
    apiKey: form.apiKey.trim() || undefined,
    model: form.model.trim() || undefined,
  });

  const handleFetchModels = async () => {
    if (!validateEndpoint()) return;
    setFetching(true);
    setModelsError(null);
    setModels([]);
    setModelsFetched(false);
    try {
      const list = await fetchModels(buildTestInput());
      setModels(list);
      setModelsFetched(true);
    } catch (err) {
      setModelsError(err);
      notifyError(err);
    } finally {
      setFetching(false);
    }
  };

  const handleTest = async () => {
    if (!validateEndpoint()) return;
    setTesting(true);
    setTestOutcome(null);
    setFormError(null);
    try {
      const result = await test(buildTestInput());
      setTestOutcome(result);
      if (result.ok) {
        toast({ title: t('provider.test.success') });
      } else {
        toast({
          title: t('errors.provider.testFailed'),
          description: result.error?.detail,
          variant: 'error',
        });
      }
    } catch (err) {
      setFormError(err);
      notifyError(err);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const errors: FormErrors = {};
    if (!form.name.trim()) errors.name = 'providers.validation.nameRequired';
    if (!form.protocol) errors.protocol = 'providers.validation.protocolRequired';
    if (!form.baseUrl.trim()) errors.baseUrl = 'providers.validation.baseUrlRequired';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSaving(true);
    setFormError(null);
    try {
      const apiKey = form.apiKey.trim();
      const input: ProviderInput = {
        id: form.id,
        presetId: form.presetId,
        name: form.name.trim(),
        kind: form.kind,
        protocol: form.protocol,
        baseUrl: form.baseUrl.trim(),
        apiKey: apiKey ? apiKey : undefined,
        model: form.model.trim() || undefined,
        enabled: form.enabled,
      };
      const saved = await save(input);
      toast({ title: t('providers.save.success') });
      setForm((prev) => ({
        ...prev,
        id: saved.id,
        presetId: matchPresetId(saved),
        kind: saved.kind,
        name: saved.name,
        protocol: saved.protocol,
        baseUrl: saved.baseUrl,
        model: saved.model,
        enabled: saved.enabled,
        hasKey: saved.hasKey,
        maskedKey: saved.maskedKey,
        apiKey: '',
      }));
      setFormErrors({});
      setTestOutcome(null);
    } catch (err) {
      setFormError(err);
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await remove(deleteTarget.id);
      toast({ title: t('providers.remove.success') });
      if (form.id === deleteTarget.id) resetForm();
    } catch (err) {
      notifyError(err);
    } finally {
      setDeleteBusy(false);
      setDeleteTarget(null);
    }
  };

  const presetOptions: SelectOption[] = providerPresets.map((preset) => ({
    value: preset.id,
    label: resolvePresetLabel(t, preset),
  }));

  const protocolOptions: SelectOption[] = [
    { value: '', label: t('providers.protocol.placeholder') },
    { value: 'openai-compatible', label: t('providers.protocol.openaiCompatible') },
  ];

  return (
    <section aria-label={t('agents.tabs.providers')}>
      <section className="section-card" aria-labelledby="providers-saved-title">
        <div className="section-card-header">
          <h2 id="providers-saved-title" className="section-card-title">
            {t('providers.list.title')}
          </h2>
          <Button size="sm" variant="secondary" onClick={resetForm}>
            {t('providers.new')}
          </Button>
        </div>
        {loading && providers.length === 0 ? (
          <p className="status-text" role="status">
            {t('common.loading')}
          </p>
        ) : providers.length === 0 ? (
          <p className="form-note">{t('providers.list.empty')}</p>
        ) : (
          <ul className="data-list">
            {providers.map((provider) => (
              <li key={provider.id} className="data-row">
                <div className="data-row-main">
                  <div className="data-row-title-line">
                    <span className="data-row-title">{provider.name}</span>
                    <span className="tag">{provider.protocol}</span>
                    {provider.model ? <span className="tag">{provider.model}</span> : null}
                  </div>
                  <p className="data-row-path" title={provider.baseUrl}>
                    {provider.baseUrl}
                  </p>
                  {provider.hasKey && provider.maskedKey ? (
                    <p className="data-row-meta">
                      <span>{t('providers.keyMasked', { masked: provider.maskedKey })}</span>
                    </p>
                  ) : null}
                </div>
                <div className="data-row-actions">
                  <Button size="sm" variant="ghost" onClick={() => handleEdit(provider)}>
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDeleteTarget(provider)}
                  >
                    {t('common.delete')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section-card" aria-labelledby="provider-form-title">
        <div className="section-card-header">
          <h2 id="provider-form-title" className="section-card-title">
            {form.id ? t('providers.form.title.edit') : t('providers.form.title.add')}
          </h2>
        </div>
        <div className="form-grid">
          <Select
            label={t('providers.preset.label')}
            value={form.presetId}
            options={presetOptions}
            onChange={(event) => handlePresetChange(event.target.value)}
          />
          <div className="form-row">
            <Select
              label={t('providers.protocol.label')}
              value={form.protocol}
              options={protocolOptions}
              error={formErrors.protocol ? t(formErrors.protocol) : undefined}
              onChange={(event) => {
                patchForm({ protocol: event.target.value });
                clearError('protocol');
              }}
            />
            <Input
              label={t('providers.name.label')}
              value={form.name}
              error={formErrors.name ? t(formErrors.name) : undefined}
              onChange={(event) => {
                patchForm({ name: event.target.value });
                clearError('name');
              }}
            />
          </div>
          <Input
            label={t('providers.baseUrl.label')}
            placeholder="https://api.deepseek.com/v1"
            value={form.baseUrl}
            error={formErrors.baseUrl ? t(formErrors.baseUrl) : undefined}
            onChange={(event) => {
              patchForm({ baseUrl: event.target.value });
              clearError('baseUrl');
            }}
          />
          <Input
            label={t('providers.apiKey.label')}
            type="password"
            autoComplete="off"
            value={form.apiKey}
            placeholder={form.hasKey ? form.maskedKey : undefined}
            hint={form.hasKey ? t('providers.apiKey.keepHint') : undefined}
            onChange={(event) => patchForm({ apiKey: event.target.value })}
          />
          <Input
            label={t('providers.model.label')}
            placeholder={t('providers.model.placeholder')}
            value={form.model}
            onChange={(event) => patchForm({ model: event.target.value })}
          />
          <div className="fetch-row">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleFetchModels()}
              disabled={fetching || saving || testing}
            >
              {fetching ? t('providers.fetchModels.loading') : t('providers.fetchModels')}
            </Button>
            {modelsFetched && models.length === 0 && !modelsError ? (
              <span className="field-hint">{t('providers.fetchModels.empty')}</span>
            ) : null}
          </div>
          {models.length > 0 ? (
            <Select
              label={t('providers.model.fetchedLabel')}
              value={models.includes(form.model) ? form.model : ''}
              options={[
                { value: '', label: t('providers.model.selectPlaceholder') },
                ...models.map((model) => ({ value: model, label: model })),
              ]}
              onChange={(event) => patchForm({ model: event.target.value })}
            />
          ) : null}
          <ErrorNotice error={modelsError} />
          <p className="form-note">{t('providers.keyStorageNote')}</p>
          <ErrorNotice error={formError} />
          {testOutcome ? (
            testOutcome.ok ? (
              <p className="inline-message inline-message--success" role="status">
                {t('provider.test.success')}
              </p>
            ) : (
              <div className="inline-message inline-message--error" role="alert">
                <p>{t(errorMessageKey(testOutcome.error?.code ?? ''))}</p>
                {testOutcome.error?.detail ? <p>{testOutcome.error.detail}</p> : null}
              </div>
            )
          ) : null}
          <div className="form-actions">
            <Button
              variant="secondary"
              onClick={() => void handleTest()}
              disabled={testing || saving}
            >
              {testing ? t('providers.test.running') : t('providers.test.button')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSave()}
              disabled={saving || testing}
            >
              {saving ? t('common.loading') : t('common.save')}
            </Button>
          </div>
        </div>
      </section>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleteTarget(null);
        }}
        title={t('providers.delete.title')}
        description={t('providers.remove.confirm')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteBusy}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void handleDelete()} disabled={deleteBusy}>
              {deleteBusy ? t('common.loading') : t('common.delete')}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <p className="config-value">{deleteTarget?.name}</p>
          <p className="data-row-path">{deleteTarget?.baseUrl}</p>
        </div>
      </Dialog>
    </section>
  );
}
