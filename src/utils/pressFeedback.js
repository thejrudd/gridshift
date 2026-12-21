// One delegated listener covers lazy routes and portals. Never synthesize clicks,
// capture a pointer, or suppress native focus, scrolling or activation.
const controls = [
  'button', 'a[href]', 'summary', 'select', 'label[for]', 'input:is([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=image])',
  ...['button', 'link', 'tab', 'switch', 'option', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'checkbox', 'radio', 'treeitem'].map(role => '[role="' + role + '"]'),
  '[data-press]', '[data-clickable="true"]', 'tr.is-interactive', '[role=row].is-interactive',
].join(',');
const disabled = ':disabled,[aria-disabled=true],[inert],.is-disabled,[data-press=none]';
const rows = 'tr,summary,.tab-item,[role=tablist] > button,[role=tab],[role=row],[role=option],[role^=menuitem],[data-press=row],.sidebar-nav-item,.companion-player-row';

function surface(event) {
  for (const node of event.composedPath()) {
    if (!(node instanceof Element)) continue;
    if (node.matches('[contenteditable=true],textarea,[role=slider],[draggable=true],[data-press=none]')) return;
    // A dialog panel is focusable (tabindex=-1) and React gives it an onclick, so the legacy
    // check below would press the whole dialog. A dialog is never a press target.
    if (node.matches('[role=dialog],[role=alertdialog],[aria-modal=true]')) return;
    const semantic = node.matches(controls);
    if (!semantic && node.matches('input')) return;
    // Some legacy table rows and sortable headers only have a click handler.
    // tabindex=-1 marks a focus target (a panel, a heading, main), not a control.
    if (!semantic && !(node.onclick && node.matches('tr,td,th,li,[tabindex]:not([tabindex="-1"]),.is-interactive,[style*="cursor: pointer"],.cursor-pointer'))) continue;
    if (node.closest(disabled)) return;
    if (node instanceof HTMLLabelElement && !node.control?.matches('input:is([type=radio],[type=checkbox],[type=file]):enabled')) return;
    // The transparent primary action covers a whole player row. A separate
    // trade or team button inside that row keeps its own independent feedback.
    if (node.matches('.companion-player-row__primary-action')) {
      return node.closest('.companion-player-row') ?? node;
    }
    return node;
  }
}

function kind(node) {
  if (node.dataset.press === 'button') return 'button';
  if (node.matches(rows) || /(?:^|[-_\s])(row|tab)(?:$|\s|--)/.test(node.getAttribute('class') ?? '')) return 'row';
  return 'button';
}

export function installPressFeedback() {
  const listeners = new AbortController();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new WeakMap();
  let active;
  function listen(target, name, handler) {
    target.addEventListener(name, handler, { capture: true, passive: true, signal: listeners.signal });
  }

  function release(cancel = false) {
    if (!active) return;
    const { node, effect } = active;
    active = null;
    delete node.dataset.pressing;
    if (cancel || motion.matches || !node.isConnected) {
      effect.cancel();
      return;
    }
    // Complete even a quick tap, then return over 140 ms. A second press
    // on the same target replaces this animation instead of stacking it.
    const unwind = () => {
      if (animations.get(node) !== effect) return;
      effect.onfinish = () => effect.cancel();
      effect.playbackRate = -65 / 140;
      effect.play();
    };
    if (effect.playState === 'finished') unwind();
    else effect.onfinish = unwind;
  }

  function begin(event, input) {
    const node = surface(event);
    if (!node || !node.animate) return;
    release(true);
    animations.get(node)?.cancel();
    const type = kind(node);
    const dark = document.documentElement.classList.contains('dark');
    const shade = dark ? 'rgb(255 255 255 / 11%)' : 'rgb(0 0 0 / 12%)';
    // Add to the existing shadow and individual transforms. This retains
    // focus rings and positioning transforms on floating controls.
    const start = { boxShadow: 'inset 0 0 0 100vmax transparent, inset 0 1px 3px transparent' };
    const end = { boxShadow: 'inset 0 0 0 100vmax ' + shade + ', inset 0 1px 3px rgb(0 0 0 / 14%)' };
    if (node instanceof SVGElement) {
      delete start.boxShadow;
      delete end.boxShadow;
      start.opacity = 1;
      end.opacity = 0.72;
    }
    // Keep the outer edge of a target hittable when a tap starts there.
    const bounds = node.getBoundingClientRect();
    const edge = input.pointer != null && (input.x - bounds.left < bounds.width * .015 + 1
      || bounds.right - input.x < bounds.width * .015 + 1 || input.y - bounds.top < bounds.height * .015 + 2
      || bounds.bottom - input.y < bounds.height * .015 + 1);
    if (!motion.matches && !edge) {
      start.translate = '0px 0px';
      end.translate = '0px 1px';
      if (type === 'button' && !(node instanceof SVGElement)) {
        start.scale = '1';
        end.scale = '0.97';
      }
    }
    const effect = node.animate([start, end], {
      duration: motion.matches ? 0 : 65, easing: 'ease-out', fill: 'both',
      // Scroll hints use an oversized hit area around a single visible arrow.
      ...(node.matches('.horizontal-scroll-cue') && { pseudoElement: '::after' }),
      composite: node instanceof SVGElement ? 'replace' : 'add',
    });
    node.dataset.pressing = type;
    animations.set(node, effect);
    active = { node, effect, ...input };
  }

  listen(window, 'pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    begin(event, { pointer: event.pointerId, x: event.clientX, y: event.clientY });
  });
  listen(window, 'pointermove', event => {
    if (!active || active.pointer !== event.pointerId) return;
    if (Math.hypot(event.clientX - active.x, event.clientY - active.y) > 10) release(true);
  });
  listen(window, 'pointerup', event => {
    if (event.pointerId === active?.pointer) release();
  });
  listen(window, 'pointercancel', event => {
    if (event.pointerId === active?.pointer) release(true);
  });
  listen(window, 'keydown', event => {
    if (event.key === 'Escape') return release(true);
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (!['Enter', ' '].includes(event.key)) return;
    if (event.key === ' ' && event.target.closest?.('a[href],[role=link]')) return;
    begin(event, { key: event.key });
  });
  listen(window, 'keyup', event => {
    if (active?.key === event.key) release();
  });
  listen(window, 'focusout', event => {
    if (active?.key && active.node.contains(event.target)) release(true);
  });
  for (const name of ['blur', 'pagehide', 'scroll', 'dragstart', 'contextmenu']) {
    listen(window, name, event => {
      if (name !== 'blur' || event.target === window) release(true);
    });
  }
  listen(document, 'visibilitychange', () => release(true));
  listen(motion, 'change', () => release(true));
  return () => {
    release(true);
    listeners.abort();
  };
}
