import { useEffect, useRef, useState } from 'react';

export interface RangeSettingProps {
  label: string;
  hint?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
  onCommit: (value: number) => Promise<boolean>;
  onPreview?: (value: number) => void;
}

// 原生 range 滑块：拖动/键盘调整时实时预览（改 CSS 变量），250ms 防抖后保存；
// 松手/失焦立即 flush；保存失败回滚到 store 值并恢复 --fs-body。
export function RangeSetting({
  label,
  hint,
  min,
  max,
  step = 1,
  value,
  unit,
  onCommit,
  onPreview,
}: RangeSettingProps) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const valueRef = useRef(value);
  const committedRef = useRef(value);
  const timerRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const committingRef = useRef(false);
  const queuedRef = useRef<number | null>(null);

  useEffect(() => {
    valueRef.current = value;
    committedRef.current = value;
    // 外部值变化且当前没有待提交调整时同步本地 draft。
    if (!draggingRef.current && timerRef.current === null && !committingRef.current) {
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const applyPreview = (next: number) => {
    onPreview?.(next);
  };

  const commit = async (target: number): Promise<void> => {
    if (target === committedRef.current) return;
    if (committingRef.current) {
      queuedRef.current = target;
      return;
    }
    committingRef.current = true;
    let ok = false;
    try {
      ok = await onCommit(target);
    } catch {
      ok = false;
    }
    committingRef.current = false;
    if (ok) {
      committedRef.current = target;
      const queued = queuedRef.current;
      queuedRef.current = null;
      if (queued !== null && queued !== target) void commit(queued);
      return;
    }
    queuedRef.current = null;
    const fallback = valueRef.current;
    draftRef.current = fallback;
    setDraft(fallback);
    document.documentElement.style.setProperty('--fs-body', `${fallback}px`);
    applyPreview(fallback);
  };

  const scheduleCommit = () => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const target = draftRef.current;
      if (target !== committedRef.current) void commit(target);
    }, 250);
  };

  const flush = () => {
    clearTimer();
    const target = draftRef.current;
    if (target !== committedRef.current) void commit(target);
  };

  const handleChange = (next: number) => {
    draftRef.current = next;
    setDraft(next);
    applyPreview(next);
    if (draggingRef.current) {
      // 拖动中只实时预览，不写盘；松手时 flush 一次提交。
      clearTimer();
      return;
    }
    scheduleCommit();
  };

  const formatted = unit ? `${draft} ${unit}` : String(draft);

  return (
    <>
      <div className="range-setting">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={draft}
          aria-label={label}
          aria-valuetext={formatted}
          onChange={(event) => handleChange(Number(event.target.value))}
          onPointerDown={() => {
            draggingRef.current = true;
            clearTimer();
          }}
          onPointerUp={() => {
            draggingRef.current = false;
            flush();
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
            flush();
          }}
          onBlur={() => {
            draggingRef.current = false;
            flush();
          }}
        />
        <span className="range-setting-value">{formatted}</span>
      </div>
      {hint ? <p className="field-hint">{hint}</p> : null}
    </>
  );
}
