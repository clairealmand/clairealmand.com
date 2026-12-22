(function () {
  // Owl guard, shared by the "Send an owl" form (main.js) and every Spellbook signup.
  // On load it asks the server for a signed stamp; the server only accepts owls that bring one back.
  // If Claire has switched on Cloudflare Turnstile, it also runs an invisible check, shown only to visitors who look like bots.
  var forms = document.querySelectorAll('.owl-form, .sub-form');
  if (!forms.length) return;
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var stamp, sitekey = '', ts;
  var fetchStamp = function () {
    stamp = fetch('/api/owl', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d.sitekey) sitekey = d.sitekey; return d.stamp ? { s: d.stamp, at: Date.now() } : null; })
      .catch(function () { return null; });
    return stamp;
  };
  // A stamp younger than 3 seconds counts as a bot, so a stamp fetched at the last moment waits out the gap.
  var ready = function () {
    return stamp.then(function (st) { return st || fetchStamp(); }).then(function (st) {
      if (!st) return '';
      var gap = 3200 - (Date.now() - st.at);
      return gap > 0 ? wait(gap).then(function () { return st.s; }) : st.s;
    });
  };
  // Turnstile loads on first touch of a form, so most page views never fetch it.
  var widgets = [];
  var loadTurnstile = function () {
    if (!sitekey || ts) return ts;
    ts = new Promise(function (resolve) {
      window.owlTurnstileReady = function () { resolve(window.turnstile); };
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=owlTurnstileReady';
      s.async = true; s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    }).then(function (t) {
      if (t) forms.forEach(function (f) {
        var box = document.createElement('div'); box.className = 'owl-check';
        f.appendChild(box);
        widgets.push({ form: f, id: t.render(box, { sitekey: sitekey, appearance: 'interaction-only', 'refresh-expired': 'auto' }) });
      });
      return t;
    });
    return ts;
  };
  var token = function (form) {
    var t = window.turnstile, w = widgets.filter(function (x) { return x.form === form; })[0];
    return t && w ? t.getResponse(w.id) || '' : '';
  };
  // Waits up to ~12 seconds for Turnstile to finish its check before sending.
  var challenge = function (form) {
    if (!sitekey) return Promise.resolve('');
    return (loadTurnstile() || Promise.resolve(null)).then(function () {
      var tries = 0;
      var poll = function () { var tk = token(form); return tk || tries++ > 60 ? tk : wait(200).then(poll); };
      return poll();
    });
  };
  var send = function (form, data, signal, retried) {
    return ready().then(function (s) {
      data.set('t', s);
      return challenge(form);
    }).then(function (tk) {
      if (tk) data.set('cf-turnstile-response', tk);
      return fetch(form.action, { method: 'POST', body: data, signal: signal });
    }).then(function (r) { return r.json().catch(function () { return { unclear: true }; }); })
      .then(function (res) {
        // A stale stamp (tab left open for days) or a used-up Turnstile token: refresh both and try once more.
        if (!retried && (res.error === 'stamp' || res.error === 'challenge')) {
          if (res.error === 'stamp') fetchStamp();
          var w = widgets.filter(function (x) { return x.form === form; })[0];
          if (w && window.turnstile) window.turnstile.reset(w.id);
          return send(form, data, signal, true);
        }
        return res;
      });
  };
  fetchStamp();
  forms.forEach(function (f) { f.addEventListener('focusin', function () { stamp.then(loadTurnstile); }, { once: true }); });
  window.owlGuard = { send: send };

  // Spellbook signup: an email-only owl. Same guard and retry id as the owl form.
  document.querySelectorAll('.sub-form').forEach(function (f) {
    var b = f.querySelector('button'), st = f.querySelector('.sub-status'), busy = false, sid = '';
    var say = function (msg, kind) { st.textContent = msg; st.setAttribute('data-kind', kind || ''); };
    f.addEventListener('input', function () { sid = ''; });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      if (!sid) sid = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2, 10);
      var data = new FormData(f); data.append('id', sid);
      busy = true; b.disabled = true; say('Signing you up…');
      send(f, data)
        .then(function (res) {
          busy = false; b.disabled = false;
          if (res.ok) {
            // Counts the signup only; the email never goes to analytics.
            if (window.gtag) gtag('event', 'sign_up', { method: 'spellbook_email', page_path: location.pathname });
            f.reset(); sid = ''; say('You’re on the list. The next spell will find you.', 'ok');
          } else if (res.error === 'missing') say('That email doesn’t look quite right. Mind checking it?', 'error');
          else say('The sign-up didn’t go through. Please try again in a moment.', 'error');
        })
        .catch(function () { busy = false; b.disabled = false; say('No word back, so it may not have gone through. Please try again.', 'error'); });
    });
  });
})();
