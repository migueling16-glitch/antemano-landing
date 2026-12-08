// Avatar de personas (leads, pacientes): foto si hay photoUrl; si no, iniciales sobre un color plano de los tokens.
// La marca del consultorio NO usa Avatar: usa BrandArch (Brand.js). El retrato del doctor usa Ph (Placeholder.js).
import { html, useState } from '../vendor.js';
import { cx } from './cx.js';
import { initials } from './format.js';

/** size en px. ring: borde blanco (para superponer sobre fondos). */
export function Avatar({ name = '', photoUrl, size = 40, ring = false, tone = 'brand', class: className }) {
  const [failed, setFailed] = useState(false);
  const style = `--avatar-size:${size}px`;
  if (photoUrl && !failed) {
    return html`<img class=${cx('avatar', ring && 'avatar--ring', className)} style=${style} src=${photoUrl} alt=${name} onError=${() => setFailed(true)} />`;
  }
  return html`<span class=${cx('avatar', `avatar--${tone}`, ring && 'avatar--ring', className)} style=${style} role="img" aria-label=${name}>
    <span class="avatar__initials">${initials(name)}</span>
  </span>`;
}
