/* ==========================================================================
   liquid-glass.js — luci-theme-glass
   --------------------------------------------------------------------------
   The material itself is pure CSS. This file only adds three small things
   a stylesheet cannot do by itself, and degrades to nothing if it fails to
   load:

     1. a specular highlight that follows the pointer across big glass panes
        (writes --lg-mx / --lg-my, read by .lg-live::after);
     2. a slightly thicker header once the page is scrolled;
     3. a springy release on press, on top of the CSS :active squash.

   No dependencies, no DOM rewriting, ~2 KB. Motion is skipped when the
   user prefers reduced motion, and the pointer light is skipped on touch.
   ========================================================================== */
(function () {
  'use strict';

  var reduceMotion = false;
  try {
    reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {}

  var finePointer = false;
  try {
    finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  } catch (e) {}

  /* ---- 1. Pointer specular ------------------------------------------------ */
  var PANES = [
    '#sidebar',
    '#header',
    '#header-sub',
    '#modal_overlay > .modal',
    '.login-card',
    '.cbi-section',
    '.cbi-page-actions'
  ].join(',');

  if (finePointer && !reduceMotion) {
    var live = [];
    var raf = 0;
    var pending = null;

    function collect() {
      live = Array.prototype.slice.call(document.querySelectorAll(PANES));
      live.forEach(function (el) {
        el.classList.add('lg-live');
      });
    }

    function paint() {
      raf = 0;
      var item = pending;
      pending = null;
      if (!item) return;
      var el = item.el;
      var r = el.getBoundingClientRect();
      var pctX = ((item.x - r.left) / (r.width || 1)) * 100;
      var pctY = ((item.y - r.top) / (r.height || 1)) * 100;
      el.style.setProperty('--lg-mx', pctX.toFixed(2) + '%');
      el.style.setProperty('--lg-my', pctY.toFixed(2) + '%');
    }

    document.addEventListener(
      'pointermove',
      function (ev) {
        if (ev.pointerType && ev.pointerType !== 'mouse' && ev.pointerType !== 'pen') return;
        for (var i = 0; i < live.length; i++) {
          var r = live[i].getBoundingClientRect();
          if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
            pending = { el: live[i], x: ev.clientX, y: ev.clientY };
            if (!raf) raf = requestAnimationFrame(paint);
            return;
          }
        }
      },
      { passive: true }
    );

    collect();
    /* LuCI replaces view content on navigation, so re-collect lazily */
    var recollect = 0;
    if (window.MutationObserver) {
      new MutationObserver(function () {
        clearTimeout(recollect);
        recollect = setTimeout(collect, 250);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  /* ---- 2. Header thickens on scroll -------------------------------------- */
  var header = document.getElementById('header');
  if (header) {
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        header.classList.toggle('lg-scrolled', window.scrollY > 8);
        ticking = false;
      });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ---- 3. Spring press release ------------------------------------------- */
  if (!reduceMotion && typeof document.animate === 'function') {
    var PRESSABLE = '.btn, .cbi-button, .login-btn, .sub-tab, .header-tab, .theme-toggle, .menu-toggle';

    document.addEventListener(
      'pointerdown',
      function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest(PRESSABLE) : null;
        if (!el || el.disabled) return;
        el.classList.add('lg-pressed');
      },
      { passive: true }
    );

    document.addEventListener(
      'pointerup',
      function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest(PRESSABLE) : null;
        if (!el) return;
        el.classList.remove('lg-pressed');
        /* A short settle, then the spring overshoots back. CSS already
           handles the squash; this adds the release bounce. */
        try {
          el.animate(
            [
              { transform: 'scale(0.965)' },
              { transform: 'scale(1.02)', offset: 0.55 },
              { transform: 'scale(1)' }
            ],
            { duration: 260, easing: 'cubic-bezier(0.22, 1.36, 0.36, 1)' }
          );
        } catch (e) {}
      },
      { passive: true }
    );

    document.addEventListener(
      'pointercancel',
      function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest(PRESSABLE) : null;
        if (el) el.classList.remove('lg-pressed');
      },
      { passive: true }
    );
  }
})();
