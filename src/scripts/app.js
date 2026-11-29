/* Site script. Two small jobs: the phone menu and the site search. No framework, no build
   step beyond concatenation — this file is served as-is under the site's strict CSP. */
(function () {
  'use strict';

  /* ---------------- phone menu ---------------- */
  (function menu() {
    var btn = document.getElementById('menuBtn');
    var nav = document.getElementById('nav');
    if (!btn || !nav) return;

    // The labels are written into the button at build time, one pair per language.
    var openLabel = btn.getAttribute('data-open-label') || 'Open menu';
    var closeLabel = btn.getAttribute('data-close-label') || 'Close menu';

    function setOpen(open) {
      nav.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', open ? closeLabel : openLabel);
    }

    btn.addEventListener('click', function () {
      setOpen(!nav.classList.contains('open'));
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('open')) {
        setOpen(false);
        btn.focus();
      }
    });

    document.addEventListener('click', function (e) {
      if (nav.classList.contains('open') && !nav.contains(e.target) && !btn.contains(e.target)) setOpen(false);
    });

    // Leaving phone width with the menu open would leave an open menu nobody can see or close.
    window.matchMedia('(min-width: 721px)').addEventListener('change', function (e) {
      if (e.matches) setOpen(false);
    });
  })();

  /* ---------------- offline shell ---------------- */
  (function pwa() {
    if (!('serviceWorker' in navigator)) return;
    // Registration is a bonus, never a requirement: a browser that refuses it (private
    // mode, older engine, file://) simply keeps working online.
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () { /* offline unavailable */ });
    });
  })();

  /* ---------------- site search ---------------- */
  (function search() {
    var btn = document.getElementById('searchBtn');
    var dialog = document.getElementById('searchDialog');
    var input = document.getElementById('searchInput');
    var list = document.getElementById('searchResults');
    var empty = document.getElementById('searchEmpty');
    if (!btn || !dialog || !input || !list) return;

    var zh = document.documentElement.lang === 'zh-CN';
    var labels = {
      game: dialog.getAttribute('data-label-game') || 'Game',
      tool: dialog.getAttribute('data-label-tool') || 'Tool',
      page: dialog.getAttribute('data-label-page') || 'Page',
    };
    var index = null;
    var loading = null;

    function load() {
      if (!loading) {
        // The index is ~4 KB and only fetched when someone opens the box.
        loading = fetch(input.getAttribute('data-index'))
          .then(function (r) { return r.json(); })
          .then(function (data) { index = data; return data; })
          .catch(function () { index = []; return index; });
      }
      return loading;
    }

    function title(entry) { return zh ? entry.z[0] : entry.e[0]; }
    function href(entry) { return zh ? entry.z[1] : entry.e[1]; }
    function kind(entry) {
      // Chinese addresses carry a /zh prefix, so compare against the language-free path.
      var path = href(entry).replace(/^\/zh(?=\/)/, '');
      if (path.indexOf('/games/') === 0) return labels.game;
      if (path.indexOf('/tools/') === 0) return labels.tool;
      return labels.page;
    }
    function esc(text) {
      return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function hits(query) {
      var needle = query.trim().toLowerCase();
      if (!needle) return [];
      return (index || []).filter(function (entry) {
        return (title(entry) + ' ' + href(entry) + ' ' + (entry.k || '')).toLowerCase().indexOf(needle) >= 0;
      }).slice(0, 8);
    }

    function render() {
      var query = input.value;
      var found = hits(query);
      list.innerHTML = found.map(function (entry) {
        return '<li><a href="' + esc(href(entry)) + '">' + esc(title(entry)) + '</a><span>' + esc(kind(entry)) + '</span></li>';
      }).join('');
      empty.hidden = !(query.trim() && !found.length);
    }

    function open() {
      if (dialog.open) return;
      input.value = '';
      render();
      dialog.showModal();
      load().then(render);
      input.focus();
    }

    btn.addEventListener('click', open);

    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        open();
      }
    });

    input.addEventListener('input', render);

    input.addEventListener('keydown', function (e) {
      var first = list.querySelector('a');
      if (e.key === 'ArrowDown' && first) {
        e.preventDefault();
        first.focus();
      } else if (e.key === 'Enter' && first) {
        e.preventDefault();
        first.click();
      }
    });

    // Clicking the backdrop closes the dialog, the same as Esc.
    dialog.addEventListener('click', function (e) {
      if (e.target === dialog) dialog.close();
    });
  })();
})();
