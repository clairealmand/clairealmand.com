// Case labs: flip switches and step-through stages on interactive case studies.
// Without JavaScript every stage shows its final state, so nothing is hidden.
(function () {
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function track(name, params) { if (window.gtag) gtag('event', name, params || {}); }

  // Flip: one switch, two faces.
  document.querySelectorAll('[data-flip]').forEach(function (f) {
    var btns = f.querySelectorAll('.seg-switch button'), faces = f.querySelectorAll('.flip-face');
    btns.forEach(function (b, i) {
      b.addEventListener('click', function () {
        btns.forEach(function (x, j) { x.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
        faces.forEach(function (x, j) { x.hidden = j !== i; });
        track('case_flip', { case_id: f.getAttribute('data-flip'), face: i });
      });
    });
  });

  // Count a number up or down to a target.
  function countTo(el, to, fmt) {
    var from = +(el.getAttribute('data-now') || 0);
    el.setAttribute('data-now', to);
    if (still || !window.requestAnimationFrame) { el.textContent = fmt(to); return; }
    var t0 = null;
    function step(t) {
      if (t0 === null) t0 = t;
      var k = Math.min((t - t0) / 800, 1), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // Launch stage: each step reveals everything up to and including it.
  document.querySelectorAll('[data-launch]').forEach(function (lab) {
    var steps = lab.querySelectorAll('.lab-steps button'), n = steps.length, cur = -1, timer = null;
    var outlets = lab.querySelectorAll('.outlets a'), outN = lab.querySelector('[data-outlets]');
    var traffic = lab.querySelector('[data-traffic]'), trafficN = lab.querySelector('[data-traffic-num]');
    var hall = lab.querySelector('.hall'), hallN = lab.querySelector('[data-hall]');
    var play = lab.querySelector('.play'), next = lab.querySelector('.next');

    function show(i, user) {
      cur = Math.max(0, Math.min(i, n - 1));
      steps.forEach(function (b, j) { if (j === cur) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      var lit = 0;
      outlets.forEach(function (a) { var on = +a.getAttribute('data-step') <= cur; a.classList.toggle('lit', on); a.tabIndex = on ? 0 : -1; if (on) lit++; });
      countTo(outN, lit, function (v) { return Math.round(v); });
      var x = cur >= 2 ? 4 : 1;
      traffic.style.setProperty('--w', (x * 25) + '%');
      countTo(trafficN, x, function (v) { return (Math.round(v * 10) / 10).toString().replace(/\.0$/, '') + '×'; });
      var full = cur >= 3;
      hall.classList.toggle('full', full);
      countTo(hallN, full ? 1500 : 0, function (v) { return Math.round(v).toLocaleString('en-US'); });
      next.textContent = cur >= n - 1 ? 'Start over' : 'Next step';
      if (user) track('case_step', { case_id: lab.getAttribute('data-launch'), step: cur + 1 });
    }
    function stop() { clearInterval(timer); timer = null; play.textContent = 'Play the launch'; }
    steps.forEach(function (b, i) { b.addEventListener('click', function () { stop(); show(i, true); }); });
    next.addEventListener('click', function () { stop(); show(cur >= n - 1 ? 0 : cur + 1, true); });
    function start(user) {
      play.textContent = 'Pause';
      show(0, user);
      timer = setInterval(function () { if (cur >= n - 1) { stop(); return; } show(cur + 1); }, 2600);
    }
    play.addEventListener('click', function () { if (timer) stop(); else start(true); });

    lab.classList.add('ready');
    show(0);
    // Start the show the first time the stage scrolls into view.
    if (!still && 'IntersectionObserver' in window) {
      var o = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { o.disconnect(); if (cur === 0 && !timer) start(false); } });
      }, { threshold: 0.45 });
      o.observe(lab.querySelector('.stage'));
    }
  });
})();
