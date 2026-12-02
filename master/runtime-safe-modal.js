/* ED & DU — Safe Modal Runtime
   Preserves the approved bottom-sheet UI while hardening open/close behavior.
   The canonical Master artifact currently has no native <form> elements; all
   buttons without an explicit type are therefore non-submit controls.
*/
(function () {
  'use strict';

  const focusableSelector = 'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  let lastFocusedElement = null;
  let observer = null;

  const overlay = () => document.getElementById('shade');
  const sheet = () => overlay()?.querySelector('.sheet') || null;
  const isOpen = () => {
    const node = overlay();
    return !!node && node.classList.contains('show');
  };

  function normalizeButtons(root) {
    const scope = root && root.querySelectorAll ? root : document;
    if (scope.matches?.('button:not([type])')) scope.setAttribute('type', 'button');
    scope.querySelectorAll('button:not([type])').forEach(button => {
      button.setAttribute('type', 'button');
    });
  }

  function focusables() {
    const node = sheet();
    return node ? Array.from(node.querySelectorAll(focusableSelector)).filter(el => el.getClientRects().length) : [];
  }

  function bindOverlay() {
    const shade = overlay();
    if (!shade) return;
    shade.setAttribute('role', 'dialog');
    shade.setAttribute('aria-modal', 'true');
    shade.setAttribute('aria-hidden', isOpen() ? 'false' : 'true');

    if (!shade.dataset.edduSafeModalBound) {
      shade.dataset.edduSafeModalBound = 'true';
      shade.addEventListener('click', event => {
        if (event.target === shade) window.closeSheet?.();
      });
    }

    const panel = sheet();
    if (panel && !panel.dataset.edduSafeModalBound) {
      panel.dataset.edduSafeModalBound = 'true';
      panel.addEventListener('click', event => event.stopPropagation());
    }

    const close = shade.querySelector('.close');
    if (close) {
      close.setAttribute('type', 'button');
      close.setAttribute('aria-label', close.getAttribute('aria-label') || 'Fechar janela');
      if (!close.dataset.edduSafeModalCloseBound) {
        close.dataset.edduSafeModalCloseBound = 'true';
        close.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          window.closeSheet?.();
        }, true);
      }
    }
    normalizeButtons(shade);
  }

  function focusInside() {
    const candidates = focusables();
    const target = overlay()?.querySelector('.close') || candidates[0];
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
  }

  document.addEventListener('keydown', event => {
    if (!isOpen()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      window.closeSheet?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const candidates = focusables();
    if (!candidates.length) {
      event.preventDefault();
      return;
    }
    const first = candidates[0];
    const last = candidates[candidates.length - 1];
    if (event.shiftKey && (document.activeElement === first || !sheet()?.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !sheet()?.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }, true);

  const originalOpen = window.openSheet;
  if (typeof originalOpen === 'function' && !window.__EDDU_SAFE_MODAL_OPEN_WRAPPED) {
    window.openSheet = function () {
      lastFocusedElement = document.activeElement;
      const result = originalOpen.apply(this, arguments);
      bindOverlay();
      const shade = overlay();
      if (shade) shade.setAttribute('aria-hidden', 'false');
      requestAnimationFrame(() => {
        bindOverlay();
        focusInside();
      });
      return result;
    };
    window.__EDDU_SAFE_MODAL_OPEN_WRAPPED = true;
  }

  const originalClose = window.closeSheet;
  if (typeof originalClose === 'function' && !window.__EDDU_SAFE_MODAL_CLOSE_WRAPPED) {
    window.closeSheet = function () {
      const result = originalClose.apply(this, arguments);
      const shade = overlay();
      if (shade) shade.setAttribute('aria-hidden', 'true');
      if (lastFocusedElement && lastFocusedElement.isConnected) {
        lastFocusedElement.focus({ preventScroll: true });
      }
      lastFocusedElement = null;
      return result;
    };
    window.__EDDU_SAFE_MODAL_CLOSE_WRAPPED = true;
  }

  normalizeButtons(document);
  bindOverlay();
  if (document.body && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1) normalizeButtons(node);
        }
      }
      bindOverlay();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  window.EDDU_SAFE_MODAL_RUNTIME_READY = true;
})();
