import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import {
  Button,
  Dialog,
  ErrorNotice,
  Input,
  SegmentedControl,
  Select,
  Switch,
  useToast,
  type SelectOption,
} from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { BalanceSection } from '../../components/balance/BalanceSection';
import { NumberSetting } from '../../components/settings/NumberSetting';
import { UsageSection } from '../../components/usage/UsageSection';
import {
  apiErrorDetail,
  apiErrorMessage,
  errorMessageKey,
  getProviderEnvAvailable,
  providerModelsOf,
  type BalanceCurrency,
  type ProviderDto,
  type ProviderInputWithModels,
  type ProviderTestInputWithModels,
  type ProviderTestResult,
  type TFunction,
} from '../../lib/ipc';
import type { MessageKey } from '../../../../shared/i18n';
import { LLM_PROTOCOLS, providerPresets } from '../../../../shared/providerPresets';
import type { ProviderPreset } from '../../../../shared/types';
import { useProviderStore } from '../../stores/providerStore';
import { useSettingsStore } from '../../stores/settingsStore';

const PRESET_LABEL_KEY: Record<string, MessageKey> = {
  deepseek: 'providers.preset.deepseek',
  dashscope: 'providers.preset.dashscope',
  zhipu: 'providers.preset.zhipu',
  moonshot: 'providers.preset.moonshot',
  openai: 'providers.preset.openai',
  anthropic: 'providers.preset.anthropic',
  google: 'providers.preset.google',
  xai: 'providers.preset.xai',
  mistral: 'providers.preset.mistral',
  openrouter: 'providers.preset.openrouter',
  custom: 'providers.preset.custom',
};

const PROTOCOL_LABEL_KEY: Record<string, MessageKey> = {
  'openai-compatible': 'providers.protocol.openaiCompatible',
  'openai-responses': 'providers.protocol.openaiResponses',
  'anthropic-messages': 'providers.protocol.anthropicMessages',
  'google-gemini': 'providers.protocol.googleGemini',
};

const PROTOCOL_OPTIONS: readonly { value: string; labelKey: MessageKey }[] = LLM_PROTOCOLS.flatMap(
  (value) => {
    const labelKey = PROTOCOL_LABEL_KEY[value];
    return labelKey ? [{ value, labelKey }] : [];
  },
);

const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

type ProviderTab = 'preset' | 'custom';

interface ProviderForm {
  id?: string;
  tab: ProviderTab;
  presetId: string;
  providerId: string;
  kind: string;
  name: string;
  protocol: string;
  baseUrl: string;
  apiKey: string;
  models: string[];
  enabled: boolean;
  hasKey: boolean;
  maskedKey: string;
  currency: BalanceCurrency;
}

interface FormErrors {
  providerId?: MessageKey;
  name?: MessageKey;
  protocol?: MessageKey;
  baseUrl?: MessageKey;
}

function isCustomPreset(preset: ProviderPreset): boolean {
  return preset.id === 'custom' || preset.kind === 'custom';
}

function nonCustomPresets(): ProviderPreset[] {
  return providerPresets.filter((preset) => !isCustomPreset(preset));
}

function getPresetBaseUrl(preset: ProviderPreset): string {
  return preset.defaultBaseUrl ?? preset.baseUrl ?? '';
}

function resolvePresetLabel(t: TFunction, preset: ProviderPreset): string {
  const key = PRESET_LABEL_KEY[preset.id];
  return key ? t(key) : preset.name;
}

function resolveProtocolLabel(t: TFunction, protocol: string): string {
  const key = PROTOCOL_LABEL_KEY[protocol];
  return key ? t(key) : protocol;
}

function defaultPreset(): ProviderPreset | undefined {
  const presets = nonCustomPresets();
  return presets.find((preset) => preset.id === 'deepseek') ?? presets[0];
}

function buildFromPreset(t: TFunction, preset: ProviderPreset | undefined): ProviderForm {
  const target = preset ?? defaultPreset();
  return {
    id: undefined,
    tab: 'preset',
    presetId: target?.id ?? '',
    providerId: '',
    kind: target?.kind || 'cloud',
    name: target ? resolvePresetLabel(t, target) : '',
    protocol: target?.protocol ?? '',
    baseUrl: target ? getPresetBaseUrl(target) : '',
    apiKey: '',
    models: [],
    enabled: true,
    hasKey: false,
    maskedKey: '',
    currency: 'cny',
  };
}

