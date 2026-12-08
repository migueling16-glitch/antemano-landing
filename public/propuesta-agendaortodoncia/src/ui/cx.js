// Une clases condicionales: cx('btn', isActive && 'is-active', { 'btn--block': block }) → 'btn is-active btn--block'
export function cx(...args) {
  const out = [];
  for (const arg of args) {
    if (!arg) continue;
    if (typeof arg === 'string') out.push(arg);
    else if (Array.isArray(arg)) out.push(cx(...arg));
    else if (typeof arg === 'object') for (const [key, on] of Object.entries(arg)) if (on) out.push(key);
  }
  return out.filter(Boolean).join(' ');
}
