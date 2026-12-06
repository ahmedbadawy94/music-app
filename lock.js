/* Music app lock: a simple on-device passcode gate.
   It is a deterrent, not encryption. The site is public; the library never leaves the device. */
(function () {
  var KEY = 'music.lock.v1';           // { salt, hash } - survives app updates on the same origin
  var SESSION_KEY = 'music.lock.session';
  var AUTO_LOCK_MS = 5 * 60 * 1000;    // re-lock after 5 minutes in the background
  var lockState = { pin: null, mode: 'locked' };
  var buffered = '';

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }
  function write(v) {
    if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY);
  }
  function randomSalt() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function hash(pin, salt) {
    var data = new TextEncoder().encode(salt + ':' + pin);
    return crypto.subtle.digest('SHA-256', data).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }

  var CSS = [
    '#music-lock{position:fixed;inset:0;z-index:2147483647;background:radial-gradient(120% 80% at 50% 0%,#1c1c1e 0%,#0b0b0c 62%);',
    'color:#f2f2f7;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;',
    'font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;',
    'padding:calc(env(safe-area-inset-top) + 40px) 24px calc(env(safe-area-inset-bottom) + 28px);',
    '-webkit-user-select:none;user-select:none;touch-action:manipulation;transition:opacity .22s ease,transform .22s ease}',
    '#music-lock.hidden{opacity:0;pointer-events:none;visibility:hidden;transform:scale(1.02)}',
    '#music-lock .lk-icon{width:64px;height:64px;border-radius:16px;overflow:hidden;box-shadow:0 12px 30px rgba(0,0,0,.5);margin-bottom:18px}',
    '#music-lock .lk-icon img{width:100%;height:100%;display:block}',
    '#music-lock h1{font-size:19px;font-weight:600;margin:0 0 6px;letter-spacing:-.01em}',
    '#music-lock .lk-sub{font-size:13px;color:#8e8e93;margin:0 0 26px;text-align:center;line-height:1.5;max-width:30ch}',
    '#music-lock .lk-dots{display:flex;gap:16px;margin-bottom:26px;height:14px}',
    '#music-lock .lk-dot{width:13px;height:13px;border-radius:50%;border:1.5px solid #636366;transition:background .15s,border-color .15s}',
    '#music-lock .lk-dot.on{background:#f2f2f7;border-color:#f2f2f7}',
    '#music-lock .lk-pad{display:grid;grid-template-columns:repeat(3,74px);gap:14px 22px;justify-content:center}',
    '#music-lock .lk-key{width:74px;height:74px;border-radius:50%;background:rgba(255,255,255,.11);color:#f2f2f7;',
    'font-size:30px;font-weight:400;display:flex;align-items:center;justify-content:center;border:0;cursor:pointer;',
    'font-family:inherit;-webkit-tap-highlight-color:transparent}',
    '#music-lock .lk-key:active{background:rgba(255,255,255,.24)}',
    '#music-lock .lk-key.plain{background:transparent;font-size:15px;color:#8e8e93}',
    '#music-lock .lk-err{color:#ff453a;font-size:13px;height:18px;margin:2px 0 12px}',
    '#music-lock .lk-link{background:none;border:0;color:#0a84ff;font-size:13px;font-family:inherit;cursor:pointer;padding:6px}',
    '#music-lock.shake{animation:lkshake .32s}',
    '@keyframes lkshake{0%,100%{transform:translateX(0)}25%{transform:translateX(-9px)}75%{transform:translateX(9px)}}',
    '#music-lock-sheet{position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;',
    'justify-content:center;padding-bottom:calc(env(safe-area-inset-bottom) + 12px);backdrop-filter:blur(6px)}',
    '#music-lock-sheet.hidden{display:none}',
    '#music-lock-sheet .sh{background:#1c1c1e;border-radius:16px;width:calc(100% - 24px);max-width:420px;padding:8px 0 12px;color:#f2f2f7;',
    'font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;font-size:15px}',
    '#music-lock-sheet .sh-h{font-size:13px;color:#8e8e93;padding:10px 18px 12px;text-align:center;line-height:1.5}',
    '#music-lock-sheet .sh-b{width:100%;background:none;border:0;border-top:.5px solid #38383a;color:#0a84ff;font:inherit;padding:14px;cursor:pointer}',
    '#music-lock-sheet .sh-b.danger{color:#ff453a}',
    '#music-lock-sheet .sh-b.cancel{font-weight:600;border-top:6px solid #000}'
  ].join('\n');

  function injectCSS() {
    var s = document.createElement('style');
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function iconSrc() { return 'icons/icon-192.png'; }

  var root, dotsEl, titleEl, subEl, errEl, padEl, altEl;

  function build() {
    root = el('div'); root.id = 'music-lock';
    var ic = el('div', 'lk-icon');
    var img = el('img'); img.src = iconSrc(); img.alt = '';
    ic.appendChild(img); root.appendChild(ic);
    titleEl = el('h1'); root.appendChild(titleEl);
    subEl = el('p', 'lk-sub'); root.appendChild(subEl);
    dotsEl = el('div', 'lk-dots');
    for (var i = 0; i < 4; i++) dotsEl.appendChild(el('span', 'lk-dot'));
    root.appendChild(dotsEl);
    errEl = el('div', 'lk-err'); root.appendChild(errEl);
    padEl = el('div', 'lk-pad');
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
    keys.forEach(function (k) {
      var b = el('button', 'lk-key', k);
      if (k === '' ) { b.style.visibility = 'hidden'; }
      if (k === '⌫') b.classList.add('plain');
      b.type = 'button';
      b.addEventListener('click', function () { press(k); });
      padEl.appendChild(b);
    });
    root.appendChild(padEl);
    altEl = el('button', 'lk-link'); altEl.type = 'button';
    root.appendChild(altEl);
    document.body.appendChild(root);
  }

  function render() {
    Array.prototype.forEach.call(dotsEl.children, function (d, i) {
      d.classList.toggle('on', i < buffered.length);
    });
    if (lockState.mode === 'locked') {
      titleEl.textContent = 'برنامج الموسيقى مقفول';
      subEl.textContent = 'اكتب الرمز بتاعك عشان تفتح';
      altEl.textContent = 'نسيت الرمز؟';
      altEl.onclick = forgot;
    } else if (lockState.mode === 'set') {
      titleEl.textContent = 'اعمل رمز للبرنامج';
      subEl.textContent = '٤ أرقام. البرنامج مش هيفتح غير بيهم على الجهاز ده.';
      altEl.textContent = 'من غير رمز';
      altEl.onclick = skip;
    } else if (lockState.mode === 'confirm') {
      titleEl.textContent = 'أكد الرمز';
      subEl.textContent = 'اكتب نفس الأربع أرقام تاني';
      altEl.textContent = 'ابدأ من الأول';
      altEl.onclick = function () { pendingFirst = null; lockState.mode = 'set'; buffered = ''; errEl.textContent = ''; render(); };
    }
  }

  var pendingFirst = null;

  function press(k) {
    if (k === '⌫') {
      buffered = buffered.slice(0, -1);
      render(); return;
    }
    if (!/^[0-9]$/.test(k)) return;
    if (buffered.length >= 4) return;
    buffered += k;
    render();
    if (buffered.length === 4) setTimeout(submit, 120);
  }

  function fail(msg) {
    errEl.textContent = msg;
    root.classList.add('shake');
    setTimeout(function () { root.classList.remove('shake'); }, 340);
    setTimeout(function () { buffered = ''; render(); }, 260);
  }

  function submit() {
    var pin = buffered;
    if (lockState.mode === 'locked') {
      hash(pin, lockState.pin.salt).then(function (h) {
        if (h === lockState.pin.hash) { unlock(); }
        else { fail('الرمز غلط'); }
      });
    } else if (lockState.mode === 'set') {
      pendingFirst = pin; buffered = ''; lockState.mode = 'confirm'; errEl.textContent = ''; render();
    } else if (lockState.mode === 'confirm') {
      if (pin === pendingFirst) {
        var salt = randomSalt();
        hash(pin, salt).then(function (h) {
          lockState.pin = { salt: salt, hash: h };
          write(lockState.pin);
          pendingFirst = null;
          unlock();
        });
      } else {
        pendingFirst = null; lockState.mode = 'set';
        fail('الرقمين مش زي بعض');
      }
    }
  }

  function unlock() {
    buffered = ''; errEl.textContent = '';
    root.classList.add('hidden');
    document.documentElement.classList.remove('music-locked');
    sessionStorage.setItem(SESSION_KEY, String(Date.now()));
  }

  function lockNow() {
    if (!lockState.pin) return;
    lockState.mode = 'locked'; buffered = ''; errEl.textContent = '';
    document.documentElement.classList.add('music-locked');
    root.classList.remove('hidden');
    render();
  }

  function skip() {
    lockState.pin = null; write(null); buffered = '';
    unlock();
  }

  function forgot() {
    openSheet('الرمز ده بيحمي البرنامج على الجهاز ده بس. لو نسيته، امسحه واعمل واحد جديد.', [
      { label: 'امسح الرمز وابدأ من جديد', cls: 'danger', fn: function () {
          closeSheet();
          lockState.pin = null; write(null);
          pendingFirst = null; buffered = ''; lockState.mode = 'set';
          root.classList.remove('hidden');
          document.documentElement.classList.add('music-locked');
          render();
        } },
      { label: 'إلغاء', cls: 'cancel', fn: closeSheet }
    ]);
  }

  var sheet = null;
  function closeSheet() { if (sheet) { sheet.classList.add('hidden'); } }
  function openSheet(text, actions) {
    if (!sheet) {
      sheet = el('div'); sheet.id = 'music-lock-sheet';
      document.body.appendChild(sheet);
      sheet.addEventListener('click', function (e) { if (e.target === sheet) closeSheet(); });
    }
    sheet.innerHTML = '';
    var box = el('div', 'sh');
    box.appendChild(el('div', 'sh-h', text));
    actions.forEach(function (a) {
      var b = el('button', 'sh-b' + (a.cls ? ' ' + a.cls : ''), a.label);
      b.type = 'button';
      b.addEventListener('click', a.fn);
      box.appendChild(b);
    });
    sheet.appendChild(box);
    sheet.classList.remove('hidden');
  }

  function openSettings() {
    var has = !!lockState.pin;
    var actions = [];
    if (has) {
      actions.push({ label: 'تغيير الرمز', fn: function () { closeSheet(); pendingFirst = null; lockState.mode = 'set'; buffered = ''; lockNow(); lockState.mode = 'set'; render(); } });
      actions.push({ label: 'إلغاء الرمز', cls: 'danger', fn: function () { closeSheet(); skip(); } });
    } else {
      actions.push({ label: 'اعمل رمز', fn: function () { closeSheet(); pendingFirst = null; lockState.mode = 'set'; buffered = ''; lockNow(); lockState.mode = 'set'; render(); } });
    }
    actions.push({ label: 'إغلاق', cls: 'cancel', fn: closeSheet });
    openSheet('القفل ده حماية على الجهاز بس، مش تشفير. اللي معاه الرابط يقدر يفتح الصفحة، بس أغانيك مش موجودة على النت أصلاً.', actions);
  }

  function init() {
    injectCSS();
    lockState.pin = read();
    build();
    if (lockState.pin) {
      document.documentElement.classList.add('music-locked');
      lockState.mode = 'locked';
    } else {
      lockState.mode = 'set';
      document.documentElement.classList.add('music-locked');
      root.classList.remove('hidden');
    }
    render();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { sessionStorage.setItem('music.lock.hidden', String(Date.now())); }
      else {
        var t = Number(sessionStorage.getItem('music.lock.hidden') || 0);
        if (lockState.pin && t && Date.now() - t > AUTO_LOCK_MS) lockNow();
      }
    });
    document.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-lock-settings]');
      if (t) { e.preventDefault(); openSettings(); }
    });
  }

  window.MusicLock = { openSettings: openSettings, lockNow: lockNow, hasPin: function () { return !!lockState.pin; } };

  // Discreet way back into the lock settings from inside the app: three quick taps
  // in the top-left corner (44x44) open the same sheet as [data-lock-settings].
  (function () {
    var taps = [];
    document.addEventListener('pointerdown', function (e) {
      if (e.clientX > 44 || e.clientY > 44) return;
      var now = Date.now();
      taps = taps.filter(function (t) { return now - t < 700; });
      taps.push(now);
      if (taps.length >= 3) { taps = []; openSettings(); }
    }, true);
  })();

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
