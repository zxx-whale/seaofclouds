import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, ErrorNotice, useToast } from '../ui';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage, type ModelPriceDto } from '../../lib/ipc';
import { useBillingStore } from '../../stores/billingStore';

interface PriceRow {
  key: string;
  model: string;
  input: string;
  output: string;
  cached: string;
}

let rowSeq = 0;
function nextRowKey(): string {
  rowSeq += 1;
  return `price-row-${rowSeq}`;
}

function toRow(price: ModelPriceDto): PriceRow {
  return {
    key: nextRowKey(),
    model: price.model,
    input: String(price.input),
    output: String(price.output),
    cached: String(price.cached ?? 0),
  };
}

function parsePrice(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

export function ModelPricesEditor() {
  const { t } = useT();
  const { toast } = useToast();
  const prices = useBillingStore((s) => s.prices);
  const pricesLoading = useBillingStore((s) => s.pricesLoading);
  const pricesError = useBillingStore((s) => s.pricesError);
  const loadPrices = useBillingStore((s) => s.loadPrices);
  const savePrices = useBillingStore((s) => s.savePrices);

  const [rows, setRows] = useState<PriceRow[]>([]);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);

  useEffect(() => {
    void loadPrices();
  }, [loadPrices]);

  useEffect(() => {
    if (dirtyRef.current) return;
    setRows(prices.map(toRow));
  }, [prices]);

  const updateRow = (key: string, field: 'model' | 'input' | 'output' | 'cached', value: string) => {
    dirtyRef.current = true;
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  };

  const addRow = () => {
    dirtyRef.current = true;
    setRows((prev) => [
      ...prev,
      { key: nextRowKey(), model: '', input: '', output: '', cached: '' },
    ]);
  };

  const removeRow = (key: string) => {
    dirtyRef.current = true;
    setRows((prev) => prev.filter((row) => row.key !== key));
  };

  const handleSave = async () => {
    if (saving) return;
    const list: ModelPriceDto[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const model = row.model.trim();
      const input = parsePrice(row.input);
      const output = parsePrice(row.output);
      const cached = row.cached.trim() === '' ? 0 : parsePrice(row.cached);
      const duplicate = seen.has(model.toLowerCase());
      if (!model || input === null || output === null || cached === null || duplicate) {
        toast({ title: t('settings.billing.invalid'), variant: 'error' });
        return;
      }
      seen.add(model.toLowerCase());
      list.push({ model, input, output, cached });
    }
    setSaving(true);
    try {
      dirtyRef.current = false;
      await savePrices(list);
      toast({ title: t('settings.billing.saved') });
    } catch (err) {
      dirtyRef.current = true;
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="model-prices">
      <div className="model-prices-head">
        <span className="settings-label">{t('settings.billing.prices.title')}</span>
        <span className="settings-hint">{t('settings.billing.prices.desc')}</span>
      </div>

      {pricesError ? <ErrorNotice error={pricesError} /> : null}

      {rows.length === 0 ? (
        pricesLoading ? (
          <p className="status-text model-prices-empty">{t('common.loading')}</p>
        ) : (
          <p className="settings-hint model-prices-empty">{t('settings.billing.empty')}</p>
        )
      ) : (
        <div className="model-prices-table">
          <div className="model-prices-row model-prices-row--head" aria-hidden="true">
            <span>{t('settings.billing.model')}</span>
            <span>{t('settings.billing.input')}</span>
            <span>{t('settings.billing.output')}</span>
            <span>{t('settings.billing.cached')}</span>
            <span />
          </div>
          {rows.map((row) => {
            const modelLabel = t('settings.billing.remove', { model: row.model.trim() || '—' });
            return (
              <div className="model-prices-row" key={row.key}>
                <input
                  type="text"
                  className="field-control model-prices-input"
                  value={row.model}
                  placeholder={t('settings.billing.model')}
                  aria-label={t('settings.billing.model')}
                  onChange={(event) => updateRow(row.key, 'model', event.target.value)}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  className="field-control model-prices-input model-prices-input--num"
                  value={row.input}
                  placeholder="0"
                  aria-label={t('settings.billing.input')}
                  onChange={(event) => updateRow(row.key, 'input', event.target.value)}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  className="field-control model-prices-input model-prices-input--num"
                  value={row.output}
                  placeholder="0"
                  aria-label={t('settings.billing.output')}
                  onChange={(event) => updateRow(row.key, 'output', event.target.value)}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  className="field-control model-prices-input model-prices-input--num"
                  value={row.cached}
                  placeholder="0"
                  aria-label={t('settings.billing.cached')}
                  onChange={(event) => updateRow(row.key, 'cached', event.target.value)}
                />
                <button
                  type="button"
                  className="icon-btn model-prices-remove"
                  title={modelLabel}
                  aria-label={modelLabel}
                  onClick={() => removeRow(row.key)}
                >
                  <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="model-prices-actions">
        <Button variant="secondary" size="sm" onClick={addRow}>
          <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
          {t('settings.billing.add')}
        </Button>
        <Button variant="primary" size="sm" disabled={saving || pricesLoading} onClick={() => void handleSave()}>
          {t('settings.billing.save')}
        </Button>
      </div>
    </div>
  );
}
