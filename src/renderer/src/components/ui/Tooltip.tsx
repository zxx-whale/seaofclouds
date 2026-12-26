import {
  cloneElement,
  isValidElement,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  className?: string;
}

// 轻量 tooltip：hover 与键盘 focus 都显示（7.9/5.2 要求不是仅 hover），
// Escape 关闭；气泡用 role="tooltip" 并通过 aria-describedby 关联触发元素。
export function Tooltip({ content, children, className }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);

  if (content === null || content === undefined || content === '') {
    return <>{children}</>;
  }

  const childProps =
    isValidElement<Record<string, unknown>>(children) ? children.props : undefined;
  const existingDescribedBy =
    typeof childProps?.['aria-describedby'] === 'string'
      ? childProps['aria-describedby']
      : undefined;
  const describedBy = open
    ? existingDescribedBy
      ? `${existingDescribedBy} ${id}`
      : id
    : existingDescribedBy;
  const trigger = isValidElement<Record<string, unknown>>(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        'aria-describedby': describedBy,
      })
    : children;

  return (
    <span
      className={cn('tooltip', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      {trigger}
      {open ? (
        <span id={id} role="tooltip" className="tooltip-bubble">
          {content}
        </span>
      ) : null}
    </span>
  );
}
