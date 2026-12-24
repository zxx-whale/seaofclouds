import gsap from 'gsap';
import DrawSVGPlugin from 'gsap/DrawSVGPlugin';
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

try {
  gsap.registerPlugin(DrawSVGPlugin);
} catch {
  // Plugin registration failure is non-fatal: charts stay fully visible.
}

export interface ChartRevealProps {
  label: string;
  className?: string;
  children: ReactNode;
}

/**
 * Plays a one-shot GSAP DrawSVG reveal on the first chart draw only.
 * Skips when the user prefers reduced motion or when the plugin is
 * unavailable; paths are never hidden up front, so any failure leaves the
 * chart visible. A MutationObserver waits for recharts' lazily measured
 * line paths to mount.
 */
export function ChartReveal({ label, className, children }: ChartRevealProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const playedRef = useRef(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || !DrawSVGPlugin) {
      playedRef.current = true;
      return;
    }

    let active = true;
    let completed = false;
    let ctx: ReturnType<typeof gsap.context> | undefined;
    let observer: MutationObserver | undefined;

    const play = (): boolean => {
      if (playedRef.current || !active) return true;
      const paths = Array.from(root.querySelectorAll<SVGPathElement>('.recharts-line-curve'));
      if (paths.length === 0) return false;
      playedRef.current = true;
      try {
        ctx = gsap.context(() => {
          gsap.fromTo(
            paths,
            { drawSVG: '0% 0%' },
            {
              drawSVG: '0% 100%',
              duration: 0.5,
              stagger: 0.04,
              ease: 'power2.out',
              onComplete: () => {
                completed = true;
                gsap.set(paths, { clearProps: 'strokeDasharray,strokeDashoffset' });
              },
            },
          );
        }, root);
      } catch {
        // Leave the chart exactly as rendered (visible).
      }
      return true;
    };

    if (!play()) {
      observer = new MutationObserver(() => {
        if (play()) observer?.disconnect();
      });
      observer.observe(root, { childList: true, subtree: true });
    }

    return () => {
      active = false;
      observer?.disconnect();
      ctx?.revert();
      // StrictMode dev remount (or an interrupted first draw) may replay once.
      if (!completed) playedRef.current = false;
    };
  }, []);

  return (
    <div ref={rootRef} className={cn('chart-reveal', className)} role="img" aria-label={label}>
      {children}
    </div>
  );
}
