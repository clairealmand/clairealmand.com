// Case labs: flip switches and step-through stages on interactive case studies.
// Markup drives everything: [data-vals] numbers, [data-w] bars, [data-step] chips and [data-fill] dot grids
// each say what they show at every step. Without JavaScript the finished state shows, so nothing is hidden.
(function () {
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function track(name, params) { if (window.gtag) gtag('event', name, params || {}); }
  var FMT = {
    x: function (v) { return (Math.round(v * 10) / 10).toString() + '×'; },
    int: function (v) { return Math.round(v).toLocaleString('en-US'); },
    plus: function (v) { return Math.round(v).toLocaleString('en-US') + '+'; },
    pct: function (v) { return Math.round(v) + '%'; },
    pctplus: function (v) { return Math.round(v) + '%' + (v > 4 ? '+' : ''); },
    cents: function (v) { return Math.round(v) + '¢'; },
    star: function (v) { return v ? (Math.round(v * 10) / 10).toFixed(1) + '★' : '–'; }
  };
  function countTo(el, to) {
    var fmt = FMT[el.getAttribute('data-fmt') || 'int'];
    var from = +(el.getAttribute('data-now') || to);
    el.setAttribute('data-now', to);
    if (still || !window.requestAnimationFrame || from === to) { el.textContent = fmt(to); return; }
    var t0 = null;
    function step(t) {
      if (t0 === null) t0 = t;
      var k = Math.min((t - t0) / 800, 1), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function at(list, i) { var a = list.split(','); return +a[Math.min(i, a.length - 1)]; }

  // Flip: one switch, two or more faces.
  document.querySelectorAll('[data-flip]').forEach(function (f) {
    var btns = f.querySelectorAll('.seg-switch button'), faces = f.querySelectorAll('.flip-face');
    btns.forEach(function (b, i) {
      b.addEventListener('click', function () {
        btns.forEach(function (x, j) { x.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
        faces.forEach(function (x, j) { x.hidden = j !== i; x.classList.toggle('shown', j === i); });
        track('case_flip', { case_id: f.getAttribute('data-flip'), face: i });
      });
    });
  });

  // Stage: each step reveals everything up to and including it.
  document.querySelectorAll('[data-lab]').forEach(function (lab) {
    var id = lab.getAttribute('data-lab');
    var steps = lab.querySelectorAll('.lab-steps button'), n = steps.length, cur = -1, timer = null;
    var play = lab.querySelector('.play'), next = lab.querySelector('.next');
    function show(i, user) {
      cur = Math.max(0, Math.min(i, n - 1));
      steps.forEach(function (b, j) { if (j === cur) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      lab.querySelectorAll('[data-step]').forEach(function (a) { var on = +a.getAttribute('data-step') <= cur; a.classList.toggle('lit', on); if (a.tagName === 'A') a.tabIndex = on ? 0 : -1; });
      lab.querySelectorAll('[data-vals]').forEach(function (el) { countTo(el, at(el.getAttribute('data-vals'), cur)); });
      lab.querySelectorAll('[data-w]').forEach(function (el) { el.style.setProperty('--w', at(el.getAttribute('data-w'), cur) + '%'); });
      lab.querySelectorAll('[data-fill]').forEach(function (el) { el.classList.toggle('full', cur >= +el.getAttribute('data-fill')); });
      next.textContent = cur >= n - 1 ? 'Start over' : 'Next step';
      if (user) track('case_step', { case_id: id, step: cur + 1 });
    }
    function stop() { clearInterval(timer); timer = null; play.textContent = play.getAttribute('data-label') || 'Play'; }
    function start(user) {
      play.textContent = 'Pause';
      show(0, user);
      timer = setInterval(function () { if (cur >= n - 1) { stop(); return; } show(cur + 1); }, 2600);
    }
    play.setAttribute('data-label', play.textContent);
    steps.forEach(function (b, i) { b.addEventListener('click', function () { stop(); show(i, true); }); });
    next.addEventListener('click', function () { stop(); show(cur >= n - 1 ? 0 : cur + 1, true); });
    play.addEventListener('click', function () { if (timer) stop(); else start(true); });
    lab.classList.add('ready');
    show(0);
    // Play once, the first time the stage scrolls into view.
    if (!still && 'IntersectionObserver' in window) {
      var o = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { o.disconnect(); if (cur === 0 && !timer) start(false); } });
      }, { threshold: 0.45 });
      o.observe(lab.querySelector('.stage'));
    }
  });
})();
