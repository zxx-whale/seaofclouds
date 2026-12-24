import { useEffect, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { getDemandAttachment, type DemandImageDto } from '../../lib/ipc';
import { ImageLightbox } from './ImageLightbox';

// Module-level caches avoid repeated IPC reads when a demand re-renders or is
// opened again from the active/history views.
const attachmentCache = new Map<string, string>();
const failedCache = new Set<string>();

export interface DemandImagesProps {
  images: DemandImageDto[];
  className?: string;
}

export function DemandImages({ images, className }: DemandImagesProps) {
  const { t } = useT();
  const [tick, setTick] = useState(0);
  const [preview, setPreview] = useState<{ src: string; name: string } | null>(null);

  useEffect(() => {
    const pending = images.filter(
      (image) => !attachmentCache.has(image.id) && !failedCache.has(image.id),
    );
    if (pending.length === 0) return;
    let active = true;
    for (const image of pending) {
      void getDemandAttachment(image.id)
        .then((attachment) => {
          attachmentCache.set(image.id, attachment.dataUrl);
        })
        .catch(() => {
          failedCache.add(image.id);
        })
        .finally(() => {
          if (active) setTick((value) => value + 1);
        });
    }
    return () => {
      active = false;
    };
  }, [images, tick]);

  if (!images || images.length === 0) return null;

  return (
    <div className={cn('demand-images', className)}>
      <div className="demand-images-title">{t('demand.images.title')}</div>
      <ul className="image-thumb-list">
        {images.map((image) => {
          const src = attachmentCache.get(image.id);
          const failed = failedCache.has(image.id);
          return (
            <li key={image.id} className="image-thumb-item">
              <button
                type="button"
                className="image-thumb"
                disabled={!src}
                aria-label={t('demand.images.open', { name: image.name })}
                title={image.name}
                onClick={() => {
                  if (src) setPreview({ src, name: image.name });
                }}
              >
                {src ? (
                  <img src={src} alt={image.name} />
                ) : failed ? (
                  <span className="image-thumb-failed" aria-hidden="true">
                    !
                  </span>
                ) : (
                  <span className="spinner" aria-hidden="true" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ImageLightbox
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
        src={preview?.src ?? ''}
        name={preview?.name ?? ''}
      />
    </div>
  );
}
