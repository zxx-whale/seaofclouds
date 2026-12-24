import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface CollapsiblePanelProps {
  title: string;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function CollapsiblePanel({
  title,
  defaultOpen = true,
  onOpenChange,
  actions,
  children,
  className,
  bodyClassName,
}: CollapsiblePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const toggle = () => {
    const next = !open;
    setOpen(next);
    onOpenChange?.(next);
  };
  return (
    <div className={cn('collapsible-panel', className)}>
      <div className="collapsible-header">
        <button
          type="button"
          className="collapsible-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
        >
          <ChevronDown
            size={14}
            strokeWidth={1.5}
            aria-hidden="true"
            className={cn('collapsible-chevron', !open && 'collapsible-chevron--closed')}
          />
          <span>{title}</span>
        </button>
        {actions ? <div className="collapsible-actions">{actions}</div> : null}
      </div>
      {open ? (
        <div id={bodyId} className={cn('collapsible-body', bodyClassName)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