function buildCustomForm(provider?: ProviderDto): ProviderForm {
  if (!provider) {
    return {
      id: undefined,
      tab: 'custom',
      presetId: 'custom',
      providerId: '',
      kind: 'custom',
      name: '',
      protocol: '',
      baseUrl: '',
      apiKey: '',
      models: [],
      enabled: true,
      hasKey: false,
      maskedKey: '',
      currency: 'cny',
    };
  }
  return {
    id: provider.id,
    tab: 'custom',
    presetId: 'custom',
    providerId: provider.id,
    kind: 'custom',
    name: provider.name,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    apiKey: '',
    models: providerModelsOf(provider),
    enabled: provider.enabled,
    hasKey: provider.hasKey,
    maskedKey: provider.maskedKey,
    currency: 'cny',
  };
}

function matchPresetId(provider: ProviderDto): string {
  const byUrl = nonCustomPresets().find((preset) => {
    const url = getPresetBaseUrl(preset);
    return url.length > 0 && url === provider.baseUrl;
  });
  if (byUrl) return byUrl.id;
  return defaultPreset()?.id ?? '';
}

function buildEditForm(t: TFunction, provider: ProviderDto): ProviderForm {
  if (provider.kind === 'custom') {
    return buildCustomForm(provider);
  }
  const preset = nonCustomPresets().find((item) => item.id === matchPresetId(provider));
  const base = buildFromPreset(t, preset);
  return {
    ...base,
    id: provider.id,
    presetId: preset?.id ?? base.presetId,
    kind: provider.kind || base.kind,
    name: provider.name,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    models: providerModelsOf(provider),
    enabled: provider.enabled,
    hasKey: provider.hasKey,
    maskedKey: provider.maskedKey,
  };
}

