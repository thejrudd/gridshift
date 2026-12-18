// Provider and manager text always enters the DOM as text, never markup.
export function el(tag, ...children) {
  const node = document.createElement(tag);
  node.append(...children.filter(child => child != null));
  return node;
}

export function block(className, ...children) {
  const node = el('div', ...children);
  node.className = className;
  return node;
}

export function action(label, handler, primary = false) {
  const node = el('button', label);
  node.type = 'button';
  if (primary) node.className = 'primary';
  node.addEventListener('click', handler);
  return node;
}

export function link(text, href) {
  const node = el('a', text);
  node.href = href;
  return node;
}

export const row = (label, value) => block('row', el('span', label), value);
export const points = value => Number.isFinite(value) ? value.toFixed(2) : '–';
export const playerLabel = (slot, p) => el('span', el('b', slot), '  ', el('span', p?.name ?? 'Empty'),
  p && el('small', [p.position === slot ? null : p.position, p.detail].filter(Boolean).join(' · ')));

export async function request(url, options) {
  const response = await fetch(url, {
    cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(20000), ...options,
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error?.violations?.[0]?.message || data.error?.message || (typeof data.error === 'string' && data.error) || 'Could not load this view.');
    error.status = response.status;
    throw error;
  }
  return data;
}
