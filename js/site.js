(function () {
  var root = document.documentElement;
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
  function one(s, c) { return (c || document).querySelector(s); }

  /* ---------- language ---------- */
  var TITLE = { ru: document.title, en: 'Nadezhda Lyapina — portfolio: AI photography, posters, AI video' };
  var ATTR = [['enAlt', 'alt'], ['enHref', 'href'], ['enAria', 'aria-label']];
  function setLang(l) {
    root.lang = l;
    document.title = TITLE[l];
    $('[data-en]').forEach(function (el) {
      if (el.dataset.ru === undefined) el.dataset.ru = el.innerHTML;
      el.innerHTML = l === 'en' ? el.dataset.en : el.dataset.ru;
    });
    ATTR.forEach(function (a) {
      var attr = a[0].replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); });
      $('[data-' + attr + ']').forEach(function (el) {
        var k = 'ru' + a[0].slice(2);
        if (el.dataset[k] === undefined) el.dataset[k] = el.getAttribute(a[1]) || '';
        el.setAttribute(a[1], l === 'en' ? el.dataset[a[0]] : el.dataset[k]);
      });
    });
    $('.lang button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.l === l); });
    splitHeads();
    try { localStorage.setItem('lang', l); } catch (e) { /* private mode: the choice lasts for this visit */ }
    document.dispatchEvent(new Event('langchange'));
  }

  /* each word of a room title rises out of its own baseline */
  function splitHeads() {
    if (reduce) return;
    $('.hall h2').forEach(function (h) {
      if (h.closest('.about, .contact, .door, .alive')) return;
      h.innerHTML = '<span class="ln"><span>' + h.innerHTML + '</span></span>';
    });
  }

  var saved = null;
  try { saved = localStorage.getItem('lang'); } catch (e) { /* no storage */ }
  var langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'ru'];
  var isRu = langs.some(function (x) { return /^(ru|uk|be|kk)/i.test(x); });
  if ((saved || (isRu ? 'ru' : 'en')) === 'en') setLang('en');
  else { $('[data-en]').forEach(function (el) { el.dataset.ru = el.innerHTML; }); splitHeads(); }
  $('.lang button').forEach(function (b) { b.addEventListener('click', function () { setLang(b.dataset.l); }); });

  /* ---------- top bar ---------- */
  var bar = one('.top'), walls = $('.hero, .halls, .hall'), lastY = scrollY, ticking = false;
  function onScroll() {
    ticking = false;
    var y = scrollY, now = walls[0];
    walls.forEach(function (w) { if (w.getBoundingClientRect().top <= 40) now = w; });
    bar.classList.toggle('at-top', y < 40);
    if (Math.abs(y - lastY) > 6) { bar.classList.toggle('away', y > lastY && y > 200); lastY = y; }
    var s = getComputedStyle(now);
    bar.style.setProperty('--wall', s.backgroundColor);
    bar.style.setProperty('--on', s.color);
    living();
    reading();
  }
  addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });

  /* ---------- entrances ---------- */
  if (!reduce) {
    var groups = ['.hall-d', '.f-four .work', '.series-t > *', '.ba-item', '.note', '.frieze .work', '.tab', '.mosaic .work',
      '.film .reel', '.strip-head h3', '.boards .work', '.tier .work', '.manner-t > *', '.mascots-h', '.tariff h3', '.row', '.terms > div', '.order h3',
      '.steps li', '.ask h3', '.faq details', '.about h2', '.about-t p', '.contact-r > *', '.soc li'];
    groups.forEach(function (g) {
      $(g).forEach(function (el) {
        var kin = Array.prototype.indexOf.call(el.parentNode.children, el);
        el.classList.add('rise');
        el.style.setProperty('--i', kin % 6);
      });
    });
    var seen = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: .06 });
    $('.rise, [data-wipe], .hall h2').forEach(function (el) { seen.observe(el); });
  }

  /* ---------- clips play only while on screen ---------- */
  var clips = $('video');
  var wide = matchMedia('(min-width: 721px)');
  function play(v) { var p = v.play(); if (p && p.catch) p.catch(function () { /* poster stays */ }); }
  if (reduce) clips.forEach(function (v) { if (!v.closest('.sitelist')) v.controls = true; });
  else {
    var watch = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var v = e.target;
        v.near = e.isIntersecting;
        if (v.near && !(wide.matches && v.closest('.sitelist li:not(.on)'))) play(v); else v.pause();
      });
    }, { threshold: .3 });
    clips.forEach(function (v) { if (!v.closest('.alive')) watch.observe(v); });
  }

  /* ---------- one canvas painted over by the next: still lifes and websites ---------- */
  var coat = 0;
  function paintOver(from, to, layer) {
    if (from === to) return;
    from.classList.remove('on');
    /* the old picture stays underneath until the stroke has covered it */
    var old = layer(from), top = layer(to);
    old.style.webkitMaskPosition = old.style.maskPosition = '0 0';
    top.style.webkitMaskPosition = top.style.maskPosition = '';
    top.style.zIndex = ++coat;
    top.getBoundingClientRect();
    to.classList.add('on');
  }
  function same(x) { return x; }
  function shotOf(li) { return one('.shot', li); }

  var stills = $('.manner-stage img'), hands = $('.manner button');
  hands.forEach(function (b, i) {
    b.addEventListener('click', function () {
      paintOver(one('.manner-stage .on'), stills[i], same);
      hands.forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
    });
  });

  var wait = 0;
  $('.sitelist li').forEach(function (li) {
    function enter() {
      var now = one('.sitelist .on');
      if (!wide.matches || now === li) return;
      paintOver(now, li, shotOf);
      one('video', now).pause();
      if (!reduce && one('video', li).near) play(one('video', li));
    }
    var a = one('a', li);
    one('.wt', li).addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { clearTimeout(wait); wait = setTimeout(enter, 90); } });
    one('.wt', li).addEventListener('pointerleave', function () { clearTimeout(wait); });
    a.addEventListener('focus', enter);
  });

  /* ---------- paintings come alive: scroll repaints one frame ---------- */
  var alive = one('.alive'), frames = $('.canvas', alive), shown = -1, near = false;
  function living() {
    if (reduce) return;
    var r = alive.getBoundingClientRect(), inView = r.top < innerHeight && r.bottom > 0;
    if (!inView) { if (near) frames.forEach(function (f) { one('video', f).pause(); }); near = false; return; }
    var i = Math.max(0, Math.min(frames.length - 1, Math.floor(-r.top / (r.height - innerHeight) * frames.length)));
    if (i === shown && near) return;
    near = true; shown = i;
    one('.alive-stage').dispatchEvent(new CustomEvent('alive', { detail: i, bubbles: true }));
    var painted = root.classList.contains('gl');
    $('.alive-list li').forEach(function (li, n) { li.classList.toggle('on', n === i); });
    frames.forEach(function (f, n) {
      f.classList.toggle('on', n <= i);
      f.setAttribute('aria-hidden', n !== i);
      var v = one('video', f);
      if (n === i && !painted) { var p = v.play(); if (p && p.catch) p.catch(function () { /* poster stays */ }); } else v.pause();
    });
  }

  /* ---------- prices: the canvas is repainted with what the line under the eye or the pointer buys ---------- */
  var cost = one('.cost'), stage = one('.cost-stage'), lines = $('.row', cost), line = null, turn = 0;
  function pickLine(r) {
    if (r === line) return;
    line = r;
    lines.forEach(function (x) { x.classList.toggle('on', x === r); });
    clearTimeout(turn);
    turn = setTimeout(function () { stage.dispatchEvent(new CustomEvent('alive', { detail: +r.dataset.n, bubbles: true })); }, 140);
  }
  function reading() {
    var c = cost.getBoundingClientRect();
    if (c.top > innerHeight || c.bottom < 0) return;
    var s = stage.getBoundingClientRect(), beside = s.width < innerWidth * .8, best = null, far = 1e9;
    if (beside && fine.matches && one('.cost-list').matches(':hover')) return;
    var eye = beside ? innerHeight * .46 : s.bottom + (innerHeight - s.bottom) * .3;
    lines.forEach(function (r) {
      if (!r.offsetParent) return;
      var b = r.getBoundingClientRect(), d = Math.abs((b.top + b.bottom) / 2 - eye);
      if (d < far) { far = d; best = r; }
    });
    if (best) pickLine(best);
  }
  var fine = matchMedia('(hover: hover) and (pointer: fine)');
  lines.forEach(function (r) {
    r.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') pickLine(r); });
    one('a', r).addEventListener('focus', function () { pickLine(r); });
  });
  document.addEventListener('langchange', reading);

  /* one clip with sound at a time; it starts over so the speech is heard from the beginning */
  function setSound(b, on) {
    var v = one('video', b.parentNode);
    v.muted = !on;
    b.setAttribute('aria-pressed', on);
    if (on) { v.currentTime = 0; v.play(); }
  }
  $('.sound').forEach(function (b) {
    b.addEventListener('click', function () {
      var on = b.getAttribute('aria-pressed') !== 'true';
      $('.sound[aria-pressed=true]').forEach(function (x) { setSound(x, false); });
      if (on) setSound(b, true);
    });
  });

  $('.film-wrap').forEach(function (w) {
    var film = one('.film', w);
    function slide(d) { film.scrollBy({ left: d * Math.max(280, film.clientWidth * .7), behavior: reduce ? 'auto' : 'smooth' }); }
    one('.fprev', w).addEventListener('click', function () { slide(-1); });
    one('.fnext', w).addEventListener('click', function () { slide(1); });
    film.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { slide(1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { slide(-1); e.preventDefault(); }
    });
  });

  /* ---------- before / after: the wet edge follows the hand ---------- */
  $('.ba').forEach(function (b) {
    var top = one('img', b), r = one('input', b);
    function set() {
      var p = (1.5 - (r.value / 100 * 1.3 - .15)) / 2 * 100;
      top.style.webkitMaskPosition = top.style.maskPosition = p + '% 0';
    }
    r.addEventListener('input', set);
    set();
  });

  /* ---------- product tabs ---------- */
  var tabs = $('.tab');
  function pick(tb) {
    tabs.forEach(function (x) { x.setAttribute('aria-selected', x === tb); x.tabIndex = x === tb ? 0 : -1; });
    $('.mosaic').forEach(function (p) { p.hidden = p.dataset.k !== tb.dataset.k; });
  }
  tabs.forEach(function (tb, i) {
    tb.addEventListener('click', function () { pick(tb); });
    tb.addEventListener('keydown', function (e) {
      var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      var next = tabs[(i + d + tabs.length) % tabs.length];
      pick(next); next.focus();
    });
  });

  /* ---------- viewer: hangs the work on the wall of its own room ---------- */
  var lb = one('.lb'), li = one('img', lb), lt = one('b', lb), lm = one('.lab span', lb), set = [], cur = 0;
  function show(i) {
    cur = (i + set.length) % set.length;
    var im = set[cur], en = root.lang === 'en', s = getComputedStyle(im.closest('.hall'));
    li.src = im.currentSrc || im.src;
    li.alt = im.alt;
    lt.textContent = en ? im.dataset.tEn : im.dataset.t;
    lm.textContent = en ? im.dataset.mEn : im.dataset.m;
    lb.style.setProperty('--lb', s.backgroundColor);
    lb.style.color = s.color;
  }
  function fly(from, to, change) {
    if (reduce || !document.startViewTransition || !from) { change(); return; }
    root.classList.add('flying');
    from.style.viewTransitionName = 'work';
    var t = document.startViewTransition(function () {
      from.style.viewTransitionName = '';
      change();
      to.style.viewTransitionName = 'work';
      return to.decode ? to.decode().catch(function () { /* the picture shows as soon as it loads */ }) : null;
    });
    t.ready.catch(function () { /* a quick second click skips the flight */ });
    function land() { to.style.viewTransitionName = ''; root.classList.remove('flying'); }
    t.finished.then(land, land);
  }
  function leave() {
    var im = set[cur], r = im.getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight) fly(li, im, function () { lb.close(); }); else lb.close();
  }
  $('.work .open').forEach(function (btn) {
    btn.addEventListener('click', function () {
      set = $('.work img').filter(function (im) { return im.offsetParent !== null; });
      show(set.indexOf(one('img', btn)));
      fly(one('img', btn), li, function () { if (lb.showModal) lb.showModal(); else lb.setAttribute('open', ''); });
    });
  });
  one('.lb-x').addEventListener('click', leave);
  lb.addEventListener('cancel', function (e) { e.preventDefault(); leave(); });
  one('.lb-p').addEventListener('click', function () { show(cur - 1); });
  one('.lb-n').addEventListener('click', function () { show(cur + 1); });
  lb.addEventListener('click', function (e) { if (e.target === lb || e.target.tagName === 'FIGURE') leave(); });
  lb.addEventListener('keydown', function (e) { if (e.key === 'ArrowRight') show(cur + 1); if (e.key === 'ArrowLeft') show(cur - 1); });

  onScroll();
})();
