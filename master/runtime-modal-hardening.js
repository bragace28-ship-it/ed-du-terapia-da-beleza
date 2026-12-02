/* ED & DU — accessible modal and form hardening.
   Runs after the canonical Master runtimes and preserves delegated action bubbling. */
(() => {
  'use strict';

  if (window.__EDDU_SAFE_MODAL_V1) return;
  const shade = document.getElementById('shade');
  if (!shade) {
    console.error('[EDDU] Safe modal runtime: #shade was not found.');
    return;
  }

  const getSheet = () => shade.querySelector('.sheet');
  const getView = () => shade.querySelector('#view');
  const isOpen = () => shade.classList.contains('show');
  const focusableSelector = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  let returnFocus = null;
  let observer = null;

  function prepareModal() {
    const sheet = getSheet();
    if (!sheet) return;

    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('tabindex', '-1');

    const title = getView()?.querySelector('h1, h2, h3');
    if (title) {
      if (!title.id) title.id = 'eddu-modal-title';
      sheet.setAttribute('aria-labelledby', title.id);
    } else {
      sheet.removeAttribute('aria-labelledby');
    }

    // Every action button in the sheet is an action, never an implicit submit.
    // A future form must opt its submit control in with type="submit" explicitly.
    sheet.querySelectorAll('button:not([type])').forEach(button => {
      button.setAttribute('type', 'button');
    });

    const close = sheet.querySelector('.close');
    if (close) {
      close.setAttribute('type', 'button');
      close.setAttribute('aria-label', 'Fechar janela');
      close.removeAttribute('onclick');
      close.onclick = null;
      if (close.dataset.edduSafeCloseBound !== '1') {
        close.dataset.edduSafeCloseBound = '1';
        close.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          window.closeSheet?.();
        });
      }
    }

    shade.setAttribute('aria-hidden', isOpen() ? 'false' : 'true');
  }

  function focusInitial() {
    if (!isOpen()) return;
    const sheet = getSheet();
    if (!sheet) return;
    const view = getView();
    const target = view?.querySelector(
      'input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])'
    );
    (target || sheet).focus({ preventScroll: true });
  }

  function restoreFocus() {
    const target = returnFocus;
    returnFocus = null;
    if (target && target.isConnected && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
      return;
    }
    const body = document.body;
    if (body && typeof body.focus === 'function') {
      if (!body.hasAttribute('tabindex')) body.setAttribute('tabindex', '-1');
      body.focus({ preventScroll: true });
    }
  }

  const originalOpen = window.openSheet;
  if (typeof originalOpen === 'function') {
    window.openSheet = function (...args) {
      const wasOpen = isOpen();
      if (!wasOpen) returnFocus = document.activeElement;
      const result = originalOpen.apply(this, args);
      prepareModal();
      if (!wasOpen) window.requestAnimationFrame(focusInitial);
      return result;
    };
  }

  const originalClose = window.closeSheet;
  window.closeSheet = function (...args) {
    if (!isOpen()) return;
    const result = typeof originalClose === 'function'
      ? originalClose.apply(this, args)
      : undefined;
    shade.setAttribute('aria-hidden', 'true');
    restoreFocus();
    return result;
  };

  // The overlay closes only when the actual backdrop is clicked.
  // Do not stop propagation inside .sheet: runtime save handlers are delegated
  // from document and must continue to receive their click events.
  shade.removeAttribute('onclick');
  shade.onclick = null;
  shade.addEventListener('click', event => {
    if (event.target === shade) {
      event.preventDefault();
      window.closeSheet?.();
    }
  });

  document.addEventListener('keydown', event => {
    if (!isOpen()) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      window.closeSheet?.();
      return;
    }

    if (event.key !== 'Tab') return;
    const sheet = getSheet();
    if (!sheet) return;
    const items = [...sheet.querySelectorAll(focusableSelector)]
      .filter(node => node.getClientRects().length > 0);
    if (!items.length) {
      event.preventDefault();
      sheet.focus();
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !sheet.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !sheet.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  });

  // Defensive handling for modal forms added by future runtimes:
  // native submit is allowed only when a real submit button is explicitly
  // declared. Existing Master writes continue through their delegated API
  // handlers, with their own validation, error feedback and retry state.
  shade.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const explicitSubmit = form.querySelector('button[type="submit"],input[type="submit"]');
    if (!explicitSubmit) {
      event.preventDefault();
      console.error('[EDDU] Modal form blocked: declare an explicit submit control and API handler.');
    }
  }, true);

  observer = new MutationObserver(() => prepareModal());
  observer.observe(shade, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  prepareModal();

  window.__EDDU_SAFE_MODAL_V1 = Object.freeze({
    version: 1,
    close: () => window.closeSheet?.(),
    prepare: prepareModal,
    isOpen
  });
  console.info('[EDDU] Safe modal hardening ready.');
})();
