export const GROUP_TOOLTIP_MS = 500;

const clusters = [
  'table', 'ul', 'ol', 'nav', '[role=table]', '[role=list]', '[role=grid]',
  '[role=toolbar]', '[role=tablist]', '[role=group]', '[role=menu]', '[role=radiogroup]',
  '.sidebar-footer', '.sidebar-actions', '.companion-player-row',
].join(',');

export function isTooltipGroup(target, selector = '[title]:not([title=""])') {
  const override = target.closest('[data-tooltip-group],[data-tooltip-standalone]');
  if (override) return override.hasAttribute('data-tooltip-group');

  // Look for a peer, not a second title nested inside the same trigger.
  // Avoid treating all the hints in a page or dialog as one group.
  const hasPeer = container => {
    for (const item of container.querySelectorAll(selector)) {
      if (item === target || item.contains(target) || target.contains(item)) continue;
      if (!item.closest('[data-tooltip-standalone]')) return true;
    }
    return false;
  };
  const group = target.closest(clusters);
  if (group && hasPeer(group)) return true;
  let parent = target.parentElement;
  for (let level = 0; parent && level < 2; level++, parent = parent.parentElement) {
    if (parent.matches('body,main,#root,article,section,dialog,[role=dialog],[role=main]')) break;
    if (hasPeer(parent)) return true;
  }
  return false;
}
