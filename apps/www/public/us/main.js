document.documentElement.classList.remove('no-js');
(function () {
  var CONTACT = 'hello@navig8r.org';
  var MIN_MS = 1600;
  var btn = document.querySelector('.menu-btn');
  var nav = document.getElementById('site-nav');
  if (btn && nav) {
    btn.addEventListener('click', function () {
      var o = nav.classList.toggle('open');
      btn.setAttribute('aria-expanded', o ? 'true' : 'false');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) {
        nav.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('open')) {
        nav.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
        btn.focus();
      }
    });
  }

  var f = document.getElementById('demo-form');
  var m = document.getElementById('form-msg');
  var submitBtn = f && f.querySelector('[data-submit]');
  var nextField = f && f.querySelector('[data-form-next]');
  var touchedAt = Date.now();

  function setStatus(text, isError) {
    if (!m) return;
    m.textContent = text || '';
    m.classList.toggle('is-error', !!isError && !!text);
  }

  if (f) {
    if (nextField) {
      try {
        var u = new URL(window.location.href);
        u.searchParams.set('sent', '1');
        u.hash = '';
        // Prefer current origin/path so preview and local both work
        nextField.value = u.origin + u.pathname + '?sent=1';
      } catch (e) {}
    }

    if (new URLSearchParams(window.location.search).get('sent') === '1') {
      setStatus('Request sent. We’ll reply at ' + CONTACT + ' soon.');
      try {
        var clean = new URL(window.location.href);
        clean.searchParams.delete('sent');
        window.history.replaceState({}, '', clean.pathname + clean.search + clean.hash);
      } catch (e) {}
    }

    f.addEventListener('focusin', function () {
      if (!f.dataset.touched) {
        f.dataset.touched = '1';
        touchedAt = Date.now();
      }
    }, { once: true });

    f.addEventListener('submit', function (e) {
      e.preventDefault();
      setStatus('');
      if (!f.reportValidity()) {
        setStatus('Please complete the required fields.', true);
        return;
      }
      var honey = f.querySelector('input[name="_gotcha"]');
      if (honey && honey.value.trim()) {
        setStatus('Couldn’t verify this submission.', true);
        return;
      }
      if (Date.now() - touchedAt < MIN_MS) {
        setStatus('Take a moment to review your details, then send again.', true);
        return;
      }
      // Native POST to FormSubmit so their captcha runs (same path as navig8r.org without Turnstile).
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending…';
      }
      HTMLFormElement.prototype.submit.call(f);
    });
  }

  var y = document.getElementById('yr');
  if (y) y.textContent = String(new Date().getFullYear());
})();

(function () {
  try {
    localStorage.setItem('navig8r_market', 'us');
    document.cookie = 'navig8r_market=us;path=/;max-age=31536000;samesite=lax';
    var params = new URLSearchParams(window.location.search);
    if (params.has('from')) {
      params.delete('from');
      var clean = window.location.pathname + (params.toString() ? '?' + params : '') + window.location.hash;
      window.history.replaceState({}, '', clean);
    }
  } catch (e) {}
  document.querySelectorAll('[data-market-pref]').forEach(function (el) {
    el.addEventListener('click', function () {
      var m = el.getAttribute('data-market-pref') || 'in';
      try {
        localStorage.setItem('navig8r_market', m);
        document.cookie = 'navig8r_market=' + m + ';path=/;max-age=31536000;samesite=lax';
      } catch (err) {}
    });
  });
})();
