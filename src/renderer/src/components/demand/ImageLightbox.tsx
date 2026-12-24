import { Button, Dialog } from '../ui';
import { useT } from '../../i18n/I18nProvider';

export interface ImageLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string;
  name: string;
}

export function ImageLightbox({ open, onOpenChange, src, name }: ImageLightboxProps) {
  const { t } = useT();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('demand.images.preview')}
      contentClassName="dialog-content--image"
      footer={
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          {t('demand.images.close')}
        </Button>
      }
    >
      <figure className="image-lightbox">
        <img className="image-lightbox-img" src={src} alt={name} />
        <figcaption className="image-lightbox-caption" title={name}>
          {name}
        </figcaption>
      </figure>
    </Dialog>
  );
}
