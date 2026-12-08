// Foto o marcador "papel de cal" (DISENO.md §5.5). Proporción fija (cero CLS al sustituir el marcador por la foto).
// En público el marcador nunca dice "foto pendiente"; con preview (?vista=previa) muestra el shotId del Anexo A.
import { html } from '../vendor.js';
import { cx } from './cx.js';

const RATIOS = { portrait: [4, 5], place: [3, 2], square: [1, 1] };

/**
 * @param {{
 *   kind?: 'portrait'|'place'|'square', alt: string, caption?: any, shotId?: string, preview?: boolean,
 *   src?: string, srcset?: string | { avif?: string, webp?: string }, sizes?: string,
 *   width?: number, height?: number, priority?: boolean, class?: string
 * }} props
 * - src: imagen de respaldo (<img>). srcset: cadena para el <img> u objeto con las variantes AVIF y WebP (<source>).
 * - priority: solo la imagen del primer pantallazo en escritorio (carga inmediata y fetchpriority="high"); el resto es lazy.
 * - caption: en lugares va abajo a la izquierda dentro del marco (dato real: "Consultorio · Barrio de Analco");
 *   en retratos va debajo del arco (la firma con nombre y cédula, regla de §1.2).
 */
export function Ph({
  kind = 'place', alt = '', caption, shotId, preview = false, src, srcset, sizes, width, height, priority = false, class: className,
}) {
  const k = RATIOS[kind] ? kind : 'place';
  const [rw, rh] = RATIOS[k];
  const w = Number(width) || rw * 240;
  const h = Number(height) || Math.round((w * rh) / rw);
  const outside = k === 'portrait' && caption;
  let frame;
  if (src) {
    const sets = srcset && typeof srcset === 'object' ? srcset : null;
    frame = html`<picture class=${cx('ph', `ph--${k}`, 'ph--photo', !outside && className)}>
      ${sets?.avif && html`<source type="image/avif" srcset=${sets.avif} sizes=${sizes} />`}
      ${sets?.webp && html`<source type="image/webp" srcset=${sets.webp} sizes=${sizes} />`}
      <img
        class="ph__img"
        src=${src}
        srcset=${typeof srcset === 'string' ? srcset : undefined}
        sizes=${sizes}
        alt=${alt}
        width=${w}
        height=${h}
        loading=${priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchpriority=${priority ? 'high' : undefined}
      />
      ${caption && !outside && html`<span class="ph__caption">${caption}</span>`}
    </picture>`;
  } else {
    frame = html`<div class=${cx('ph', `ph--${k}`, !outside && className)} role="img" aria-label=${alt}>
      ${k === 'portrait' && html`<span class="ph__mono" aria-hidden="true">JI</span>`}
      ${caption && !outside && html`<span class="ph__caption">${caption}</span>`}
      ${preview && shotId && html`<span class="ph__shot">${shotId}</span>`}
    </div>`;
  }
  if (!outside) return frame;
  return html`<figure class=${cx('ph-figure', className)}>
    ${frame}
    <figcaption class="ph__sign">${caption}</figcaption>
  </figure>`;
}