export function ProvidersPanel() {
  const { t } = useT();
  const { toast } = useToast();
  const providers = useProviderStore((s) => s.providers);
  const loading = useProviderStore((s) => s.loading);
  const load = useProviderStore((s) => s.load);
  const save = useProviderStore((s) => s.save);
  const remove = useProviderStore((s) => s.remove);
  const setEnabled = useProviderStore((s) => s.setEnabled);
  const test = useProviderStore((s) => s.test);
  const fetchModels = useProviderStore((s) => s.fetchModels);
  const settingsSnapshot = useSettingsStore((s) => s.snapshot);
  const updateSetting = useSettingsStore((s) => s.update);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ProviderForm>(() => buildFromPreset(t, defaultPreset()));
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<unknown>(null);
  const [testOutcome, setTestOutcome] = useState<ProviderTestResult | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<unknown>(null);
  const [modelsFetched, setModelsFetched] = useState(false);
  const [addModelOpen, setAddModelOpen] = useState(false);
  const [addModelValue, setAddModelValue] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [envAvailable, setEnvAvailable] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProviderDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [toggleBusyId, setToggleBusyId] = useState<string | null>(null);

  const presetList = useMemo(() => nonCustomPresets(), []);
  const activePreset = useMemo(
    () =>
      form.tab === 'preset'
        ? presetList.find((preset) => preset.id === form.presetId)
        : undefined,
    [form.tab, form.presetId, presetList],
  );
  const activeEnvKey = activePreset?.envKey;

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  const resetTransient = () => {
    setFormErrors({});
    setFormError(null);
    setTestOutcome(null);
    setAvailableModels([]);
    setModelsError(null);
    setModelsFetched(false);
    setAddModelOpen(false);
    setAddModelValue('');
    setAdvancedOpen(false);
    setEnvAvailable(null);
  };

  useEffect(() => {
    void load().catch((err) => {
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    if (!dialogOpen || !activeEnvKey) {
      setEnvAvailable(null);
      return;
    }
    let cancelled = false;
    setEnvAvailable(null);
    void getProviderEnvAvailable([activeEnvKey])
      .then((result) => {
        if (!cancelled) setEnvAvailable(Boolean(result[activeEnvKey]));
      })
      .catch(() => {
        if (!cancelled) setEnvAvailable(null);
      });
    return () => {
      cancelled = true;
    };
  }, [dialogOpen, activeEnvKey]);

  const openCreate = () => {
    setForm({
      ...buildFromPreset(t, defaultPreset()),
      currency: settingsSnapshot?.balance?.currency ?? 'cny',
    });
    resetTransient();
    setEditing(false);
    setDialogOpen(true);
  };

  const openEdit = (provider: ProviderDto) => {
    setForm({
      ...buildEditForm(t, provider),
      currency: settingsSnapshot?.balance?.currency ?? 'cny',
    });
    resetTransient();
    setEditing(true);
    setDialogOpen(true);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setEditing(false);
    setForm({
      ...buildFromPreset(t, defaultPreset()),
      currency: settingsSnapshot?.balance?.currency ?? 'cny',
    });
    resetTransient();
  };

  const patchForm = (patch: Partial<ProviderForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setTestOutcome(null);
    setFormError(null);
  };

  const clearError = (key: keyof FormErrors) => {
    setFormErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleTabChange = (nextTab: ProviderTab) => {
    if (nextTab === form.tab) return;
    setForm((prev) => {
      if (nextTab === 'custom') {
        const base = buildCustomForm();
        return {
          ...base,
          id: editing ? prev.id : undefined,
          apiKey: prev.apiKey,
          models: prev.models,
          enabled: prev.enabled,
          hasKey: prev.hasKey,
          maskedKey: prev.maskedKey,
          currency: prev.currency,
        };
      }
      const base = buildFromPreset(t, defaultPreset());
      return {
        ...base,
        id: editing ? prev.id : undefined,
        apiKey: prev.apiKey,
        models: prev.models,
        enabled: prev.enabled,
        hasKey: prev.hasKey,
        maskedKey: prev.maskedKey,
        currency: prev.currency,
      };
    });
    setFormErrors({});
    setFormError(null);
    setTestOutcome(null);
    setAvailableModels([]);
    setModelsError(null);
    setModelsFetched(false);
  };

  const handlePresetChange = (presetId: string) => {
    const preset = presetList.find((item) => item.id === presetId);
    if (!preset) return;
    setForm((prev) => ({
      ...buildFromPreset(t, preset),
      id: prev.id,
      hasKey: prev.hasKey,
      maskedKey: prev.maskedKey,
      enabled: prev.enabled,
      currency: prev.currency,
    }));
    setFormErrors({});
    setFormError(null);
    setTestOutcome(null);
    setAvailableModels([]);
    setModelsError(null);
    setModelsFetched(false);
  };

  const validateEndpoint = (): boolean => {
    const next: FormErrors = {};
    if (!form.protocol) next.protocol = 'providers.validation.protocolRequired';
    if (!form.baseUrl.trim()) next.baseUrl = 'providers.validation.baseUrlRequired';
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  const buildConnectionInput = (): ProviderTestInputWithModels => ({
    providerId: form.id,
    name: form.name.trim() || undefined,
    protocol: form.protocol,
    baseUrl: form.baseUrl.trim(),
    apiKey: form.apiKey.trim() || undefined,
  });

  const handleFetchModels = async () => {
    if (!validateEndpoint()) return;
    setFetching(true);
    setModelsError(null);
    setAvailableModels([]);
    setModelsFetched(false);
    try {
      const list = await fetchModels(buildConnectionInput());
      setAvailableModels(list);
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
      const result = await test({
        ...buildConnectionInput(),
        model: form.models[0],
        models: form.models,
      });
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

  const addModel = (raw: string) => {
    const model = raw.trim();
    if (!model) return;
    setForm((prev) =>
      prev.models.includes(model) ? prev : { ...prev, models: [...prev.models, model] },
    );
    setAddModelValue('');
  };

  const removeModel = (model: string) => {
    setForm((prev) => ({
      ...prev,
      models: prev.models.filter((item) => item !== model),
    }));
  };

  const handleSave = async () => {
    const errors: FormErrors = {};
    if (form.tab === 'custom' && !editing) {
      if (!form.providerId.trim()) {
        errors.providerId = 'providers.validation.providerIdRequired';
      } else if (!PROVIDER_ID_PATTERN.test(form.providerId.trim())) {
        errors.providerId = 'providers.validation.providerIdInvalid';
      }
    }
    if (!form.name.trim()) errors.name = 'providers.validation.nameRequired';
    if (!form.protocol) errors.protocol = 'providers.validation.protocolRequired';
    if (!form.baseUrl.trim()) errors.baseUrl = 'providers.validation.baseUrlRequired';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSaving(true);
    setFormError(null);
    try {
      const apiKey = form.apiKey.trim();
      const input: ProviderInputWithModels = {
        id: editing ? form.id : form.tab === 'custom' ? form.providerId.trim() : undefined,
        presetId: form.tab === 'preset' ? form.presetId : 'custom',
        name: form.name.trim(),
        kind: form.tab === 'preset' ? activePreset?.kind || 'cloud' : 'custom',
        protocol: form.protocol,
        baseUrl: form.baseUrl.trim(),
        apiKey: apiKey ? apiKey : undefined,
        model: form.models[0],
        models: form.models,
        enabled: form.enabled,
      };
      await save(input);
      toast({ title: t('providers.save.success') });
      closeDialog();
    } catch (err) {
      setFormError(err);
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleProvider = async (provider: ProviderDto, enabled: boolean) => {
    setToggleBusyId(provider.id);
    try {
      await setEnabled(provider.id, enabled);
      toast({ title: t('providers.enabled.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setToggleBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await remove(deleteTarget.id);
      toast({ title: t('providers.remove.success') });
    } catch (err) {
      notifyError(err);
    } finally {
      setDeleteBusy(false);
      setDeleteTarget(null);
    }
  };

  const presetOptions: SelectOption[] = presetList.map((preset) => ({
    value: preset.id,
    label: resolvePresetLabel(t, preset),
  }));

  const protocolOptions: SelectOption[] = [
    { value: '', label: t('providers.protocol.placeholder') },
    ...PROTOCOL_OPTIONS.map((item) => ({ value: item.value, label: t(item.labelKey) })),
  ];

  const currencyOptions: SelectOption[] = [
    { value: 'cny', label: t('balance.currency.cny') },
    { value: 'usd', label: t('balance.currency.usd') },
  ];

  const handleCurrencyChange = async (raw: string) => {
    const currency: BalanceCurrency = raw === 'usd' ? 'usd' : 'cny';
    setForm((prev) => ({ ...prev, currency }));
    try {
      await updateSetting({ balance: { currency } });
    } catch (err) {
      setForm((prev) => ({
        ...prev,
        currency: settingsSnapshot?.balance?.currency ?? 'cny',
      }));
      toast({
        title: t('errors.settings.updateFailed'),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    }
  };

  const canFetchModels =
    Boolean(form.protocol) && form.baseUrl.trim().length > 0 && !fetching && !saving && !testing;

  const apiKeyHint =
    form.tab === 'preset' && activeEnvKey
      ? t('providers.apiKey.envHint', { env: activeEnvKey })
      : form.hasKey
        ? t('providers.apiKey.keepHint')
        : undefined;

  const modelsSection = (
    <div className="models-section">
      <div className="models-header">
        <span className="field-label">{t('providers.models.title')}</span>
        <div className="models-actions">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleFetchModels()}
            disabled={!canFetchModels}
          >
            {fetching ? t('providers.fetchModels.loading') : t('providers.fetchModels')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            aria-expanded={addModelOpen}
            onClick={() => setAddModelOpen((prev) => !prev)}
          >
            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
            {t('providers.models.add')}
          </Button>
        </div>
      </div>
      {addModelOpen ? (
        <div className="model-add-row">
          <Input
            label={t('providers.models.addInputLabel')}
            placeholder={t('providers.models.addPlaceholder')}
            value={addModelValue}
            onChange={(event) => setAddModelValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addModel(addModelValue);
              }
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => addModel(addModelValue)}
            disabled={addModelValue.trim().length === 0}
          >
            {t('providers.models.addButton')}
          </Button>
        </div>
      ) : null}
      <ErrorNotice error={modelsError} />
      {availableModels.length > 0 ? (
        <ul className="fetched-model-list" aria-label={t('providers.model.fetchedLabel')}>
          {availableModels.map((model) => {
            const added = form.models.includes(model);
            return (
              <li key={model} className="fetched-model-row">
                <span className="fetched-model-name">{model}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={added}
                  onClick={() => addModel(model)}
                  aria-label={
                    added
                      ? t('providers.models.added')
                      : t('providers.models.selectAvailable', { model })
                  }
                >
                  {added ? (
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  {added ? t('providers.models.added') : t('common.add')}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : modelsFetched ? (
        <p className="field-hint">{t('providers.fetchModels.empty')}</p>
      ) : null}
      {form.models.length > 0 ? (
        <ul className="model-chip-list" aria-label={t('providers.models.selectedLabel')}>
          {form.models.map((model) => (
            <li key={model} className="model-chip">
              <span className="model-chip-text">{model}</span>
              <button
                type="button"
                className="icon-btn model-chip-remove"
                onClick={() => removeModel(model)}
                aria-label={t('providers.models.remove', { model })}
                title={t('providers.models.remove', { model })}
              >
                <X size={12} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="models-empty">{t('providers.models.emptyHint')}</p>
      )}
    </div>
  );

  const testOutcomeBlock = testOutcome ? (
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
  ) : null;

  const testButton = (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => void handleTest()}
      disabled={testing || saving || fetching}
    >
      {testing ? t('providers.test.running') : t('providers.test.button')}
    </Button>
  );

  const advancedSection = (
    <div className="advanced-section">
      <button
        type="button"
        className="advanced-toggle"
        aria-expanded={advancedOpen}
        onClick={() => setAdvancedOpen((prev) => !prev)}
      >
        <ChevronDown
          size={14}
          strokeWidth={1.5}
          className={advancedOpen ? 'advanced-chevron advanced-chevron--open' : 'advanced-chevron'}
          aria-hidden="true"
        />
        {t('providers.advanced.title')}
      </button>
      {advancedOpen ? (
        <div className="advanced-panel form-grid">
          {form.tab === 'preset' ? (
            <>
              <div className="field-with-action">
                <Input
                  label={t('providers.baseUrl.label')}
                  placeholder={t('providers.baseUrl.placeholder')}
                  value={form.baseUrl}
                  error={formErrors.baseUrl ? t(formErrors.baseUrl) : undefined}
                  onChange={(event) => {
                    patchForm({ baseUrl: event.target.value });
                    clearError('baseUrl');
                  }}
                />
                {testButton}
              </div>
              {testOutcomeBlock}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <section aria-label={t('agents.tabs.providers')}>
      <section className="section-card" aria-labelledby="providers-saved-title">
        <div className="section-card-header">
          <h2 id="providers-saved-title" className="section-card-title">
            {t('providers.list.title')}
          </h2>
          <Button
            size="sm"
            variant="primary"
            className="btn--icon"
            aria-label={t('providers.new')}
            title={t('providers.new')}
            onClick={openCreate}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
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
            {providers.map((provider) => {
              const models = providerModelsOf(provider);
              const toggleBusy = toggleBusyId === provider.id;
              return (
                <li key={provider.id} className="data-row">
                  <div className="data-row-main">
                    <div className="data-row-title-line">
                      <span className="data-row-title">{provider.name}</span>
                      <span className="tag">{resolveProtocolLabel(t, provider.protocol)}</span>
                      {models.map((model) => (
                        <span key={model} className="tag">
                          {model}
                        </span>
                      ))}
                    </div>
                    <p className="data-row-path" title={provider.baseUrl}>
                      {provider.baseUrl}
                    </p>
                  </div>
                  <div className="data-row-actions">
                    <Switch
                      checked={provider.enabled}
                      onCheckedChange={(checked) => void handleToggleProvider(provider, checked)}
                      disabled={toggleBusy}
                      aria-label={t('providers.enabled.toggleNamed', { name: provider.name })}
                    />
                    <Button size="sm" variant="ghost" onClick={() => openEdit(provider)}>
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
              );
            })}
          </ul>
        )}
      </section>

      <UsageSection />
      <BalanceSection />

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (open) {
            setDialogOpen(true);
          } else if (!saving) {
            closeDialog();
          }
        }}
        title={editing ? t('providers.form.title.edit') : t('providers.form.title.add')}
        contentClassName="dialog-content--wide"
        footer={
          <>
            <Button variant="secondary" onClick={closeDialog} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSave()}
              disabled={saving || testing || fetching}
            >
              {saving
                ? t('common.loading')
                : editing || form.tab === 'preset'
                  ? t('common.save')
                  : t('providers.create')}
            </Button>
          </>
        }
      >
        <div className="provider-dialog">
          <div className="provider-tabs">
            <SegmentedControl<ProviderTab>
              label={t('providers.tabs.label')}
              value={form.tab}
              options={[
                { value: 'preset', label: t('providers.tabs.preset') },
                { value: 'custom', label: t('providers.tabs.custom') },
              ]}
              onChange={handleTabChange}
            />
          </div>

          {form.tab === 'preset' ? (
            <div className="form-grid">
              <Select
                label={t('providers.preset.label')}
                value={form.presetId}
                options={presetOptions}
                onChange={(event) => handlePresetChange(event.target.value)}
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
              <div className="form-grid form-grid--tight">
                <Input
                  label={t('providers.apiKey.label')}
                  type="password"
                  autoComplete="off"
                  value={form.apiKey}
                  placeholder={form.hasKey ? form.maskedKey : undefined}
                  hint={apiKeyHint}
                  onChange={(event) => patchForm({ apiKey: event.target.value })}
                />
                {activeEnvKey && envAvailable === false ? (
                  <p className="field-warning" role="alert">
                    {t('providers.apiKey.envWarning', { env: activeEnvKey })}
                  </p>
                ) : null}
              </div>
              <p className="form-note">{t('providers.keyStorageNote')}</p>
              {modelsSection}
              {advancedSection}
            </div>
          ) : (
            <div className="form-grid">
              <div className="form-row">
                <Input
                  label={t('providers.providerId.label')}
                  value={form.providerId}
                  readOnly={editing}
                  aria-readonly={editing || undefined}
                  hint={t('providers.providerId.hint')}
                  error={formErrors.providerId ? t(formErrors.providerId) : undefined}
                  onChange={(event) => {
                    if (editing) return;
                    patchForm({ providerId: event.target.value });
                    clearError('providerId');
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
              <div className="form-grid form-grid--tight">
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
                <div className="field-with-action">
                  <Input
                    label={t('providers.baseUrl.label')}
                    placeholder={t('providers.baseUrl.placeholder')}
                    value={form.baseUrl}
                    error={formErrors.baseUrl ? t(formErrors.baseUrl) : undefined}
                    onChange={(event) => {
                      patchForm({ baseUrl: event.target.value });
                      clearError('baseUrl');
                    }}
                  />
                  {testButton}
                </div>
                {testOutcomeBlock}
              </div>
              <Input
                label={t('providers.apiKey.label')}
                type="password"
                autoComplete="off"
                value={form.apiKey}
                placeholder={form.hasKey ? form.maskedKey : undefined}
                hint={form.hasKey ? t('providers.apiKey.keepHint') : undefined}
                onChange={(event) => patchForm({ apiKey: event.target.value })}
              />
              <p className="form-note">{t('providers.keyStorageNote')}</p>
              {modelsSection}
            </div>
          )}

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.billing.threshold')}</span>
              <span className="settings-hint">{t('settings.billing.threshold.desc')}</span>
            </div>
            <NumberSetting
              label={t('settings.billing.threshold')}
              value={settingsSnapshot?.balance?.warnThreshold ?? 0}
              min={0}
              max={1e9}
              unit={t(form.currency === 'usd' ? 'balance.currency.usd' : 'balance.currency.cny')}
              invalidMessage={t('settings.billing.invalid')}
              onCommit={async (warnThreshold) => {
                try {
                  await updateSetting({ balance: { warnThreshold, currency: form.currency } });
                  return true;
                } catch (err) {
                  toast({
                    title: t('errors.settings.updateFailed'),
                    description: apiErrorDetail(err),
                    variant: 'error',
                  });
                  return false;
                }
              }}
            />
          </div>

          <div className="settings-row settings-row--stack">
            <Select
              label={t('settings.billing.currency')}
              value={form.currency}
              options={currencyOptions}
              hint={t('balance.currency.hint')}
              onChange={(event) => void handleCurrencyChange(event.target.value)}
            />
          </div>

          <ErrorNotice error={formError} />
        </div>
      </Dialog>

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
