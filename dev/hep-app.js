// ============================================================
// APPLICATION LAYER v2.64.0
// ============================================================
const App=(()=>{
const PROTOCOL_NAME = 'Human Exchange Protocol';
const PROTOCOL_SHORT = 'HEP';
const PAIR_CODE_LENGTH = 4;
// v2.160.0 (Michael, Oct 18, after the two-phone walk): the scan path is PARKED. The scanner reads
// the codes where the camera is good (the Pixel took scan 1 at once) and not where it is not (the
// Galaxy could not read the 105-module code at any distance). Until a code can be read on an
// ordinary phone, HEP needs a connection to exchange. The code stays; this flag takes every way in
// off the screens and makes an incoming scan link a no-op. Flip it to bring the path back.
const OFFLINE_SCAN_PARKED = true; // declared here, above the URL parser that reads it
  'use strict';

  // --- Labels (single source for all user-facing text) ---
  const L = {
    exchange: 'Exchange',
    confirm: 'Confirm',
    settings: 'Settings',
    exchangeTitle: 'Exchange',
    confirmTitle: 'Confirm',
    shareChain: 'Share My Chain',
    providing: "I'm providing",
    receiving: "I'm receiving",
    description: 'Description',
    value: 'Declared Value',
    category: 'Category',
    duration: 'Duration (optional)',
    city: 'City (optional)',
    state: 'State (optional)',
    generateBtn: 'Generate Handshake',
  };

  // --- Sensor Capture Module ---
  // Captures physical reality data for chain records and PoH snapshots.
  // Initializes listeners at boot, provides captureSensor() for on-demand snapshots.
  var _sensor = { accel: null, gyro: null, light: null, pressure: null, battery: null, network: null, geo: null };
  var _sensorReady = false;

  function initSensors() {
    // Accelerometer -- on iOS 13+, requires requestPermission() first
    if (state.settings.sensorMotionGranted || !needsMotionPermission()) {
      attachMotionListeners();
    }
    // Battery
    if ('getBattery' in navigator) {
      navigator.getBattery().then(function(bat) {
        var update = function() { _sensor.battery = { level: bat.level, charging: bat.charging }; };
        update();
        bat.addEventListener('levelchange', update);
        bat.addEventListener('chargingchange', update);
      }).catch(function() {});
    }
    // Network
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
      var netUpdate = function() {
        _sensor.network = { type: conn.type, effectiveType: conn.effectiveType, downlink: conn.downlink, rtt: conn.rtt };
      };
      netUpdate();
      conn.addEventListener('change', netUpdate);
    }
    // Ambient light
    if ('AmbientLightSensor' in window) {
      try {
        var ls = new AmbientLightSensor();
        ls.addEventListener('reading', function() { _sensor.light = ls.illuminance; });
        ls.start();
      } catch(e) {}
    }
    // Pressure
    if ('PressureSensor' in window) {
      try {
        var ps = new PressureSensor();
        ps.addEventListener('reading', function() { _sensor.pressure = ps.pressure; });
        ps.start();
      } catch(e) {}
    } else if ('Barometer' in window) {
      try {
        var bs = new Barometer();
        bs.addEventListener('reading', function() { _sensor.pressure = bs.pressure; });
        bs.start();
      } catch(e) {}
    }
    _sensorReady = true;
  }

  function attachMotionListeners() {
    window.addEventListener('devicemotion', function(e) {
      var a = e.accelerationIncludingGravity;
      if (a && (a.x !== null || a.y !== null || a.z !== null)) {
        _sensor.accel = { x: a.x, y: a.y, z: a.z };
      }
    });
    window.addEventListener('deviceorientation', function(e) {
      if (e.alpha !== null || e.beta !== null || e.gamma !== null) {
        _sensor.gyro = { alpha: e.alpha, beta: e.beta, gamma: e.gamma };
      }
    });
  }

  function needsMotionPermission() {
    return typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
  }

  async function requestMotionPermission() {
    // iOS 13+ requires explicit permission for motion sensors
    if (!needsMotionPermission()) {
      // Android or older iOS -- just attach listeners, no permission needed
      attachMotionListeners();
      state.settings.sensorMotion = true;
      state.settings.sensorMotionGranted = true;
      save();
      return true;
    }
    try {
      var motionResult = await DeviceMotionEvent.requestPermission();
      var orientResult = await DeviceOrientationEvent.requestPermission();
      if (motionResult === 'granted' || orientResult === 'granted') {
        attachMotionListeners();
        state.settings.sensorMotion = true;
        state.settings.sensorMotionGranted = true;
        save();
        return true;
      }
      return false;
    } catch(e) {
      console.log('[sensor] Motion permission request failed:', e.message);
      return false;
    }
  }

  function getWebGLRenderer() {
    try {
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return null;
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch(e) { return null; }
  }

  function getCanvasFingerprint() {
    try {
      var c = document.createElement('canvas');
      c.width = 200; c.height = 50;
      var ctx = c.getContext('2d');
      ctx.textBaseline = 'top';
      ctx.font = '14px Arial';
      ctx.fillStyle = '#f60';
      ctx.fillRect(0, 0, 200, 50);
      ctx.fillStyle = '#069';
      ctx.fillText('HEP-fingerprint-2026', 2, 2);
      ctx.fillStyle = 'rgba(102,204,0,0.7)';
      ctx.fillText('HEP-fingerprint-2026', 4, 4);
      return c.toDataURL();
    } catch(e) { return null; }
  }

  async function sensorSha256(str) {
    var buf = new TextEncoder().encode(str);
    var hash = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hash)).map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  async function quickDeviceHash() {
    // Fast hash of current sensor + device state — no GPS wait
    // Used for cross-device comparison during exchange handshake
    var data = JSON.stringify({
      accel: _sensor.accel, gyro: _sensor.gyro, light: _sensor.light,
      pressure: _sensor.pressure, battery: _sensor.battery, network: _sensor.network,
      platform: navigator.platform, screen: screen.width + 'x' + screen.height,
      dpr: window.devicePixelRatio, touchPoints: navigator.maxTouchPoints,
      cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory,
      ts: Date.now()
    });
    return await sensorSha256(data);
  }

  async function captureSensor() {
    var geo = null;
    try {
      if ('geolocation' in navigator) {
        geo = await new Promise(function(resolve) {
          navigator.geolocation.getCurrentPosition(
            function(pos) { resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy, alt: pos.coords.altitude }); },
            function() { resolve(null); },
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 30000 }
          );
        });
      }
    } catch(e) {}

    var webgl = getWebGLRenderer();
    var canvas = getCanvasFingerprint();

    var sensorStr = JSON.stringify({ accel: _sensor.accel, gyro: _sensor.gyro, light: _sensor.light, pressure: _sensor.pressure, battery: _sensor.battery });
    var signalStr = JSON.stringify({ network: _sensor.network, geo: geo ? { lat: geo.lat, lng: geo.lng, alt: geo.alt } : null });
    var networkStr = JSON.stringify({ type: (_sensor.network || {}).type, effectiveType: (_sensor.network || {}).effectiveType, downlink: (_sensor.network || {}).downlink, rtt: (_sensor.network || {}).rtt });
    var deviceStr = JSON.stringify({ platform: navigator.platform, screen: screen.width + 'x' + screen.height, dpr: window.devicePixelRatio, touchPoints: navigator.maxTouchPoints, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory, webgl: webgl });

    var sensorHash = await sensorSha256(sensorStr);
    var signalHash = await sensorSha256(signalStr);
    var networkHash = await sensorSha256(networkStr);
    var webglHash = webgl ? await sensorSha256(webgl) : null;
    var canvasHash = canvas ? await sensorSha256(canvas) : null;

    var capMask = 0;
    if (geo) capMask |= 1;
    if (_sensor.accel) capMask |= 2;
    if (_sensor.gyro) capMask |= 4;
    if (_sensor.battery) capMask |= 8;
    if (_sensor.network) capMask |= 16;
    if (_sensor.light !== null) capMask |= 32;
    if (_sensor.pressure !== null) capMask |= 64;

    return {
      geo: geo, device: deviceStr, sensorHash: sensorHash, signalHash: signalHash,
      networkHash: networkHash, webglHash: webglHash, canvasHash: canvasHash,
      batteryState: _sensor.battery, capabilityMask: capMask, timestamp: new Date().toISOString()
    };
  }

  // --- State ---
  let state = {
    initialized: false,
    chain: [],
    publicKey: null, privateKey: null,
    publicKeyJwk: null, privateKeyJwk: null,
    fingerprint: '',
    pin: '',
    declarations: { name: '', about: '', photo: null, photoDate: null, skills: [], education: [] },
    settings: { locationAuto: false, hideNames: false, hideLocations: true, witnessUrl: DEFAULT_WITNESS_URL, sensorMotion: false, sensorMotionGranted: false },
    direction: 'provided',
    pendingHandshake: null,
    proposalPath: 'inperson',
    settlementPayload: null,
    doneSummary: '',
    doneDetails: null,
  };

  // v2.99.3: production and the /dev/ build share one origin, so they used to
  // share one chain in localStorage and an open production tab could overwrite
  // what dev saved. Production keeps the original key (every real user's data
  // is there); /dev/ gets its own, copied once from the shared key so testers
  // keep their chain. Path-based, so the same file promotes unchanged.
  const SK = (function() {
    var prodKey = 'hcp_dev_data';
    if (window.location.pathname.indexOf('/dev/') !== 0) {
      // v2.136.0 (Michael, Oct 13): production jumps from v2.99.3 to the dev build, and testers'
      // real chains have lived in the dev store since Oct 3. Once, on a production load: if this
      // browser has a dev store for the same chain that holds every production record (by
      // signature), carry it into production. The old production store is kept beside it, never
      // deleted. A different chain, or a production record the dev store lacks, leaves production
      // untouched. Local only: nothing leaves the device.
      try {
        var carried = 'hep_prod_carried_v2136';
        var devKey0 = 'hep_devbuild_data';
        if (localStorage.getItem(carried) === null) {
          var dRaw = localStorage.getItem(devKey0), pRaw = localStorage.getItem(prodKey);
          var dD = dRaw ? JSON.parse(dRaw) : null, pD = pRaw ? JSON.parse(pRaw) : null;
          var dC = (dD && Array.isArray(dD.chain)) ? dD.chain : [], pC = (pD && Array.isArray(pD.chain)) ? pD.chain : [];
          var why = 'no dev store';
          if (dC.length && localStorage.getItem(devKey0 + '_keys') !== null) {
            var take = false;
            if (!pC.length) { take = true; why = 'production empty'; }
            else if (pD.fingerprint && pD.fingerprint === dD.fingerprint) {
              var have = {}; dC.forEach(function(r) { if (r && r.signature) have[r.signature] = 1; });
              var missing = pC.filter(function(r) { return !(r && r.signature && have[r.signature]); }).length;
              if (!missing && dC.length >= pC.length) { take = true; why = 'same chain, dev holds all ' + pC.length + ' production records'; }
              else why = 'same chain, ' + missing + ' production records not in dev: left alone';
            } else why = 'different chain: left alone';
            if (take) {
              ['', '_keys', '_backup'].forEach(function(sfx) {
                var old = localStorage.getItem(prodKey + sfx);
                if (old !== null) localStorage.setItem(prodKey + '_before_v2136' + sfx, old);
                var v = localStorage.getItem(devKey0 + sfx);
                if (v !== null) localStorage.setItem(prodKey + sfx, v); else localStorage.removeItem(prodKey + sfx);
              });
            }
          }
          localStorage.setItem(carried, '1');
          console.log('[storage] production carry from dev: ' + why);
        }
      } catch (e) { console.warn('[storage] production carry failed:', e && e.message); }
      return prodKey;
    }
    var devKey = 'hep_devbuild_data';
    try {
      // v2.104.1: remember the copy so it happens once ever. Before this, deleting
      // the dev chain and reloading copied production's chain straight back in.
      // A dev store that already exists counts as copied.
      var copiedFlag = 'hep_devbuild_copied';
      if (localStorage.getItem(devKey) !== null) localStorage.setItem(copiedFlag, '1');
      if (localStorage.getItem(copiedFlag) === null && localStorage.getItem(devKey) === null && localStorage.getItem(prodKey) !== null) {
        ['', '_keys', '_backup'].forEach(function(sfx) {
          var v = localStorage.getItem(prodKey + sfx);
          if (v !== null) localStorage.setItem(devKey + sfx, v);
        });
        localStorage.setItem(copiedFlag, '1');
        console.log('[storage] dev build: copied chain from the shared key once');
      }
    } catch (e) { console.warn('[storage] dev key copy failed:', e && e.message); }
    return devKey;
  })();

  // --- Storage ---
  function save() {
    localStorage.setItem(SK, JSON.stringify({
      chain: state.chain, fingerprint: state.fingerprint,
      declarations: state.declarations, settings: state.settings,
    }));
  }
  async function saveKeys(pin) {
    localStorage.setItem(SK + '_keys', JSON.stringify(
      await HCP.encryptWithPIN(state.devicePublicKeyJwk ? { publicKey: state.publicKeyJwk, privateKey: state.privateKeyJwk, devicePublicKey: state.devicePublicKeyJwk } : { publicKey: state.publicKeyJwk, privateKey: state.privateKeyJwk }, pin)
    ));
  }
  function load() {
    const raw = localStorage.getItem(SK);
    if (!raw) return false;
    const d = JSON.parse(raw);
    state.chain = d.chain || [];
    state.fingerprint = d.fingerprint || '';
    state.declarations = Object.assign({ name: '', about: '', photo: null, photoDate: null, skills: [], rangeSimpleVal: 0, rangeComplexVal: 0, rangeDailyVal: 0, valTagsSimple: [], valTagsComplex: [], valTagsDaily: [] }, d.declarations || {});
    if (!Array.isArray(state.declarations.skills)) state.declarations.skills = [];
    if (!state.declarations.skills) state.declarations.skills = [];
    if (!Array.isArray(state.declarations.services)) state.declarations.services = [];
    if (!Array.isArray(state.declarations.education)) state.declarations.education = [];
    state.settings = Object.assign({ locationAuto: false, hideNames: false, hideLocations: true, witnessUrl: DEFAULT_WITNESS_URL, sensorMotion: false, sensorMotionGranted: false }, d.settings || {});
    if (!state.settings.witnessUrl) state.settings.witnessUrl = DEFAULT_WITNESS_URL;
    return true;
  }
  async function loadKeys(pin) {
    const raw = localStorage.getItem(SK + '_keys');
    if (!raw) throw new Error('No keys');
    const keys = await HCP.decryptWithPIN(JSON.parse(raw), pin);
    state.publicKeyJwk = keys.publicKey;
    state.privateKeyJwk = keys.privateKey;
    // v2.105.0: an attached device signs with its own key; publicKey stays the chain's root (identity).
    state.devicePublicKeyJwk = keys.devicePublicKey || null;
    const pair = await HCP.importKeyPair(keys.publicKey, keys.privateKey);
    state.publicKey = pair.publicKey;
    state.privateKey = pair.privateKey;
  }

  // --- Chain append (handles genesis protocol commitment) ---
  async function appendRecord(record) {
    // Same-owner rule (v2.108.0, protocol): a chain never records an exchange
    // with itself, whichever path produced the record (session, pipe, offline).
    if (HCP.isAct(record) && record.counterparty && record.counterparty === state.fingerprint) {
      console.log('[self] refused to write an exchange with this chain\'s own fingerprint');
      throw new Error('A chain cannot exchange with itself');
    }
    // Duplicate guard: reject if last record matches counterparty + value + timestamp within 30s.
    // v2.101.0: acts only. A parent record has value 0 and no counterparty, like a ping,
    // and would otherwise be dropped silently after a recent ping.
    if (state.chain.length > 0 && HCP.isAct(record)) {
      const last = state.chain[state.chain.length - 1];
      if (last.counterparty === record.counterparty && last.value === record.value && last.energyState === record.energyState) {
        const timeDiff = Math.abs(new Date(record.timestamp).getTime() - new Date(last.timestamp).getTime());
        if (timeDiff < 30000) {
          console.log('[chain] Duplicate record blocked:', record.counterparty, record.value, timeDiff + 'ms');
          return;
        }
      }
    }
    if (state.chain.length === 0 && !record.protocolCommitment) {
      record.protocolCommitment = HCP.bufToHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(HCP.COMMITMENT_TEXT)));
    }
    await HCP.appendToChain(state.chain, record, state.privateKey);
  }

  // --- Screens ---
  function showScreen(id) { document.querySelectorAll('.screen').forEach(s => { s.classList.remove('active'); s.style.display = 'none'; }); const el = document.getElementById(id); el.classList.add('active'); el.style.display = 'flex'; }
  var _returnToWallet = false;
  var _walletSub = null; // v2.114.0: which Account sheet to reopen on return
  function showModal(id) {
    if (fabOpen) toggleFab();
    const el = document.getElementById(id + '-overlay');
    el.style.display = 'flex';
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('active')));
  }
  function closeModal(id) {
    const el = document.getElementById(id + '-overlay');
    if (!el) {
      // Defensive: a caller is asking to close a modal whose HTML no longer
      // exists (e.g. v2.61.2 removed the settings-overlay element but a few
      // dangling closeModal('settings') calls remained, silently throwing
      // and aborting the rest of their containing functions). Return cleanly
      // so the caller can continue.
      return;
    }
    el.classList.remove('active');
    setTimeout(() => { if (!el.classList.contains('active')) el.style.display = 'none'; }, 320);
    // Return to wallet if this was a child modal
    if (_returnToWallet && (id === 'chain')) {
      _returnToWallet = false;
      setTimeout(() => { var fh = _mcFromHome; openWallet(); _mcFromHome = fh; if (_walletSub) mcOpen(_walletSub); _walletSub = null; }, 340);
    }
    // Refresh active tab after modal closes (e.g., exchange completed)
    if (activeTab) setTimeout(function() { switchTab(activeTab); }, 350);
  }

  // --- Toast ---
  function toast(msg) { const el = document.getElementById('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(el._tid); el._tid = setTimeout(() => el.classList.remove('show'), 2000); }

  // --- Utilities ---
  function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  function openCamera() {
    toast('Open your camera app \u2014 point at the QR code');
  }

  // --- PIN ---
  function buildNumpad(cid, did, len, cb) {
    const container = document.getElementById(cid), display = document.getElementById(did);
    let val = '';
    display.innerHTML = '';
    for (let i = 0; i < len; i++) { const d = document.createElement('div'); d.className = 'pin-dot'; display.appendChild(d); }
    container.innerHTML = '';
    ['1','2','3','4','5','6','7','8','9','','0','\u232b'].forEach(k => {
      const b = document.createElement('button');
      if (k === '') b.className = 'empty';
      else if (k === '\u232b') { b.className = 'del'; b.textContent = '\u232b'; }
      else b.textContent = k;
      b.addEventListener('click', () => {
        if (!k) return;
        if (k === '\u232b') val = val.slice(0, -1);
        else if (val.length < len) val += k;
        const dots = display.querySelectorAll('.pin-dot');
        dots.forEach((d, i) => { d.classList.toggle('filled', i < val.length); d.classList.remove('error'); });
        if (val.length === len) setTimeout(() => cb(val, () => { val = ''; dots.forEach(d => d.classList.remove('filled')); }, () => { dots.forEach(d => d.classList.add('error')); setTimeout(() => { val = ''; dots.forEach(d => { d.classList.remove('filled', 'error'); }); }, 500); }), 150);
      });
      container.appendChild(b);
    });
  }

  // --- Setup ---
  let setupPIN = '';

  function setupStep(step) {
    document.querySelectorAll('#setup .step').forEach(s => s.classList.remove('active'));
    document.getElementById('setup-' + step).classList.add('active');
    // Scroll to top of setup screen
    document.getElementById('setup').scrollTop = 0;
    if (step === 'name' && inviteOnboardingActive()) {
      var nameStepEl = document.getElementById('setup-name');
      if (nameStepEl && !document.getElementById('invite-name-hint')) {
        nameStepEl.insertAdjacentHTML('afterbegin', '<div id="invite-name-hint" style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:12px 14px; margin-bottom:16px; font-size: var(--fs-label); color:var(--text-dim); line-height:1.5;">Someone invited you to record an exchange together. Use your name, an alias, whatever you want in this moment. You can ground it further later.</div>');
      }
    }
    if (step === 'pin') {
      var pinStepEl = document.getElementById('setup-pin');
      var gEl = pinStepEl && pinStepEl.querySelector('.guidance'), lEl = pinStepEl && pinStepEl.querySelector('.pin-label');
      if (gEl && gEl.dataset.orig === undefined) { gEl.dataset.orig = gEl.innerHTML; lEl.dataset.orig = lEl.textContent; }
      if (attachPendingPin && attachPinCheckData) {
        if (gEl) gEl.textContent = 'Enter the PIN you use on your other device. It will be your PIN here too, so there is only one to remember.';
        if (lEl) lEl.textContent = 'Your PIN';
        buildNumpad('setup-numpad', 'setup-pin-display', 4, async (pin, reset, shake) => {
          var c = await atPinCheck(pin, attachPinCheckData.salt);
          if (c.hash === attachPinCheckData.hash) { attachFinishPin(pin); return; }
          if (gEl) gEl.textContent = 'That is not the PIN from your other device. Try again.';
          shake();
        });
      } else {
        if (gEl && gEl.dataset.orig !== undefined) { gEl.innerHTML = gEl.dataset.orig; lEl.textContent = lEl.dataset.orig; }
        buildNumpad('setup-numpad', 'setup-pin-display', 4, (pin, reset) => { setupPIN = pin; reset(); setupStep('confirm'); });
      }
    }
    else if (step === 'confirm') buildNumpad('setup-confirm-numpad', 'setup-confirm-display', 4, async (pin, reset, shake) => { if (pin === setupPIN) { if (attachPendingPin) { attachFinishPin(pin); return; } state.pin = pin; setupStep(inviteOnboardingActive() ? 'name' : 'photo'); } else shake(); });
  }

  function setupChoose() { setupStep('choose'); }
  function capturePhoto() { document.getElementById('photo-capture-input').click(); }
  function uploadPhoto() { document.getElementById('photo-file-input').click(); }
  function handlePhotoFile(event) {
    const file = event.target.files[0]; if (!file) return;
    const isCamera = event.target.hasAttribute('capture');
    const reader = new FileReader();
    reader.onload = e => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); const max = 400; let w = img.width, h = img.height; if (w > h) { if (w > max) { h = h * max / w; w = max; } } else { if (h > max) { w = w * max / h; h = max; } } c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h); const du = c.toDataURL('image/jpeg', 0.8); state.declarations.photo = du; state.declarations.photoDate = new Date().toISOString(); state.declarations.photoSource = isCamera ? 'camera' : 'file'; const p = document.getElementById('setup-photo-preview'); p.innerHTML = '<img src="' + du + '">'; p.classList.add('has-photo'); }; img.src = e.target.result; };
    reader.readAsDataURL(file); event.target.value = '';
  }
  function submitDeclarations() {
    state.declarations.about = document.getElementById('setup-about').value.trim();
    // Save name from the name step
    state.declarations.name = (document.getElementById('setup-name-input').value || '').trim();
    // Invite pipeline 1c: the trimmed path generates identity now.
    // Photo, sensors, and the rest of the declaration stay available
    // afterward; the protocol already treats them as optional, and a
    // chain that grounds itself over time looks like what it is.
    if (inviteOnboardingActive()) { setupStep('generating'); generateIdentity(state.pin); return; }
    // Skip range exercise (now available in Learn tab as "Find Your Unit")
    setupStep('sensors');
  }
  function skipDeclarations() {
    // Save name from the name step
    state.declarations.name = (document.getElementById('setup-name-input').value || '').trim();
    if (inviteOnboardingActive()) { setupStep('generating'); generateIdentity(state.pin); return; }
    setupStep('sensors');
  }

  // --- Range sub-step navigation ---
  let rangeStep = 0;

  function rangeNav(step) {
    // Validate before advancing
    if (step > rangeStep) {
      if (rangeStep === 1) {
        const cv = parseFloat(document.getElementById('range-cancer-val').value);
        if (!cv || cv <= 0) { toast('Give it a value before continuing'); return; }
      } else if (rangeStep === 2) {
        const sv = parseFloat(document.getElementById('range-simple-val').value);
        if (!sv || sv <= 0) { toast('Give the small favor a number before continuing'); return; }
      } else if (rangeStep === 3) {
        const dv = parseFloat(document.getElementById('range-daily-val').value);
        if (!dv || dv <= 0) { toast('Give a full day of work a number before continuing'); return; }
      } else if (rangeStep === 4) {
        const cv = parseFloat(document.getElementById('range-complex-val').value);
        const sv = parseFloat(document.getElementById('range-simple-val').value);
        if (!cv || cv <= 0) { toast('Give your best work a number before continuing'); return; }
        if (cv <= sv) { toast('This should be higher than your small favor'); return; }
      }
    }

    rangeStep = step;
    document.querySelectorAll('#setup-range .range-substep').forEach(s => s.classList.remove('active'));
    const target = document.querySelector('#setup-range .range-substep[data-rs="' + step + '"]');
    if (target) target.classList.add('active');

    // Update progress dots
    document.querySelectorAll('#range-progress .rp-dot').forEach((d, i) => {
      d.className = 'rp-dot' + (i < step ? ' done' : i === step ? ' current' : '');
    });

    // Populate dynamic references
    if (step === 3) {
      const sv = document.getElementById('range-simple-val').value;
      const ref = document.getElementById('range-ref-daily');
      if (sv) { ref.textContent = 'You valued a small favor at ' + sv + '. Now think about a full day.'; ref.style.display = 'block'; }
      else { ref.style.display = 'none'; }
    } else if (step === 4) {
      const sv = document.getElementById('range-simple-val').value;
      const dvl = document.getElementById('range-daily-val').value;
      const ref = document.getElementById('range-ref-complex');
      if (sv && dvl) { ref.textContent = 'You valued a small favor at ' + sv + ' and a full day at ' + dvl + '. Now think about the best you are capable of.'; ref.style.display = 'block'; }
      else { ref.style.display = 'none'; }
    } else if (step === 5) {
      buildRangeResult();
    }

    document.getElementById('setup').scrollTop = 0;
  }

  function toggleValTag(el) { el.classList.toggle('selected'); }

  function getValTags(containerId) {
    const tags = [];
    document.querySelectorAll('#' + containerId + ' .val-tag.selected').forEach(t => tags.push(t.textContent));
    return tags;
  }

  function buildRangeResult() {
    const sv = parseFloat(document.getElementById('range-simple-val').value) || 0;
    const cv = parseFloat(document.getElementById('range-complex-val').value) || 0;
    const dv = parseFloat(document.getElementById('range-daily-val').value) || 0;
    const sd = 'A small favor';
    const cd = 'Your best work';
    const dd = 'A full day of work';

    const container = document.getElementById('range-result-viz');
    if (!sv || !cv || cv <= sv) { container.innerHTML = '<p style="color:var(--text-faint);">Complete all steps to see your values.</p>'; return; }

    const SCALE_MAX = 1000000;
    function fmt(n) { return n.toLocaleString(); }

    // Calculate the true linear percentage for the highest user value
    var maxUserVal = Math.max(sv, cv, dv);
    var pctOfScale = Math.round((maxUserVal / SCALE_MAX) * 100);
    var barPct = Math.max(5, Math.min(pctOfScale, 95)); // visual width of green zone, at least 5%

    var html = '';

    // Full scale bar
    html += '<div style="margin-top:8px;">';
    html += '<div style="display:flex; justify-content:space-between; font-size:11px; color:var(--text-faint); margin-bottom:4px;"><span>0</span><span>1,000,000</span></div>';
    html += '<div style="position:relative; height:16px; background:var(--bg-input); border-radius:8px; border:1px solid var(--border);">';
    html += '<div style="position:absolute; left:0; top:0; bottom:0; width:' + barPct + '%; background:rgba(43,140,62,0.3); border-radius:8px 0 0 8px;"></div>';
    html += '<div style="position:absolute; right:0; top:0; bottom:0; width:3px; background:var(--red); border-radius:0 8px 8px 0;"></div>';
    html += '</div>';

    // Labels row
    html += '<div style="display:flex; justify-content:space-between; align-items:flex-start; margin-top:6px;">';
    html += '<div style="font-size:11px; color:var(--green); font-weight:500;"><svg class="icon icon-md"><use href="#icon-chevron-down"/></svg> you are here</div>';
    html += '<div style="font-size:11px; color:var(--text-dim); text-align:right;">';
    html += '<span style="display:inline-block; width:6px; height:6px; border-radius:50%; background:var(--red); vertical-align:middle; margin-right:3px;"></span>';
    html += '1,000,000 — Curing cancer</div>';
    html += '</div>';

    // Callout box
    html += '<div style="margin-top:12px; border-left:2px solid var(--green); padding:14px 0 14px 14px; background:var(--bg-raised); border-radius:0 var(--radius) var(--radius) 0;">';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:12px;">Your values on the shared scale:</div>';

    // Simple
    html += '<div style="display:flex; align-items:center; gap:8px; margin-bottom:10px;">';
    html += '<div style="width:10px; height:10px; border-radius:50%; background:var(--green); flex-shrink:0;"></div>';
    html += '<div style="font-size: var(--fs-label);"><span style="font-weight:500; color:var(--accent); margin-right:6px;">' + fmt(sv) + '</span><span style="color:var(--text-dim);">' + sd + '</span></div>';
    html += '</div>';
    var stags = getValTags('vt-simple');
    if (stags.length) html += '<div style="font-size:11px; color:var(--text-faint); margin:-6px 0 10px 18px;">' + stags.join(' · ') + '</div>';

    // Daily
    if (dv > 0) {
      html += '<div style="display:flex; align-items:center; gap:8px; margin-bottom:10px;">';
      html += '<div style="width:10px; height:10px; border-radius:50%; background:var(--blue, #6ba3d6); flex-shrink:0;"></div>';
      html += '<div style="font-size: var(--fs-label);"><span style="font-weight:500; color:var(--accent); margin-right:6px;">' + fmt(dv) + '</span><span style="color:var(--text-dim);">' + dd + '</span></div>';
      html += '</div>';
      var dtags = getValTags('vt-daily');
      if (dtags.length) html += '<div style="font-size:11px; color:var(--text-faint); margin:-6px 0 10px 18px;">' + dtags.join(' · ') + '</div>';
    }

    // Complex / Personal ceiling
    html += '<div style="display:flex; align-items:center; gap:8px;">';
    html += '<div style="width:10px; height:10px; border-radius:50%; background:var(--red, #d66b6b); flex-shrink:0;"></div>';
    html += '<div style="font-size: var(--fs-label);"><span style="font-weight:500; color:var(--accent); margin-right:6px;">' + fmt(cv) + '</span><span style="color:var(--text-dim);">' + cd + '</span></div>';
    html += '</div>';
    var ctags = getValTags('vt-complex');
    if (ctags.length) html += '<div style="font-size:11px; color:var(--text-faint); margin:4px 0 0 18px;">' + ctags.join(' · ') + '</div>';

    html += '</div>'; // close callout

    // Context message
    html += '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-top:14px; line-height:1.6;">';
    html += 'Almost everything you will ever exchange fits in a small portion of the full scale. That is completely normal. The range exists so that when something truly extraordinary happens, the scale can hold it. You and every other person share this same ruler.';
    html += '</div>';

    html += '</div>';
    container.innerHTML = html;
  }

  function rangeUpdate() {
    // Legacy compatibility — no longer drives live updates, result is built on step 5
  }

  function submitRange() {
    const sv = parseFloat(document.getElementById('range-simple-val').value);
    const cv = parseFloat(document.getElementById('range-complex-val').value);
    if (!sv || !cv || sv <= 0 || cv <= 0) {
      toast('Please fill in at least your simple and best work values');
      return;
    }
    if (cv <= sv) {
      toast('Your best work value should be higher than your small favor value');
      return;
    }
    // Save name from the name step
    state.declarations.name = (document.getElementById('setup-name-input').value || '').trim();
    // Save range exercise values — calibration, not permanent declaration
    state.declarations.rangeSimpleVal = sv;
    state.declarations.rangeComplexVal = cv;
    state.declarations.rangeDailyVal = parseFloat(document.getElementById('range-daily-val').value) || 0;
    state.declarations.rangeDeclaredAt = new Date().toISOString();
    state.declarations.scaleMax = 1000000; // Universal scale constant
    // Save valuation tags
    state.declarations.valTagsSimple = getValTags('vt-simple');
    state.declarations.valTagsDaily = getValTags('vt-daily');
    state.declarations.valTagsComplex = getValTags('vt-complex');
    setupStep('sensors');
  }

  function skipRange() {
    // Save name from the name step
    state.declarations.name = (document.getElementById('setup-name-input').value || '').trim();
    // Range stays at 0/empty — pending state
    setupStep('sensors');
  }

  // --- Onboarding sensor toggles ---
  function setupToggleLocation() {
    var sw = document.getElementById('setup-switch-location');
    if (state.settings.locationAuto) {
      state.settings.locationAuto = false;
      sw.classList.remove('on');
    } else {
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          function() { state.settings.locationAuto = true; sw.classList.add('on'); save(); toast('Location enabled'); },
          function() { state.settings.locationAuto = false; sw.classList.remove('on'); save(); toast('Location denied by browser'); },
          { timeout: 10000 }
        );
      } else {
        toast('Location not available on this device');
      }
    }
    save();
  }

  function setupToggleMotion() {
    var sw = document.getElementById('setup-switch-motion');
    if (state.settings.sensorMotion) {
      state.settings.sensorMotion = false;
      sw.classList.remove('on');
      save();
      return;
    }
    // iOS requires explicit permission request behind user gesture
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      DeviceMotionEvent.requestPermission().then(function(result) {
        if (result === 'granted') {
          state.settings.sensorMotion = true;
          state.settings.sensorMotionGranted = true;
          sw.classList.add('on');
          save();
          toast('Motion sensors enabled');
        } else {
          toast('Motion permission denied');
        }
      }).catch(function() { toast('Motion permission failed'); });
    } else {
      // Android/desktop — no permission needed
      state.settings.sensorMotion = true;
      state.settings.sensorMotionGranted = true;
      sw.classList.add('on');
      save();
      toast('Motion sensors enabled');
    }
  }

  function submitSensors() {
    // Save name from the name step (safety — may already be saved)
    state.declarations.name = (document.getElementById('setup-name-input').value || '').trim();
    setupStep('generating');
    generateIdentity(state.pin);
  }

  // --- Skills ---
  // v2.81.0: on "About you" (prefix 'edit') skills change a draft that Save commits and X discards; setup still writes straight to state.
  function skillList(prefix) {
    if (prefix === 'edit' && _declDraft) return _declDraft.skills;
    if (!Array.isArray(state.declarations.skills)) state.declarations.skills = [];
    return state.declarations.skills;
  }
  function addSkill(prefix) {
    const input = document.getElementById(prefix + '-skill-input');
    const raw = input.value.trim();
    if (!raw) return;
    const list = skillList(prefix);
    const items = raw.split(',').map(s => s.trim()).filter(s => s.length > 0);
    let added = 0;
    items.forEach(val => {
      if (!list.includes(val)) {
        list.push(val);
        added++;
      }
    });
    if (added === 0 && items.length > 0) { toast('Already added'); return; }
    input.value = '';
    renderSkillsList(prefix);
  }

  // v2.83.0: Education, a second list on "About you" (degrees, courses, books, mentoring, self-study). Phone-local like skills; draft until Save.
  function addEdu() {
    if (!_declDraft) return;
    const input = document.getElementById('edit-edu-input');
    const items = input.value.split(',').map(s => s.trim()).filter(s => s.length > 0);
    if (!items.length) return;
    let added = 0;
    items.forEach(v => { if (!_declDraft.education.includes(v)) { _declDraft.education.push(v); added++; } });
    if (!added) { toast('Already added'); return; }
    input.value = '';
    renderEduList();
  }
  // v2.84.0: drag to reorder a typed list (DESIGN.md rule 11a). Press the grip and drag; rows swap in place, nothing slides (rule 4a).
  // Pointer events cover mouse and touch alike. The new order lands in the draft; Save commits it like any other change.
  function dcDrag(e, key) {
    if (!_declDraft) return;
    var list = key === 'education' ? _declDraft.education : _declDraft.skills;
    var handle = e.currentTarget, row = handle.closest('.exs-row'), box = row && row.parentNode;
    if (!box) return;
    e.preventDefault();
    // Listen on window, not the handle: moving the row in the DOM releases pointer capture, which lost the drag after the first swap.
    row.classList.add('dc-dragging'); document.body.classList.add('dc-drag');
    function move(ev) {
      if (ev.pointerId !== e.pointerId) return;
      var y = ev.clientY;
      var others = Array.prototype.filter.call(box.children, function(r) { return r !== row; });
      var idx = others.filter(function(r) { var b = r.getBoundingClientRect(); return b.top + b.height / 2 < y; }).length;
      var ref = others[idx] || null;
      if (ref !== row.nextElementSibling) box.insertBefore(row, ref);
    }
    function up(ev) {
      if (ev && ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      row.classList.remove('dc-dragging'); document.body.classList.remove('dc-drag');
      var order = Array.prototype.map.call(box.children, function(r) { return list[+r.dataset.i]; });
      list.splice.apply(list, [0, list.length].concat(order));
      if (key === 'education') renderEduList(); else renderSkillsList('edit');
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }

  function removeEdu(idx) { if (!_declDraft) return; _declDraft.education.splice(idx, 1); renderEduList(); }
  function renderEduList() {
    const c = document.getElementById('edit-edu-list'); if (!c || !_declDraft) return;
    c.innerHTML = '';
    _declDraft.education.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'exs-row mc-vrow';
      row.dataset.i = i;
      row.innerHTML = (_declDraft.education.length > 1 ? '<button class="dc-grip" aria-label="Drag to reorder" onpointerdown="App.dcDrag(event,\'education\')"><svg width="20" height="20" aria-hidden="true"><use href="#icon-grip"/></svg></button>' : '') + '<div class="exs-rowmain"><div class="exs-body">' + esc(item) + '</div></div><button class="dc-rm" onclick="App.removeEdu(' + i + ')">Remove</button>';
      c.appendChild(row);
    });
  }

  function removeSkill(prefix, idx) {
    skillList(prefix).splice(idx, 1);
    renderSkillsList(prefix);
  }

  function renderSkillsList(prefix) {
    const container = document.getElementById(prefix + '-skills-list');
    container.innerHTML = '';
    if (prefix === 'edit') {
      // v2.81.0: plain rows with the word Remove (rule 15: X means back, so no x on a row)
      skillList('edit').forEach((skill, i) => {
        const row = document.createElement('div');
        row.className = 'exs-row mc-vrow';
        row.dataset.i = i;
        row.innerHTML = (skillList('edit').length > 1 ? '<button class="dc-grip" aria-label="Drag to reorder" onpointerdown="App.dcDrag(event,\'skills\')"><svg width="20" height="20" aria-hidden="true"><use href="#icon-grip"/></svg></button>' : '') + '<div class="exs-rowmain"><div class="exs-body">' + esc(skill) + '</div></div><button class="dc-rm" onclick="App.removeSkill(\'edit\',' + i + ')">Remove</button>';
        container.appendChild(row);
      });
      return;
    }
    state.declarations.skills.forEach((skill, i) => {
      const chip = document.createElement('div');
      chip.className = 'skill-chip';
      chip.innerHTML = esc(skill) + '<span class="skill-remove" onclick="App.removeSkill(\'' + prefix + '\',' + i + ')">\u00d7</span>';
      container.appendChild(chip);
    });
  }

  function toggleSkillPicker() {
    const picker = document.getElementById('ex-skill-picker');
    const visible = picker.style.display !== 'none';
    picker.style.display = visible ? 'none' : 'block';
    document.getElementById('ex-skill-toggle').textContent = visible ? 'Attach skills' : 'Hide skills';
  }

  function renderSkillPicker() {
    const skills = state.declarations.skills;
    const btn = document.getElementById('ex-skill-toggle');
    if (!skills.length) { btn.style.display = 'none'; document.getElementById('ex-skill-picker').style.display = 'none'; return; }
    btn.style.display = 'block';
    const container = document.getElementById('ex-skill-chips');
    container.innerHTML = '';
    skills.forEach(skill => {
      const chip = document.createElement('button');
      chip.className = 'skill-pick';
      chip.textContent = skill;
      chip.addEventListener('click', () => { chip.classList.toggle('selected'); });
      container.appendChild(chip);
    });
  }

  function getSelectedSkills() {
    const chips = document.querySelectorAll('#ex-skill-chips .skill-pick.selected');
    return Array.from(chips).map(c => c.textContent);
  }

  async function generateIdentity(pin) {
    const pair = await HCP.generateKeyPair();
    state.publicKey = pair.publicKey; state.privateKey = pair.privateKey;
    state.publicKeyJwk = await HCP.exportKey(pair.publicKey); state.privateKeyJwk = await HCP.exportKey(pair.privateKey);
    state.fingerprint = await HCP.keyFingerprint(state.publicKeyJwk);
    state.chain = HCP.createChain(); state.initialized = true;

    // Create genesis record with photoHash and sensor snapshot
    try {
      const genesisFields = {};
      // Hash the photo if present
      if (state.declarations.photo) {
        const photoBytes = new TextEncoder().encode(state.declarations.photo);
        const photoHash = HCP.bufToHex(await crypto.subtle.digest('SHA-256', photoBytes));
        genesisFields.photoHash = photoHash;
        if (photoBytes.byteLength > MAX_PHOTO_BYTES) {
          console.warn('Photo exceeds MAX_PHOTO_BYTES (' + photoBytes.byteLength + '/' + MAX_PHOTO_BYTES + '), storing hash only');
          toast('Photo too large for on-chain storage. Hash recorded.');
        } else {
          genesisFields.photoData = state.declarations.photo;
        }
      }
      // Capture sensor data
      try {
        var snap = await captureSensor();
        if (snap.geo) genesisFields.geo = snap.geo;
        if (snap.device) genesisFields.device = snap.device;
        if (snap.sensorHash) genesisFields.sensorHash = snap.sensorHash;
        genesisFields.pohSnapshot = {
          signalHash: snap.signalHash,
          networkHash: snap.networkHash,
          webglHash: snap.webglHash,
          canvasHash: snap.canvasHash,
          batteryState: snap.batteryState,
          capabilityMask: snap.capabilityMask,
          capturedAt: snap.timestamp
        };
      } catch(se) { console.log('[genesis] Sensor capture failed:', se.message); }

      genesisFields.connectivityAvailable = navigator.onLine;
      const genesisRecord = await HCP.createGenesis(genesisFields);
      await HCP.appendToChain(state.chain, genesisRecord, state.privateKey);
      console.log('[genesis] Record created with photoHash:', genesisFields.photoHash ? 'yes' : 'no');
    } catch(ge) { console.log('[genesis] Creation failed:', ge.message); }

    await saveKeys(pin); save();
    document.getElementById('setup-fp').textContent = state.fingerprint;
    // Invite pipeline 1c: an invited person skips the done branching
    // screen entirely; the exchange they were invited into IS the next
    // step. state.initialized is true by this point, so the redemption
    // proceeds.
    if (hasPendingInvite()) {
      showScreen('home'); refreshHome(); showPendingUpdateBanner();
      checkPendingInvite();
      return;
    }
    setupStep('done');
  }
  function completeSetup() { showScreen('home'); refreshHome(); showPendingUpdateBanner(); checkPingOnOpen(); handleIncomingPayload(); } // v2.159.0: a scan link that arrived before the chain existed is handled now, not swallowed

  // --- Lock ---
  // --- PIN attempt tracking ---
  var _pinAttempts = 0;
  var _pinFirstAttemptTime = 0;
  var _pinCooldownActive = false;
  var PIN_MAX_FREE = 5;
  var PIN_COOLDOWN_SECS = 10;
  var PIN_RESET_MS = 15 * 60 * 1000; // 15 minutes

  function updatePinAttemptUI() {
    var bar = document.getElementById('pin-attempts-bar');
    var hint = document.getElementById('pin-hint');
    var attemptsEl = document.getElementById('pin-attempts');
    if (!bar || !hint) return;

    // Check for auto-reset (15 min window)
    if (_pinFirstAttemptTime && (Date.now() - _pinFirstAttemptTime > PIN_RESET_MS)) {
      _pinAttempts = 0;
      _pinFirstAttemptTime = 0;
    }

    // Show attempt bar only after first failure
    attemptsEl.style.display = _pinAttempts > 0 ? 'block' : 'none';

    var dots = bar.querySelectorAll('.pa-dot');
    var remaining = Math.max(0, PIN_MAX_FREE - _pinAttempts);
    for (var i = 0; i < dots.length; i++) {
      if (i < remaining) { dots[i].className = 'pa-dot on'; }
      else { dots[i].className = 'pa-dot'; }
    }

    if (_pinAttempts >= 3 && _pinAttempts < PIN_MAX_FREE) {
      hint.textContent = 'Did you write your PIN somewhere safe?';
    } else if (_pinAttempts >= PIN_MAX_FREE) {
      hint.textContent = '';
    } else {
      hint.textContent = '';
    }
  }

  function startPinCooldown(cb) {
    _pinCooldownActive = true;
    var coolEl = document.getElementById('pin-cooldown');
    var secsEl = document.getElementById('pin-cooldown-secs');
    var fillEl = document.getElementById('pin-cooldown-fill');
    var numpad = document.getElementById('lock-numpad');
    if (numpad) numpad.style.opacity = '0.3';
    if (numpad) numpad.style.pointerEvents = 'none';
    coolEl.style.display = 'block';
    var remaining = PIN_COOLDOWN_SECS;
    secsEl.textContent = remaining;
    fillEl.style.width = '100%';

    var iv = setInterval(function() {
      remaining--;
      if (remaining <= 0) {
        clearInterval(iv);
        coolEl.style.display = 'none';
        if (numpad) numpad.style.opacity = '1';
        if (numpad) numpad.style.pointerEvents = 'auto';
        _pinCooldownActive = false;
        // Reset attempts after cooldown so dots refill
        _pinAttempts = 0;
        _pinFirstAttemptTime = 0;
        updatePinAttemptUI();
        if (cb) cb();
        return;
      }
      secsEl.textContent = remaining;
      fillEl.style.width = ((remaining / PIN_COOLDOWN_SECS) * 100) + '%';
    }, 1000);
  }

  function showLockScreen() {
    document.getElementById('lock-fp').textContent = state.fingerprint;
    showScreen('lock');
    // Reset UI on show (but keep attempt count -- it persists in memory)
    updatePinAttemptUI();
    document.getElementById('pin-cooldown').style.display = 'none';

    buildNumpad('lock-numpad', 'lock-pin-display', 4, async (pin, reset, shake) => {
      if (_pinCooldownActive) return;

      try {
        await loadKeys(pin);
        // Success -- reset attempts
        _pinAttempts = 0;
        _pinFirstAttemptTime = 0;
        state.pin = pin;
        state.initialized = true;
        showScreen('home');
        refreshHome();
        chainMultiObserve();
        showPendingUpdateBanner();
        checkForUpdates();
        handleIncomingPayload();
        checkPendingInvite();
        resumePendingPair();
        checkPingOnOpen();
        checkPhotoNudge();
      } catch (e) {
        // Failed attempt
        if (!_pinFirstAttemptTime) _pinFirstAttemptTime = Date.now();
        _pinAttempts++;
        updatePinAttemptUI();
        shake();

        if (_pinAttempts >= PIN_MAX_FREE) {
          startPinCooldown(function() { reset(); });
        }
      }
    });
  }

  // --- Home ---
  // v2.77.0: My chain (registry, Component 2, "MY CHAIN REBUILT"; DESIGN.md
  // rules 2, 2a, 4a, 5, 7, 8, 9, 16). The list carries standing itself: the
  // two totals on one scale, the gap drawn, the standing beneath, coloured
  // by side. Sheets: Numbers, Wave (+ How Typical), People, Reach, Device,
  // How standing is drawn. A sheet can open another over it; X closes the
  // top one. Every drawing reads only the person's own chain, on this phone.
  var _mcStack = [];
  var MC_AMB = 'var(--amber)';
  // ==== Attach a device (Step 3, v2.105.0; spec writing/spec-3b-...). ====
  // Two flows over the existing session pipe; the witness only relays.
  // New device: name it, show a code, send its key and name, receive the
  // chain and its certificate. Your phone (root key, parent key): enter the
  // code, see the name and fingerprint, unlock the parent with the device
  // password, sign the certificate, append it, send the chain back encrypted.
  // The device name travels only inside the encrypted relay payload; the
  // record carries a salted hash of it (Option B).
  var AT = null;
  function detectDeviceType() {
    var ua = navigator.userAgent || '';
    if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
    if (/Windows/.test(ua)) return 'Windows PC';
    if (/Mac/.test(ua)) return 'Mac';
    if (/Linux/.test(ua)) return 'Linux computer';
    return 'This device';
  }
  function atFp(fp) { var s = String(fp || '').slice(0, 12).toUpperCase(); return s.slice(0, 4) + ' ' + s.slice(4, 8) + ' ' + s.slice(8, 12); }
  var AT_X = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>';
  function atHead(title, centered, xFn) {
    var x = xFn ? '<button class="exs-x" onclick="App.' + xFn + '()" aria-label="Back">' + AT_X + '</button>' : '<span style="width:40px"></span>';
    if (centered) return '<div class="exs-sheet-head" style="justify-content:center;"><span class="exs-t">' + esc(title) + '</span><span style="position:absolute;right:20px;top:50%;transform:translateY(-50%);">' + (xFn ? x : '') + '</span></div>';
    return '<div class="exs-sheet-head"><span class="exs-t">' + esc(title) + '</span>' + x + '</div>';
  }
  // v2.106.0: password field with Show/Hide (DESIGN rule 13a; the word, not an eye, per rule 15).
  function atPwField(id, label, ac) {
    return '<div class="exs-fl"><label for="' + id + '">' + esc(label) + '</label><div class="exs-pw"><input class="exs-box-in" type="password" id="' + id + '" autocomplete="' + ac + '"><button type="button" class="exs-pw-t" onclick="App.atPwToggle(\'' + id + '\', this)">Show</button></div></div>';
  }
  function atPwToggle(id, btn) {
    var i = document.getElementById(id); if (!i) return;
    var show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Hide' : 'Show';
  }
  function atPin(inner) { return '<div style="position:sticky;bottom:0;background:var(--bg);padding-top:12px;">' + inner + '</div>'; }
  function atShow(html) {
    var o = document.getElementById('attach-ov');
    if (!o) {
      o = document.createElement('div'); o.id = 'attach-ov';
      o.style.cssText = 'position:fixed;inset:0;z-index:2000;background:var(--bg);display:flex;justify-content:center;';
      o.innerHTML = '<div class="exs-sheet" id="attach-sh" style="position:relative;max-width:480px;width:100%;"></div>';
      document.body.appendChild(o);
    }
    o.style.display = 'flex';
    document.getElementById('attach-sh').innerHTML = html;
  }
  function atStopPoll() { if (AT && AT.poll) { clearInterval(AT.poll); AT.poll = null; } }
  function atClose() {
    atStopPoll();
    if (AT && AT.code && AT.url && !AT.finished) {
      serverFetch(AT.url + '/session/' + AT.code + '/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'cancelled' }) }).catch(function() {});
    }
    var o = document.getElementById('attach-ov'); if (o) o.style.display = 'none';
    AT = null;
    try { refreshHome(); } catch (e) {}
  }
  function atMsg(t) { var m = document.getElementById('at-msg'); if (m) { m.textContent = t; m.style.color = 'var(--red)'; } }
  function atCheckDone(title, sub, btnFn, btnLabel) {
    return '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;">'
      + '<div style="width:112px;height:112px;border-radius:50%;background:var(--green);display:flex;align-items:center;justify-content:center;"><svg width="54" height="54" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>'
      + '<div class="exs-t">' + esc(title) + '</div><div class="exs-body" style="color:var(--text-dim);">' + esc(sub) + '</div></div>'
      + '<div class="exs-grow"></div><button class="btn btn-primary" style="width:100%;" onclick="App.' + btnFn + '()">' + esc(btnLabel) + '</button>';
  }
  function atProblem(text) {
    atStopPoll();
    atShow(atHead('Something did not check out', false, 'atClose') + '<p class="exs-body">' + esc(text) + '</p><p class="exs-cap" style="margin-top:10px;">Nothing was changed. You can close this and try again.</p>');
  }
  async function atPost(path, body) {
    var r = await serverFetch(AT.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { var t = ''; try { t = await r.text(); } catch (e) {} throw new Error('Server ' + r.status + (t ? ': ' + t.slice(0, 120) : '')); }
    return r.json();
  }
  function atNewCode() { var b = crypto.getRandomValues(new Uint8Array(4)); return Array.from(b).map(function(x) { return PAIR_CHARS[x % PAIR_CHARS.length]; }).join(''); }

  // ---- New device ----
  function attachNewStart() { atStopPoll(); AT = AT && AT.role === 'new' ? AT : { role: 'new' }; atNewName(); }
  function atNewName() {
    atStopPoll();
    var v = (AT && AT.label) || detectDeviceType();
    var h = atHead('Name this device', false, 'atClose');
    h += '<div class="exs-fl"><label for="at-name">Device name</label><input class="exs-box-in" id="at-name" maxlength="60" value="' + esc(v) + '"></div>';
    h += '<p class="exs-body" style="color:var(--text-dim);">This isn\u2019t your name. It\u2019s just how you tell your devices apart, like \u201cMy PC\u201d or \u201cWork phone\u201d. Only your own devices see it.</p>';
    h += '<div class="exs-grow"></div>' + atPin('<button class="btn btn-primary" style="width:100%;" onclick="App.atNewCodeScreen()">Continue</button>');
    atShow(h);
  }
  async function atNewCodeScreen() {
    var nm = ((document.getElementById('at-name') || {}).value || '').trim();
    AT.label = (nm || detectDeviceType()).slice(0, 60);
    AT.url = getWitnessUrl();
    if (!AT.url) { toast('No witness reachable. Check your connection.'); return; }
    try {
      if (!AT.devPubJwk) {
        var pair = await HCP.generateKeyPair();
        AT.devPriv = pair.privateKey;
        AT.devPrivJwk = await HCP.exportKey(pair.privateKey);
        AT.devPubJwk = await HCP.exportKey(pair.publicKey);
        AT.devFp = await HCP.keyFingerprint(AT.devPubJwk);
      }
      AT.code = atNewCode(); AT.their = deriveJoinCode(AT.code); AT.shared = null; AT.partnerPub = null;
      await atPost('/session/join', await sessJoinBody(AT.code, AT.their, AT.devFp, AT.devPubJwk, AT.devPrivJwk));
    } catch (e) { console.log('[attach] new: join failed', e.message); toast('Could not reach the witness: ' + e.message); return; }
    var h = atHead('Attach chain', true, 'atNewName');
    h += '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;">';
    h += '<div class="exs-code">' + esc(AT.code) + '</div><div class="exs-body">Enter this code on your other phone</div><div class="exs-cap">Account, then Add a device</div></div>';
    h += '<div class="exs-grow"></div><div class="exs-wait"><i></i><span>Waiting for your other phone</span></div>';
    atShow(h);
    console.log('[attach] new: code ' + AT.code + ', device ' + AT.devFp.slice(0, 12));
    AT.poll = setInterval(atNewPoll, 2000);
  }
  async function atNewPoll() {
    if (!AT || AT.role !== 'new' || AT.busy) return;
    AT.busy = true;
    try {
      var r = await serverFetch(AT.url + '/session/' + AT.code); if (!r.ok) return;
      var d = await r.json();
      if (d.cancelled && !d.cancelled.by_me) { atProblem('Your other phone stopped adding this device.'); return; }
      if (!d.connected || !d.partner) return;
      if (!AT.shared) {
        AT.partnerPub = d.partner.public_key; AT.partnerFp = d.partner.fingerprint;
        var estN = await sessEstablish(AT.code, d.partner, false); // the old device may be an attached one; its key is checked against the chain it sends
        if (!estN.ok) { atStopPoll(); atProblem(sessFailMsg(estN)); return; }
        AT.shared = estN.key;
        var hello = await HCP.encryptRelayPayload({ t: 'attach-hello', label: AT.label, deviceKey: AT.devPubJwk }, AT.shared);
        await atPost('/session/' + AT.code + '/thread', { encrypted_snapshot: hello });
        console.log('[attach] new: connected to ' + String(AT.partnerFp).slice(0, 12) + ', name sent');
        var h = atHead('Check your other phone', true, null);
        h += '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;">';
        h += '<div style="font-family:var(--font-mono);font-size:var(--fs-title);font-weight:600;letter-spacing:2px;color:var(--text);">' + esc(atFp(AT.devFp)) + '</div><div class="exs-body">Your other phone shows the same</div></div>';
        h += '<div class="exs-grow"></div><div class="exs-wait"><i></i><span>Waiting for your password there</span></div>';
        h += '<div class="exs-cancelrow"><button class="exs-cancel" onclick="App.atClose()">Stop</button></div>';
        atShow(h);
        return;
      }
      if (d.partner.encrypted_snapshot) {
        var p = await HCP.decryptRelayPayload(d.partner.encrypted_snapshot, AT.shared);
        if (p && p.t === 'attach-pack') { atStopPoll(); await atNewReceive(p); }
      }
    } catch (e) { console.log('[attach] new: poll error', e.message); }
    finally { if (AT) AT.busy = false; }
  }
  async function atNewReceive(p) {
    try {
      if (!p.rootPublicKey || await HCP.keyFingerprint(p.rootPublicKey) !== AT.partnerFp) { atProblem('The chain sent does not belong to the phone you connected to.'); return; }
      var v = await HCP.verifyChainMulti(p.chain || [], p.rootPublicKey);
      if (!v.valid) { console.log('[attach] new: chain invalid', v.errors.slice(0, 3)); atProblem('The chain did not verify: ' + v.errors.slice(0, 2).join('; ')); return; }
      var cert = null;
      for (var i = 0; i < p.chain.length; i++) { var r = p.chain[i]; if (r.type === HCP.RECORD_TYPE_DEVICE && r.deviceKey && r.deviceKey.x === AT.devPubJwk.x && r.deviceKey.y === AT.devPubJwk.y) cert = r; }
      if (!cert) { atProblem('The chain has no certificate for this device.'); return; }
      var pkFp = await HCP.keyFingerprint(AT.partnerPub);
      if (pkFp !== v.rootFp && !v.devices.some(function(x) { return x.fp === pkFp; })) { atProblem('The phone you connected to does not hold a key of this chain.'); return; }
      if (!await HCP.verifyDeviceLabel(cert, p.label, p.salt)) { atProblem('The device name does not match its certificate.'); return; }
      AT.pack = p; AT.finished = true;
      console.log('[attach] new: chain received and verified, ' + p.chain.length + ' records, devices ' + v.devices.length);
      var nm = (p.declarations && p.declarations.name) || '';
      atShow(atCheckDone('Your chain is on this device', nm, 'atNewContinue', 'Continue'));
    } catch (e) { console.log('[attach] new: receive failed', e.message); atProblem('Could not read what your other phone sent: ' + e.message); }
  }
  // v2.106.0: one PIN per chain (ruled Oct 5). The phone sends a one-time check of its
  // PIN inside the encrypted pack; the new device asks for that PIN, not a new one.
  // The check is used once to catch a typo and never stored or written to the chain.
  async function atPinCheck(pin, salt) {
    salt = salt || HCP.bufToHex(crypto.getRandomValues(new Uint8Array(16)));
    var h = HCP.bufToHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hp1|' + salt + '|' + pin)));
    return { salt: salt, hash: h };
  }
  var attachPinCheckData = null;
  var attachPendingPin = false;
  async function atNewContinue() {
    var p = AT.pack;
    state.chain = p.chain;
    state.publicKeyJwk = p.rootPublicKey;
    state.publicKey = await HCP.importPublicKey(p.rootPublicKey);
    state.privateKeyJwk = AT.devPrivJwk; state.privateKey = AT.devPriv;
    state.devicePublicKeyJwk = AT.devPubJwk;
    state.fingerprint = AT.partnerFp;
    if (p.declarations) state.declarations = Object.assign(state.declarations, p.declarations);
    state.settings.deviceLabels = Object.assign({}, p.deviceLabels || {});
    state.settings.deviceLabels[AT.devFp] = { label: p.label, salt: p.salt };
    state.settings.thisDeviceFp = AT.devFp;
    state.settings.witnessUrl = DEFAULT_WITNESS_URL;
    var o = document.getElementById('attach-ov'); if (o) o.style.display = 'none';
    attachPinCheckData = (p.pinCheck && p.pinCheck.salt && p.pinCheck.hash) ? p.pinCheck : null;
    AT = null;
    attachPendingPin = true;
    showScreen('setup'); setupStep('pin');
  }
  async function attachFinishPin(pin) {
    attachPendingPin = false; attachPinCheckData = null;
    state.pin = pin;
    await saveKeys(pin); save(); state.initialized = true;
    refreshHome(); showScreen('home');
    toast('Your chain is on this device');
    console.log('[attach] new: finished, keys saved under PIN');
  }

  // ---- Your phone (holds the root key and the parent) ----
  function attachOldStart() {
    atStopPoll();
    AT = { role: 'old' };
    if (state.devicePublicKeyJwk) {
      atShow(atHead('Add a device', false, 'atClose') + '<p class="exs-body">Devices are added from your original phone, the one that holds your device password.</p>');
      return;
    }
    var st = pkState();
    if (st.stored) { atOldEnter(); return; }
    if (st.rec) { atShow(atHead('Add a device', false, 'atClose') + '<p class="exs-body">Your device password was set on another phone. Add devices from that phone.</p>'); return; }
    atOldSetPw();
  }
  function atOldSetPw() {
    var h = atHead('Set a device password', false, 'atClose');
    h += '<p class="exs-body" style="color:var(--text-dim);margin-bottom:14px;">You enter this each time you add a device. It stays on this phone and nobody can reset it, so pick one you will remember.</p>';
    h += atPwField('at-pw', 'Password', 'new-password');
    h += atPwField('at-pw2', 'Same password again', 'new-password');
    h += '<div class="exs-fl"><label for="at-hint">Hint (optional)</label><input class="exs-box-in" type="text" id="at-hint" autocomplete="off"></div>';
    h += '<p class="exs-cap" id="at-msg"></p>';
    h += '<div class="exs-grow"></div>' + atPin('<button class="btn btn-primary" id="at-btn" style="width:100%;" onclick="App.atOldCreatePw()">Continue</button>');
    atShow(h);
  }
  async function atOldCreatePw() {
    var pw = (document.getElementById('at-pw') || {}).value || '';
    var pw2 = (document.getElementById('at-pw2') || {}).value || '';
    var hint = ((document.getElementById('at-hint') || {}).value || '').trim();
    if (pw.length < 8) { atMsg('Use at least 8 characters.'); return; }
    if (pw !== pw2) { atMsg('The two passwords do not match.'); return; }
    if (hint && (pw.toLowerCase().indexOf(hint.toLowerCase()) >= 0 || hint.toLowerCase().indexOf(pw.toLowerCase()) >= 0)) { atMsg('The hint gives the password away. Change one of them.'); return; }
    var btn = document.getElementById('at-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Setting\u2026'; }
    try {
      var P = await HCP.makeParent(state.publicKeyJwk, pw, hint);
      localStorage.setItem(SK + '_parent', JSON.stringify(P.stored));
      try { await appendRecord(P.record); } catch (ae) { localStorage.removeItem(SK + '_parent'); throw ae; }
      save();
      console.log('[attach] old: parent created, fp ' + P.stored.parentFp);
      atOldEnter();
    } catch (e) { atMsg('Could not set the password: ' + e.message); if (btn) { btn.disabled = false; btn.textContent = 'Continue'; } }
  }
  function atOldEnter() {
    atStopPoll();
    var h = atHead('Add a device', true, 'atClose');
    h += '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;">';
    h += '<input class="exs-box-in" id="at-code" maxlength="4" enterkeyhint="go" oninput="App.atCodeInput(this)" onkeydown="if(event.key===\'Enter\')App.atOldConnect()" autocomplete="off" autocapitalize="characters" spellcheck="false" style="width:200px;text-align:center;font-family:var(--font-mono);font-size:var(--fs-display);font-weight:600;letter-spacing:10px;text-transform:uppercase;color:var(--accent);">';
    h += '<div class="exs-body">Enter the code on the other device</div><p class="exs-cap" id="at-msg"></p></div>';
    h += '<div class="exs-grow"></div>' + atPin('<button class="btn btn-primary" id="at-btn" style="width:100%;" onclick="App.atOldConnect()">Connect</button>');
    atShow(h);
    setTimeout(function() { var i = document.getElementById('at-code'); if (i) i.focus(); }, 50);
  }
  // v2.106.0: connect on the 4th letter (the keyboard hides the button on a phone); Enter also works.
  function atCodeInput(el) {
    var c = String(el.value || '').toUpperCase();
    if (c.length === 4 && !(AT && AT.connecting)) atOldConnect();
  }
  async function atOldConnect() {
    if (!AT || AT.connecting) return;
    var c = (((document.getElementById('at-code') || {}).value) || '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(c) || c.split('').some(function(ch) { return PAIR_CHARS.indexOf(ch) < 0; })) { atMsg('Enter the 4 letters shown on the other device.'); return; }
    AT.url = getWitnessUrl();
    if (!AT.url) { atMsg('No witness reachable. Check your connection.'); return; }
    AT.their = c; AT.code = deriveJoinCode(c); AT.shared = null; AT.hello = null;
    AT.connecting = true;
    var btn = document.getElementById('at-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Connecting\u2026'; }
    try {
      await atPost('/session/join', await sessJoinBody(AT.code, AT.their, state.fingerprint, mySigningKeyJwk(), state.privateKeyJwk));
    } catch (e) { AT.connecting = false; atMsg('Could not reach the witness: ' + e.message); if (btn) { btn.disabled = false; btn.textContent = 'Connect'; } return; }
    AT.connecting = false;
    var h = atHead('Add a device', true, 'atOldEnter');
    h += '<div class="exs-grow"></div><div class="exs-wait"><i></i><span>Waiting for the other device</span></div><div class="exs-grow"></div>';
    atShow(h);
    AT.poll = setInterval(atOldPoll, 2000);
  }
  async function atOldPoll() {
    if (!AT || AT.role !== 'old' || AT.busy) return;
    AT.busy = true;
    try {
      var r = await serverFetch(AT.url + '/session/' + AT.code); if (!r.ok) return;
      var d = await r.json();
      if (d.cancelled && !d.cancelled.by_me) { atProblem('The other device stopped.'); return; }
      if (!d.connected || !d.partner) return;
      if (!AT.shared) {
        AT.partnerPub = d.partner.public_key;
        AT.devFp = await HCP.keyFingerprint(AT.partnerPub);
        var estO = await sessEstablish(AT.code, d.partner, true);
        if (!estO.ok) { atStopPoll(); atProblem(sessFailMsg(estO)); return; }
        AT.shared = estO.key;
      }
      if (d.partner.encrypted_snapshot && !AT.hello) {
        var p = await HCP.decryptRelayPayload(d.partner.encrypted_snapshot, AT.shared);
        if (p && p.t === 'attach-hello' && p.deviceKey && p.deviceKey.x === AT.partnerPub.x && p.deviceKey.y === AT.partnerPub.y) {
          AT.hello = p; atStopPoll();
          console.log('[attach] old: device ' + AT.devFp.slice(0, 12) + ' named "' + p.label + '"');
          atOldConfirm();
        }
      }
    } catch (e) { console.log('[attach] old: poll error', e.message); }
    finally { if (AT) AT.busy = false; }
  }
  function atOldConfirm() {
    var st = pkState();
    var h = atHead('Is this your device?', false, 'atOldEnter');
    h += '<div class="exs-row" style="cursor:default;"><div class="exs-rowmain"><div class="exs-lab">Name</div></div><div class="exs-body">' + esc(String(AT.hello.label || '').slice(0, 60)) + '</div></div>';
    h += '<div class="exs-row" style="cursor:default;"><div class="exs-rowmain"><div class="exs-lab">Fingerprint</div></div><div class="exs-body" style="font-family:var(--font-mono);font-weight:600;letter-spacing:1px;">' + esc(atFp(AT.devFp)) + '</div></div>';
    h += '<p class="exs-cap" style="margin:8px 4px 18px;">The other device shows the same fingerprint. If it does not, stop here.</p>';
    h += atPwField('at-pw', 'Device password', 'current-password');
    if (st.stored && st.stored.hint) h += '<p class="exs-cap" style="margin:-6px 0 0 2px;">Hint: ' + esc(st.stored.hint) + '</p>';
    h += '<p class="exs-cap" id="at-msg" style="margin-top:8px;"></p>';
    h += '<div class="exs-grow"></div>' + atPin('<button class="btn btn-primary" id="at-btn" style="width:100%;" onclick="App.atOldAdd()">Add this device</button><div class="exs-cancelrow"><button class="exs-cancel" onclick="App.atClose()">Not my device</button></div>');
    atShow(h);
  }
  async function atOldAdd() {
    var pw = (document.getElementById('at-pw') || {}).value || '';
    var st = pkState();
    if (!st.stored) { atMsg('The device password is not on this phone.'); return; }
    var btn = document.getElementById('at-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Adding\u2026'; }
    var parentPriv;
    try { parentPriv = await HCP.unlockParent(st.stored, pw); }
    catch (e) { atMsg('That password is not right.'); if (btn) { btn.disabled = false; btn.textContent = 'Add this device'; } return; }
    try {
      var m = await HCP.makeDeviceCert(parentPriv, st.stored.publicKey, AT.partnerPub, AT.hello.label);
      // v2.106.0: send before write. Sign the certificate onto a copy of the chain,
      // send that copy, and commit only after the send succeeds. A failed send
      // leaves this chain untouched (Oct 5 walk left orphan certificates).
      var draft = state.chain.slice();
      await HCP.appendToChain(draft, m.record, state.privateKey);
      var labels = Object.assign({}, state.settings.deviceLabels || {});
      labels[m.local.deviceFp] = { label: m.local.label, salt: m.local.salt };
      var pack = { t: 'attach-pack', chain: draft, rootPublicKey: state.publicKeyJwk, label: m.local.label, salt: m.local.salt, declarations: state.declarations, deviceLabels: labels };
      if (state.pin) pack.pinCheck = await atPinCheck(state.pin);
      var enc = await HCP.encryptRelayPayload(pack, AT.shared);
      console.log('[attach] old: certificate signed at seq ' + m.record.seq + ', sending ' + Math.round(enc.length / 1024) + ' kB');
      await atPost('/session/' + AT.code + '/thread', { encrypted_snapshot: enc });
      state.chain = draft;
      state.settings.deviceLabels = labels;
      if (!state.settings.thisDeviceLabel) state.settings.thisDeviceLabel = detectDeviceType();
      save();
      console.log('[attach] old: sent, certificate committed');
      AT.finished = true;
      atShow(atCheckDone('Device added', m.local.label + ' can now exchange as you', 'atClose', 'Done'));
    } catch (e) {
      console.log('[attach] old: add failed', e.message);
      atMsg('Could not finish: ' + e.message);
      if (btn) { btn.disabled = false; btn.textContent = 'Add this device'; }
    }
  }
  // ==== Sync two of your own devices (Step 4, v2.111.0; spec writing/spec-4-...). ====
  // Same plumbing as attach: a 4-letter code, the witness relays, ECDH between the
  // two signing keys. A separate session type (roles sync-show / sync-enter), never
  // the exchange handlers, so the same-owner guard does not fire and nothing awaits
  // on the exchange path. No password (Ruling 2): both devices are unlocked and in
  // hand. After the mark check each sends its chain encrypted; each, on its own,
  // verifies the other under the same root, refuses an uncertified sender, appends
  // repair records for what it lacked (mergeFrom), and records the meeting locally.
  // Repairs go onto a draft with appendToChain, not appendRecord: the self-exchange
  // guard and the duplicate guard there are for new exchanges, not copies.
  function syMyName() {
    var labels = (state.settings && state.settings.deviceLabels) || {}, me = state.settings && state.settings.thisDeviceFp;
    if (me && labels[me] && labels[me].label) return labels[me].label;
    return (labels[state.fingerprint] && labels[state.fingerprint].label) || 'Your first device';
  }
  function syMyFp() { return (state.settings && state.settings.thisDeviceFp) || state.fingerprint; }
  // v2.111.1 (Michael, Oct 5): one Sync now button, then a plain choice of which side
  // this device takes. X on the code and enter screens goes back to this choice (rule 2a).
  function syncChoose(i) {
    var d = recModel().others[i]; if (!d) return;
    atStopPoll(); AT = { role: 'sync-choose', rowFp: d.fp, label: d.label, idx: i };
    syncChooseScreen();
  }
  function syncChooseScreen() {
    var L = esc(AT.label);
    var h = atHead('Sync with ' + AT.label, false, 'atClose');
    h += '<p class="exs-body" style="margin:4px 0 18px;">Have ' + L + ' with you. One device shows a code, the other enters it.</p>';
    h += '<button class="exs-row" onclick="App.syncPick(\'show\')"><div class="exs-rowmain"><div class="exs-body">Show a code here</div><div class="exs-cap">Then enter it on ' + L + '</div></div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
    h += '<button class="exs-row" onclick="App.syncPick(\'enter\')"><div class="exs-rowmain"><div class="exs-body">Enter a code from ' + L + '</div><div class="exs-cap">If ' + L + ' is already showing one</div></div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
    atShow(h);
  }
  function syncPick(side) {
    if (!AT) return;
    if (side === 'show') { AT.role = 'sync-show'; syncShowCode(); }
    else { AT.role = 'sync-enter'; syncEnterScreen(); }
  }
  function syncBack() { if (!AT) return; atClose2Keep(); AT.role = 'sync-choose'; AT.connecting = false; syncChooseScreen(); }
  // Leave a half-open session cleanly before switching sides (cancel it on the witness).
  function atClose2Keep() {
    atStopPoll();
    if (AT && AT.code && AT.url && !AT.finished) serverFetch(AT.url + '/session/' + AT.code + '/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'cancelled' }) }).catch(function() {});
    AT.code = null; AT.shared = null; AT.partnerPub = null; AT.partnerFp = null; AT.sent = false; AT.theirs = null;
  }
  async function syncShowCode() {
    AT.url = getWitnessUrl();
    if (!AT.url) { AT.role = 'sync-choose'; toast('No witness reachable. Check your connection.'); return; }
    AT.code = atNewCode(); AT.their = deriveJoinCode(AT.code);
    try { await atPost('/session/join', await sessJoinBody(AT.code, AT.their, syMyFp(), mySigningKeyJwk(), state.privateKeyJwk)); }
    catch (e) { console.log('[sync] join failed', e.message); AT.code = null; AT.role = 'sync-choose'; toast('Could not reach the witness. Check your connection and try again.'); return; }
    var h = atHead('Sync with ' + AT.label, true, 'syncBack');
    h += '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;">';
    h += '<div class="exs-code">' + esc(AT.code) + '</div><div class="exs-body">Enter this code on ' + esc(AT.label) + '</div>';
    h += '<div class="exs-cap">Account, Sync and backup, ' + esc(syMyName()) + ', Sync</div></div>';
    h += '<div class="exs-grow"></div><div class="exs-wait" style="padding-bottom:24px;"><i></i><span>Waiting for ' + esc(AT.label) + '</span></div>';
    atShow(h);
    console.log('[sync] show: code ' + AT.code);
    AT.poll = setInterval(syncPoll, 2000);
  }
  function syncEnterScreen() {
    var h = atHead('Sync with ' + AT.label, true, 'syncBack');
    h += '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;">';
    h += '<input class="exs-box-in" id="at-code" maxlength="4" enterkeyhint="go" oninput="App.syncCodeInput(this)" onkeydown="if(event.key===\'Enter\')App.syncConnect()" autocomplete="off" autocapitalize="characters" spellcheck="false" style="width:200px;text-align:center;font-family:var(--font-mono);font-size:var(--fs-display);font-weight:600;letter-spacing:10px;text-transform:uppercase;color:var(--accent);">';
    h += '<div class="exs-body">Enter the code shown on ' + esc(AT.label) + '</div><p class="exs-cap" id="at-msg"></p></div>';
    h += '<div class="exs-grow"></div>' + atPin('<button class="btn btn-primary" id="at-btn" style="width:100%;" onclick="App.syncConnect()">Connect</button>');
    atShow(h);
    setTimeout(function() { var i = document.getElementById('at-code'); if (i) i.focus(); }, 50);
  }
  function syncCodeInput(el) { if (String(el.value || '').length === 4 && !(AT && AT.connecting)) syncConnect(); }
  async function syncConnect() {
    if (!AT || AT.connecting || AT.code) return;
    var c = (((document.getElementById('at-code') || {}).value) || '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(c) || c.split('').some(function(ch) { return PAIR_CHARS.indexOf(ch) < 0; })) { atMsg('Enter the 4 letters shown on ' + AT.label + '.'); return; }
    AT.url = getWitnessUrl();
    if (!AT.url) { atMsg('No witness reachable. Check your connection.'); return; }
    AT.connecting = true;
    var btn = document.getElementById('at-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Connecting\u2026'; }
    try { await atPost('/session/join', await sessJoinBody(deriveJoinCode(c), c, syMyFp(), mySigningKeyJwk(), state.privateKeyJwk)); }
    catch (e) { AT.connecting = false; atMsg('Could not reach the witness: ' + e.message); if (btn) { btn.disabled = false; btn.textContent = 'Connect'; } return; }
    AT.connecting = false; AT.code = deriveJoinCode(c);
    syncConnecting(false);
    AT.poll = setInterval(syncPoll, 2000);
  }
  // Connecting state (registry C2): the lock and "Setting up a secure connection" until
  // the key agreement has finished on this device; only then "Secure connection open".
  function syncConnecting(open) {
    var h = atHead('Sync with ' + AT.label, true, 'atClose');
    h += '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:16px;">';
    h += '<div style="width:72px;height:72px;border-radius:50%;background:' + (open ? 'var(--green)' : 'var(--surface-2, var(--border))') + ';display:flex;align-items:center;justify-content:center;transition:background .3s;' + (open ? '' : 'animation:pulse 1.5s infinite;') + '"><svg class="icon" width="30" height="30" style="color:' + (open ? '#fff' : 'var(--text-dim)') + '"><use href="#icon-lock"/></svg></div>';
    h += '<div class="exs-body">' + (open ? 'Secure connection open' : 'Setting up a secure connection') + '</div></div><div class="exs-grow"></div>';
    atShow(h);
  }
  async function syncPoll() {
    if (!AT || (AT.role !== 'sync-show' && AT.role !== 'sync-enter') || AT.busy || !AT.code) return;
    AT.busy = true;
    try {
      var r = await serverFetch(AT.url + '/session/' + AT.code); if (!r.ok) return;
      var d = await r.json();
      if (d.cancelled && !d.cancelled.by_me && !AT.finished) { atProblem(AT.label + ' stopped.'); return; }
      if (!d.connected || !d.partner) return;
      if (!AT.shared) {
        // v2.135.0 (security tenet gate): no role on the witness. What kind of session the
        // other device is in shows only in its sealed packet, checked below after decrypt.
        AT.partnerPub = d.partner.public_key; AT.partnerFp = await HCP.keyFingerprint(AT.partnerPub);
        if (AT.partnerFp === syMyFp()) { atProblem('That code came from this device. Type it on ' + AT.label + '.'); return; }
        if (AT.role === 'sync-show') syncConnecting(false);
        var estS = await sessEstablish(AT.code, d.partner, true);
        if (!estS.ok) { atProblem(sessFailMsg(estS)); return; }
        AT.shared = estS.key;
        if (d.partner.encrypted_snapshot) {
          var early = null;
          try { early = await HCP.decryptRelayPayload(d.partner.encrypted_snapshot, AT.shared); } catch (de) {}
          if (early && early.t && early.t !== 'sync-pack') { atProblem('The other device is not syncing. Open Sync and backup on both.'); return; }
        }
        console.log('[sync] connected to ' + AT.partnerFp.slice(0, 12) + (AT.partnerFp !== AT.rowFp ? ' (row was ' + String(AT.rowFp).slice(0, 12) + ')' : ''));
        syncConnecting(true);
        atStopPoll();
        var mark = await computeSAS(syMyFp(), AT.partnerFp);
        setTimeout(function() { if (AT && AT.shared && !AT.sent) syncMark(mark.code); }, 700);
        return;
      }
      if (AT.sent && !AT.theirs && d.partner.encrypted_snapshot) {
        var p = await HCP.decryptRelayPayload(d.partner.encrypted_snapshot, AT.shared);
        if (p && p.t === 'sync-pack') { AT.theirs = p; atStopPoll(); await syncReceive(p); }
        else if (p && p.t) { atProblem('The other device is not syncing. Open Sync and backup on both.'); return; }
      }
    } catch (e) { console.log('[sync] poll error', e.message); }
    finally { if (AT) AT.busy = false; }
  }
  function syncMark(code) {
    var h = atHead('Sync with ' + AT.label, true, 'atClose');
    h += '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;">';
    h += '<div class="exs-h" style="margin-bottom:6px;">Check ' + esc(AT.label) + ' shows this mark</div>';
    h += '<div class="exs-m" style="margin-bottom:28px;">Both screens should show the same two letters.</div>';
    h += '<div class="exs-mark"><svg class="icon"><use href="#icon-lock"/></svg><span>' + esc(code) + '</span></div></div>';
    h += '<div class="exs-grow"></div>' + atPin('<button class="btn btn-primary" id="at-btn" style="width:100%;" onclick="App.syncMatch()">It matches</button><div class="exs-cancelrow"><button class="exs-cancel" onclick="App.atClose()">It does not match</button></div>');
    atShow(h);
  }
  async function syncMatch() {
    if (!AT || AT.sent) return;
    var btn = document.getElementById('at-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Sending\u2026'; }
    try {
      var enc = await HCP.encryptRelayPayload({ t: 'sync-pack', chain: state.chain, rootPublicKey: state.publicKeyJwk, deviceLabels: state.settings.deviceLabels || {} }, AT.shared);
      await atPost('/session/' + AT.code + '/thread', { encrypted_snapshot: enc });
      AT.sent = true;
      console.log('[sync] sent ' + state.chain.length + ' records, ' + Math.round(enc.length / 1024) + ' kB');
    } catch (e) { console.log('[sync] send failed', e.message); if (btn) { btn.disabled = false; btn.textContent = 'It matches'; } toast('Could not send: ' + e.message); return; }
    var h = atHead('Sync with ' + AT.label, true, 'atClose');
    h += '<div class="exs-grow"></div><div class="exs-wait"><i></i><span>Comparing with ' + esc(AT.label) + '</span></div><div class="exs-grow"></div>';
    atShow(h);
    AT.poll = setInterval(syncPoll, 1500);
    syncPoll();
  }
  async function syncReceive(p) {
    try {
      var theirs = p.chain;
      if (!Array.isArray(theirs) || !theirs.length) { atProblem(AT.label + ' sent an empty record.'); return; }
      if (!p.rootPublicKey || await HCP.keyFingerprint(p.rootPublicKey) !== state.fingerprint) { atProblem('This is a different chain. Sync only works between your own devices.'); return; }
      var v = await HCP.verifyChainMulti(theirs, state.publicKeyJwk);
      if (!v.valid) { console.log('[sync] their chain invalid', v.errors.slice(0, 3)); atProblem('The record on ' + AT.label + ' did not verify: ' + v.errors.slice(0, 2).join('; ')); return; }
      var certified = AT.partnerFp === v.rootFp || v.devices.some(function(x) { return x.fp === AT.partnerFp; });
      if (!certified) { atProblem('The other device is not one of your devices. Nothing was copied.'); return; }
      var reps = await HCP.mergeFrom(state.chain, theirs, v.signers);
      var went = (await HCP.mergeFrom(theirs, state.chain, null)).length;
      var draft = state.chain.slice();
      for (var i = 0; i < reps.length; i++) await HCP.appendToChain(draft, reps[i], state.privateKey);
      if (reps.length) {
        var vd = await HCP.verifyChainMulti(draft, state.publicKeyJwk);
        if (!vd.valid) { console.log('[sync] draft invalid', vd.errors.slice(0, 3)); atProblem('Copying did not verify on this device: ' + vd.errors.slice(0, 2).join('; ')); return; }
      }
      state.chain = draft;
      try {
        var need = {}; draft.forEach(function(r) { if (r.type === HCP.RECORD_TYPE_REPAIR && r.originalHash && !r.city && !r.state) need[r.originalHash] = 1; });
        if (Object.keys(need).length) {
          var info = copyInfo(), filled = 0;
          for (var k = 0; k < theirs.length; k++) {
            var o = theirs[k]; if (!HCP.isAct(o) || !(o.city || o.state || o.street || o.geo || o.counterpartyGeo)) continue;
            var oh = o.type === HCP.RECORD_TYPE_REPAIR ? o.originalHash : await HCP.hashRecord(o);
            // v2.164.0 (Michael, Nov 30): the other person's position rides beside the original on the device that made the
            // exchange, so Reach differed between a person's own devices. It already arrives in the sealed sync pack with the
            // record; it is now kept in this display-only table too. Nothing new is sent.
            if (need[oh]) { info[oh] = { street: o.street || '', city: o.city || '', state: o.state || '', geo: o.geo || null, counterpartyGeo: o.counterpartyGeo || (info[oh] && info[oh].counterpartyGeo) || null }; filled++; }
          }
          if (filled) { localStorage.setItem(COPY_INFO_KEY, JSON.stringify(info)); console.log('[sync] filled location for ' + filled + ' earlier copies'); }
        }
      } catch (e) { console.log('[sync] copy info failed', e.message); }
      var labels = Object.assign({}, p.deviceLabels || {}, state.settings.deviceLabels || {});
      state.settings.deviceLabels = labels;
      var ds = Object.assign({}, state.settings.devSync || {});
      var mark = { at: new Date().toISOString(), mySeq: draft.length - 1, theirSeq: theirs.length - 1 };
      ds[AT.partnerFp] = mark;
      if (AT.rowFp && AT.rowFp !== AT.partnerFp) ds[AT.rowFp] = mark; // the row this was opened from (collapsed leftover certificates)
      state.settings.devSync = ds;
      save();
      AT.finished = true;
      console.log('[sync] done: ' + reps.length + ' came here, ' + went + ' went to ' + AT.partnerFp.slice(0, 12) + ', head seq ' + mark.mySeq);
      try { chainMultiObserve(); refreshHome(); renderHistoryTab(); recRender(); renderBrowserStorageBanner(); } catch (e) {}
      var wentReps = await HCP.mergeFrom(theirs, state.chain, null);
      syncDone(reps.length, went, HCP.walletBalance(state.chain), HCP.walletBalance(theirs.concat(wentReps)));
    } catch (e) { console.log('[sync] receive failed', e.message); atProblem('Could not finish syncing: ' + e.message); }
  }
  // v2.111.1 (Michael, Oct 5): Done leads with the standing both devices now show.
  // Says "on both devices" only when the other device's standing, computed here from
  // its chain plus what it is copying, is the same number.
  function syncDone(came, went, st, theirSt) {
    var lab = AT.label, part = AT.partnerFp, row = AT.rowFp;
    var both = st === theirSt;
    var side = st > 0 ? ' mc-blue' : (st < 0 ? ' mc-amber' : '');
    var num = st === 0 ? 'Even' : mcFmt(Math.abs(st)) + ' ' + exMarkSVG(22) + ' ' + (st > 0 ? 'above' : 'below');
    var moved = (went === 0 && came === 0) ? 'Nothing was missing on either device.' : came + ' came here, ' + went + ' went to ' + lab + '.';
    var next = -1, nextLab = '';
    recModel().others.forEach(function(d, i) { if (next < 0 && d.fp !== part && d.fp !== row && (d.count > 0 || !d.synced)) { next = i; nextLab = d.label; } });
    var h = '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;">'
      + '<div style="width:112px;height:112px;border-radius:50%;background:var(--green);display:flex;align-items:center;justify-content:center;"><svg width="54" height="54" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>'
      + '<div class="exs-t">Synced</div>'
      + '<div class="mc-display' + side + '" style="margin-top:8px;">' + num + '</div>'
      + '<div class="exs-body" style="color:var(--text-dim);">' + (both ? 'Your standing on both devices' : 'Your standing on this device') + '</div>'
      + '<div class="exs-cap">' + esc(moved) + '</div></div>'
      + '<div class="exs-grow"></div><button class="btn btn-primary" style="width:100%;" onclick="App.atClose()">Done</button>';
    if (next >= 0) h += '<div class="exs-cancelrow"><button class="exs-cancel" onclick="App.syncNext(' + next + ')">Sync with ' + esc(nextLab) + ' next</button></div>';
    if (!both) console.log('[sync] standing differs after sync: here ' + st + ', other ' + theirSt);
    atShow(h);
  }
  function syncNext(i) { AT = null; var o = document.getElementById('attach-ov'); if (o) o.style.display = 'none'; recDev(i); }
  // ---- Parent key (Step 1, v2.101.0). Dev test entry under This phone; the
  // real entry point is "Add a device" (Step 3). The parent private key is
  // encrypted under the person's password and stored only here (SK + '_parent').
  // A stored key counts only if a parent record on this chain carries the same
  // public key (a restored or different chain leaves an orphan, ignored).
  function pkState() {
    var stored = null;
    try { stored = JSON.parse(localStorage.getItem(SK + '_parent') || 'null'); } catch (e) { stored = null; }
    var rec = null;
    for (var i = 0; i < state.chain.length; i++) {
      var r = state.chain[i];
      if (r.type === HCP.RECORD_TYPE_PARENT && r.parentKey) { rec = r; }
    }
    var match = !!(stored && rec && stored.publicKey && stored.publicKey.x === rec.parentKey.x && stored.publicKey.y === rec.parentKey.y);
    return { stored: match ? stored : null, rec: rec, orphan: !!(stored && !match) };
  }
  // Step 2 (v2.102.0): observe the multi-key verifier on real chains. Runs only
  // when the chain holds a parent or device record; logs, never blocks, never
  // awaited by anything (not on the session path).
  function chainMultiObserve() {
    try {
      var has = state.chain.some(function(r) { return r.type === HCP.RECORD_TYPE_PARENT || r.type === HCP.RECORD_TYPE_DEVICE; });
      if (!has || !state.publicKeyJwk) return;
      HCP.verifyChainMulti(state.chain, state.publicKeyJwk).then(function(v) {
        state.myParentFp = v.parentFp || null;
        state.recDevs = v.devices || [];
        try { renderBrowserStorageBanner(); recRender(); } catch (e) {}
        if (v.selfActs && v.selfActs.length) console.log('[chain-multi] records exchanging with this chain itself (observe only): seq ' + v.selfActs.join(', '));
        console.log('[chain-multi] ' + (v.valid ? 'valid' : 'INVALID (observe only): ' + v.errors.slice(0, 3).join('; ')) + ', parent ' + (v.parentFp || 'none') + ', devices ' + v.devices.length);
      }).catch(function(e) { console.log('[chain-multi] check failed:', e.message); });
    } catch (e) {}
  }
  function pkRowCaption() {
    var el = document.getElementById('pk-row-cap'); if (!el) return;
    var st = pkState();
    el.textContent = st.stored ? 'Set on this phone' : (st.rec ? 'On your chain, not on this phone' : 'Not set');
  }
  function pkOpen() { pkRender(); mcOpen('parent'); }
  function pkRender() {
    var body = document.getElementById('pk-body'), foot = document.getElementById('pk-foot');
    if (!body || !foot) return;
    var st = pkState(), h = '';
    if (st.stored) {
      h += '<div class="exs-cap mc-group">Your parent key</div>';
      h += '<div class="exs-body">Fingerprint</div><div class="exs-cap" style="font-family:var(--font-mono);">' + esc(st.stored.parentFp) + '</div>';
      h += '<div class="exs-body" style="margin-top:12px;">Created</div><div class="exs-cap">' + esc(new Date(st.stored.created).toLocaleString()) + '</div>';
      if (st.stored.hint) h += '<div class="exs-body" style="margin-top:12px;">Hint</div><div class="exs-cap">' + esc(st.stored.hint) + '</div>';
      h += '<div class="exs-fl" style="margin-top:20px;"><label for="pk-check">Check your password</label><input class="exs-box-in" type="password" id="pk-check" autocomplete="off"></div>';
      h += '<p class="exs-cap" id="pk-msg" style="margin-top:8px;"></p>';
      body.innerHTML = h;
      foot.innerHTML = '<button class="btn btn-primary" id="pk-btn" style="width:100%;" onclick="App.pkCheck()">Check password</button>';
      return;
    }
    if (st.rec) {
      h += '<p class="exs-body">Your chain has a parent key, but its locked copy is not on this phone. It stays on the phone where it was made.</p>';
      body.innerHTML = h; foot.innerHTML = ''; return;
    }
    h += '<p class="exs-body">A parent key sits above this phone\u2019s key. Later it is what lets you add another device to this chain.</p>';
    h += '<p class="exs-body" style="margin-top:10px;">It is locked by a password you choose. The password is stored nowhere, the locked key stays on this phone, and neither is ever sent to a server.</p>';
    h += '<p class="exs-cap" style="margin-top:10px;">Test build. Your exchanges do not depend on this key: if you forget the password, nothing on your chain is lost.</p>';
    h += '<div class="exs-fl" style="margin-top:20px;"><label for="pk-pw">Password</label><input class="exs-box-in" type="password" id="pk-pw" autocomplete="new-password"></div>';
    h += '<div class="exs-fl"><label for="pk-pw2">Type it again</label><input class="exs-box-in" type="password" id="pk-pw2" autocomplete="new-password"></div>';
    h += '<div class="exs-fl"><label for="pk-hint">Hint (optional)</label><input class="exs-box-in" type="text" id="pk-hint" autocomplete="off"></div>';
    h += '<p class="exs-cap">The hint is kept on this phone as plain text. Never put the password in it.</p>';
    h += '<p class="exs-cap" id="pk-msg" style="margin-top:8px;"></p>';
    body.innerHTML = h;
    foot.innerHTML = '<button class="btn btn-primary" id="pk-btn" style="width:100%;" onclick="App.pkCreate()">Create parent key</button>';
  }
  function pkMsg(t, red) { var m = document.getElementById('pk-msg'); if (m) { m.textContent = t; m.style.color = red ? 'var(--red)' : 'var(--green)'; } }
  async function pkCreate() {
    var pw = (document.getElementById('pk-pw') || {}).value || '';
    var pw2 = (document.getElementById('pk-pw2') || {}).value || '';
    var hint = ((document.getElementById('pk-hint') || {}).value || '').trim();
    if (pw.length < 8) { pkMsg('Use at least 8 characters.', true); return; }
    if (pw !== pw2) { pkMsg('The two passwords do not match.', true); return; }
    if (hint && pw.toLowerCase().indexOf(hint.toLowerCase()) >= 0 || (hint && hint.toLowerCase().indexOf(pw.toLowerCase()) >= 0)) { pkMsg('The hint gives the password away. Change one of them.', true); return; }
    var st = pkState();
    if (st.stored || st.rec) { pkRender(); return; }
    if (!state.publicKeyJwk || !state.privateKey) { pkMsg('This phone\u2019s key is not loaded.', true); return; }
    var btn = document.getElementById('pk-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Creating\u2026'; }
    try {
      var P = await HCP.makeParent(state.publicKeyJwk, pw, hint);
      localStorage.setItem(SK + '_parent', JSON.stringify(P.stored));
      try {
        await appendRecord(P.record);
      } catch (ae) { localStorage.removeItem(SK + '_parent'); throw ae; }
      save();
      var ok = await HCP.verifyParentRecord(state.chain[state.chain.length - 1], state.publicKeyJwk);
      console.log('[parent] record appended at seq ' + P.record.seq + ', parent signature ' + (ok ? 'verified' : 'FAILED') + ', fp ' + P.stored.parentFp);
      pkRowCaption(); pkRender();
      toast('Parent key created');
    } catch (e) {
      console.log('[parent] create failed:', e.message);
      pkMsg('Could not create the key: ' + e.message, true);
      if (btn) { btn.disabled = false; btn.textContent = 'Create parent key'; }
    }
  }
  async function pkCheck() {
    var pw = (document.getElementById('pk-check') || {}).value || '';
    var st = pkState(); if (!st.stored) return;
    var btn = document.getElementById('pk-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Checking\u2026'; }
    try { await HCP.unlockParent(st.stored, pw); pkMsg('That is the right password.', false); console.log('[parent] unlock ok'); }
    catch (e) { pkMsg('That is not the password.', true); console.log('[parent] unlock failed'); }
    if (btn) { btn.disabled = false; btn.textContent = 'Check password'; }
  }

  function mcOpen(k) {
    var el = document.getElementById('mc-sheet-' + k);
    if (!el) return;
    try {
      if (k === 'wave') mcDrawWave();
      else if (k === 'rise') mcDrawRise();
      else if (k === 'people') mcDrawPeople();
      else if (k === 'reach') mcDrawReach();
      else if (k === 'learn') lrRenderHome();
    } catch (e) { console.log('[my-chain] draw failed:', e.message); }
    el.style.zIndex = 6 + _mcStack.length;
    el.hidden = false; el.scrollTop = 0;
    _mcStack.push(el);
  }
  // v2.125.0 (Michael, Oct 6 walk): a sheet opened straight from Home (Standing) closes back to Home, not to Account.
  var _mcFromHome = false;
  function mcClose() { var el = _mcStack.pop(); if (el) el.hidden = true; if (!_mcStack.length && _mcFromHome) { _mcFromHome = false; closeModal('wallet'); } }
  function mcFmt(n) { return Math.round(n).toLocaleString('en-US'); }
  function mcStandWords(st) { return st === 0 ? 'even' : mcFmt(Math.abs(st)) + ' ' + (st > 0 ? 'above' : 'below'); }
  function mcRatioSentence(p, r) {
    if (!p && !r) return 'Nothing recorded yet.';
    if (!r) return 'You have produced, and received nothing yet.';
    if (!p) return 'You have received, and produced nothing yet.';
    if (p === r) return 'You have produced as much as you have received.';
    var q = p / r;
    for (var d = 1; d <= 12; d++) { var n = Math.round(q * d); if (n > 0 && Math.abs(n / d - q) / q < 0.02) return 'For every ' + d + ' you have received, you have produced ' + n + '.'; }
    return 'For every 100 you have received, you have produced ' + Math.round(q * 100) + '.';
  }
  function mcEl(t, a) { var e = document.createElementNS('http://www.w3.org/2000/svg', t); for (var k in a) e.setAttribute(k, a[k]); return e; }
  function mcText(svg, x, y, txt, anchor) { var t = mcEl('text', { x: x, y: y, 'font-size': '12', fill: 'var(--text-faint)', 'text-anchor': anchor || 'start' }); t.textContent = txt; svg.appendChild(t); }
  // The chain as the drawings need it: time in days from the first exchange.
  // v2.111.3: copies made before v2.111.3 carry no location. At each sync the other device's
  // originals fill a local, display-only table (originalHash -> street/city/state/geo); readers
  // fall back to it. Never written to the chain; the chain record stays as it was signed.
  var COPY_INFO_KEY = SK + '_copyinfo';
  function copyInfo() { try { return JSON.parse(localStorage.getItem(COPY_INFO_KEY) || '{}'); } catch (e) { return {}; } }
  function withCopyInfo(r) {
    if (r.type !== HCP.RECORD_TYPE_REPAIR || r.city || r.state || !r.originalHash) return r;
    var c = copyInfo()[r.originalHash]; if (!c) return r;
    var out = Object.assign({}, r); Object.keys(c).forEach(function(k) { if (c[k] !== null && c[k] !== '' && c[k] !== undefined) out[k] = c[k]; }); // v2.164.0: an empty entry never hides what the copy holds
    return out;
  }
  function mcActs() {
    var ex = HCP.countedActs(state.chain).map(withCopyInfo).filter(function(r) { return r.energyState === 'provided' || r.energyState === 'received'; }); // Waiting counts for nothing (Oct 16)
    if (!ex.length) return { list: [], span: 1 };
    var t0 = new Date(ex[0].timestamp).getTime();
    var list = ex.map(function(r) {
      return { t: (new Date(r.timestamp).getTime() - t0) / 86400000, dir: r.energyState === 'provided' ? 'p' : 'r', v: Number(r.value) || 0, person: r.counterparty || '?', city: (r.city || '').trim().toLowerCase(), st: (r.state || '').trim().toLowerCase(), rb: (typeof r.reachBand === 'number' && r.reachBand >= 0 && r.reachBand <= 4) ? r.reachBand : mcReachBand(r.geo, r.counterpartyGeo), copy: r.type === HCP.RECORD_TYPE_REPAIR };
    });
    var span = Math.max(1, (Date.now() - t0) / 86400000);
    return { list: list, span: span };
  }
  function mcSegPress(id, v) { document.querySelectorAll('#' + id + ' button').forEach(function(b) { b.setAttribute('aria-pressed', b.dataset.v === v ? 'true' : 'false'); }); }

  // ---- Learn (v2.99.0, seventeenth session) ----
  // Modules > lessons > steps, from lessons.json version 2. The Learn and
  // module sheets are reading sheets; the lesson player is a flow sheet
  // (Continue pinned, X back one step, DESIGN.md 2a and 3a). A lesson is
  // marked read when its last step is passed; the completion screen is
  // modelled on the exchange's Settled screen.
  var LR_KEY = 'hep_dev_learn_done';
  var _lr = { mod: null, les: null, step: 0, done: false };
  function lrRead() { try { return JSON.parse(localStorage.getItem(LR_KEY) || '{}'); } catch (e) { return {}; } }
  function lrMark(k) { var d = lrRead(); d[k] = Date.now(); try { localStorage.setItem(LR_KEY, JSON.stringify(d)); } catch (e) {} }
  function lrMods() { return (LEARN_DATA && LEARN_DATA.modules) || []; }
  function lrLes(k) { return (LEARN_DATA && LEARN_DATA.lessons && LEARN_DATA.lessons[k]) || null; }
  function lrModByKey(k) { return lrMods().filter(function(m) { return m.key === k; })[0] || null; }
  function lrRow(onclick, word, cap) {
    return '<button class="exs-row" onclick="' + onclick + '"><div class="exs-rowmain"><div class="exs-body">' + esc(word) + '</div><div class="exs-cap">' + esc(cap) + '</div></div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
  }
  function lrModCap(m, done) {
    if (m.kind === 'links') return m.subtitle;
    var n = (m.lessons || []).length, r = (m.lessons || []).filter(function(k) { return done[k]; }).length;
    return m.subtitle + (r === 0 ? '' : r === n ? ' \u00b7 All read' : ' \u00b7 ' + r + ' of ' + n + ' read');
  }
  function lrRenderHome() {
    var el = document.getElementById('lr-modules');
    if (!el) return;
    if (!lessonsReady) { el.innerHTML = '<p class="exs-cap">Loading\u2026</p>'; loadLessons().then(lrRenderHome); return; }
    var done = lrRead();
    el.innerHTML = lrMods().map(function(m) { return lrRow("App.lrOpenModule('" + m.key + "')", m.title, lrModCap(m, done)); }).join('');
  }
  function lrRenderModule() {
    var m = lrModByKey(_lr.mod); if (!m) return;
    document.getElementById('lr-mod-title').textContent = m.title;
    document.getElementById('lr-mod-sub').textContent = m.subtitle;
    var done = lrRead(), h = '';
    if (m.kind === 'links') {
      (m.items || []).forEach(function(it) {
        h += '<a class="exs-row" href="' + esc(it.url) + '" target="_blank" rel="noopener" style="text-decoration:none"><div class="exs-rowmain"><div class="exs-body">' + esc(it.title) + '</div><div class="exs-cap">' + esc(it.caption) + '</div></div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></a>';
      });
    } else {
      (m.lessons || []).forEach(function(k) {
        var l = lrLes(k); if (!l) return;
        h += lrRow("App.lrOpenLesson('" + k + "')", l.title, done[k] ? 'Read' : l.caption);
      });
    }
    document.getElementById('lr-mod-rows').innerHTML = h;
  }
  function lrOpenModule(k) {
    if (!lessonsReady) { loadLessons().then(function() { lrOpenModule(k); }); return; }
    _lr.mod = k; lrRenderModule();
    var el = document.getElementById('mc-sheet-lmod');
    if (el && el.hidden) mcOpen('lmod');
  }
  function lrOpenLesson(k) {
    var l = lrLes(k); if (!l) return;
    if (!_lr.mod) { var mm = lrMods().filter(function(m) { return (m.lessons || []).indexOf(k) >= 0; })[0]; _lr.mod = mm ? mm.key : null; }
    _lr.les = k; _lr.step = 0; _lr.done = false;
    lrRenderStep();
    var el = document.getElementById('mc-sheet-lesson');
    if (el && el.hidden) mcOpen('lesson');
  }
  function lrRenderStep() {
    var l = lrLes(_lr.les); if (!l) return;
    var st = l.steps[_lr.step], n = l.steps.length;
    document.getElementById('lr-l-title').textContent = l.title;
    document.getElementById('lr-l-x').style.visibility = '';
    var prog = document.getElementById('lr-l-prog'); prog.hidden = false;
    var p = ''; for (var i = 0; i < n; i++) p += '<i class="' + (i <= _lr.step ? 'on' : '') + '"></i>'; prog.innerHTML = p;
    var h = '<h3 class="lr-step-t">' + esc(st.title) + '</h3><p class="lr-step-b">' + esc(st.body) + '</p>';
    if (st.fig && typeof lrFig === 'function') { var f = lrFig(st.fig.t, st.fig.s); if (f) h += '<div class="lr-fig">' + f + '</div>'; }
    if (st.link) h += '<p class="mc-link"><a href="#" onclick="App.mcOpen(\'' + st.link.open + '\');return false">' + esc(st.link.label) + '</a></p>';
    var body = document.getElementById('lr-l-body'); body.innerHTML = h; body.scrollTop = 0;
    document.getElementById('lr-l-foot').innerHTML = '<button class="btn btn-primary" onclick="App.lrNext()">' + (_lr.step === n - 1 ? 'Finish' : 'Continue') + '</button>';
  }
  function lrNext() {
    var l = lrLes(_lr.les); if (!l) return;
    if (_lr.step < l.steps.length - 1) { _lr.step++; lrRenderStep(); return; }
    lrMark(_lr.les); _lr.done = true; lrRenderDone();
    lrRenderModule(); lrRenderHome();
  }
  function lrBack() {
    if (_lr.done || _lr.step === 0) { mcClose(); return; }
    _lr.step--; lrRenderStep();
  }
  function lrNextTarget() {
    var mods = lrMods(), m = lrModByKey(_lr.mod);
    if (!m) return null;
    var ls = m.lessons || [], i = ls.indexOf(_lr.les);
    if (i >= 0 && i < ls.length - 1) return { les: ls[i + 1], label: 'Next lesson' };
    var mi = mods.indexOf(m);
    if (mi >= 0 && mi < mods.length - 1) return { mod: mods[mi + 1].key, label: 'Next: ' + mods[mi + 1].title, moduleDone: true };
    return { end: true, label: 'Done', moduleDone: true };
  }
  function lrRenderDone() {
    var l = lrLes(_lr.les), t = lrNextTarget();
    document.getElementById('lr-l-x').style.visibility = 'hidden';
    document.getElementById('lr-l-title').textContent = '';
    document.getElementById('lr-l-prog').hidden = true;
    var mAll = lrModByKey(_lr.mod), rd = lrRead(), allRead = !!mAll && (mAll.lessons || []).every(function(k) { return rd[k]; });
    var h = '<div class="lr-done"><div class="exs-grow"></div>';
    h += '<div class="exs-settle-check"><span class="ring"></span><svg viewBox="0 0 24 24" width="52" height="52"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';
    h += '<div class="exs-settle-t1">' + (allRead ? 'Module complete' : 'Lesson complete') + '</div>';
    h += '<div class="exs-t exs-settle-t3" style="color:var(--text)">' + esc(l.title) + '</div>';
    h += '<div class="exs-grow" style="flex:1.2"></div></div>';
    document.getElementById('lr-l-body').innerHTML = h;
    var f = '<div class="exs-settle-btns"><button class="btn btn-primary" onclick="App.lrContinue()">' + esc(t ? t.label : 'Done') + '</button>';
    if (t && !t.end) f += '<button class="exs-quiet" onclick="App.mcClose()">Back to lessons</button>';
    f += '</div>';
    document.getElementById('lr-l-foot').innerHTML = f;
  }
  function lrContinue() {
    var t = lrNextTarget();
    if (!t || t.end) { mcClose(); return; }
    if (t.les) { lrOpenLesson(t.les); return; }
    mcClose(); lrOpenModule(t.mod);
  }

  // ---- Learn illustrations (v2.100.0): generic examples, never the person's data.
  // Each takes a stage; later steps of a lesson draw more of the same picture.
  var LR_BLUE = 'var(--accent)', LR_AMB = 'var(--amber)', LR_FAINT = 'var(--text-faint)', LR_LINE = 'var(--border)';
  function lrT(x, y, txt, o) { o = o || {}; return '<text x="' + x + '" y="' + y + '" font-size="' + (o.s || 12) + '" fill="' + (o.c || LR_FAINT) + '" text-anchor="' + (o.a || 'start') + '"' + (o.w ? ' font-weight="600"' : '') + '>' + txt + '</text>'; }
  function lrRand(seed) { var x = seed; return function() { x = (x * 9301 + 49297) % 233280; return x / 233280; }; }
  function lrFig(t, s) {
    var h = '';
    if (t === 'pair') {
      h = '<svg viewBox="0 0 340 ' + (s >= 2 ? 190 : 120) + '">';
      h += '<circle cx="60" cy="44" r="26" fill="var(--accent-light)" stroke="' + LR_BLUE + '" stroke-width="2"/>' + lrT(60, 92, 'Provided', { a: 'middle', c: 'var(--text)', s: 13 });
      h += '<circle cx="280" cy="44" r="26" fill="rgba(181,116,42,0.12)" stroke="' + LR_AMB + '" stroke-width="2"/>' + lrT(280, 92, 'Received', { a: 'middle', c: 'var(--text)', s: 13 });
      h += '<line x1="98" y1="44" x2="242" y2="44" stroke="' + LR_LINE + '" stroke-width="2" stroke-dasharray="5 5"/>';
      h += '<rect x="132" y="26" width="76" height="36" rx="8" fill="var(--bg-raised)" stroke="' + LR_LINE + '"/>' + lrT(170, 50, '40', { a: 'middle', c: 'var(--text)', s: 18, w: 1 });
      h += lrT(170, 80, 'agreed by both', { a: 'middle' });
      if (s >= 2) {
        h += '<rect x="20" y="116" width="80" height="12" rx="4" fill="' + LR_BLUE + '"/>' + lrT(20, 148, 'Currency grows by 40', { c: LR_BLUE });
        h += '<rect x="240" y="116" width="80" height="12" rx="4" fill="' + LR_AMB + '"/>' + lrT(320, 148, 'Cosmic share grows by 40', { c: LR_AMB, a: 'end' });
        h += lrT(170, 178, 'One record, written on both phones', { a: 'middle' });
      }
      return h + '</svg>';
    }
    if (t === 'scale') {
      h = '<svg viewBox="0 0 340 110">';
      var x0 = 14, x1 = 326, labels = ['1', '10', '100', '1k', '10k', '100k', '1M'];
      h += '<line x1="' + x0 + '" y1="50" x2="' + x1 + '" y2="50" stroke="var(--text-dim)" stroke-width="2"/>';
      for (var i = 0; i < 7; i++) { var x = x0 + (x1 - x0) * i / 6; h += '<line x1="' + x + '" y1="42" x2="' + x + '" y2="58" stroke="var(--text-dim)" stroke-width="1.5"/>' + lrT(x, 76, labels[i], { a: 'middle' }); }
      h += lrT(x0, 24, 'One ruler, 1 to 1,000,000, the same for everyone');
      if (s >= 2) {
        var r = lrRand(7);
        for (var k = 0; k < 9; k++) { var px = x0 + 30 + r() * 120; h += '<circle cx="' + px.toFixed(1) + '" cy="50" r="5" fill="var(--bg)" stroke="' + LR_BLUE + '" stroke-width="2"/>'; }
        h += lrT(x0, 100, 'Your own marks, found by exchanging with people', { c: LR_BLUE });
      }
      return h + '</svg>';
    }
    if (t === 'bars') {
      var cur = 70, cos = s >= 3 ? 85 : 50, W = 236, X = 104, mx = 100;
      var st = cur - cos;
      h = '<svg viewBox="0 0 340 ' + (s >= 2 ? 168 : 100) + '">';
      h += lrT(0, 30, 'Currency', { c: 'var(--text)', s: 13 }) + '<rect x="' + X + '" y="18" width="' + W + '" height="14" rx="4" fill="var(--bg-input)"/><rect x="' + X + '" y="18" width="' + (W * cur / mx) + '" height="14" rx="4" fill="' + LR_BLUE + '"/>';
      h += lrT(0, 70, 'Cosmic share', { c: 'var(--text)', s: 13 }) + '<rect x="' + X + '" y="58" width="' + W + '" height="14" rx="4" fill="var(--bg-input)"/><rect x="' + X + '" y="58" width="' + (W * cos / mx) + '" height="14" rx="4" fill="' + LR_AMB + '"/>';
      if (s >= 2) {
        var a = X + W * Math.min(cur, cos) / mx, b = X + W * Math.max(cur, cos) / mx, col = st >= 0 ? LR_BLUE : LR_AMB;
        h += '<rect x="' + a + '" y="' + (st >= 0 ? 18 : 58) + '" width="' + (b - a) + '" height="14" rx="4" fill="none" stroke="' + col + '" stroke-width="1.5" stroke-dasharray="4 3"/>';
        h += lrT(0, 112, Math.abs(st) + ' ' + (st >= 0 ? 'above' : 'below'), { c: col, s: 18, w: 1 });
        if (s >= 3) h += lrT(0, 140, 'A new exchange added to cosmic share.') + lrT(0, 158, 'Neither total went down.'); else h += lrT(0, 140, 'Your standing is the difference');
      }
      return h + '</svg>';
    }
    if (t === 'wave') {
      var pts = [], N = 60;
      for (var j = 0; j <= N; j++) { var u = j / N; var y = 0.55 * Math.sin(u * 5.2) + 0.35 * Math.sin(u * 13 + 1) - (u > 0.42 && u < 0.72 ? 0.9 * Math.sin((u - 0.42) / 0.3 * Math.PI) : 0) + (u > 0.72 ? 1.0 * (u - 0.72) / 0.28 : 0); pts.push([u, y]); }
      var upto = s === 1 ? 0.38 : s === 2 ? 0.7 : 1, Y0 = 80, A = 46, L = 10, R = 330;
      var vis = pts.filter(function(q) { return q[0] <= upto + 1e-9; });
      var d = vis.map(function(q, n) { return (n ? 'L' : 'M') + (L + (R - L) * q[0]).toFixed(1) + ' ' + (Y0 - A * q[1]).toFixed(1); }).join(' ');
      var lastX = (L + (R - L) * vis[vis.length - 1][0]).toFixed(1);
      h = '<svg viewBox="0 0 340 176"><defs><clipPath id="lrUp"><rect x="0" y="0" width="340" height="' + Y0 + '"/></clipPath><clipPath id="lrDn"><rect x="0" y="' + Y0 + '" width="340" height="100"/></clipPath></defs>';
      var area = d + ' L' + lastX + ' ' + Y0 + ' L' + L + ' ' + Y0 + ' Z';
      h += '<path d="' + area + '" fill="var(--accent-light)" clip-path="url(#lrUp)"/><path d="' + area + '" fill="rgba(181,116,42,0.15)" clip-path="url(#lrDn)"/>';
      h += '<line x1="' + L + '" y1="' + Y0 + '" x2="' + R + '" y2="' + Y0 + '" stroke="var(--text-faint)" stroke-width="1" stroke-dasharray="3 3"/>';
      h += '<path d="' + d + '" fill="none" stroke="var(--text)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
      h += lrT(L, Y0 - 56, 'above', { c: LR_BLUE }) + lrT(L, Y0 + 62, 'below', { c: LR_AMB });
      if (s >= 2) h += lrT(L + (R - L) * 0.57, Y0 + 82, 'a hard year', { a: 'middle' });
      h += lrT(L, 172, 'time \u2192');
      return h + '</svg>';
    }
    if (t === 'people') {
      var rows = 5, r2 = lrRand(3), uni = s >= 3;
      function block(x, w, col, seed) {
        var g = '', rr = lrRand(seed);
        for (var q = 0; q < rows; q++) { var yy = 30 + q * 22, start = q * 0.14; g += '<line x1="' + x + '" y1="' + yy + '" x2="' + (x + w) + '" y2="' + yy + '" stroke="' + LR_LINE + '"/>';
          for (var m = 0; m < 5; m++) { var tt = start + rr() * (1 - start); var sz = uni ? 3 : 2.5 + rr() * 5; g += '<circle cx="' + (x + w * tt).toFixed(1) + '" cy="' + yy + '" r="' + sz.toFixed(1) + '" fill="' + (uni ? 'var(--text-faint)' : col) + '"/>'; } }
        return g;
      }
      h = '<svg viewBox="0 0 340 160">';
      h += lrT(0, 14, uni ? 'As others see it' : 'Whose work you did', { c: uni ? 'var(--text)' : LR_BLUE }) + block(0, s >= 2 ? 160 : 340, LR_BLUE, 11);
      if (s >= 2) h += lrT(180, 14, uni ? '' : 'Whose work you received', { c: LR_AMB }) + block(180, 160, LR_AMB, 29);
      h += lrT(0, 150, uni ? 'Rows only: plain marks, no sizes, no numbers' : 'Each row is a person; each mark is one exchange');
      return h + '</svg>';
    }
    if (t === 'reach') {
      var cx = 170, cy = 120, radii = [18, 40, 64, 88, 110], names = ['nearby', 'region', 'country', 'continent', 'world'];
      var counts = s === 1 ? [4, 2, 0, 0, 0] : s === 2 ? [7, 4, 2, 0, 0] : [9, 6, 3, 2, 1];
      h = '<svg viewBox="0 0 340 270">';
      radii.forEach(function(rr, n) { h += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rr + '" fill="none" stroke="' + LR_LINE + '" stroke-width="1.5"/>'; });
      h += lrT(cx, 248, 'Rings from the centre: nearby, your region,', { a: 'middle' }) + lrT(cx, 264, 'your country, your continent, the world', { a: 'middle' });
      h += '<circle cx="' + cx + '" cy="' + cy + '" r="5" fill="var(--text)"/>';
      var rr3 = lrRand(5);
      counts.forEach(function(c, n) { var inner = n ? radii[n - 1] : 0; for (var q = 0; q < c; q++) { var ang = rr3() * Math.PI * 2, rad = inner + 5 + rr3() * (radii[n] - inner - 8); h += '<circle cx="' + (cx + rad * Math.cos(ang)).toFixed(1) + '" cy="' + (cy + rad * Math.sin(ang)).toFixed(1) + '" r="4" fill="' + LR_BLUE + '"/>'; } });
      return h + '</svg>';
    }
    return '';
  }
  // Entry points from outside Account: the setup screen and the old "Learn why" links.
  function lrOpenFromOutside(lessonKey) {
    var ov = document.getElementById('wallet-overlay');
    if (!ov || ov.style.display !== 'flex') openWallet();
    lrRenderHome(); mcOpen('learn');
    if (lessonKey) loadLessons().then(function() { lrOpenLesson(lessonKey); });
  }

  // ---- Wave ----
  var _mcWMode = 'a', _mcWIv = '30.44';
  function mcWaveMode(m) { _mcWMode = m; mcDrawWave(); }
  function mcWaveIv(v) { _mcWIv = v; mcDrawWave(); }
  function mcTypical(list) {
    var out = list.map(function(e) { return { t: e.t, dir: e.dir, v: e.v }; }), n = 0;
    function med(a) { var s = a.slice().sort(function(x, y) { return x - y; }), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }
    ['p', 'r'].forEach(function(d) {
      var idx = out.map(function(e, i) { return e.dir === d ? i : -1; }).filter(function(i) { return i >= 0; });
      if (idx.length < 20) return;
      var v = idx.map(function(i) { return out[i].v; }), m = med(v), mad = med(v.map(function(x) { return Math.abs(x - m); })) || 1;
      idx.forEach(function(i) { if (0.6745 * Math.abs(out[i].v - m) / mad > 3.5) { out[i].v = m; n++; } });
    });
    return { list: out, flagged: n };
  }
  // v2.129.0: produced and received as two rising step lines; the gap between them shaded by side (rule 16).
  function mcDrawRise() {
    var A = mcActs(), SPAN = A.span, X0 = 14, X1 = 262, YB = 166, YT = 14;
    var w = document.getElementById('mc-rise-svg'); w.innerHTML = ''; // v2.163.2: was 'mc-r-svg', the Reach picture's id, so since v2.129.0 Reach drew into this hidden chart and its own stayed empty
    w.appendChild(mcEl('line', { x1: X0, y1: YB, x2: X1, y2: YB, stroke: 'var(--text-faint)', 'stroke-width': '.8' }));
    mcText(w, X0, 190, 'first exchange'); mcText(w, X1, 190, 'today', 'end');
    if (!A.list.length) { mcText(w, X0, 90, 'Your lines start with your first exchange.'); return; }
    var P = 0, R = 0, pts = [{ t: 0, p: 0, r: 0 }];
    A.list.forEach(function(e) { if (e.dir === 'p') P += e.v; else R += e.v; pts.push({ t: e.t, p: P, r: R }); });
    pts.push({ t: SPAN, p: P, r: R });
    var mx = Math.max(1, P, R);
    function X(t) { return X0 + (X1 - X0) * Math.min(t, SPAN) / SPAN; } function Y(v) { return YB - (YB - YT) * v / mx; }
    // the gap, one band per step, coloured by who is ahead in that step
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], x1 = X(a.t), x2 = X(pts[i + 1].t); if (x2 - x1 < 0.05 || a.p === a.r) continue;
      w.appendChild(mcEl('rect', { x: x1.toFixed(1), y: Y(Math.max(a.p, a.r)).toFixed(1), width: (x2 - x1).toFixed(1), height: (Y(Math.min(a.p, a.r)) - Y(Math.max(a.p, a.r))).toFixed(1), fill: a.p > a.r ? 'var(--accent)' : 'var(--amber)', 'fill-opacity': a.p > a.r ? '.14' : '.22', 'shape-rendering': 'crispEdges' }));
    }
    function line(key, col) {
      var L = [];
      for (var j = 0; j < pts.length; j++) { if (j) L.push(X(pts[j].t).toFixed(1) + ',' + Y(pts[j - 1][key]).toFixed(1)); L.push(X(pts[j].t).toFixed(1) + ',' + Y(pts[j][key]).toFixed(1)); }
      w.appendChild(mcEl('polyline', { points: L.join(' '), fill: 'none', stroke: col, 'stroke-width': '2', 'stroke-linejoin': 'round' }));
    }
    line('r', 'var(--amber)'); line('p', 'var(--accent)');
    // totals at the line ends, nudged apart when they would touch
    var yp = Y(P), yr = Y(R);
    if (Math.abs(yp - yr) < 15) { if (P >= R) { yp = Math.min(yp, yr) - 0; yr = yp + 15; } else { yr = Math.min(yp, yr); yp = yr + 15; } }
    function end(y, v, col) { var t = mcEl('text', { x: X1 + 6, y: (y + 4.5).toFixed(1), 'font-size': '13', 'font-weight': '600', fill: col }); t.textContent = mcFmt(v); w.appendChild(t); }
    end(yp, P, 'var(--accent)'); end(yr, R, 'var(--amber)');
  }
  function mcDrawWave() {
    var A = mcActs(), SPAN = A.span, typ = mcTypical(A.list);
    var nP = A.list.filter(function(e) { return e.dir === 'p'; }).length, nR = A.list.length - nP;
    var canTyp = nP >= 20 || nR >= 20;
    if (!canTyp) _mcWMode = 'a';
    var D = _mcWMode === 't' ? typ.list : A.list, p = _mcWIv, X0 = 14, X1 = 326, Z = 86;
    var stNow = A.list.reduce(function(s, e) { return s + (e.dir === 'p' ? e.v : -e.v); }, 0);
    var sent = document.getElementById('mc-w-sentence');
    sent.innerHTML = !A.list.length ? 'Nothing recorded yet.' : (stNow === 0 ? 'Today you stand even, on the line.' : 'Today you stand <span class="' + (stNow > 0 ? 'mc-blue' : 'mc-amber') + '" style="font-weight:600">' + mcFmt(Math.abs(stNow)) + ' ' + exMarkSVG(14) + ' ' + (stNow > 0 ? 'above' : 'below') + '</span> the line.');
    var pts = [[0, 0]], s = 0;
    if (p === 'each') D.forEach(function(e) { s += e.dir === 'p' ? e.v : -e.v; pts.push([e.t, s]); });
    else { var P = +p, nb = Math.max(1, Math.ceil(SPAN / P)), j = 0; for (var b = 1; b <= nb; b++) { var end = Math.min(b * P, SPAN); while (j < D.length && D[j].t < end) { s += D[j].dir === 'p' ? D[j].v : -D[j].v; j++; } pts.push([end, s]); } while (j < D.length) { s += D[j].dir === 'p' ? D[j].v : -D[j].v; j++; } pts[pts.length - 1][1] = s; }
    var mx = Math.max.apply(null, [1].concat(pts.map(function(q) { return Math.abs(q[1]); }))), sc = 64 / mx;
    function X(t) { return X0 + (X1 - X0) * Math.min(t, SPAN) / SPAN; } function Y(v) { return Z - v * sc; }
    var line = [];
    if (p === 'each') pts.forEach(function(q, i) { if (i) line.push(X(q[0]).toFixed(1) + ',' + Y(pts[i - 1][1]).toFixed(1)); line.push(X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1)); });
    else { line.push(X(0) + ',' + Y(0)); for (var i = 1; i < pts.length; i++) { line.push(X(pts[i - 1][0]).toFixed(1) + ',' + Y(pts[i][1]).toFixed(1)); line.push(X(pts[i][0]).toFixed(1) + ',' + Y(pts[i][1]).toFixed(1)); } }
    var last = pts[pts.length - 1], L = line.join(' '), PG = X0 + ',' + Z + ' ' + L + ' ' + X(last[0]).toFixed(1) + ',' + Z;
    var w = document.getElementById('mc-w-svg'); w.innerHTML = '';
    var defs = mcEl('defs', {}), cu = mcEl('clipPath', { id: 'mc-cu' }), cd = mcEl('clipPath', { id: 'mc-cd' });
    cu.appendChild(mcEl('rect', { width: 340, height: Z })); cd.appendChild(mcEl('rect', { y: Z, width: 340, height: 184 - Z })); defs.appendChild(cu); defs.appendChild(cd); w.appendChild(defs);
    w.appendChild(mcEl('polygon', { points: PG, fill: 'var(--accent)', 'fill-opacity': '.14', 'clip-path': 'url(#mc-cu)' }));
    w.appendChild(mcEl('polygon', { points: PG, fill: MC_AMB, 'fill-opacity': '.22', 'clip-path': 'url(#mc-cd)' }));
    w.appendChild(mcEl('line', { x1: X0, y1: Z, x2: X1, y2: Z, stroke: 'var(--text-faint)', 'stroke-width': '.8' }));
    if (A.list.length) {
      w.appendChild(mcEl('polyline', { points: L, fill: 'none', stroke: 'var(--text)', 'stroke-width': '1.6', 'stroke-linejoin': 'round' }));
      w.appendChild(mcEl('circle', { cx: X(last[0]), cy: Y(last[1]), r: 2.6, fill: 'var(--text)' }));
    }
    mcText(w, X0, 180, 'first exchange'); mcText(w, X1, 180, 'today', 'end');
    var P2 = p === 'each' ? 7 : +p, nb2 = Math.max(1, Math.ceil(SPAN / P2)), up = [], dn = [];
    for (var k = 0; k < nb2; k++) { up.push(0); dn.push(0); }
    D.forEach(function(e) { var k2 = Math.min(nb2 - 1, Math.floor(e.t / P2)); if (e.dir === 'p') up[k2]++; else dn[k2]++; });
    var mc = Math.max.apply(null, [1].concat(up, dn)), bw = (X1 - X0) / nb2, gp = Math.min(2, bw * 0.25), st = document.getElementById('mc-w-strip'); st.innerHTML = '';
    st.appendChild(mcEl('line', { x1: X0, y1: 22.5, x2: X1, y2: 22.5, stroke: 'var(--border)' }));
    for (k = 0; k < nb2; k++) {
      var x = X0 + k * bw + gp / 2, ww = Math.max(0.6, bw - gp);
      if (up[k]) st.appendChild(mcEl('rect', { x: x, y: 22 - up[k] / mc * 19, width: ww, height: up[k] / mc * 19, fill: 'var(--text-dim)' }));
      if (dn[k]) st.appendChild(mcEl('rect', { x: x, y: 23, width: ww, height: dn[k] / mc * 19, fill: 'var(--text-dim)', 'fill-opacity': '.5' }));
    }
    document.getElementById('mc-w-counts').textContent = 'Provided ' + nP + ' times, received ' + nR + ' times.';
    var notes = { each: 'Every exchange, one by one, ', '7': 'Each step is where you stood at the end of a week, ', '30.44': 'Each step is where you stood at the end of a month, ', '365.25': 'Each step is where you stood at the end of a year, ' };
    document.getElementById('mc-w-note').textContent = notes[p] + (_mcWMode === 't' ? 'with the few exchanges far bigger than your usual evened out.' : 'counting every exchange as it happened.') + (canTyp ? '' : ' Typical opens once you have 20 exchanges of a kind.');
    document.getElementById('mc-w-typlink').hidden = _mcWMode !== 't';
    document.getElementById('mc-t-count').textContent = typ.flagged + ' of your ' + A.list.length + ' exchanges evened out.';
    var tb = document.querySelector('#mc-w-mode button[data-v="t"]'); if (tb) tb.disabled = !canTyp;
    mcSegPress('mc-w-mode', _mcWMode); mcSegPress('mc-w-iv', p);
  }

  // ---- People (productive and consumption) ----
  var _mcPIv = 'each';
  function mcPeopleIv(v) { _mcPIv = v; mcDrawPeople(); }
  function mcDrawRows(A, dir, rowsId, barsId, color) {
    var SPAN = A.span, D = A.list.filter(function(e) { return e.dir === dir; }), order = [];
    D.forEach(function(e) { if (order.indexOf(e.person) < 0) order.push(e.person); });
    var X0 = 8, X1 = 332, RH = order.length ? Math.max(4, Math.min(10, 120 / order.length)) : 10, H = Math.max(1, order.length) * RH + 6;
    var svg = document.getElementById(rowsId); svg.setAttribute('viewBox', '0 0 340 ' + H); svg.innerHTML = '';
    var bars = document.getElementById(barsId); bars.innerHTML = '';
    if (!D.length) { mcText(svg, 8, 12, 'Nothing yet.'); return 0; }
    order.forEach(function(p, i) { var y = 3 + i * RH + RH / 2; svg.appendChild(mcEl('line', { x1: X0, y1: y, x2: X1, y2: y, stroke: 'var(--border)', 'stroke-width': '.6' })); });
    function X(t) { return X0 + (X1 - X0) * Math.min(t, SPAN) / SPAN; }
    var items;
    if (_mcPIv === 'each') items = D.map(function(e) { return { row: order.indexOf(e.person), t: e.t, v: e.v }; });
    else { var P = +_mcPIv, acc = {}; D.forEach(function(e) { var b = Math.floor(e.t / P), key = e.person + '|' + b; acc[key] = acc[key] || { row: order.indexOf(e.person), t: Math.min(SPAN, (b + 0.5) * P), v: 0 }; acc[key].v += e.v; }); items = Object.keys(acc).map(function(k) { return acc[k]; }); }
    var mx = Math.max.apply(null, [1].concat(items.map(function(q) { return q.v; })));
    items.forEach(function(q) { svg.appendChild(mcEl('circle', { cx: X(q.t), cy: 3 + q.row * RH + RH / 2, r: (1.2 + Math.sqrt(q.v / mx) * (RH * 0.55)).toFixed(2), fill: color, 'fill-opacity': '.75' })); });
    var BH = 48, bi;
    if (_mcPIv === 'each') bi = D.map(function(e) { return { t: e.t, v: e.v, w: 1.6 }; });
    else { var P2 = +_mcPIv, nb = Math.max(1, Math.ceil(SPAN / P2)), sm = []; for (var k = 0; k < nb; k++) sm.push(0); D.forEach(function(e) { sm[Math.min(nb - 1, Math.floor(e.t / P2))] += e.v; }); bi = sm.map(function(v, k) { return { t: Math.min(SPAN, (k + 0.5) * P2), v: v, w: Math.max(1.6, (X1 - X0) / nb * 0.7) }; }); }
    var bm = Math.max.apply(null, [1].concat(bi.map(function(q) { return q.v; })));
    bi.forEach(function(q) { if (!q.v) return; var h = q.v / bm * (BH - 2); bars.appendChild(mcEl('rect', { x: (X(q.t) - q.w / 2).toFixed(1), y: (BH - h).toFixed(1), width: q.w.toFixed(1), height: h.toFixed(1), fill: color, 'fill-opacity': '.65' })); });
    bars.appendChild(mcEl('line', { x1: X0, y1: BH, x2: X1, y2: BH, stroke: 'var(--text-faint)', 'stroke-width': '.8' }));
    return order.length;
  }
  function mcDrawPeople() {
    var A = mcActs();
    var a = mcDrawRows(A, 'p', 'mc-pp-rows', 'mc-pp-bars', 'var(--accent)'), b = mcDrawRows(A, 'r', 'mc-pc-rows', 'mc-pc-bars', MC_AMB);
    document.getElementById('mc-pp-n').textContent = 'You have done work for ' + a + (a === 1 ? ' person.' : ' people.');
    document.getElementById('mc-pc-n').textContent = 'You have received work from ' + b + (b === 1 ? ' person.' : ' people.');
    var notes = { each: 'Every exchange, at the time it happened.', '7': 'Each mark adds up a person\u2019s credit for the week.', '30.44': 'Each mark adds up a person\u2019s credit for the month.', '365.25': 'Each mark adds up a person\u2019s credit for the year.' };
    document.getElementById('mc-p-note').textContent = notes[_mcPIv];
    mcSegPress('mc-p-iv', _mcPIv);
  }

  // ---- Reach (v2.88.0): distance between you and the other person, five bands; distance only, no direction ----
  // Reads record.reachBand (0-4) when present (writing it is a pending protocol change, writing/reach-band-spec.md).
  // Older records with only typed city/state: same town as usual = nearby, same state = region; farther ones are counted, not drawn.
  // v2.163.0 (Michael, Nov 30: "there is no display of how far you reached"): no record carries reachBand yet
  // (the protocol field is still a spec), so since the typed city and state left the exchange flow every new
  // exchange was "not placed" and the rings stayed empty. Both positions are already on this phone: its own
  // (record.geo) and the other phone's, which arrived sealed (record.counterpartyGeo). The band is worked out
  // here from the two, for display only: straight-line distance, the spec's five bands. Nothing is written to
  // the record and nothing leaves the phone.
  function mcReachBand(a, b) {
    try {
      if (typeof a === 'string') a = JSON.parse(a); if (typeof b === 'string') b = JSON.parse(b);
      if (!a || !b || typeof a.lat !== 'number' || typeof a.lng !== 'number' || typeof b.lat !== 'number' || typeof b.lng !== 'number') return null;
      if (!isFinite(a.lat) || !isFinite(a.lng) || !isFinite(b.lat) || !isFinite(b.lng)) return null;
      var k = Math.PI / 180, dla = (b.lat - a.lat) * k, dlo = (b.lng - a.lng) * k;
      var h = Math.sin(dla / 2) * Math.sin(dla / 2) + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dlo / 2) * Math.sin(dlo / 2);
      var km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
      return km < 25 ? 0 : km < 300 ? 1 : km < 1500 ? 2 : km < 5000 ? 3 : 4;
    } catch (_) { return null; }
  }
  function mcDrawReach() {
    var A = mcActs(), svg = document.getElementById('mc-r-svg'); svg.innerHTML = '';
    var cx = 170, cy = 150, R = [28, 56, 85, 114, 142], LAB = ['nearby', 'region', 'country', 'continent', 'world'];
    R.slice().reverse().forEach(function(r) { svg.appendChild(mcEl('circle', { cx: cx, cy: cy, r: r, fill: 'none', stroke: 'var(--border)' })); });
    R.forEach(function(r, i) { mcText(svg, cx + 4, cy - r + 12, LAB[i]); });
    var cc = {}, sc = {};
    A.list.forEach(function(e) { if (e.rb !== null) return; if (e.city) cc[e.city + '|' + e.st] = (cc[e.city + '|' + e.st] || 0) + 1; if (e.st) sc[e.st] = (sc[e.st] || 0) + 1; });
    function top(o) { var best = null, n = 0; Object.keys(o).forEach(function(k) { if (o[k] > n) { n = o[k]; best = k; } }); return best; }
    var homeCity = top(cc), homeSt = top(sc);
    var seed = 19; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    var counts = [0, 0, 0, 0, 0], unplaced = 0, olderFar = 0, unHere = 0, unElse = 0;
    A.list.forEach(function(e) {
      var ring = e.rb;
      if (ring === null) {
        if (!e.city && !e.st) { unplaced++; if (e.copy) unElse++; else unHere++; return; }
        if (homeCity && e.city && (e.city + '|' + e.st) === homeCity) ring = 0;
        else if (!e.st && e.city && homeCity && homeCity.split('|')[0] === e.city) ring = 0;
        else if (homeSt && e.st && e.st === homeSt) ring = 1;
        else if (e.st) { olderFar++; return; }
        else { unplaced++; if (e.copy) unElse++; else unHere++; return; }
      }
      counts[ring]++;
      var r0 = ring ? R[ring - 1] : 0, r1 = R[ring], a = rnd() * Math.PI * 2, d = r0 + 5 + rnd() * Math.max(1, r1 - r0 - 10);
      svg.appendChild(mcEl('circle', { cx: (cx + Math.cos(a) * d).toFixed(1), cy: (cy + Math.sin(a) * d).toFixed(1), r: 2.4, fill: 'var(--accent)', 'fill-opacity': '.7' }));
    });
    svg.appendChild(mcEl('circle', { cx: cx, cy: cy, r: 3, fill: 'var(--text)' }));
    var W = ['nearby', 'in your region', 'across your country', 'across your continent', 'across the world'];
    var placed = counts.reduce(function(a, b) { return a + b; }, 0), sent;
    if (!placed) sent = 'None of your exchanges carry a distance yet, so there is nothing to draw.';
    else {
      var most = counts.indexOf(Math.max.apply(null, counts)), far = 0;
      for (var k = 4; k >= 0; k--) { if (counts[k]) { far = k; break; } }
      sent = 'Most of the people you exchange with are ' + W[most] + '.' + (far > most ? ' The farthest was ' + W[far] + '.' : '');
    }
    document.getElementById('mc-r-sentence').textContent = sent;
    var notes = [];
    if (olderFar) notes.push(olderFar + (olderFar === 1 ? ' older exchange was' : ' older exchanges were') + ' farther than your state; how far was not recorded.');
    if (unplaced) notes.push(unplaced + (unplaced === 1 ? ' exchange carries' : ' exchanges carry') + ' no distance and ' + (unplaced === 1 ? 'is' : 'are') + ' not drawn.');
    // v2.164.0 (Michael, Nov 30): say where the undrawn ones were made, so a device with no location of its own (often a PC) shows as the reason.
    if (unplaced && unElse) notes.push(unHere + ' of them ' + (unHere === 1 ? 'was' : 'were') + ' made on this device, ' + unElse + ' on your other devices. A device with no location of its own cannot place its exchanges.');
    document.getElementById('mc-r-unplaced').textContent = notes.join(' ');
    // v2.163.1, dev only (proof is on the device): what this phone actually holds, read off the records, so an
    // empty Reach can be explained from the screen. Counts only; no position is shown.
    try {
      if (window.location.pathname.indexOf('/dev/') === 0) {
        var ok = function(g) { try { if (typeof g === 'string') g = JSON.parse(g); return !!g && typeof g.lat === 'number' && typeof g.lng === 'number'; } catch (_) { return false; } };
        var all = HCP.countedActs(state.chain).map(withCopyInfo).filter(function(r) { return r.energyState === 'provided' || r.energyState === 'received'; });
        var made = all.filter(function(r) { return r.type !== HCP.RECORD_TYPE_REPAIR; }).length;
        var own = 0, oth = 0, both = 0, odd = 0;
        all.forEach(function(r) { var o = ok(r.geo), c = ok(r.counterpartyGeo); if (o) own++; if (c) oth++; if (o && c) both++; if ((r.geo && !o) || (r.counterpartyGeo && !c)) odd++; });
        var last = all[all.length - 1];
        var dv = document.getElementById('mc-r-dev');
        if (!dv) { dv = document.createElement('p'); dv.id = 'mc-r-dev'; dv.className = 'exs-cap'; dv.style.cssText = 'margin:8px 0 0; font-family:monospace; font-size:13px'; var un = document.getElementById('mc-r-unplaced'); un.parentNode.insertBefore(dv, un.nextSibling); }
        dv.textContent = 'dev ' + APP_VERSION + ': ' + all.length + ' exchanges (' + made + ' made here, ' + (all.length - made) + ' copied); own position on ' + own + '; other phone\u2019s on ' + oth + '; both on ' + both + (odd ? '; unreadable on ' + odd : '')
          + '; newest: own ' + (last ? (ok(last.geo) ? 'yes' : 'no') : '-') + ', other ' + (last ? (ok(last.counterpartyGeo) ? 'yes' : 'no') : '-')
          + '; this phone has a position now: ' + (_cachedGeo && typeof _cachedGeo.lat === 'number' ? 'yes' : 'no') + '.';
      }
    } catch (_) {}
  }

  // v2.81.0: My chain's person block, drawn here and again after "About you" is saved
  function mcPhoto() {
    var photo = state.declarations.photo || '';
    if (!photo) { var g = state.chain.find(function(r) { return r.type === HCP.RECORD_TYPE_GENESIS && r.photoData; }); if (g) photo = g.photoData; }
    return photo;
  }
  function mcRenderPerson() {
    var photo = mcPhoto(), name = state.declarations.name || 'Anonymous';
    document.getElementById('mc-photo').innerHTML = photo ? '<img src="' + photo + '" alt="">' : esc(name.charAt(0).toUpperCase());
    document.getElementById('mc-name').textContent = name;
  }

  function openWallet() {
    _mcFromHome = false;
    _mcStack.forEach(function(el) { el.hidden = true; }); _mcStack = [];
    document.querySelectorAll('.mc-sheet').forEach(function(el) { el.hidden = true; });
    var ex = state.chain.filter(function(r) { return HCP.isAct(r) && HCP.isFinal(r); }); // Waiting counts for nothing (Oct 16)
    var cur = 0, cos = 0, nP = 0, nR = 0, wit = 0, cp = {};
    ex.forEach(function(r) {
      if (r.energyState === 'provided') { cur += r.value; nP++; }
      else if (r.energyState === 'received') { cos += r.value; nR++; }
      if (r.counterparty) cp[r.counterparty] = (cp[r.counterparty] || 0) + 1;
      if (r.witnessAttestation) wit++;
    });
    var st = cur - cos, M = exMarkSVG(14), side = st > 0 ? 'mc-blue' : (st < 0 ? 'mc-amber' : '');
    var people = Object.keys(cp).length, more = Object.keys(cp).filter(function(k) { return cp[k] >= 2; }).length;
    mcRenderPerson();
    var since = '';
    if (state.chain.length) { var d0 = new Date(state.chain[0].timestamp); since = 'Chain since ' + d0.toLocaleString('en-US', { month: 'long', year: 'numeric' }); }
    document.getElementById('mc-since').textContent = since;
    function set(id, html) { var el = document.getElementById(id); if (el) el.innerHTML = html; }
    // Standing on the list: the two totals on one scale, the gap drawn, the standing beneath coloured by side
    set('mc-s-cur', mcFmt(cur) + M); set('mc-s-cos', mcFmt(cos) + M);
    var mx = Math.max(cur, cos) || 1;
    document.getElementById('mc-s-curbar').style.width = (cur / mx * 100) + '%';
    document.getElementById('mc-s-cosbar').style.width = (cos / mx * 100) + '%';
    var cg = document.getElementById('mc-s-curgap'), sg = document.getElementById('mc-s-cosgap');
    cg.hidden = true; sg.hidden = true;
    if (st !== 0) { var gap = st < 0 ? cg : sg; gap.className = 'mc-gapbox' + (st > 0 ? ' mc-up' : ''); gap.style.left = (Math.min(cur, cos) / mx * 100) + '%'; gap.style.width = (Math.abs(st) / mx * 100) + '%'; gap.hidden = false; }
    var big = document.getElementById('mc-s-big');
    big.className = 'mc-display' + (side ? ' ' + side : '');
    big.innerHTML = st === 0 ? 'Even' : mcFmt(Math.abs(st)) + ' ' + exMarkSVG(22) + ' ' + (st > 0 ? 'above' : 'below');
    document.getElementById('mc-s-ratio').textContent = mcRatioSentence(cur, cos);
    // Numbers
    set('mc-n-cur', mcFmt(cur) + M); set('mc-n-cos', mcFmt(cos) + M);
    var ast = document.getElementById('mc-a-st'); if (ast) { ast.className = 'exs-rowval' + (side ? ' ' + side : ''); ast.innerHTML = mcStandWords(st) + M; }
    try { recRender(); } catch (e) {}
    try { ofAcctCap(); } catch (e) {}
    var nst = document.getElementById('mc-n-st'); nst.className = 'exs-rowval mc-big' + (side ? ' ' + side : ''); nst.innerHTML = mcStandWords(st) + M;
    set('mc-n-ex', String(ex.length)); set('mc-n-p', nP + ' times'); set('mc-n-r', nR + ' times');
    set('mc-n-w', ex.length ? wit + ' of ' + ex.length : '0'); set('mc-n-pe', String(people)); set('mc-n-mo', String(more));
    // Device: identity panel and standing content, moved in unchanged
    var idEl = document.getElementById('wallet-identity-panel');
    if (idEl) idEl.innerHTML = renderIdentityPanelHTML();
    try { renderStandingTab(); } catch(e) { console.log('[wallet] Standing render failed:', e.message); }
    try { pkRowCaption(); } catch (e) {}
    showModal('wallet');
  }

  // v2.114.0: these open from a sheet inside Account (Standing or Your records); closing returns to that sheet (rule 2a).
  function openMyTextureFromWallet() { closeModal('wallet'); _returnToWallet = true; _walletSub = 'wallet'; openMyTexture(); }
  function openMyPricingFromWallet() { closeModal('wallet'); _returnToWallet = true; _walletSub = 'records'; openMyPricing(); }
  function openChainViewerFromWallet() { closeModal('wallet'); _returnToWallet = true; _walletSub = 'records'; openChainViewer(); }
  function openStanding() { openWallet(); _mcFromHome = true; mcOpen('wallet'); }
  function stOpen() { renderSettingsTab(); mcOpen('settings'); }
  // v2.115.0 (Michael, Oct 6): Preview beside Edit. Your profile (declarations) as a counterparty sees it, from saved values.
  function acProfileData() {
    var d = state.declarations || {};
    return { name: d.name || '', about: d.about || '', photo: mcPhoto(), skills: Array.isArray(d.skills) ? d.skills : [], education: Array.isArray(d.education) ? d.education : [] };
  }
  function acPreview() {
    document.getElementById('ac-prev-body').innerHTML = aboutSheetHTML(acProfileData(), { skills: "App.acPList('skills')", edu: "App.acPList('edu')" });
    mcOpen('profile');
  }
  function acPList(which) {
    var d = acProfileData();
    document.getElementById('ac-plist-title').textContent = which === 'edu' ? 'Education' : 'Skills and qualifications';
    document.getElementById('ac-plist-body').innerHTML = aboutListHTML(d.name, which === 'edu' ? d.education : d.skills);
    mcOpen('plist');
  }
  // v2.115.0 (Michael, Oct 6): Security. Your chain (the thread) and your device (the shield), read the way
  // a counterparty reads them on the chain read, so the two icons mean the same thing everywhere.
  // The device's switches and Change PIN live here; the full signal reading opens below.
  function secSnapshot() {
    var ts = null;
    try { ts = state.chain.length ? HCP.chainSnapshot(state.chain) : { n: 0 }; } catch (e) { ts = { n: 0 }; }
    try { ts._people = exDistinctPeople(state.chain).length; } catch (e) {}
    try { if (state.chain.length && typeof POH !== 'undefined' && POH.rollupForBroadcast) ts.pohVerdict = POH.rollupForBroadcast({ chain: state.chain, deviceCapabilities: pohDeviceCapabilities() }); } catch (e) {}
    return ts;
  }
  function secRender() {
    var el = document.getElementById('sec-body'); if (!el) return;
    var ts = secSnapshot(), sh = exShieldRead(ts), h = '';
    h += '<p class="exs-cap" style="margin:0 0 4px">When you exchange, the other person sees a thread for your chain and a shield for your device. This is what they see.</p>';
    // Your chain
    h += '<div class="sec-hd">' + exThreadSVG(26) + '<div class="exs-body">Your chain</div></div>';
    var L = [];
    if (ts.t0) L.push('Started ' + esc(exMonthYear(ts.t0)));
    L.push((ts.n || 0) + ((ts.n || 0) === 1 ? ' exchange' : ' exchanges') + (typeof ts._people === 'number' ? ' with ' + ts._people + (ts._people === 1 ? ' person' : ' people') : ''));
    var cats = ts.cats ? Object.keys(ts.cats).filter(function(k) { return k !== 'uncategorized' && k !== 'other'; }).sort(function(a, b) { return ts.cats[b].n - ts.cats[a].n; }).slice(0, 2) : [];
    if (cats.length) L.push('Mostly ' + cats.map(function(c) { return esc(c.toLowerCase()); }).join(' and '));
    if (ts.t1) L.push('Last exchange ' + esc(exAgo(ts.t1)));
    h += '<div class="exs-body sec-lines">' + L.map(function(l) { return '<div>' + l + '</div>'; }).join('') + '</div>';
    // Your device
    h += '<div class="sec-hd">' + exShieldSVG(sh.color, 26) + '<div class="exs-body">Your device</div></div>';
    h += '<p class="exs-body" style="margin:0">' + esc(sh.title.replace('This phone', 'Your phone')) + '</p>';
    h += '<p class="exs-cap" style="margin:4px 0 0">The shield reads the phone. It never reads the person.</p>';
    h += stSwitchRow('Motion sensors', 'Proves a real hand holds a real phone', state.settings.sensorMotion, 'switch-motion-tab', 'App.toggleMotionTab()');
    h += stSwitchRow('Location', 'Proves your chain spans real places over time', state.settings.locationAuto, 'switch-location-tab', 'App.toggleLocationTab()');
    var parts = [];
    if (_sensor.battery) parts.push('battery'); if (_sensor.network) parts.push('network');
    if (_sensor.light !== null) parts.push('light'); if (_sensor.pressure !== null) parts.push('pressure');
    h += '<p class="exs-cap" style="margin:8px 0 6px">' + (parts.length ? 'Also captured automatically: ' + parts.join(', ') + '. ' : '') + 'Only hashes are stored. Raw data never leaves your device.</p>';
    h += stRow('What your phone contributes', 'The signals behind your shield, and how each one reads', 'App.secSignals()');
    // Keys
    h += '<div class="exs-cap mc-group">Your key</div>';
    h += '<div class="exs-row st-row"><div class="exs-rowmain"><div class="exs-body" style="font-family:var(--mono);font-size: var(--fs-label)">' + esc((state.fingerprint || '').substring(0, 16)) + '</div><div class="exs-cap">Your chain\u2019s fingerprint</div></div></div>';
    h += stRow('Change PIN', 'The PIN that opens HEP on this device', 'App.changePIN()');
    el.innerHTML = h;
  }
  function secOpen() { secRender(); mcOpen('security'); }
  // v2.117.0 (Michael, Oct 6): What you offer, piece 1. The same list the exchange flow reads
  // (state.declarations.services, local, never a record). Each item: description (its name),
  // about (optional), price ('fixed' | 'time' | 'unit'), unit ('hour' | 'day' | typed), value
  // (the price, or the rate per unit). Older entries without price read as fixed.
  var _ofEd = null; // { i: index or -1, price, unit }
  function ofPriceLine(it) {
    var v = mcFmt(Number(it.value) || 0) + ' ' + exMarkSVG(12);
    if (it.price === 'time') return v + ' per ' + esc(it.unit || 'hour');
    if (it.price === 'unit') return v + ' per ' + esc(it.unit || 'unit');
    return v;
  }
  function ofAcctCap() {
    var n = exServices().length, np = pkList().length, c = document.getElementById('of-acct-cap');
    if (c) c.textContent = (n || np) ? [n ? n + (n === 1 ? ' item' : ' items') : '', np ? np + (np === 1 ? ' package' : ' packages') : ''].filter(Boolean).join(', ') : 'Services and products, with a usual price';
  }
  function ofRender() {
    var el = document.getElementById('of-body'); if (!el) return;
    var list = exServices(), h = '';
    h += '<p class="exs-cap" style="margin:0 0 6px">The things you offer, each with a usual price. When you exchange, pick one and the details fill in. The price can always change in the moment.</p>';
    var pks = pkList();
    if (pks.length) {
      h += '<div class="exs-cap mc-group" style="margin-top:14px">Packages</div>';
      pks.forEach(function(pk, i) { h += '<button class="exs-row" onclick="App.pkEdit(' + i + ')"><div class="exs-rowmain"><div class="exs-body">' + esc(pk.name || 'Untitled') + '</div><div class="exs-cap">' + pk.lines.length + (pk.lines.length === 1 ? ' part' : ' parts') + '</div></div><span class="exs-rowval" style="font-weight:400">' + mcFmt(pkTotal(pk)) + ' ' + exMarkSVG(12) + '</span><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>'; });
      if (list.some(function(it) { return !(it.group || '').trim(); })) h += '<div class="exs-cap mc-group">Single items</div>';
    }
    var groups = ofGroups();
    list.forEach(function(it, i) { it._i = i; });
    [''].concat(groups).forEach(function(g, gi) {
      var inG = list.filter(function(it) { return (it.group || '') === g; });
      if (!inG.length) return;
      if (g) h += '<div class="exs-cap mc-group">' + esc(g) + '</div>';
      inG.forEach(function(it) { var i = it._i;
      h += '<button class="exs-row" onclick="App.ofEdit(' + i + ')"><div class="exs-rowmain"><div class="exs-body">' + esc(it.description || 'Untitled') + '</div>' + (it.about ? '<div class="exs-cap">' + esc(it.about.length > 70 ? it.about.slice(0, 68) + '\u2026' : it.about) + '</div>' : '') + '</div><span class="exs-rowval" style="font-weight:400">' + ofPriceLine(it) + '</span><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
      });
    });
    list.forEach(function(it) { delete it._i; });
    if (!list.length && !pks.length) h += '<p class="exs-body" style="margin:14px 0 4px">Nothing listed yet. A meal, a ride, a dozen eggs, an hour of help: anything you do or make for others.</p>';
    h += ofAddCtl('Add something you offer', 'App.ofEdit(-1)');
    h += '<br>' + ofAddCtl('Add a package', 'App.pkEdit(-1)');
    el.innerHTML = h;
    ofAcctCap();
  }
  function ofOpen() { ofRender(); mcOpen('offer'); }
  // Rule 11b: the add control (plus and words, accent, under the list).
  function ofAddCtl(words, on) { return '<button class="mc-add" onclick="' + on + '"><svg width="16" height="16" aria-hidden="true"><use href="#icon-plus"/></svg>' + esc(words) + '</button>'; }
  function ofEnc(x) { return encodeURIComponent(x).replace(/'/g, '%27'); }
  function ofGroups() { var seen = {}, out = []; exServices().forEach(function(it) { var g = (it.group || '').trim(); if (g && !seen[g]) { seen[g] = 1; out.push(g); } }); return out; }
  var OF_UNITS = [['Count', ['each', 'dozen']], ['Weight', ['lb', 'oz', 'kg', 'g']], ['Volume', ['cup', 'fl oz', 'litre', 'gallon']]];
  // One picker sheet for the unit, the group, and skills and education (rule 10: no drop-downs).
  function ofPick(kind) {
    var t = document.getElementById('of-pick-title'), b = document.getElementById('of-pick-body'), h = '';
    var row = function(word, on, sel) { return '<button class="exs-row' + (sel ? ' of-pickrow-on' : '') + '" onclick="' + on + '"><div class="exs-rowmain"><div class="exs-body">' + esc(word) + '</div></div>' + (sel ? '<svg width="18" height="18" style="color:var(--accent)"><use href="#icon-check"/></svg>' : '') + '</button>'; };
    if (kind === 'unit') {
      t.textContent = 'Priced per';
      OF_UNITS.forEach(function(g, gi) {
        h += '<div class="exs-cap' + (gi ? ' mc-group' : '') + '"' + (gi ? '' : ' style="margin-top:4px"') + '>' + g[0] + '</div>';
        g[1].forEach(function(u) { h += row(u, "App.ofPickSet('unit','" + u + "')", _ofEd.unit === u); });
      });
      var known = OF_UNITS.some(function(g) { return g[1].indexOf(_ofEd.unit) >= 0; });
      h += '<div class="exs-cap mc-group">Other</div><div class="exs-fl" style="margin-top:6px"><input class="exs-box-in" id="of-pick-other" placeholder="window, ride, bundle, metre" value="' + esc(known ? '' : _ofEd.unit || '') + '"></div>';
      h += '<button class="btn btn-primary" style="width:100%" onclick="App.ofPickSet(\'unit\', document.getElementById(\'of-pick-other\').value)">Use this</button>';
    } else if (kind === 'group') {
      t.textContent = 'Group';
      h += '<p class="exs-cap" style="margin:0 0 4px">Groups keep your list tidy, like sections on a menu. They have no price of their own.</p>';
      h += row('No group', "App.ofPickSet('group','')", !_ofEd.group);
      ofGroups().forEach(function(g) { h += row(g, "App.ofPickSet('group', decodeURIComponent('" + ofEnc(g) + "'))", _ofEd.group === g); });
      h += '<div class="exs-cap mc-group">New group</div><div class="exs-fl" style="margin-top:6px"><input class="exs-box-in" id="of-pick-other" placeholder="Carpentry, eggs and meat, rides"></div>';
      h += '<button class="btn btn-primary" style="width:100%" onclick="App.ofPickSet(\'group\', document.getElementById(\'of-pick-other\').value)">Use this</button>';
    } else if (kind === 'pkitem') {
      t.textContent = 'Add from what you offer';
      var L = exServices();
      if (!L.length) h += '<p class="exs-body">Nothing listed yet. Add things you offer first, or add a line of your own.</p>';
      L.forEach(function(it, i) { h += '<button class="exs-row" onclick="App.pkAddItem(' + i + ')"><div class="exs-rowmain"><div class="exs-body">' + esc(it.description || 'Untitled') + '</div></div><span class="exs-rowval" style="font-weight:400">' + ofPriceLine(it) + '</span></button>'; });
    } else if (kind === 'decl') {
      t.textContent = 'Skills and education';
      var d = state.declarations || {}, sk = Array.isArray(d.skills) ? d.skills : [], ed = Array.isArray(d.education) ? d.education : [];
      h += '<p class="exs-cap" style="margin:0 0 4px">Tick the skills and education behind this offering. They stay on your phone with it.</p>';
      if (!sk.length && !ed.length) h += '<p class="exs-body" style="margin-top:12px">You have not listed any skills or education yet. Add them with Edit on your profile, then tick them here.</p>';
      [['Skills and qualifications', sk, 'skills'], ['Education', ed, 'edu']].forEach(function(g) {
        if (!g[1].length) return;
        h += '<div class="exs-cap mc-group">' + g[0] + '</div>';
        g[1].forEach(function(x) { var on = _ofEd[g[2]].indexOf(x) >= 0; h += row(x, "App.ofPickDecl('" + g[2] + "', decodeURIComponent('" + ofEnc(x) + "'))", on); });
      });
    }
    b.innerHTML = h;
    var open = document.getElementById('mc-sheet-ofpick'); if (open.hidden) mcOpen('ofpick');
  }
  function ofPickSet(kind, v) {
    v = String(v || '').trim();
    if (kind === 'unit') { if (!v) { toast('Type what the price is per'); return; } _ofEd.unit = v; mcClose(); ofPriceFields(); }
    else if (kind === 'group') { _ofEd.group = v; mcClose(); ofEdMetaRows(); }
  }
  function ofPickDecl(which, x) {
    var a = _ofEd[which], k = a.indexOf(x); if (k >= 0) a.splice(k, 1); else a.push(x);
    ofPick('decl'); ofEdMetaRows();
  }
  // v2.119.0 (Michael, Oct 6): packages, piece 3 on the list side. A package is a priced set of
  // lines (an enhanced product: a sauna build, a Thanksgiving dinner). Lines are copies, so a
  // package keeps its own prices when an item's usual price changes later; each line can be
  // adjusted for the person it is for. The exchange flow does not offer packages yet.
  var _pkEd = null, _pkLn = null;
  function pkList() { var d = state.declarations || {}; if (!Array.isArray(d.packages)) d.packages = []; return d.packages; }
  function pkLineTotal(l) { return (Number(l.value) || 0) * (l.qty === undefined || l.qty === '' ? 1 : (Number(l.qty) || 0)); }
  function pkTotal(pk) { return (pk.lines || []).reduce(function(a, l) { return a + pkLineTotal(l); }, 0); }
  function pkQtyWord(l) { return l.price === 'time' ? (l.unit === 'day' ? 'days' : 'hours') : (l.price === 'unit' ? (l.unit || 'units') : 'how many'); }
  function pkLineCap(l) {
    var q = Number(l.qty) || 0, v = mcFmt(Number(l.value) || 0);
    if (l.price === 'time') return q + ' ' + (l.unit === 'day' ? (q === 1 ? 'day' : 'days') : (q === 1 ? 'hour' : 'hours')) + ' at ' + v;
    if (l.price === 'unit') return q + ' ' + esc(l.unit || 'units') + ' at ' + v;
    return q > 1 ? q + ' at ' + v : '';
  }
  function pkEdit(i) {
    var pk = i >= 0 ? pkList()[i] : null;
    _pkEd = { i: i, name: pk ? pk.name : '', about: pk ? pk.about || '' : '', lines: pk ? JSON.parse(JSON.stringify(pk.lines || [])) : [] };
    document.getElementById('pk-ed-title').textContent = pk ? 'Edit package' : 'New package';
    pkEdRender(); mcOpen('pkedit');
  }
  function pkEdKeep() { var n = document.getElementById('pk-name'), a = document.getElementById('pk-about'); if (n) _pkEd.name = n.value; if (a) _pkEd.about = a.value; }
  function pkEdRender() {
    var h = '';
    h += '<div class="exs-fl"><label for="pk-name">Package name</label><input class="exs-box-in" id="pk-name" placeholder="Sauna build, Thanksgiving dinner" value="' + esc(_pkEd.name) + '"></div>';
    h += '<div class="exs-fl"><label for="pk-about">Description (optional)</label><textarea class="exs-box-in" id="pk-about" placeholder="What the package covers, what the other person provides">' + esc(_pkEd.about) + '</textarea></div>';
    h += '<div class="exs-cap" style="margin-top:6px">What is in it</div>';
    _pkEd.lines.forEach(function(l, k) {
      var cap = pkLineCap(l);
      h += '<button class="exs-row" onclick="App.pkLine(' + k + ')"><div class="exs-rowmain"><div class="exs-body">' + esc(l.desc || 'Untitled') + '</div>' + (cap ? '<div class="exs-cap">' + cap + '</div>' : '') + '</div><span class="exs-rowval" style="font-weight:400">' + mcFmt(pkLineTotal(l)) + ' ' + exMarkSVG(12) + '</span><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
    });
    if (!_pkEd.lines.length) h += '<p class="exs-cap" style="margin:8px 0 0">Nothing in it yet.</p>';
    h += ofAddCtl('Add from what you offer', "App.pkFromList()") + '<br>' + ofAddCtl('Add a line of your own', 'App.pkLine(-1)');
    h += '<div class="pk-total"><span>Total</span><span class="exs-rowval">' + mcFmt(pkTotal(_pkEd)) + ' ' + exMarkSVG(16) + '</span></div>';
    h += '<p class="exs-cap" style="margin:4px 0 0">The total is a usual price. It can change in the moment, like any price.</p>';
    if (_pkEd.i >= 0) h += '<button class="of-rm" onclick="App.pkRemove()">Remove package</button>';
    document.getElementById('pk-ed-body').innerHTML = h;
  }
  function pkFromList() { pkEdKeep(); ofPick('pkitem'); }
  function pkAddItem(i) {
    var it = exServices()[i]; if (!it) return;
    _pkEd.lines.push({ desc: it.description || '', price: it.price || 'fixed', unit: it.unit || '', value: Number(it.value) || 0, qty: 1 });
    mcClose(); pkEdRender(); pkLine(_pkEd.lines.length - 1);
  }
  function pkLine(k) {
    pkEdKeep();
    var l = k >= 0 ? _pkEd.lines[k] : { desc: '', price: 'fixed', unit: '', value: '', qty: 1 };
    _pkLn = { k: k, price: l.price || 'fixed', unit: l.unit || '' };
    document.getElementById('pk-ln-title').textContent = k >= 0 ? (l.desc || 'Line') : 'A line of your own';
    var h = '<div class="exs-fl"><label for="pk-ln-desc">Description</label><input class="exs-box-in" id="pk-ln-desc" placeholder="Site prep, the turkey, delivery" value="' + esc(l.desc || '') + '"></div>';
    var qLab = l.price === 'fixed' ? 'How many' : (l.price === 'time' ? (l.unit === 'day' ? 'Days' : 'Hours') : 'How many ' + (l.unit || 'units'));
    var vLab = l.price === 'fixed' ? 'Price' : (l.price === 'time' ? 'Rate, per ' + (l.unit || 'hour') : 'Price, per ' + (l.unit || 'unit'));
    h += '<div class="exs-fl2"><div class="exs-fl"><label for="pk-ln-qty">' + esc(qLab) + '</label><input class="exs-box-in" type="number" inputmode="decimal" step="any" min="0" id="pk-ln-qty" value="' + esc(String(l.qty === undefined ? 1 : l.qty)) + '" oninput="App.pkLineTot()"></div>';
    h += '<div class="exs-fl"><label for="pk-ln-val">' + esc(vLab) + '</label><input class="exs-box-in" type="number" inputmode="decimal" step="any" min="0" id="pk-ln-val" placeholder="0" value="' + esc(String(l.value === '' ? '' : l.value)) + '" oninput="App.pkLineTot()"></div></div>';
    h += '<div class="pk-total"><span>Line total</span><span class="exs-rowval" id="pk-ln-tot"></span></div>';
    if (k >= 0) h += '<button class="of-rm" onclick="App.pkLineRemove()">Remove this line</button>';
    document.getElementById('pk-ln-body').innerHTML = h;
    pkLineTot();
    var open = document.getElementById('mc-sheet-pkline'); if (open.hidden) mcOpen('pkline');
  }
  function pkLineTot() {
    var q = parseFloat(document.getElementById('pk-ln-qty').value) || 0, v = parseFloat(document.getElementById('pk-ln-val').value) || 0;
    document.getElementById('pk-ln-tot').innerHTML = mcFmt(q * v) + ' ' + exMarkSVG(16);
  }
  function pkLineSave() {
    var desc = (document.getElementById('pk-ln-desc').value || '').trim();
    if (!desc) { toast('Describe this line first'); return; }
    var line = { desc: desc, price: _pkLn.price, unit: _pkLn.unit, value: parseFloat(document.getElementById('pk-ln-val').value) || 0, qty: parseFloat(document.getElementById('pk-ln-qty').value) || 0 };
    if (_pkLn.k >= 0) _pkEd.lines[_pkLn.k] = line; else _pkEd.lines.push(line);
    mcClose(); pkEdRender();
  }
  function pkLineRemove() { if (_pkLn.k >= 0) _pkEd.lines.splice(_pkLn.k, 1); mcClose(); pkEdRender(); }
  function pkSave() {
    pkEdKeep();
    var name = (_pkEd.name || '').trim();
    if (!name) { toast('Name the package first'); return; }
    var list = pkList(), prev = _pkEd.i >= 0 ? list[_pkEd.i] : {};
    var pk = Object.assign({}, prev, { name: name, about: (_pkEd.about || '').trim(), lines: _pkEd.lines });
    if (_pkEd.i >= 0) list[_pkEd.i] = pk; else list.push(pk);
    save(); mcClose(); ofRender();
  }
  function pkRemove() {
    if (_pkEd.i < 0) return;
    if (!confirm('Remove the package "' + (pkList()[_pkEd.i].name || '') + '"? Past exchanges are not affected.')) return;
    pkList().splice(_pkEd.i, 1); save(); mcClose(); ofRender();
  }
  function ofEdMetaRows() {
    var el = document.getElementById('of-ed-meta'); if (!el) return;
    var n = _ofEd.skills.length + _ofEd.edu.length;
    el.innerHTML = stRow('Group', _ofEd.group || 'No group', "App.ofPick('group')") + stRow('Skills and education', n ? n + ' attached' : 'None attached', "App.ofPick('decl')");
  }
  function ofEdit(i) {
    var it = i >= 0 ? exServices()[i] : null;
    _ofEd = { i: i, price: (it && it.price) || 'fixed', unit: (it && it.unit) || (it && it.price === 'time' ? 'hour' : ''), group: (it && it.group) || '', skills: (it && Array.isArray(it.skills) ? it.skills : []).slice(), edu: (it && Array.isArray(it.edu) ? it.edu : []).slice() };
    document.getElementById('of-ed-title').textContent = it ? 'Edit' : 'Add something you offer';
    var h = '';
    h += '<div class="exs-fl"><label for="of-name">What you offer</label><input class="exs-box-in" id="of-name" placeholder="A meal, a dozen eggs, a ride" value="' + esc(it ? it.description || '' : '') + '"></div>';
    h += '<div class="exs-fl"><label for="of-about">Description (optional)</label><textarea class="exs-box-in" id="of-about" placeholder="What is included, what you need from the other person">' + esc(it ? it.about || '' : '') + '</textarea></div>';
    h += '<div class="exs-fl" style="margin-bottom:6px"><label>How you price it</label></div>';
    h += '<div class="mc-seg of-seg" id="of-price">' + [['fixed', 'Fixed price'], ['time', 'By time'], ['unit', 'By the unit']].map(function(o) { return '<button data-v="' + o[0] + '" aria-pressed="' + (_ofEd.price === o[0]) + '" onclick="App.ofPrice(\'' + o[0] + '\')">' + o[1] + '</button>'; }).join('') + '</div>';
    h += '<div id="of-price-fields"></div>';
    h += '<div id="of-ed-meta" style="margin-top:6px"></div>';
    if (it) h += '<button class="of-rm" onclick="App.ofRemove()">Remove</button>';
    document.getElementById('of-ed-body').innerHTML = h;
    ofPriceFields(it ? it.value : '');
    ofEdMetaRows();
    mcOpen('ofedit');
  }
  function ofPriceFields(val) {
    var host = document.getElementById('of-price-fields'); if (!host) return;
    var cur = document.getElementById('of-value'); if (val === undefined && cur) val = cur.value;
    var p = _ofEd.price, h = '';
    if (p === 'time') {
      if (_ofEd.unit !== 'hour' && _ofEd.unit !== 'day') _ofEd.unit = 'hour';
      h += '<div class="mc-seg of-seg" id="of-tunit">' + [['hour', 'Per hour'], ['day', 'Per day']].map(function(o) { return '<button aria-pressed="' + (_ofEd.unit === o[0]) + '" onclick="App.ofTimeUnit(\'' + o[0] + '\')">' + o[1] + '</button>'; }).join('') + '</div>';
    }
    if (p === 'unit') h += '<div style="margin:-6px 0 8px">' + stRow('Priced per', _ofEd.unit || 'Choose a unit', "App.ofPick('unit')") + '</div>';
    var lab = p === 'fixed' ? 'Usual price' : (p === 'time' ? 'Usual rate, per ' + _ofEd.unit : 'Usual price, per ' + (_ofEd.unit || 'unit'));
    h += '<div class="exs-fl"><label for="of-value" id="of-value-lab">' + esc(lab) + '</label><div class="exs-bigrow"><input class="exs-box-in" type="number" inputmode="decimal" step="any" min="0" id="of-value" placeholder="0" value="' + esc(val === null || val === undefined ? '' : String(val)) + '">' + exMarkSVG(16) + '</div></div>';
    host.innerHTML = h;
  }
  function ofPrice(p) {
    _ofEd.price = p; if (p === 'fixed') _ofEd.unit = ''; else if (p === 'time') _ofEd.unit = 'hour'; else if (_ofEd.unit === 'hour' || _ofEd.unit === 'day') _ofEd.unit = '';
    document.querySelectorAll('#of-price button').forEach(function(b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === p)); });
    ofPriceFields();
  }
  function ofTimeUnit(u) { _ofEd.unit = u; ofPriceFields(); }
  function ofUnitField(v) { _ofEd.unit = v.trim(); var l = document.getElementById('of-value-lab'); if (l) l.textContent = 'Usual price, per ' + (_ofEd.unit || 'unit'); }
  function ofSave() {
    var name = (document.getElementById('of-name').value || '').trim();
    if (!name) { toast('Say what you offer first'); return; }
    var about = (document.getElementById('of-about').value || '').trim();
    var value = parseFloat(document.getElementById('of-value').value) || 0;
    if (_ofEd.price === 'unit' && !_ofEd.unit) { toast('Choose what the price is per'); return; }
    var list = exServices(), prev = _ofEd.i >= 0 ? list[_ofEd.i] : {};
    var entry = Object.assign({}, prev, { description: name, about: about, price: _ofEd.price, unit: _ofEd.price === 'fixed' ? '' : _ofEd.unit, value: value, group: _ofEd.group, skills: _ofEd.skills.slice(), edu: _ofEd.edu.slice() });
    if (_ofEd.i >= 0) list[_ofEd.i] = entry; else list.push(entry);
    save(); mcClose(); ofRender();
  }
  function ofRemove() {
    if (_ofEd.i < 0) return;
    var it = exServices()[_ofEd.i];
    if (!confirm('Remove "' + (it.description || 'this') + '" from what you offer? Past exchanges are not affected.')) return;
    exServices().splice(_ofEd.i, 1); save(); mcClose(); ofRender();
  }
  // v2.116.0 (Michael, Oct 6): the signal reading in the current design. Base reading first (the shield,
  // and how many sources each place gives), then the full breakdown, one signal, and its technical details,
  // each a reading sheet over the last. Colours per rules 8a and 16: green for a signal that reads normal,
  // red only for alarming, nothing amber. The old card (renderPOHVerdict) stays for the exchange flow.
  var SIG_ORIGINS = [
    ['device', 'From this phone', 'Hardware on your phone adds to each record.'],
    ['external', 'From others and the witness', 'What reaches you from the people you exchange with and from the witness.'],
    ['chain', 'From your chain over time', 'Patterns that show as your chain grows.']
  ];
  var _sigV = null;
  function sigTxt(t) { return String(t || '').replace(/\s*\u2014\s*/g, ': '); } // the registry's lines use em dashes; none on screen
  function sigRollup() { _sigV = null; try { _sigV = POH.rollup({ chain: state.chain, deviceCapabilities: pohDeviceCapabilities() }); } catch (e) { console.log('[signals] rollup failed:', e.message); } return _sigV; }
  function sigState(x) {
    if (x.presence === 'absent') return x.expected ? 'Not yet' : 'Not on this phone';
    if (x.behavior === 'alarming') return 'Unusual';
    if (x.behavior === 'worth-noting') return 'Worth a look';
    return '';
  }
  function secSignals() {
    var v = sigRollup(), ts = secSnapshot(), sh = exShieldRead(ts), h = '';
    h += '<div style="display:flex;justify-content:center;margin:6px 0 12px">' + exShieldSVG(sh.color, 48) + '</div>';
    h += '<p class="exs-body" style="margin:0">' + esc(sh.title.replace('This phone', 'Your phone')) + '</p>';
    h += '<p class="exs-cap" style="margin:6px 0 0">' + esc(sh.body.replace('This phone', 'Your phone')) + '</p>';
    if (!v) { document.getElementById('sig-base').innerHTML = h + '<p class="exs-cap" style="margin-top:16px">Nothing to read yet. The reading starts with your first exchange.</p>'; mcOpen('signals'); return; }
    var pres = Math.min(v.countPresentExpected || 0, v.totalAvailable);
    h += '<div class="exs-cap mc-group">Where the reading comes from</div>';
    SIG_ORIGINS.forEach(function(o) {
      var b = v.byOrigin[o[0]]; if (!b || !b.expected) return;
      h += '<div class="exs-row mc-vrow st-row"><div class="exs-rowmain"><div class="exs-body">' + o[1] + '</div><div class="exs-cap">' + o[2] + '</div></div><div class="exs-rowval">' + b.contributing + ' of ' + b.expected + '</div></div>';
    });
    h += '<p class="exs-cap" style="margin:10px 0 6px">' + pres + ' of ' + v.totalAvailable + ' expected sources are giving a reading' + (v.countBonus ? ', plus ' + v.countBonus + ' this phone gives beyond those' : '') + '.' + (v.countAlarming ? ' ' + v.countAlarming + ' ' + (v.countAlarming === 1 ? 'reads' : 'read') + ' unusually.' : (v.countWorthNoting ? ' ' + v.countWorthNoting + ' ' + (v.countWorthNoting === 1 ? 'is' : 'are') + ' worth a look.' : '')) + '</p>';
    h += stRow('Full breakdown', 'Every signal, what it means, and what your phone shows', 'App.sigAll()');
    document.getElementById('sig-base').innerHTML = h;
    mcOpen('signals');
  }
  function sigAll() {
    var v = _sigV || sigRollup(); if (!v) return;
    var order = { device: 0, external: 1, chain: 2 }, h = '';
    var sorted = v.signals.slice().sort(function(a, b) { var d = (order[a.origin] || 9) - (order[b.origin] || 9); if (d) return d; var p = (a.presence === 'present' ? 0 : 1) - (b.presence === 'present' ? 0 : 1); return p || (b.tier || 0) - (a.tier || 0); });
    SIG_ORIGINS.forEach(function(o, gi) {
      var list = sorted.filter(function(x) { return x.origin === o[0]; }); if (!list.length) return;
      h += '<div class="exs-cap' + (gi ? ' mc-group' : '') + '"' + (gi ? '' : ' style="margin-top:4px"') + '>' + o[1] + '</div>';
      list.forEach(function(x) {
        var st = sigState(x), col = x.behavior === 'alarming' && x.presence !== 'absent' ? 'var(--red)' : 'var(--text-faint)';
        var mark = (x.presence === 'present' && x.behavior === 'normal') ? '<svg width="16" height="16" style="color:var(--green);flex:none" aria-label="Reads normal"><use href="#icon-check"/></svg>' : '';
        h += '<button class="exs-row' + (x.presence === 'absent' ? ' off' : '') + '" style="cursor:pointer" onclick="App.sigOne(\'' + esc(x.id) + '\')"><div class="exs-rowmain"><div class="exs-body">' + esc(x.humanName) + (!x.expected && x.presence === 'present' ? '<span class="exs-cap"> \u00b7 extra</span>' : '') + '</div><div class="exs-cap">' + esc(sigTxt(x.summary)) + '</div></div>' +
          (st ? '<span class="exs-cap" style="color:' + col + ';flex:none">' + st + '</span>' : mark) + '<svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
      });
    });
    document.getElementById('sig-all').innerHTML = h;
    mcOpen('sigall');
  }
  function sigOne(id) {
    var v = _sigV || sigRollup(); if (!v) return;
    var x = v.signals.find(function(q) { return q.id === id; }); if (!x) return;
    document.getElementById('sig-one-title').textContent = x.humanName;
    var h = '', st = sigState(x);
    if (st) h += '<p class="exs-cap" style="margin:0 0 4px' + (x.behavior === 'alarming' && x.presence !== 'absent' ? ';color:var(--red)' : '') + '">' + st + '</p>';
    if (x.summary) h += '<p class="exs-body" style="margin:0">' + esc(sigTxt(x.summary)) + '</p>';
    var hasCopy = x.copy && x.copy.whatItMeans && x.copy.whatItMeans !== 'TODO';
    if (hasCopy) h += '<div class="exs-body sig-hd">What it means</div><p class="exs-body" style="margin:0">' + esc(sigTxt(x.copy.whatItMeans)) + '</p>';
    h += '<div class="exs-body sig-hd">What your phone shows</div><div class="sig-data">' + sigTxt(renderPOHSignalData(x).replace(/ \u2013 /g, ' to ')) + '</div>';
    if (hasCopy && x.copy.whyItMatters) h += '<div class="exs-body sig-hd">Why it matters</div><p class="exs-body" style="margin:0">' + esc(sigTxt(x.copy.whyItMatters)) + '</p>';
    if (!hasCopy) h += '<p class="exs-cap" style="margin-top:14px">A fuller explanation of this signal is still to be written.</p>';
    h += '<div style="height:14px"></div>' + stRow('Technical details', 'How this signal is weighed, and the raw reading', "App.sigTech('" + esc(x.id) + "')");
    document.getElementById('sig-one').innerHTML = h;
    mcOpen('sigone');
  }
  function sigTech(id) {
    var v = _sigV || sigRollup(); if (!v) return;
    var x = v.signals.find(function(q) { return q.id === id; }), sig = (POH.SIGNALS || {})[id]; if (!x || !sig) return;
    var tier = sig.tier === 3 ? 'Critical' : sig.tier === 2 ? 'Supporting' : 'Enrichment';
    function r(k, val, mono) { return '<div class="exs-row mc-vrow st-row"><div class="exs-rowmain"><div class="exs-body">' + k + '</div></div><div class="exs-rowval" style="font-weight:400' + (mono ? ';font-family:var(--mono);font-size: var(--fs-caption)' : '') + '">' + esc(String(val)) + '</div></div>'; }
    var h = '<div class="exs-cap" style="margin-top:4px">How it is weighed</div>';
    h += r('Signal', sig.id, true) + r('Weight', tier + ' (' + sig.tier + ')') + r('Expected on', (sig.expectedOn || []).join(', ')) + r('This device', v.deviceClass) + r('Expected here', x.expected ? 'Yes' : 'No');
    h += '<div class="exs-cap mc-group">How it reads</div>';
    h += r('Presence', x.presence) + r('Behaviour', x.behavior) + r('Adds to the reading', x.contribution);
    h += '<div class="exs-cap mc-group">Raw reading on this device</div>';
    h += '<div class="sig-data" style="margin-top:6px">' + (x.raw ? '<pre>' + esc(JSON.stringify(x.raw, null, 2)) + '</pre>' : 'No reading captured yet.') + '</div>';
    h += '<p class="exs-cap" style="margin-top:14px">This is the raw readout for this signal, as worked out on this phone from your device and your chain. It stays on this phone.</p>';
    document.getElementById('sig-tech').innerHTML = h;
    mcOpen('sigtech');
  }

  function showMyPhotos() {
    var genesis = null;
    for (var i = 0; i < state.chain.length; i++) {
      if (state.chain[i].type === HCP.RECORD_TYPE_GENESIS && state.chain[i].photoHash) {
        genesis = state.chain[i];
        break;
      }
    }

    var current = state.declarations.photo;
    var currentDate = state.declarations.photoDate;

    var html = '<div style="position:fixed; inset:0; background:var(--bg); z-index:9999; padding:20px; padding-top:calc(20px + var(--safe-top)); overflow-y:auto; display:flex; flex-direction:column; align-items:center;">';
    html += '<div style="width:100%; max-width:400px;">';
    html += '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">';
    html += '<h2 style="font-size:18px; color:var(--text); margin:0;">My Photos</h2>';
    html += '<button onclick="this.closest(\'div[style*=fixed]\').remove();" style="background:none; border:none; color:var(--text-dim); font-size:24px; cursor:pointer;"><svg class="icon icon-md"><use href="#icon-x"/></svg></button>';
    html += '</div>';
    html += '<p style="font-size: var(--fs-label); color:var(--text-dim); margin-bottom:20px; line-height:1.5;">Show this screen to the person you are exchanging with. They can compare your genesis photo with how you look now.</p>';

    // Genesis photo
    html += '<div style="margin-bottom:20px;">';
    html += '<div style="font-size: var(--fs-label); color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:8px;">Genesis photo</div>';
    if (genesis && genesis.photoHash) {
      html += '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:8px; text-align:center;">';
      if (genesis.photoData) {
        html += '<img src="' + genesis.photoData + '" style="max-width:100%; max-height:300px; border-radius:8px;">';
      }
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-top:8px;">Hash: ' + genesis.photoHash.substring(0, 16) + '...</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-top:4px;">' + new Date(genesis.timestamp).toLocaleDateString() + '</div>';
      html += '</div>';
    } else {
      html += '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:16px; text-align:center; color:var(--text-faint); font-size: var(--fs-label);">No genesis photo recorded</div>';
    }
    html += '</div>';

    // Current photo
    html += '<div style="margin-bottom:20px;">';
    html += '<div style="font-size: var(--fs-label); color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:8px;">Current photo</div>';
    if (current) {
      html += '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:8px; text-align:center;">';
      html += '<img src="' + current + '" style="max-width:100%; max-height:300px; border-radius:8px;">';
      if (currentDate) html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-top:8px;">' + new Date(currentDate).toLocaleDateString() + '</div>';
      if (state.declarations.photoSource) html += '<div style="font-size:11px; color:var(--text-faint);">Source: ' + state.declarations.photoSource + '</div>';
      html += '</div>';
    } else {
      html += '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:16px; text-align:center; color:var(--text-faint); font-size: var(--fs-label);">No photo set. Add one in your declarations.</div>';
    }
    html += '</div>';

    html += '</div></div>';

    var overlay = document.createElement('div');
    overlay.innerHTML = html;
    document.body.appendChild(overlay.firstChild);
  }

  function openRecentActs() {
    document.getElementById('recent-search').value = '';
    renderRecentActs('');
    showModal('recent');
  }

  function renderRecentActs(query) {
    const body = document.getElementById('recent-body');
    const exchanges = state.chain.filter(HCP.isAct);
    if (!exchanges.length) { body.innerHTML = '<div class="empty-state">No acts recorded yet.<br>Tap Cooperate to start.</div>'; return; }
    const q = query.toLowerCase();
    const filtered = q ? exchanges.filter(r => {
      const desc = (r.description || '').toLowerCase();
      const cat = (r.category || '').toLowerCase();
      const name = (r.counterpartyName || '').toLowerCase();
      return desc.includes(q) || cat.includes(q) || name.includes(q);
    }) : exchanges;
    if (!filtered.length) { body.innerHTML = '<div class="empty-state">No matching acts found.</div>'; return; }
    body.innerHTML = '';
    filtered.slice().reverse().forEach(r => {
      const card = document.createElement('div');
      card.className = 'reuse-card';
      const desc = r.description || r.category || r.type;
      const name = r.counterpartyName || r.counterparty.substring(0, 8) + '\u2026';
      const ds = new Date(r.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' \u00b7 ' + new Date(r.timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      const dir = r.energyState === 'provided' ? 'Provided' : 'Received';
      card.innerHTML = `<div class="rc-desc">${esc(desc)}</div><div class="rc-meta">${dir} \u00b7 ${esc(name)} \u00b7 ${ds}${r.duration ? ' \u00b7 ' + formatDuration(r.duration) : ''}${r.category ? ' \u00b7 ' + esc(r.category) : ''}</div><div class="rc-val">${r.value} units</div>`;
      card.addEventListener('click', () => reuseAct(r));
      body.appendChild(card);
    });
  }

  function filterRecentActs() {
    renderRecentActs(document.getElementById('recent-search').value.trim());
  }

  function reuseAct(record) {
    closeModal('recent');
    openExchange();
    setDirection(record.energyState);
    document.getElementById('ex-desc').value = record.description || '';
    document.getElementById('ex-value').value = record.value || '';
    document.getElementById('ex-category').value = record.category || '';
    if (record.duration) {
      const hrs = Math.floor(record.duration / 60);
      const mins = record.duration % 60;
      document.getElementById('ex-hours').value = hrs || '';
      document.getElementById('ex-minutes').value = mins || '';
    }
    if (record.city) document.getElementById('ex-city').value = record.city;
    if (record.state) document.getElementById('ex-state').value = record.state;
    showPrefillBar(record.description || record.category || 'Previous act');
  }

  function togglePasteMode(prefix) {
    const section = document.getElementById(prefix + '-paste-section');
    section.classList.toggle('visible');
  }

  function inviteViaText() {
    const url = appendWitnessSuggestionsToShareUrl(getAppBase());
    const msg = 'Try the Human Exchange Protocol \u2014 record your cooperative acts. ' + url;
    if (navigator.share) { navigator.share({ title: 'Human Exchange Protocol', text: msg }).catch(() => {}); }
    else { navigator.clipboard.writeText(msg).then(() => toast('Link copied \u2014 paste in a message')).catch(() => toast('Could not copy')); }
  }

  function inviteViaQR() { openShare(); }

  // --- Pending Transactions ---
  const PENDING_KEY = 'hcp_dev_pending_items';

  function loadPending() {
    try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); } catch(e) { return []; }
  }

  function savePending(items) {
    localStorage.setItem(PENDING_KEY, JSON.stringify(items));
  }

  function addPendingItem(item) {
    const items = loadPending();
    items.push(Object.assign({ id: Date.now().toString(36), created: Date.now() }, item));
    savePending(items);
    renderPendingBar();
  }

  function deletePendingItem(id) {
    const items = loadPending().filter(p => p.id !== id);
    savePending(items);
    renderPendingBar();
    renderPendingList();
    if (!items.length) closeModal('pending');
    // Kill any orphaned polls
    stopRelayPoll();
    stopPairPoll();
    stopSessionPoll();
    if (state.relayPollInterval) { clearInterval(state.relayPollInterval); state.relayPollInterval = null; }
    toast('Removed');
  }

  function deleteAllPending() {
    savePending([]);
    renderPendingBar();
    renderPendingList();
    closeModal('pending');
    // Kill all polls
    stopRelayPoll();
    stopPairPoll();
    stopSessionPoll();
    if (state.relayPollInterval) { clearInterval(state.relayPollInterval); state.relayPollInterval = null; }
    // Clear pending pair data
    state.pendingPair = null;
    localStorage.removeItem('hcp_dev_pending_pair');
    toast('All pending cleared');
  }

  function renderPendingBar() {
    var items = loadPending();
    // Remove any session-tagged items (session flow no longer uses pending)
    var cleaned = items.filter(function(p) { return p.transport !== 'session'; });
    if (cleaned.length !== items.length) savePending(cleaned);
    items = cleaned;
    const bar = document.getElementById('pending-bar');
    if (!items.length) { bar.style.display = 'none'; return; }
    bar.style.display = 'block';
    document.getElementById('pending-count').textContent = items.length;
    document.querySelector('.pending-text').textContent = items.length === 1 ? 'pending exchange' : 'pending exchanges';
  }

  function openPending() {
    showModal('pending');
    renderPendingList();
  }

  function renderPendingList() {
    const body = document.getElementById('pending-body');
    const items = loadPending();
    if (!items.length) { body.innerHTML = '<div class="empty-state">No pending exchanges.</div>'; return; }
    body.innerHTML = '<div style="text-align:right; margin-bottom:12px;"><button style="font-size: var(--fs-label); color:var(--red); background:none; text-decoration:underline;" onclick="App.deleteAllPending()">Delete all</button></div>';
    items.forEach(p => {
      const card = document.createElement('div');
      card.className = 'pending-card';
      const age = Date.now() - p.created;
      const ageText = age < 3600000 ? Math.ceil(age / 60000) + 'm ago' : age < 86400000 ? Math.ceil(age / 3600000) + 'h ago' : Math.ceil(age / 86400000) + 'd ago';
      const isStale = age > 24 * 3600000; // 24 hours

      // Honest status language
      let statusText;
      if (p.transport === 'pair') {
        statusText = p.status === 'provisional' ? 'Paired \u00b7 Waiting for server to resolve' : 'Paired \u00b7 Waiting for their half';
      } else if (p.status === 'provisional') {
        statusText = 'Confirmed on your side \u00b7 Waiting for settlement';
      } else if (p.role === 'initiator') {
        statusText = 'Proposed by you \u00b7 Waiting for their confirmation';
      } else {
        statusText = 'Received from them \u00b7 Waiting for you to confirm';
      }
      if (isStale && p.status !== 'provisional') {
        statusText = 'Stale \u00b7 No response in ' + Math.ceil(age / 86400000) + ' day' + (Math.ceil(age / 86400000) > 1 ? 's' : '');
      }

      const dir = p.direction === 'provided' ? 'Providing' : 'Receiving';
      let pairInfo = '';
      if (p.transport === 'pair' && p.pairCode) {
        pairInfo = '<div style="margin-top:8px;padding:8px 12px;background:var(--bg-input);border-radius:var(--radius-sm);border:1px solid var(--border);text-align:center;">' +
          '<div style="font-size: var(--fs-label);color:var(--text-faint);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">Your code</div>' +
          '<div style="font-family:var(--font-mono);font-size:22px;font-weight:600;color:var(--accent);letter-spacing:6px;">' + esc(p.pairCode) + '</div>' +
          '</div>';
      }

      card.innerHTML = '<div class="pc-status"' + (isStale ? ' style="color:var(--text-faint);"' : '') + '>' + esc(statusText) + '</div>' +
        '<div class="pc-desc">' + esc(p.description || 'Exchange') + '</div>' +
        '<div class="pc-meta">' + dir + ' \u00b7 ' + (p.value || 0) + ' units' + (p.category ? ' \u00b7 ' + esc(p.category) : '') + '</div>' +
        '<div class="pc-expires">' + ageText + '</div>' +
        pairInfo +
        '<div class="pc-actions">' +
          (p.role === 'confirmer' && p.status !== 'provisional' ? '<button class="pc-action pc-action-resume" onclick="App.resumePending(\'' + p.id + '\')">Confirm now</button>' : '') +
          '<button class="pc-action pc-action-delete" onclick="App.deletePendingItem(\'' + p.id + '\')">Delete</button>' +
        '</div>';
      body.appendChild(card);
    });
  }

  function resumePending(id) {
    const items = loadPending();
    const item = items.find(p => p.id === id);
    if (!item || !item.payload) { toast('Cannot resume'); return; }
    closeModal('pending');
    try {
      const parsed = HCP.parseHandshakePayload(item.payload);
      openConfirm();
      setTimeout(() => showCfReview(parsed), 300);
    } catch(e) { toast('Invalid pending data'); }
  }

  // --- Pre-fill indicator ---
  let prefillSource = null;

  function showPrefillBar(desc) {
    prefillSource = desc;
    document.getElementById('ex-prefill-desc').textContent = desc;
    document.getElementById('ex-prefill-bar').style.display = 'flex';
  }

  function clearPrefill() {
    prefillSource = null;
    document.getElementById('ex-prefill-bar').style.display = 'none';
    ['ex-desc','ex-value','ex-category','ex-duration','ex-hours','ex-minutes','ex-city','ex-state'].forEach(function(id) { var el = document.getElementById(id); if (el) el.value = ''; });
    setDirection('provided');
    exRenderCategoryPills('');
    var ctx = document.getElementById('ex-pricing-context');
    if (ctx) ctx.innerHTML = '';
    toast('Cleared');
  }

  function refreshHome() {
    try {
      var adl = document.getElementById('home-adddev');
      if (adl) adl.hidden = !(state.initialized && !state.devicePublicKeyJwk && !state.chain.some(function(r) { return r.type === HCP.RECORD_TYPE_DEVICE; }));
    } catch (e) {}
    const name = state.declarations.name || '';
    var hour = new Date().getHours();
    var greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    document.getElementById('home-greeting').textContent = name ? greeting + ', ' + name : 'Your Chain';
    // Re-render Home tab (primary landing) so totals + recent list reflect
    // the latest chain state after any change. renderStandingTab still
    // gets called here so an open wallet modal also refreshes in place.
    renderHomeTab();
    renderStandingTab();
    renderBrowserStorageBanner();
  }

  // v2.151.0 (Michael, Oct 16 walk): a record that is Waiting (agreed and signed on both phones, but this
  // phone never heard back that theirs holds it) says so on Home, and names who to finish it with. The
  // phone cannot know why the close stopped (app closed, tunnel, dropped hop); it knows only that the
  // record is not final. No pill: there is no action yet (the one-scan wrap-up is a later build); the
  // line opens the record (one) or the history (several). Dim text, never red (rule 8: red never touches
  // a record or a person).
  function waitingActs() { return exActs().filter(function(x) { return x.r.type !== HCP.RECORD_TYPE_REPAIR && !HCP.isFinal(x.r); }); }
  function renderHomeWaitingLine() {
    var existing = document.getElementById('home-waiting-line');
    if (existing) existing.remove();
    var W = waitingActs();
    if (!W.length) return;
    var hero = document.querySelector('#tab-home-content .home-hero');
    if (!hero) return;
    var b = document.createElement('div');
    b.id = 'home-waiting-line'; b.className = 'home-backup';
    var h;
    if (W.length === 1) {
      var name = state.settings.hideNames ? '' : (W[0].r.counterpartyName || '');
      h = '<div class="exs-cap" style="text-align:center">Your exchange' + (name ? ' with ' + esc(name) : '') + ' is not final yet.<br>Start an exchange with them when you\u2019re together and it will finish on its own.</div>' +
          '<p class="mc-link" style="margin:0"><a href="#" onclick="App.exDetailOpen(' + W[0].i + ');return false">See the record</a></p>';
    } else {
      h = '<div class="exs-cap" style="text-align:center">' + W.length + ' exchanges are not final yet.<br>Start an exchange with the other person when you\u2019re together and it will finish on its own.</div>' +
          '<p class="mc-link" style="margin:0"><a href="#" onclick="App.exListOpen();return false">See the records</a></p>';
    }
    b.innerHTML = h;
    hero.appendChild(b);
  }
  function renderHomeCloseTrace() {
    var existing = document.getElementById('home-close-trace'); if (existing) existing.remove();
    var hero = document.querySelector('#tab-home-content .home-hero'); if (!hero) return;
    var h = closeTraceHTML(); if (h) hero.insertAdjacentHTML('beforeend', h);
  }

  // iOS-only: in a Safari tab (not installed) the chain lives only in this
  // browser's storage. v2.92.0 (Michael, Oct 3): the reminder shows only
  // when there are exchanges on the chain that no backup has captured,
  // and says how many. Saving a backup (or restoring one) records the act
  // count in SK_backup; the line returns when a new exchange lands.
  function backupMarker() { try { return JSON.parse(localStorage.getItem(SK + '_backup') || 'null'); } catch(e) { return null; } }
  function markBackedUp(file) { try { localStorage.setItem(SK + '_backup', JSON.stringify({ acts: state.chain.filter(HCP.isAct).length, seq: state.chain.length - 1, at: new Date().toISOString(), file: file || '' })); } catch(e) {} }
  function renderBrowserStorageBanner() {
    var existing = document.getElementById('browser-storage-banner');
    if (existing) existing.remove();
    // v2.96.0 (Michael, Oct 3): every device, installed or not. The amber icon and its
    // Safari sheet stay iPhone-browser only, since that sheet is about Safari.
    var iosBrowser = detectInstallPlatform() === 'ios';
    var acts = state.chain.filter(HCP.isAct).length;
    var m = backupMarker();
    var unbacked = acts - (m && typeof m.acts === 'number' ? m.acts : 0);
    var rm = recModel();
    if (rm.others.length) {
      // v2.110.0 (Michael, Oct 5): with other devices, one neutral line, no icon, one button into Record keeping.
      // v2.127.0 (Michael, Oct 6 walk): out of sync says so, and the button syncs (straight to the code with one other device).
      var cap = rm.syncN > 0 ? 'Your records are out of sync' : (unbacked > 0 ? unbacked + (unbacked === 1 ? ' exchange' : ' exchanges') + ' not backed up' : '');
      if (!cap) return;
      var hero2 = document.querySelector('#tab-home-content .home-hero');
      if (!hero2) return;
      var b2 = document.createElement('div'); b2.id = 'browser-storage-banner'; b2.className = 'home-backup';
      b2.innerHTML = '<div class="home-backup-row">' + (iosBrowser ? '<button class="home-backup-warn" aria-label="Why this matters" onclick="App.openBackupInfo()"><svg width="18" height="18"><use href="#icon-warning"/></svg></button>' : '') + '<div class="exs-cap' + (rm.syncN > 0 ? ' rec-warn' : '') + '">' + cap + '</div></div>' + (rm.syncN > 0 ? '<button class="exs-save" onclick="App.recSyncHome()">' + recIcon('icon-sync') + 'Sync now</button>' : '<button class="exs-save" onclick="App.bkOpenHome()">Back up now</button>');
      hero2.appendChild(b2);
      return;
    }
    if (unbacked <= 0) return;
    var hero = document.querySelector('#tab-home-content .home-hero');
    if (!hero) return;
    var b = document.createElement('div');
    b.id = 'browser-storage-banner';
    b.className = 'home-backup';
    b.innerHTML = '<div class="home-backup-row">' + (iosBrowser ? '<button class="home-backup-warn" aria-label="Why this matters" onclick="App.openBackupInfo()"><svg width="18" height="18"><use href="#icon-warning"/></svg></button>' : '') +
      '<div class="exs-cap">You have ' + unbacked + (unbacked === 1 ? ' exchange' : ' exchanges') + ' not backed up</div></div>' +
      '<button class="exs-save" onclick="App.bkOpenHome()">Back up now</button>';
    hero.appendChild(b);
  }


  // v2.93.0: the warning sheet behind the amber icon (Michael, Oct 3).
  function openBackupInfo() { var el = document.getElementById('backup-sheet'); if (el) { el.hidden = false; el.scrollTop = 0; } }
  function closeBackupInfo() { var el = document.getElementById('backup-sheet'); if (el) el.hidden = true; }

  // ---- Record keeping (v2.110.0, Step 4, Michael Oct 5) ----
  // A device knows only what it has that another device has not seen. For each
  // other device: the seq on this chain where they last matched (a recorded
  // sync, else the moment the copy was made: that device's certificate on the
  // first phone, this device's own certificate on an attached one). New since
  // = exchanges written on this device after that point (repairs came from
  // elsewhere, so they never count).
  var _recFromHome = false;
  function recFmtD(ts) { try { var d = new Date(ts); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (e) { return ''; } }
  function recModel() {
    var m = backupMarker();
    var acts = state.chain.filter(HCP.isAct).length;
    var unbacked = acts - (m && typeof m.acts === 'number' ? m.acts : 0);
    var out = { others: [], syncN: 0, unbacked: Math.max(0, unbacked), backupAt: m && m.at ? m.at : null };
    var devs = state.recDevs || [];
    if (!devs.length) return out;
    var me = (state.settings && state.settings.thisDeviceFp) || state.fingerprint;
    var labels = (state.settings && state.settings.deviceLabels) || {}, ds = (state.settings && state.settings.devSync) || {};
    var myCert = null; devs.forEach(function(d) { if (d.fp === me) myCert = d; });
    var list = [];
    if (me !== state.fingerprint) list.push({ fp: state.fingerprint, label: (labels[state.fingerprint] && labels[state.fingerprint].label) || 'Your first device', base: myCert ? myCert.seq : 0, at: myCert ? myCert.certTs : '' });
    var byLabel = {}, nk = function(x) { return String(x || '').trim().replace(/\s+/g, ' ').toLowerCase(); };
    var myKey = labels[me] && labels[me].label ? nk(labels[me].label) : null; // leftover certificates under this device's own name are this device
    devs.forEach(function(d) {
      if (d.fp === me) return;
      var lab = labels[d.fp] && labels[d.fp].label; if (!lab) return; // a certificate with no label never finished attaching
      var e = { fp: d.fp, label: lab, seq: d.seq, base: myCert ? myCert.seq : d.seq, at: myCert ? myCert.certTs : d.certTs };
      var key = nk(lab); if (key === myKey) return; // "My PC" and "my pc " are one device
      if (!byLabel[key] || byLabel[key].seq < d.seq) byLabel[key] = e; // repeated attach attempts: the latest certificate stands
    });
    Object.keys(byLabel).forEach(function(k) { list.push(byLabel[k]); });
    list.forEach(function(d) {
      if (ds[d.fp] && typeof ds[d.fp].mySeq === 'number') { d.base = ds[d.fp].mySeq; d.at = ds[d.fp].at; d.synced = true; }
      d.count = state.chain.filter(function(r, i) { return i > d.base && HCP.isAct(r) && r.type !== HCP.RECORD_TYPE_REPAIR; }).length;
      if (d.count > out.syncN) out.syncN = d.count;
    });
    out.others = list;
    return out;
  }
  function recCaption(rm) {
    if (rm.syncN > 0) return 'Out of sync: ' + rm.syncN + (rm.syncN === 1 ? ' exchange' : ' exchanges') + ' not on your other devices';
    if (rm.unbacked > 0) return rm.unbacked + (rm.unbacked === 1 ? ' exchange' : ' exchanges') + ' not backed up';
    return 'Your record is in order';
  }
  function recRow(word, cap, on) { return '<button class="exs-row" onclick="' + on + '"><div class="exs-rowmain"><div class="exs-body">' + esc(word) + '</div><div class="exs-cap">' + esc(cap) + '</div></div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>'; }
  // v2.127.0 (Michael, Oct 6 walk): Sync and backup. Sync and Back up are actions, so each sits as a
  // pill at the right of its row; the rest of the row opens the details (device, backup) as before.
  function recIcon(id) { return '<svg aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  function recActRow(word, cap, on, actWord, act, actId, icon, warn, rowId) {
    return '<div class="exs-row" role="button" tabindex="0"' + (rowId ? ' id="' + rowId + '"' : '') + ' onclick="' + on + '"><div class="exs-rowmain"><div class="exs-body">' + esc(word) + '</div><div class="exs-cap' + (warn ? ' rec-warn' : '') + '">' + esc(cap) + '</div></div>' +
      '<button class="rec-act"' + (actId ? ' id="' + actId + '"' : '') + ' onclick="event.stopPropagation();' + act + '">' + (icon ? recIcon(icon) : '') + '<span>' + esc(actWord) + '</span></button></div>';
  }
  function recRender() {
    var el = document.getElementById('rec-body'); if (!el) return;
    var rm = recModel(), h = '';
    if (rm.others.length && rm.syncN > 0) h += '<p class="exs-body"><span class="rec-warn">Your records are out of sync.</span> ' + rm.syncN + (rm.syncN === 1 ? ' exchange on this device is' : ' exchanges on this device are') + ' not on your other devices yet. Next time you\u2019re near them, sync.</p>';
    else if (rm.others.length && rm.unbacked > 0) h += '<p class="exs-body">Your other devices have everything from this one. One more copy outside your devices keeps it safe if you lose them all.</p>';
    else if (rm.others.length || rm.unbacked <= 0) h += '<div style="display:flex;gap:10px;align-items:flex-start"><svg width="22" height="22" style="color:var(--green);flex:none"><use href="#icon-check"/></svg><p class="exs-body" style="margin:0">Your record is in order. ' + (rm.others.length ? 'Your other devices have everything, and your last backup has it all.' : 'Your last backup has everything.') + '</p></div>';
    else h += '<p class="exs-body">You\u2019ve made ' + rm.unbacked + (rm.unbacked === 1 ? ' exchange' : ' exchanges') + ' since your last backup. A backup keeps a copy outside this device.</p>';
    h += '<p class="mc-link" style="margin:10px 0 0"><a href="#" onclick="App.mcOpen(\'recwhy\');return false">Why this matters</a></p>';
    h += '<div class="exs-cap mc-group">Your other devices</div>';
    rm.others.forEach(function(d, i) {
      var cap = d.count ? 'Out of sync: ' + d.count + (d.count === 1 ? ' exchange' : ' exchanges') + ' not on it yet' : 'Last synced ' + (recFmtD(d.at) || 'when it was added');
      h += recActRow(d.label, cap, 'App.recDev(' + i + ')', 'Sync', 'App.syncChoose(' + i + ')', null, 'icon-sync', d.count > 0);
    });
    if (!rm.others.length) h += '<p class="exs-cap" style="margin:4px 0 0">Only this device so far.</p>';
    h += ofAddCtl('Add a device', 'App.attachOldStart()');
    h += '<div class="exs-cap mc-group">Backup</div>';
    // v2.128.0 (Michael, Oct 6 walk): both ways to back up are on the sheet, send and save.
    h += '<p class="exs-cap" style="margin:2px 0 0">' + esc(rm.backupAt ? 'Last backup ' + recFmtD(rm.backupAt) + (rm.unbacked ? '. ' + rm.unbacked + ' since.' : '. Nothing new since.') : 'Not backed up yet') + '</p>';
    h += recActRow('Send a backup', 'To your email, or a cloud folder', 'App.recBkOpen()', 'Send', 'App.recBackupInline(\'share\')', 'rec-bk-go', 'icon-send', false, 'rec-bk-sendrow');
    h += recActRow('Save a backup here', 'A file on this device', 'App.recBkOpen()', 'Save', 'App.recBackupInline(\'save\')', 'rec-bk-save', 'icon-save');
    h += recRow('Restore from a backup', 'Replace this device\u2019s record with one from a backup file', 'App.importBackup()'); // v2.114.0: moved here from Settings
    el.innerHTML = h;
    var c = document.getElementById('rec-acct-cap'); if (c) { c.textContent = recCaption(rm); c.classList.toggle('rec-warn', rm.syncN > 0); }
  }
  // From Home: one other device goes straight to the code; several open Sync and backup to pick one.
  function recSyncHome() { var rm = recModel(); if (rm.others.length === 1) syncChoose(0); else recOpenHome(); }
  async function recBackupInline(mode) { var ok = await exportBackupAction(mode || 'share'); if (ok) { recRender(); renderBrowserStorageBanner(); bkPrepare(); } }
  // The Send pill opens the share panel at once, so the file is built when the sheet opens (not on every Account open).
  function recOpen() { _recFromHome = false; recRender(); mcOpen('record'); bkPrepare(); }
  function recOpenHome() { _recFromHome = true; openWallet(); recRender(); mcOpen('record'); bkPrepare(); }
  // v2.112.0: sheets live inside the account panel, so from Home open Record keeping first, Backup on top (X returns to Record keeping).
  function bkOpenHome() { recOpenHome(); recBkOpen(); }
  function recClose() { mcClose(); if (_recFromHome) { _recFromHome = false; closeModal('wallet'); } }
  function recDev(i) {
    var d = recModel().others[i]; if (!d) return;
    document.getElementById('recdev-title').textContent = d.label;
    var fp = d.fp.replace(/(.{4})/g, '$1 ').trim();
    document.getElementById('recdev-body').innerHTML = '<div class="exs-cap mc-group">Last synced</div><div class="exs-body">' + esc(d.at ? new Date(d.at).toLocaleString() : 'When it was added') + '</div>' +
      '<div class="exs-cap mc-group">Since then</div><div class="exs-body">' + (d.count ? d.count + (d.count === 1 ? ' exchange here is' : ' exchanges here are') + ' not on ' + esc(d.label) + ' yet' : esc(d.label) + ' has everything from here') + '</div>' +
      '<div class="exs-cap mc-group">Device key</div><div class="exs-cap" style="font-family:var(--font-mono)">' + esc(fp) + '</div>' +
      '<p class="exs-cap" style="margin-top:16px">Put both devices side by side. Each copies over the exchanges the other is missing.</p>';
    document.getElementById('recdev-foot').innerHTML = '<button class="btn btn-primary" style="width:100%;" onclick="App.mcClose();App.syncChoose(' + i + ')">Sync now</button>';
    mcOpen('recdev');
  }
  // v2.113.0 (Michael, Oct 6): the sheet leads with the last backup, plainly; the why lives in
  // two explainers (FAQ) opened by underlined questions (rule 9).
  function bkWhen(ts) { try { var d = new Date(ts); return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) + ' at ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } }
  function recBkOpen() {
    bkPrepare();
    var rm = recModel(), m = backupMarker() || {}, h = '';
    var icon = function(id, col) { return '<svg width="22" height="22" style="flex:none;color:' + col + '"><use href="#' + id + '"/></svg>'; };
    var head = function(ic, t) { return '<div style="display:flex;align-items:center;gap:10px;margin-top:4px;">' + ic + '<div class="exs-t" style="margin:0">' + t + '</div></div>'; };
    if (!rm.backupAt) {
      h += head(icon('icon-warning', 'var(--red)'), 'Not backed up yet');
      h += '<p class="exs-body" style="margin-top:8px">Your record is only on your devices.</p>';
    } else if (rm.unbacked) {
      h += head(icon('icon-warning', 'var(--red)'), rm.unbacked + (rm.unbacked === 1 ? ' exchange' : ' exchanges') + ' not backed up');
      h += '<p class="exs-body" style="margin-top:8px">Last backup ' + esc(bkWhen(rm.backupAt)) + '</p>';
    } else {
      h += head(icon('icon-check', 'var(--green)'), 'Backed up');
      h += '<p class="exs-body" style="margin-top:8px">' + esc(bkWhen(rm.backupAt)) + '. Nothing new since.</p>';
    }
    if (m.file) h += '<p class="exs-cap" style="margin-top:4px;word-break:break-all;">' + esc(m.file) + '</p>';
    h += '<p class="exs-body" style="margin-top:20px" id="bk-how"></p>';
    h += '<p class="exs-cap" style="margin-top:10px">It is locked with your PIN. To bring it back, open HEP on a new device and choose Restore from a backup file.</p>';
    h += '<p class="mc-link" style="margin-top:20px"><a href="#" onclick="App.faqOpen(\'backup\');return false">Why keep a backup off this device?</a></p>';
    h += '<p class="mc-link"><a href="#" onclick="App.faqOpen(\'pwa\');return false">Why HEP is a web app</a></p>';
    document.getElementById('recbk-body').innerHTML = h;
    mcOpen('recbk');
    bkButton();
  }
  // Short explainers, one place for the words. Any surface (Backup, Learn, Settings) opens them with faqOpen.
  var FAQ = {
    backup: { title: 'Why keep a backup off this device?', paras: [
      'Your record is yours and no one else\u2019s. There is no company holding a copy of it for you.',
      'Think of it the way you think of cash. It exists as long as you hold it. If you lose it, it is gone.',
      'So keep a copy somewhere outside your devices. The simplest place is your own email: send it to yourself, and you can search for it whenever you need it. Search for HEP and your name and every backup you have sent shows up, newest last.',
      'If you lose every device, open HEP on a new one, choose Restore from a backup file, and enter your PIN. Your record comes back exactly as it was.'
    ] },
    pwa: { title: 'Why HEP is a web app', paras: [
      'HEP is built so that anyone with a smartphone can use it. Opening the app and reading your record need no connection; an exchange needs a brief one to a witness server.',
      'It is a web app, not something you get from an app store. No company has to approve it, list it, or keep it available. It can be shared from one phone to another, kept on a thumb drive, and passed along without anyone\u2019s permission.',
      'For you, this means your record lives on your own device, not on someone else\u2019s server. That is what keeps it yours. It is also why backing it up is up to you.'
    ] }
  };
  function faqOpen(k) {
    var f = FAQ[k]; if (!f) return;
    document.getElementById('faq-title').textContent = f.title;
    document.getElementById('faq-body').innerHTML = f.paras.map(function(p) { return '<p class="exs-body" style="margin-top:12px">' + esc(p) + '</p>'; }).join('') + (f.link ? '<p class="mc-link" style="margin-top:20px"><a href="#" onclick="App.faqOpen(\'' + f.link.faq + '\');return false">' + esc(f.link.text) + '</a></p>' : '');
    mcOpen('faq');
  }
  async function recBackup(mode) { var ok = await exportBackupAction(mode); if (!ok) return; mcClose(); if (_recFromHome) recClose(); else recRender(); renderBrowserStorageBanner(); } // v2.113.0: opened from Home or Settings, return there

  function makeCard(r) {
    const card = document.createElement('div'); card.className = 'record-card ' + (r.energyState === 'provided' ? 'provided-card' : 'received-card');
    const icon = r.energyState === 'provided' ? '\u2191' : '\u2193';
    const desc = r.description || r.category || r.type;
    const name = r.counterpartyName || r.counterparty.substring(0, 8) + '\u2026';
    const ds = new Date(r.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' \u00b7 ' + new Date(r.timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    let cpDescHtml = '';
    // Build expanded detail
    let detailHtml = '<div class="record-detail">';
    detailHtml += '<div class="rd-row"><span class="rd-label">Description</span><span class="rd-val">' + esc(desc) + '</span></div>';
    detailHtml += '<div class="rd-row"><span class="rd-label">Value</span><span class="rd-val">' + r.value + ' units</span></div>';
    detailHtml += '<div class="rd-row"><span class="rd-label">Direction</span><span class="rd-val">' + (r.energyState === 'provided' ? 'Provided' : 'Received') + '</span></div>';
    if (r.category) detailHtml += '<div class="rd-row"><span class="rd-label">Category</span><span class="rd-val">' + esc(r.category) + '</span></div>';
    if (r.duration) detailHtml += '<div class="rd-row"><span class="rd-label">Duration</span><span class="rd-val">' + formatDuration(r.duration) + '</span></div>';
    detailHtml += '<div class="rd-row"><span class="rd-label">Counterparty</span><span class="rd-val">' + esc(name) + '</span></div>';
    detailHtml += '<div class="rd-row"><span class="rd-label">Fingerprint</span><span class="rd-val" style="font-family:var(--font-mono);font-size: var(--fs-label);">' + esc(r.counterparty) + '</span></div>';
    if (r.city || r.state) detailHtml += '<div class="rd-row"><span class="rd-label">Location</span><span class="rd-val">' + esc([r.city, r.state].filter(Boolean).join(', ')) + '</span></div>';
    detailHtml += '<div class="rd-row"><span class="rd-label">Timestamp</span><span class="rd-val">' + new Date(r.timestamp).toLocaleString() + '</span></div>';
    detailHtml += '<div class="rd-row"><span class="rd-label">Sequence</span><span class="rd-val">#' + r.seq + '</span></div>';
    if (r.witnessAttestation) detailHtml += '<div class="rd-row"><span class="rd-label">Witnessed</span><span class="rd-val" style="color:var(--green);">\u2713 Server attested</span></div>';
    if (r.counterpartySig) detailHtml += '<div class="rd-row"><span class="rd-label">Countersigned</span><span class="rd-val" style="color:var(--green);">\u2713 Signed by both</span></div>';
    if (r.type === HCP.RECORD_TYPE_REPAIR) detailHtml += '<div class="rd-row"><span class="rd-label">Copied</span><span class="rd-val">From your other device</span></div>';
    detailHtml += '</div>';

    card.innerHTML = `<div class="dir ${r.energyState}">${icon}</div><div class="info"><div class="desc">${esc(desc)}</div>${cpDescHtml}<div class="meta">${esc(name)} \u00b7 ${ds}${r.duration ? ' \u00b7 ' + formatDuration(r.duration) : ''}</div>${detailHtml}</div><div class="val ${r.energyState}">${r.energyState === 'received' ? '\u2212' : '+'}${r.value}</div>`;
    card.style.cursor = 'pointer';
    card.addEventListener('click', () => {
      const detail = card.querySelector('.record-detail');
      if (detail) detail.classList.toggle('expanded');
    });
    return card;
  }

  function formatDuration(mins) {
    if (mins >= 1440 && mins % 1440 === 0) { var dd = mins / 1440; return dd + (dd === 1 ? ' day' : ' days'); }
    if (mins < 60) return mins + 'm';
    const h = Math.floor(mins / 60), m = mins % 60;
    return m > 0 ? h + 'h ' + m + 'm' : h + 'h';
  }

  // --- Fullscreen QR ---
  function showFullQR(id) {
    const data = QR._data[id];
    if (!data) return;
    const overlay = document.getElementById('qr-fullscreen');
    const canvas = document.getElementById('qr-full-canvas');
    const size = Math.min(window.innerWidth, window.innerHeight) * 0.85;
    QR.render(data, canvas, Math.floor(size));
    overlay.style.display = 'flex';
  }

  function closeFullQR() {
    document.getElementById('qr-fullscreen').style.display = 'none';
  }

  // --- Exchange (Initiator Side) ---
  function showExStep(step) {
    var _xb = document.getElementById('exchange-close'); if (_xb) _xb.style.visibility = '';
    document.querySelectorAll('#exchange-body .hs-step').forEach(s => s.classList.remove('active'));
    document.getElementById('ex-step-' + step).classList.add('active');
    setTimeout(exPairKick, 0); // v2.162.0: a pair on a step shown again gets its wave back
    // Sync 3-step indicator (role-aware).
    // Mapping flow steps to indicator steps:
    //   connect, verify    -> 1 (Connect: codes shown, codes match)
    //   texture            -> 2 (Read: counterparty's chain + POH)
    //   everything else    -> 3 (Compose for proposer / Decide for confirmer)
    //   done, settle       -> 4 (renderIndicator marks every step done)
    var metaStep;
    if (step === 'connect' || step === 'verify') metaStep = 1;
    else if (step === 'texture') metaStep = 2;
    else if (step === 'done' || step === 'settle') metaStep = 4;
    else metaStep = 3;
    // Tapping Start sets sessionRole='proposer' in exBeginStart;
    // tapping Join sets sessionRole='confirmer' in exJoinExchange.
    // By the time showExStep('connect') runs, that selection has
    // happened, so the indicator colors up immediately on the
    // Connect view -- green for proposer, blue for confirmer.
    var role = (typeof sessionRole !== 'undefined' && sessionRole === 'confirmer') ? 'confirmer' : 'proposer';
    renderIndicator(metaStep, role);
  }

  // Render the role-aware 3-step indicator. Called by showExStep and
  // anywhere a role transition needs to be reflected immediately.
  function renderIndicator(metaStep, role) {
    var indicator = document.getElementById('ex4-indicator');
    if (!indicator) return;
    indicator.classList.remove('role-proposer', 'role-confirmer', 'role-neutral');
    indicator.classList.add('role-' + role);
    var labels = role === 'confirmer'
      ? ['Connect', 'Read', 'Decide']
      : ['Connect', 'Read', 'Compose'];
    var html = '';
    for (var i = 1; i <= 3; i++) {
      var stepCls = '';
      if (i < metaStep) stepCls = ' done';
      else if (i === metaStep) stepCls = ' active';
      html += '<div class="ex4-step' + stepCls + '" data-step="' + i + '">';
      html += '<div class="ex4-num">';
      if (i < metaStep) {
        html += '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      } else {
        html += i;
      }
      html += '</div>';
      html += '<div class="ex4-label">' + labels[i - 1] + '</div>';
      html += '</div>';
      if (i < 3) {
        var lineCls = i < metaStep ? ' done' : '';
        html += '<div class="ex4-line' + lineCls + '"></div>';
      }
    }
    indicator.innerHTML = html;
  }

  // --- Cooperate Flow (v2.13.0) ---
  function openCooperate() {
    const body = document.getElementById('cooperate-body');
    body.innerHTML = '';
    const hasRange = state.declarations.rangeSimpleVal > 0 && state.declarations.rangeComplexVal > 0;

    if (!state.chain.length) {
      let html = '';
      if (!hasRange) {
        // Strong pre-exchange prompt for undone scale exercise
        html += '<div style="padding:16px; background:rgba(42,90,143,0.08); border:1px solid var(--accent-dim); border-radius:var(--radius); margin-bottom:16px; line-height:1.6;">';
        html += '<div style="font-size:16px; font-weight:500; color:var(--text); margin-bottom:10px;">Before your first exchange</div>';
        html += '<div style="font-size: var(--fs-body); color:var(--text-dim); margin-bottom:10px;">It is really worth taking the time to think about how you value things. It may take you one minute, it might take five, but it matters. It helps you understand your own effort and helps the other person understand you.</div>';
        html += '<div style="font-size: var(--fs-body); color:var(--text-dim); margin-bottom:14px;">If you want to cooperate well, this is how you start.</div>';
        html += '<button class="btn btn-primary" style="width:100%; margin-bottom:8px;" onclick="App.closeModal(\'cooperate\'); App.openDeclareRange();">Take a few minutes to do the scale exercise</button>';
        html += '<button class="btn btn-secondary" style="width:100%; font-size: var(--fs-label);" onclick="App.dismissRangePrompt()">Continue without it</button>';
        html += '</div>';
      }
      html += '<div class="coop-empty">';
      html += '<p>As you cooperate with people, your acts will appear here. Each one can be reused with a single tap.</p>';
      html += '<button class="btn btn-primary" onclick="App.coopNewAct()">Start your first act</button>';
      html += '<button class="coop-receive-btn" style="margin-top:12px;" onclick="App.coopReceiveProposal()">Receive a proposal</button>';
      html += '<button class="coop-receive-btn" style="margin-top:8px;" onclick="App.closeModal(\'cooperate\'); App.openInvite()">Invite someone new</button>';
      html += '</div>';
      body.innerHTML = html;
      showModal('cooperate');
      return;
    }

    // Subtle nudge for experienced users who still haven't declared
    let rangeNudge = '';
    if (!hasRange) {
      rangeNudge = '<div style="padding:12px 14px; background:rgba(42,90,143,0.08); border:1px solid var(--accent-dim); border-radius:var(--radius); margin-bottom:14px; font-size: var(--fs-label); color:var(--text-dim); line-height:1.5;">' +
      'You have not done the scale exercise yet. It helps you think about how you value your effort before exchanging. ' +
      '<button style="background:none; border:none; color:var(--accent); font-size: var(--fs-label); font-weight:500; text-decoration:underline; cursor:pointer; padding:0; margin-top:4px; display:block;" onclick="App.closeModal(\'cooperate\'); App.openDeclareRange();">Do the scale exercise</button>' +
      '</div>';
    }

    // Build reusable acts grouped by description, sorted by frequency
    const actMap = {};
    state.chain.forEach(r => {
      const key = (r.description || '').trim().toLowerCase();
      if (!key) return;
      if (!actMap[key]) {
        actMap[key] = {
          description: r.description,
          category: r.category,
          value: r.value,
          energyState: r.energyState,
          duration: r.duration,
          city: r.city,
          state_field: r.state,
          counterpartyName: r.counterpartyName,
          counterparty: r.counterparty,
          count: 0,
          lastUsed: r.timestamp
        };
      }
      actMap[key].count++;
      // Keep the most recent version's details
      if (r.timestamp > actMap[key].lastUsed) {
        actMap[key].value = r.value;
        actMap[key].energyState = r.energyState;
        actMap[key].category = r.category;
        actMap[key].duration = r.duration;
        actMap[key].counterpartyName = r.counterpartyName;
        actMap[key].counterparty = r.counterparty;
        actMap[key].lastUsed = r.timestamp;
      }
    });

    const acts = Object.values(actMap).sort((a, b) => b.count - a.count);

    // New act button — primary action at top
    if (rangeNudge) { body.innerHTML = rangeNudge; }
    const newBtn = document.createElement('button');
    newBtn.className = 'coop-new-btn';
    newBtn.style.marginTop = '0';
    newBtn.style.marginBottom = '12px';
    newBtn.textContent = '+ Something new';
    newBtn.addEventListener('click', () => coopNewAct());
    body.appendChild(newBtn);

    // Receive a proposal button
    const receiveBtn = document.createElement('button');
    receiveBtn.className = 'coop-receive-btn';
    receiveBtn.textContent = 'Receive a proposal';
    receiveBtn.addEventListener('click', () => coopReceiveProposal());
    body.appendChild(receiveBtn);

    // Invite someone new (invite pipeline slice 1)
    const inviteBtn = document.createElement('button');
    inviteBtn.className = 'coop-receive-btn';
    inviteBtn.style.marginTop = '8px';
    inviteBtn.textContent = 'Invite someone new';
    inviteBtn.addEventListener('click', () => { closeModal('cooperate'); openInvite(); });
    body.appendChild(inviteBtn);

    // Reusable acts below
    const hdr = document.createElement('div');
    hdr.className = 'coop-section-hdr';
    hdr.textContent = 'Or repeat a previous act';
    body.appendChild(hdr);

    acts.forEach(act => {
      const card = document.createElement('div');
      card.className = 'coop-act';
      const dir = act.energyState === 'provided' ? '\u2191' : '\u2193';
      // Bite 2 of language audit (continued in v2.61.14): valence neutralized.
      // Provided and received are roles, not virtues. Green for provided,
      // blue for received -- both pleasant, neither valence-laden.
      const dirColor = act.energyState === 'provided' ? 'rgba(43,140,62,0.15)' : 'rgba(42,90,143,0.15)';
      const dirTextColor = act.energyState === 'provided' ? 'var(--green)' : 'var(--blue)';
      const name = act.counterpartyName || '';
      const meta = [];
      if (name) meta.push(esc(name));
      if (act.category) meta.push(esc(act.category));
      if (act.count > 1) meta.push(act.count + ' times');
      card.innerHTML =
        '<div class="coop-act-icon" style="background:' + dirColor + '; color:' + dirTextColor + ';">' + dir + '</div>' +
        '<div class="coop-act-info">' +
          '<div class="coop-act-desc">' + esc(act.description) + '</div>' +
          (meta.length ? '<div class="coop-act-meta">' + meta.join(' \u00b7 ') + '</div>' : '') +
        '</div>' +
        '<div class="coop-act-val">' + act.value + '</div>' +
        '<div class="coop-act-arrow">\u203A</div>';
      card.addEventListener('click', () => coopReuseAct(act));
      body.appendChild(card);
    });

    showModal('cooperate');
  }

  function coopNewAct() {
    closeModal('cooperate');
    openExchange();
  }

  function coopReuseAct(act) {
    closeModal('cooperate');
    // The beats read the prefill the same way the FAB "Use previous" does.
    window._fabPrefill = { description: act.description || '', value: act.value || '', category: act.category || '', duration: act.duration || 0, energyState: act.energyState || 'provided', city: act.city || '', state_field: act.state_field || '' };
    openExchange();
  }

  function openExchange() {
    showModal('exchange');
    showExStep('form');
    exBeatsOpen();
    setDirection(_exBeat.dir || 'provided');
    state.pendingProposal = null;
    state.proposalPath = 'inperson';
    prefillSource = null;
    document.getElementById('ex-prefill-bar').style.display = 'none';
    renderSkillPicker();
  }

  // Once the pipe exists (a partner is connected), nothing is recorded
  // and nobody has ended it yet, every exit is a cancel and shows the
  // end screen on both phones (ruled Oct 2, twelfth session). Before
  // the pipe exists there is nothing to cancel and the exit just closes.
  function exPipeOpen() {
    return !!(sessionPartner && sessionCode && !_sessionWritten && !_exEndedBy);
  }
  function closeExchange() {
    if (exPipeOpen()) { exShowEndedLocal('cancelled'); return; }
    var wasDone = _sessionWritten || (state.doneSummary && state.doneSummary.length > 0);
    // Invite pipeline: backing out of a pipe-born connection marks the
    // redeemed record dismissed so foreground re-checks stop reopening
    // it; the next full app open retries.
    try {
      if (!_sessionWritten && sessionCode) {
        var _ri = JSON.parse(localStorage.getItem('hcp_dev_redeemed_invite') || 'null');
        if (_ri && _ri.redeemer_code === sessionCode) {
          _ri.dismissed = true;
          localStorage.setItem('hcp_dev_redeemed_invite', JSON.stringify(_ri));
        }
      }
    } catch(_) {}
    state.pendingProposal = null;
    localStorage.removeItem('hcp_dev_pending_proposal');
    exNotifyCancel();
    exStopConnectPoll();
    exFlowActive = false;
    cleanupSession();
    closeModal('exchange');
    // Collapse cooperate toggle
    var subOpts = document.getElementById('coop-sub-opts');
    var chevron = document.getElementById('coop-chevron');
    if (subOpts) subOpts.classList.remove('open');
    if (chevron) chevron.classList.remove('open');
    refreshHome();
    // On a successful exchange, route the user to Home so the In flight
    // card is in view. Without this the user stays on whatever tab they
    // launched the exchange from (Settings, Learn, etc.) and never sees
    // the witness-attestation transition. On a cancel (wasDone=false)
    // we leave them where they were.
    if (wasDone) {
      try { if (typeof switchTab === 'function' && activeTab !== 'home') switchTab('home'); } catch(_) {}
      if (!(_ldr && _ldr.stalled)) toast('Exchange complete');
    }
    // Hooks the completion screen owed (see writeSessionRecord).
    if (typeof _exRV !== 'undefined' && _exRV.finish) {
      _exRV.finish = false;
      try { roomExchangeCompleted(); } catch(_) {}
      try { inviteRedeemedCompleted(); } catch(_) {}
    }
  }

  // === Exchange form v2 ===
  var EX_CATEGORIES = ['Skilled work', 'Teaching', 'Transport', 'Food & meals', 'Care & support', 'Physical help', 'Repair', 'Creative work'];

  function exRenderCategoryPills(selected) {
    var container = document.getElementById('ex-cat-pills');
    if (!container) return;
    container.innerHTML = '';
    EX_CATEGORIES.forEach(function(cat) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'exf-pill' + (selected === cat ? ' sel' : '');
      btn.textContent = cat;
      btn.addEventListener('click', function() {
        document.getElementById('ex-category').value = cat;
        exRenderCategoryPills(cat);
        exRenderPricingContext(cat);
      });
      container.appendChild(btn);
    });
  }

  function exRenderPricingContext(cat) {
    var ctx = document.getElementById('ex-pricing-context');
    if (!ctx) return;
    ctx.innerHTML = '';
    if (!cat) return;

    // Partner's pricing for this category
    var partnerSnap = null;
    if (sessionPartner && sessionPartner.thread_snapshot) {
      partnerSnap = typeof sessionPartner.thread_snapshot === 'string' ? JSON.parse(sessionPartner.thread_snapshot) : sessionPartner.thread_snapshot;
    }
    var partnerName = (partnerSnap && partnerSnap._name) || 'Partner';
    var partnerSvc = null;
    if (partnerSnap && partnerSnap._services) {
      // Find matching category across services
      var catLow = cat.toLowerCase();
      Object.keys(partnerSnap._services).forEach(function(key) {
        var s = partnerSnap._services[key];
        if (s.cat && s.cat.toLowerCase() === catLow && (!partnerSvc || s.n > partnerSvc.n)) {
          partnerSvc = s;
        }
      });
    }

    // My own history for this category
    var myVals = [];
    state.chain.forEach(function(r) {
      if (r.category && r.category.toLowerCase() === cat.toLowerCase()) {
        myVals.push(r.value);
      }
    });
    var myAvg = myVals.length ? Math.round(myVals.reduce(function(a,b){return a+b;},0) / myVals.length) : null;

    if (!partnerSvc && !myVals.length) return;

    var html = '<div class="exf-pricing-ctx">';
    if (partnerSvc && partnerSvc.n > 0 && partnerSvc.low != null) {
      html += '<div class="exf-pricing-label">' + esc(partnerName) + '\'s ' + cat.toLowerCase() + ' range</div>';
      html += exRenderRangeBar(partnerSvc.low, partnerSvc.high, partnerSvc.avg, null);
    }
    if (myAvg != null) {
      html += '<div class="exf-pricing-yours">Your past ' + cat.toLowerCase() + ': avg ' + myAvg.toLocaleString() + ' across ' + myVals.length + ' exchange' + (myVals.length > 1 ? 's' : '') + '</div>';
    }
    html += '</div>';
    ctx.innerHTML = html;
  }

  function exParseDuration(text) {
    if (!text || !text.trim()) return 0;
    text = text.trim().toLowerCase();
    // "2 hours", "2h", "2.5 hours", "30 min", "30m", "1h 30m", "3 days",
    // "1 week", "2 months", "90". Days are calendar days (v2.69.0 fix:
    // "3 days" used to read as 3 hours).
    var totalMins = 0, hit = false;
    var add = function(re, per) { var m = text.match(re); if (m) { totalMins += Math.round(parseFloat(m[1]) * per); hit = true; } };
    add(/([\d.]+)\s*mo/, 30 * 1440);
    add(/([\d.]+)\s*w/, 7 * 1440);
    add(/([\d.]+)\s*d/, 1440);
    add(/([\d.]+)\s*h/, 60);
    add(/([\d.]+)\s*m(?!o)/, 1);
    if (!hit) {
      // Plain number -- if > 10 assume minutes, otherwise hours
      var n = parseFloat(text);
      if (!isNaN(n)) totalMins = n > 10 ? Math.round(n) : Math.round(n * 60);
    }
    return totalMins;
  }

  function setDirection(dir) {
    state.direction = dir;
    var prov = document.getElementById('dir-providing');
    var recv = document.getElementById('dir-receiving');
    if (prov) { prov.className = 'exf-seg-btn' + (dir === 'provided' ? ' active' : ''); }
    if (recv) { recv.className = 'exf-seg-btn' + (dir === 'received' ? ' active' : ''); }
  }

  async function generateProposal() {
    // Shared by the offline code and the live session; refuse only the offline path on an attached device.
    if (state.devicePublicKeyJwk && !(exFlowActive && sessionPartner && sessionCode)) { toast('Offline codes work from your first phone for now. Use Start or Join here.'); console.log('[bind] offline code refused on an attached device (no paperwork in that path yet)'); return; }
    const val = parseFloat(document.getElementById('ex-value').value);
    if (isNaN(val) || val < 0) { toast('Enter a valid value'); return; }
    const desc = document.getElementById('ex-desc').value.trim();
    if (!desc) { toast('Enter a description'); return; }

    const fullDesc = desc;

    var durEl = document.getElementById('ex-duration');
    const totalMins = durEl ? exParseDuration(durEl.value) : 0;

    const details = {
      type: 'exchange',
      value: val,
      energyState: state.direction,
      description: fullDesc,
      category: document.getElementById('ex-category').value.trim() || undefined,
      duration: totalMins > 0 ? totalMins : undefined,
    };

    // v2.146.0: exchange by scanning (no server). The beats composed the terms; scan 1 carries them.
    if (exOffActive && !sessionPartner) { await exOffOffer(details); return; }

    // Store proposal context (NOT writing to chain yet)
    state.pendingProposal = {
      breakdown: (exFlowActive && typeof _exBeat !== 'undefined' && _exBeat && _exBeat.breakdown) ? _exBeat.breakdown : undefined, // v2.120.0: off chain, travels only encrypted
      details: details,
      city: document.getElementById('ex-city').value.trim() || undefined,
      state_field: document.getElementById('ex-state').value.trim() || undefined,
    };

    const knownWitnesses = getWitnessUrl() ? [getWitnessUrl()] : [];
    const payload = await HCP.generateHandshakePayload(state.publicKeyJwk, state.chain, details, state.privateKey, knownWitnesses, _cachedDeviceHash);
    state.pendingProposal.payload = payload;

    // Persist so it survives page reload (URL-based confirmation flow)
    localStorage.setItem('hcp_dev_pending_proposal', JSON.stringify(state.pendingProposal));

    const qrUrl = getAppBase() + '?hs=' + b64Encode(payload);
    document.getElementById('proposal-payload').value = payload;
    try { QR.generate(qrUrl, document.getElementById('proposal-qr'), 300); } catch(e) { console.error('QR gen failed', e); }

    // Track as pending — only for non-session (offline) flows
    if (!exFlowActive) {
      var pendingData = { role: 'initiator', direction: details.energyState, description: details.description, value: details.value, category: details.category };
      addPendingItem(pendingData);
    }

    // New flow: already connected via session — send proposal directly
    if (exFlowActive && sessionPartner && sessionCode) {
      // Capture partner info onto the pendingProposal so Home can
      // render it as a pending row even before the chain record
      // exists. The proposer's record only gets written when the
      // confirmer confirms (via completeSessionExchange), which can
      // be seconds away. Until then, pendingProposal IS the row.
      var pSnap = null;
      try {
        pSnap = typeof sessionPartner.thread_snapshot === 'string'
          ? JSON.parse(sessionPartner.thread_snapshot)
          : sessionPartner.thread_snapshot;
      } catch(_) {}
      state.pendingProposal._partnerName = (pSnap && pSnap._name) || '';
      state.pendingProposal._partnerFp = sessionPartner.fingerprint || '';
      state.pendingProposal._submittedAt = Date.now();
      try { localStorage.setItem('hcp_dev_pending_proposal', JSON.stringify(state.pendingProposal)); } catch(_) {}

      // Send the proposal to the witness server and start the
      // confirmation poll (handled inside submitSessionProposal).
      sendSessionProposal();

      // Screens 7 and 8 (ruled Oct 1): stay in the modal on the wait
      // layout; the confirmation plays the arrow here. Not now on that
      // screen closes the modal only (closeModal), as the closeModal
      // call this replaced did, so the session and the poll stay alive.
      showExStep('rv');
      exRenderRV('wait');
      refreshHome();
      return;

      // Modal closes directly. We deliberately do NOT call
      // closeExchange() here -- that would clear state.pendingProposal
      // and call cleanupSession (which stops the poll), both of which
      // would defeat the new flow. The session stays alive in the
      // background; when completeSessionExchange runs after the
      // confirmer confirms, it writes the proposer's record and
      // closeExchange (called from writeSessionRecord) clears
      // pendingProposal -- the row transitions from "pending
      // confirmation" to a settled chain record.
      closeModal('exchange');
      refreshHome();
      // Route to Home so the In flight pending-proposal card is in
      // view immediately. Same reason as the closeExchange case:
      // without this, a proposer who started the exchange from
      // another tab stays there and doesn't see the pending row.
      try { if (typeof switchTab === 'function' && activeTab !== 'home') switchTab('home'); } catch(_) {}
      return;
    }

    showExStep('transport');
  }

  function selectTransport(method) {
    state.proposalPath = method;
    if (method === 'pair') {
      // If server is available, use session flow (single-sided proposal)
      // If no server, fall back to dual-entry pair codes
      const witnessUrl = getWitnessUrl();
      if (witnessUrl) {
        startSessionAsProposer();
      } else {
        toast('Pairing with codes needs a secure connection. Use scan or message instead.');
      }
      return;
    }
    // Show appropriate view in the proposal step
    document.getElementById('pv-inperson').style.display = method === 'inperson' ? 'block' : 'none';
    document.getElementById('pv-message').style.display = method === 'message' ? 'block' : 'none';
    document.getElementById('ex-proposal-status').textContent = method === 'inperson' ? 'Show this to the other person' : 'Send to the other person';
    showExStep('proposal');
  }

  function switchTransport() {
    const newMethod = state.proposalPath === 'inperson' ? 'message' : 'inperson';
    state.proposalPath = newMethod;
    document.getElementById('pv-inperson').style.display = newMethod === 'inperson' ? 'block' : 'none';
    document.getElementById('pv-message').style.display = newMethod === 'message' ? 'block' : 'none';
    document.getElementById('ex-proposal-status').textContent = newMethod === 'inperson' ? 'Show this to the other person' : 'Send to the other person';
  }

  // === PAIRING CODE EXCHANGE ===
  // The absolute floor of the protocol: both people fill out their own side,
  // exchange short codes verbally, and the server matches them later.
  // No data transfer between phones. No QR, no camera, no Bluetooth.

  const PAIR_CHARS = 'ACDEFGHJKMNPQRTUVWXYZ'; // letters only, no O/I/L/S/B — language-proof
  let pairPollTimer = null;

  function generatePairCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const code = Array.from(bytes).map(b => PAIR_CHARS[b % PAIR_CHARS.length]).join('');
    state.pairCode = code;
    document.getElementById('pair-my-code').textContent = code;
    document.getElementById('pair-their-code').value = '';
    document.getElementById('pair-status').style.display = 'none';
  }

  function pairCodeInput(el) {
    // Only accept characters from the generation alphabet — reject 0, O, 1, I, L, 5, S, 8, B
    el.value = el.value.toUpperCase().replace(/[^ACDEFGHJKMNPQRTUVWXYZ]/g, '').substring(0, 4);
  }

  async function submitPairCode() {
    const theirCode = (document.getElementById('pair-their-code').value || '').trim().toUpperCase();
    if (!theirCode || theirCode.length !== 4) {
      toast('Enter their 4-character code');
      return;
    }
    if (theirCode === state.pairCode) {
      toast('That\'s your own code');
      return;
    }

    const pp = state.pendingProposal;
    if (!pp) { toast('No pending proposal'); return; }

    // Build pair half
    const pairHalf = {
      my_code: state.pairCode,
      their_code: theirCode,
      value: pp.details.value,
      direction: pp.details.energyState,
      description: pp.details.description,
      category: pp.details.category || '',
      duration: pp.details.duration || 0,
      public_key: mySigningKeyJwk(),
      fingerprint: state.fingerprint,
      timestamp: new Date().toISOString(),
      city: pp.city || '',
      state_field: pp.state_field || '',
      device_ts: Date.now(),
      device_hash: _cachedDeviceHash,
    };

    // Store locally for persistence
    state.pendingPair = pairHalf;
    localStorage.setItem('hcp_dev_pending_pair', JSON.stringify(pairHalf));

    // Update pending item
    const pending = loadPending();
    const matchIdx = pending.findIndex(p => p.role === 'initiator' && p.description === pp.details.description);
    if (matchIdx >= 0) {
      pending[matchIdx].pairCode = state.pairCode;
      pending[matchIdx].transport = 'pair';
      savePending(pending);
    }

    // Show resolving status
    const statusEl = document.getElementById('pair-status');
    statusEl.style.display = 'block';
    statusEl.className = 'pair-status resolving';
    document.getElementById('pair-status-icon').innerHTML = '<svg class="icon icon-md"><use href="#icon-hourglass"/></svg>';

    // Try to upload to server
    const uploaded = await uploadPairHalf(pairHalf);
    if (uploaded) {
      document.getElementById('pair-status-text').textContent =
        'Your half is submitted. Waiting for theirs to arrive. You can close this — it will resolve in the background.';
      startPairPoll();
    } else {
      document.getElementById('pair-status-text').textContent =
        'No server available right now. Your half is saved. When your phone connects to a server, it will be uploaded and matched automatically.';
    }

    toast('Paired — codes exchanged');
  }

  async function uploadPairHalf(half) {
    // v2.134.0 (security tenet gate): a pair half carries the terms in clear, so it is never
    // sent to a witness. Pair-with-codes is withdrawn until it has a sealed design.
    console.log('[pair] Upload refused: pair halves are not sealed');
    return false;
    const url = getWitnessUrl();
    if (!url) return false;
    try {
      const resp = await serverFetch(url + '/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(half),
      });
      return resp.ok;
    } catch(e) {
      return false;
    }
  }

  function startPairPoll() {
    stopPairPoll();
    if (!getWitnessUrl() || !state.pendingPair) return;
    const myCode = state.pendingPair.my_code;

    let attempts = 0;
    pairPollTimer = setInterval(async () => {
      attempts++;
      if (attempts > 240) { // Stop after ~60 minutes (15s intervals)
        stopPairPoll();
        return;
      }
      const result = await checkPairResolution(myCode);
      if (result) {
        stopPairPoll();
        completePairExchange(result);
      }
    }, 15000); // Every 15 seconds

    // Immediate first check
    setTimeout(async () => {
      const result = await checkPairResolution(myCode);
      if (result) { stopPairPoll(); completePairExchange(result); }
    }, 3000);
  }

  function stopPairPoll() {
    if (pairPollTimer) { clearInterval(pairPollTimer); pairPollTimer = null; }
  }

  async function checkPairResolution(myCode) {
    const url = getWitnessUrl();
    if (!url) return null;
    try {
      const resp = await serverFetch(url + '/pair/check/' + myCode);
      if (resp.status === 404) return null; // Not yet matched
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data.resolved) return data;
      return null;
    } catch(e) {
      return null;
    }
  }

  async function completePairExchange(resolution) {
    // Server matched both halves -- resolution contains the other party's public key
    const half = state.pendingPair;
    if (!half) return;

    const counterpartyPub = resolution.counterparty_key;
    const counterpartyFp = resolution.counterparty_fp;

    if (resolution.status === 'mismatch') {
      // Values didn't match or directions weren't complementary
      const statusEl = document.getElementById('pair-status');
      if (statusEl) {
        statusEl.className = 'pair-status mismatch';
        document.getElementById('pair-status-icon').innerHTML = '<svg class="icon icon-md"><use href="#icon-warning"/></svg>';
        document.getElementById('pair-status-text').textContent =
          'The other person\'s values didn\'t match yours. The exchange is unresolved. You may want to discuss and try again.';
      }
      toast('Values didn\'t match');
      return;
    }

    // Build record
    const record = HCP.createRecord({
      type: 'exchange',
      value: half.value,
      energyState: half.direction,
      counterparty: counterpartyFp,
      description: half.description,
      category: half.category || undefined,
      duration: half.duration || undefined,
      city: half.city || undefined,
      state: half.state_field || undefined,
      counterpartyDeviceHash: resolution.counterparty_device_hash || undefined,
    });

    // Capture sensor data
    try {
      var snap = await captureSensor();
      if (snap.geo) record.geo = snap.geo;
      if (snap.device) record.device = snap.device;
      if (snap.sensorHash) record.sensorHash = snap.sensorHash;
      record.pohSnapshot = {
        signalHash: snap.signalHash,
        networkHash: snap.networkHash,
        webglHash: snap.webglHash,
        canvasHash: snap.canvasHash,
        batteryState: snap.batteryState,
        capabilityMask: snap.capabilityMask,
        capturedAt: snap.timestamp
      };
    } catch(sensorErr) {
      console.log('[sensor] Capture failed:', sensorErr.message);
    }

    // --- Integrity fields ---
    record.exchangePath = HCP.EXCHANGE_PATHS.QR;
    record.connectivityAvailable = navigator.onLine;

    try {
      var ep = await HCP.chainEntropyPrev(state.chain);
      if (ep) record.entropyPrev = ep;
    } catch(epErr) {}

    // Clock skew from counterparty's device_ts (when server passes it through)
    if (typeof resolution.counterparty_device_ts === 'number') {
      record.clockSkew = Date.now() - resolution.counterparty_device_ts;
    }

    try {
      var mr = await HCP.chainMerkleRoot(state.chain);
      if (mr) record.chainMerkleRoot = mr;
    } catch(mrErr) {}

    // Write to chain
    await appendRecord(record);
    save();

    // Witness attestation
    submitWitness(record, counterpartyPub);

    // Clean up
    state.pendingPair = null;
    localStorage.removeItem('hcp_dev_pending_pair');

    // Remove from pending list
    const pending = loadPending();
    const idx = pending.findIndex(p => p.transport === 'pair' && p.pairCode === half.my_code);
    if (idx >= 0) { pending.splice(idx, 1); savePending(pending); }

    // Show success
    const statusEl = document.getElementById('pair-status');
    if (statusEl) {
      statusEl.className = 'pair-status resolved';
      document.getElementById('pair-status-icon').innerHTML = '<svg class="icon icon-md"><use href="#icon-check"/></svg>';
      document.getElementById('pair-status-text').textContent =
        'Exchange resolved. Both chains are written.';
    }

    // If we're still on the pair step, show done
    state.doneDetails = {
      partner: '',
      direction: half.direction === 'provided' ? 'You provided' : 'You received',
      description: half.description || '',
      category: half.category || '',
      value: half.value,
      witnessed: true
    };
    state.doneSummary = (half.direction === 'provided' ? 'Provided' : 'Received') + ': ' + half.description + ' -- ' + half.value + ' units';
    exRenderDoneCard();
    showExStep('done');

    refreshHome();
    toast('Exchange complete');
  }

  // On app init, check for pending pair uploads
  function resumePendingPair() {
    const saved = localStorage.getItem('hcp_dev_pending_pair');
    if (!saved) return;
    try {
      state.pendingPair = JSON.parse(saved);
      // Try upload if we have a server
      if (getWitnessUrl()) {
        uploadPairHalf(state.pendingPair).then(ok => {
          if (ok) {
            startPairPoll();
          }
        });
      }
    } catch(e) { localStorage.removeItem('hcp_dev_pending_pair'); }
  }


  // === SESSION EXCHANGE ===
  // An ephemeral pipe between two phones, opened by pairing codes.
  // Carries: thread snapshots, proposals, confirmations.
  // The server is just a relay — it never interprets the data.
  //
  // Invite pipeline: a session introduced by a pipe lives on the pipe's
  // host witness, which may differ from the device's default (the cargo
  // names the host so both phones agree). sessionWitnessUrl overrides
  // the default for the lifetime of one session; cleanupSession resets
  // it. Manual-code sessions never set it, so nothing changes for them.
  let sessionWitnessUrl = null;
  function getSessionWitnessUrl() { return sessionWitnessUrl || getWitnessUrl(); }

  let sessionPollTimer = null;
  let sessionRole = null; // 'proposer' or 'confirmer'
  let _pollBusy = false; // re-entry guard for async poll callback
  let _sessionWritten = false; // write-once guard per session exchange
  let sessionCode = null;
  let sessionTheirCode = null;
  let sessionPartner = null;
  // v2.107.0 (Step 3b): the key this device signs with. An attached device holds
  // its own device key; the chain's root key (state.publicKeyJwk) stays its identity.
  function mySigningKeyJwk() { return state.devicePublicKeyJwk || state.publicKeyJwk; }

  // --- Session key agreement (v2.137.0, Oct 13 2026, outside scrutiny finding 1) ---
  // Every join carries a fresh session key signed by this device's signing key over
  // the codes and fingerprint; the sealed channel key is derived from the whole
  // handshake transcript (see HCP.deriveSessionKey). The other side's key must
  // belong to its fingerprint (directly, or through a device proof that arrives
  // sealed) before this phone shares anything about the person. No fallback to the
  // old unsigned agreement: an older app on the other side is refused.
  var _sessKeys = {}; // my code -> this session's keys and transcript half
  async function sessJoinBody(myCode, theirCode, fp, signPub, signPriv, commit) {
    var k = await HCP.makeSessionKey();
    var sig = await HCP.signSessionKey(myCode, theirCode, fp, k.pub, signPriv);
    _sessKeys[myCode] = { pub: k.pub, priv: k.priv, sig: sig, signPub: signPub, fp: fp, theirCode: theirCode, commit: !!commit, revealed: false };
    // v2.140.0, the mark (batch three): the exchange path joins with a commitment to the
    // key (a hash) and reveals the key only after the other side has joined, so a witness
    // cannot grind either side's key toward a chosen mark. Sync and attach keep the plain
    // join: strict binding (the key must be the fingerprint) already rules out a substitute.
    if (commit) return { my_code: myCode, their_code: theirCode, fingerprint: fp, public_key: signPub, session_commit: await HCP.commitSessionKey(myCode, theirCode, fp, k.pub) };
    return { my_code: myCode, their_code: theirCode, fingerprint: fp, public_key: signPub, session_key: k.pub, session_sig: sig };
  }
  // The reveal, once per session, only after the partner's row (its commitment) is seen.
  // Idempotent on the witness; the phone sends it once and does not wait on the answer here.
  async function sessReveal(myCode) {
    var me = _sessKeys[myCode]; if (!me || !me.commit || me.revealed) return;
    me.revealed = true;
    try {
      var url = getSessionWitnessUrl();
      var r = await serverFetch(url + '/session/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ my_code: myCode, session_key: me.pub, session_sig: me.sig }) });
      if (!r.ok) { me.revealed = false; console.log('[sess] reveal refused: ' + r.status); return; }
      var j = await r.json(); if (!j.revealed) me.revealed = false; // waiting: try again on the next poll
      console.log('[sess] reveal ' + (j.revealed ? 'accepted' : 'waiting'));
    } catch (e) { me.revealed = false; console.log('[sess] reveal failed:', e.message); }
  }
  // What a connected poll says on the exchange path (v2.140.0). Returns 'older' (the
  // other side joined without a commitment), 'waiting' (committed, key not yet revealed)
  // or 'ready' (key and commitment both in).
  function sessPartnerStage(partner) {
    if (!partner || !partner.session_commit) return 'older';
    return partner.session_key ? 'ready' : 'waiting';
  }
  // strict: the partner key must be the fingerprint itself (sync, attach). Otherwise a
  // key that is not the fingerprint is allowed in while its device proof is awaited,
  // and nothing about the person is sent until that proof verifies.
  async function sessEstablish(myCode, partner, strict) {
    var me = _sessKeys[myCode]; if (!me) return { ok: false, reason: 'no session key for code ' + myCode };
    if (me.commit) {
      var cv = await HCP.verifySessionCommit(partner, myCode, me.theirCode);
      if (!cv.ok) return { ok: false, reason: cv.error, old: cv.error === 'no commitment' };
    }
    var v = await HCP.verifySessionKey(partner, myCode, me.theirCode);
    if (!v.ok) return { ok: false, reason: v.error, old: v.error === 'no session key' };
    var bind = await HCP.verifyKeyBinding(partner.fingerprint, partner.public_key, null);
    if (!bind.ok && (strict || bind.mode !== 'unbound')) return { ok: false, reason: 'key does not belong to the fingerprint (' + bind.mode + ')' };
    var tr = { myCode: myCode, theirCode: me.theirCode, myFp: me.fp, theirFp: partner.fingerprint, mySignPub: me.signPub, theirSignPub: partner.public_key, mySkPub: me.pub, theirSkPub: partner.session_key };
    var key = await HCP.deriveSessionKey(me.priv, partner.session_key, tr);
    var sid = await HCP.sessionId(tr);
    console.log('[sess] established with ' + String(partner.fingerprint).slice(0, 12) + ', binding ' + (bind.ok ? bind.mode : 'awaiting proof'));
    return { ok: true, key: key, sid: sid, bind: bind, verified: bind.ok };
  }
  function sessFailMsg(est) { return est && est.old ? 'The other device is running an older HEP. Update it there and try again.' : 'The connection did not check out. Nothing was shared. Try again, or try another witness.'; }
  // The partner's device proof, from its sealed hello or snapshot.
  async function sessVerifyProof(partner, proof) {
    var r = await HCP.verifyKeyBinding(partner.fingerprint, partner.public_key, proof || null);
    console.log('[sess] device proof ' + (r.ok ? 'ok (' + r.mode + ')' : 'FAILED: ' + r.mode + (r.error ? ', ' + r.error : '')) + ', ' + String(partner.fingerprint).slice(0, 12));
    return r.ok;
  }
  // The paperwork an attached device carries so the other phone can see that its
  // device key speaks for the chain: root key, parent record, the certificate for
  // this key (the latest one, if repeated attach attempts left several). Synchronous,
  // read from the chain, never awaited on the propose/confirm path.
  function buildDeviceProof() {
    try {
      var dk = state.devicePublicKeyJwk;
      if (!dk || !state.publicKeyJwk) return null;
      var parent = null, device = null;
      for (var i = 0; i < state.chain.length; i++) {
        var r = state.chain[i];
        if (r.type === HCP.RECORD_TYPE_PARENT && !parent) parent = r;
        if (r.type === HCP.RECORD_TYPE_DEVICE && r.deviceKey && r.deviceKey.x === dk.x && r.deviceKey.y === dk.y) device = r;
      }
      if (!parent || !device) { console.log('[bind] no paperwork on this device (parent ' + !!parent + ', certificate ' + !!device + ')'); return null; }
      var rk = state.publicKeyJwk;
      return { root: { crv: rk.crv, kty: rk.kty, x: rk.x, y: rk.y }, parent: parent, device: device };
    } catch (e) { console.log('[bind] proof build failed:', e.message); return null; }
  }
  // Step 3b (v2.103.0): does the partner's key speak for the fingerprint they
  // claim? Fire and forget, log only, once per partner key. Never awaited.
  // v2.107.0: the paperwork (device_proof) travels in the encrypted snapshot, which
  // arrives after the partner first appears. A key that is not the fingerprint is
  // therefore checked again when the snapshot lands, not marked done on first sight.
  var bindLogged = {};
  // Same-owner rule (v2.108.0, protocol): the other side is this same chain
  // (same root fingerprint) or shows the same parent key. Checked on first sight
  // of the partner and again when their snapshot lands with its _parentFp.
  function exSelfGuard(p) {
    try {
      if (!p || !p.fingerprint || p._self) return !!(p && p._self);
      var ts = p.thread_snapshot;
      if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch (_) { ts = null; } }
      var theirs = { fp: p.fingerprint, parentFp: (ts && typeof ts._parentFp === 'string') ? ts._parentFp : null };
      var mine = { fp: state.fingerprint, parentFp: state.myParentFp || null };
      if (!HCP.sameOwner(mine, theirs)) return false;
      p._self = true;
      console.log('[self] partner is this same chain (' + (theirs.fp === mine.fp ? 'same root' : 'same parent') + '); ending the exchange');
      try { exStopConnectPoll(); } catch (_) {}
      exShowEnded('self');
      return true;
    } catch (e) { console.log('[self] check failed:', e.message); return false; }
  }
  function logPartnerBinding(p) {
    try {
      if (exSelfGuard(p)) return;
      if (!p || !p.public_key || !p.fingerprint) return;
      var k = p.fingerprint + ':' + (p.public_key.x || '');
      if (bindLogged[k]) return;
      var ts = p.thread_snapshot;
      if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch (_) { ts = null; } }
      var proof = (ts && ts.device_proof) || null;
      var snapIn = !!(ts && typeof ts === 'object');
      HCP.verifyKeyBinding(p.fingerprint, p.public_key, proof).then(function(r) {
        if (!r.ok && r.mode === 'unbound' && !snapIn) { console.log('[bind] key is not the fingerprint; waiting for the snapshot, ' + p.fingerprint.substring(0, 12)); return; }
        if (bindLogged[k]) return; bindLogged[k] = true;
        if (sessionPartner && sessionPartner.fingerprint === p.fingerprint) sessionPartner._bind = r;
        console.log('[bind] ' + (r.ok ? (r.mode === 'device' ? 'device proof ok' : 'key matches fingerprint') : 'UNBOUND (observe only): ' + r.mode + (r.error ? ', ' + r.error : '')) + ', ' + p.fingerprint.substring(0, 12));
      }).catch(function(e) { console.log('[bind] check failed:', e.message); });
    } catch (e) { console.log('[bind] check failed:', e.message); }
  }
  let sessionProposal = null;
  // Step 0 countersignature (v2.100.0): the act hash both phones compute for
  // this session and the other person's signature over it. Cleared with the session.
  let sessionActHash = null;
  let sessionCpActSig = null;
  let sessionActiveTab = 'texture';
  let sessionSharedKey = null; // ECDH-derived AES key for encrypted relay
  let sessionSid = null; // v2.138.0: session id (hash of the handshake transcript), signed into sealed snapshots
  let sessionSASHash = null; // 16-byte SAS hash for automatic collision detection
  let _snapshotPollTimer = null;

  // === LAYER 2: Protocol State Machine ===
  // Enforces expected message sequence, type, and size on session data.
  // Any violation triggers silent session drop.
  let sessionExpectedState = null; // null | 'awaiting_connection' | 'connected' | 'awaiting_proposal' | 'awaiting_confirmation' | 'done'
  const SESSION_MAX_RESPONSE_SIZE = 500000; // 500KB max for any poll response
  const SESSION_MAX_PROPOSAL_SIZE = 100000; // 100KB max for proposal data
  const SESSION_MAX_SNAPSHOT_SIZE = 100000; // 100KB max for thread snapshot

  // === LAYER 3: Nonce-Bound Integrity Hash ===
  // Random nonce bound to proposal payload, retained on device, verified on return.
  let sessionProposalNonce = null; // hex string of random nonce sent with proposal
  let sessionMyBackups = null; // hop close rendezvous: the backup witnesses this phone named (sealed)
  let sessionProposalIntegrityHash = null; // hash(nonce + payload fields)

  function sessionSetState(newState) {
    console.log('[state-machine] ' + (sessionExpectedState || 'null') + ' -> ' + newState);
    sessionExpectedState = newState;
  }

  function sessionValidateResponse(data, rawSize) {
    // Size check on raw response
    if (rawSize > SESSION_MAX_RESPONSE_SIZE) {
      console.warn('[state-machine] Response too large: ' + rawSize + ' bytes');
      return { valid: false, reason: 'response_too_large' };
    }

    // State-specific validation
    if (sessionExpectedState === 'awaiting_connection') {
      // Should only see connection status, no proposal
      if (data.proposal && data.proposal.status) {
        console.warn('[state-machine] Unexpected proposal in awaiting_connection state');
        return { valid: false, reason: 'unexpected_proposal' };
      }
      return { valid: true };
    }

    if (sessionExpectedState === 'connected' || sessionExpectedState === 'awaiting_proposal') {
      // Proposal allowed only with status 'pending' for confirmer
      if (data.proposal) {
        var propSize = JSON.stringify(data.proposal).length;
        if (propSize > SESSION_MAX_PROPOSAL_SIZE) {
          console.warn('[state-machine] Proposal too large: ' + propSize + ' bytes');
          return { valid: false, reason: 'proposal_too_large' };
        }
        if (data.proposal.status && data.proposal.status !== 'pending' && data.proposal.status !== 'confirmed' && data.proposal.status !== 'rejected') {
          console.warn('[state-machine] Invalid proposal status: ' + data.proposal.status);
          return { valid: false, reason: 'invalid_proposal_status' };
        }
      }
      return { valid: true };
    }

    if (sessionExpectedState === 'awaiting_confirmation') {
      // Only expect proposal with status confirmed or rejected
      if (data.proposal && data.proposal.status) {
        if (data.proposal.status !== 'pending' && data.proposal.status !== 'confirmed' && data.proposal.status !== 'rejected') {
          console.warn('[state-machine] Invalid proposal status: ' + data.proposal.status);
          return { valid: false, reason: 'invalid_proposal_status' };
        }
      }
      return { valid: true };
    }

    if (sessionExpectedState === 'done') {
      // No further messages expected
      return { valid: true };
    }

    // Default: allow (state machine not yet active for this session)
    return { valid: true };
  }

  function sessionViolation(reason, msg) {
    console.error('[state-machine] VIOLATION: ' + reason + ' -- dropping session');
    // Layer 4: Record failure against current server
    var url = getSessionWitnessUrl() || getWitnessUrl();
    if (url) recordServerFailure(url, reason);
    // v2.138.0: a failed integrity check (a swapped or unsigned key, a packet that will not
    // open, a sealed message from the wrong chain or session) quarantines that witness on this
    // phone: no attestations or invites through it. An older app on the other side is not counted.
    if (url && /^(session: (?!no session key)|sealed|partner key)/.test(reason)) recordServerIntegrityFailure(url, reason);
    toast(msg || 'Connection issue -- please try again');
    cleanupSession();
    exFlowActive = false;
    closeModal('exchange');
  }

  // === OPTION B: Encrypted thread snapshot helpers ===

  // Build thread snapshot for sharing (used by both session and ex-flow)
  function buildSnapshotForSharing(extras) {
    var threadSnap = null;
    try {
      if (state.chain.length > 0) {
        threadSnap = HCP.chainSnapshot(state.chain);
      } else {
        threadSnap = { n: 0, d: 0, g: 0, r: 0, cats: {}, words: {}, time: {}, stab: {}, t0: null, t1: null };
      }
    } catch(snapErr) {
      console.error('[session] Thread snapshot build failed:', snapErr);
      try {
        var fbDensity = 0;
        try { fbDensity = +HCP.chainDensity(state.chain).toFixed(1); } catch(de) {}
        var fbEx = state.chain.filter(function(r) { return HCP.isAct(r) && HCP.isFinal(r); }); // Waiting counts for nothing (Oct 16)
        threadSnap = {
          n: fbEx.length,
          g: fbEx.filter(function(r){ return r.energyState === 'provided'; }).length,
          r: fbEx.filter(function(r){ return r.energyState === 'received'; }).length,
          d: fbDensity,
          cats: {}, words: {}, time: {}, stab: {},
          t0: state.chain[0] ? state.chain[0].timestamp : null,
          t1: state.chain[state.chain.length-1] ? state.chain[state.chain.length-1].timestamp : null
        };
      } catch(e2) {}
    }
    if (threadSnap && state.declarations) {
      threadSnap.range = {
        simpleVal: state.declarations.rangeSimpleVal || 0,
        complexVal: state.declarations.rangeComplexVal || 0,
        dailyVal: state.declarations.rangeDailyVal || 0,
        valTags: {
          simple: state.declarations.valTagsSimple || [],
          complex: state.declarations.valTagsComplex || [],
          daily: state.declarations.valTagsDaily || []
        }
      };
      threadSnap._name = state.declarations.name || '';
      var genesisRec = state.chain.find(function(r) { return r.type === HCP.RECORD_TYPE_GENESIS && r.photoData; });
      if (genesisRec) { threadSnap._genesisPhoto = genesisRec.photoData; threadSnap._genesisPhotoTs = genesisRec.timestamp || null; }
      // v2.133.0 (Michael, Oct 13): the photo check. The current photo travels in the
      // snapshot beside the first one, so the other person can compare both to the face in
      // front of them from the chain read on. Inside the encrypted snapshot only.
      if (state.declarations.photo) { threadSnap._photo = state.declarations.photo; threadSnap._photoTs = state.declarations.photoDate || null; }
    }
    if (extras && threadSnap) {
      Object.keys(extras).forEach(function(k) { threadSnap[k] = extras[k]; });
    }
    if (threadSnap && state.myParentFp) threadSnap._parentFp = state.myParentFp;
    if (threadSnap && state.devicePublicKeyJwk) {
      var dp = buildDeviceProof();
      if (dp) threadSnap.device_proof = dp;
    }
    // Attach counterparty-visible POH verdict. Computed on this device using
    // this device's capabilities and this chain's records — the same POH.rollup
    // the Standing tab renders for the owner. Broadcast-safe (no raw capture
    // data, no function refs). Receiver renders through renderPOHVerdict with
    // the verdict inlined, looks up copy/visualize from their own registry.
    try {
      if (state.chain && state.chain.length > 0 && typeof POH !== 'undefined' && POH.rollupForBroadcast) {
        var caps = null;
        try { caps = pohDeviceCapabilities(); } catch(ce) {}
        var broadcastVerdict = POH.rollupForBroadcast({
          chain: state.chain,
          deviceCapabilities: caps
        });
        if (broadcastVerdict) threadSnap.pohVerdict = broadcastVerdict;
      }
    } catch(pe) {
      console.log('[session] POH verdict build for broadcast failed:', pe.message);
    }
    return threadSnap;
  }

  // Encrypt and send snapshot via POST /session/:code/thread
  async function sendEncryptedSnapshot(extras) {
    if (!sessionSharedKey || !sessionCode) return;
    var url = getSessionWitnessUrl();
    if (!url) return;
    var snap = buildSnapshotForSharing(extras);
    if (!snap) return;
    try {
      // v2.138.0: signed to this session (from, to, session id) so a witness posing as
      // someone cannot pass along another person's real snapshot as its own.
      snap = await HCP.signSealed(snap, state.fingerprint, sessionPartner.fingerprint, sessionSid, state.privateKeyJwk);
      var encrypted = await HCP.encryptRelayPayload(snap, sessionSharedKey);
      await serverFetch(url + '/session/' + sessionCode + '/thread', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ encrypted_snapshot: encrypted })
      });
      console.log('[session] Encrypted snapshot sent');
    } catch(e) {
      console.error('[session] Failed to send encrypted snapshot:', e);
    }
  }

  // Poll for partner's encrypted snapshot, decrypt when found
  var _snapshotSeen = null;
  function exSendSnapshotIfVerified() {
    if (!sessionPartner || !sessionSharedKey) return;
    if (sessionPartner._verified) {
      if (!sessionPartner._ourSnapshotSent) { sessionPartner._ourSnapshotSent = true; sendEncryptedSnapshot(sessionPartner._extras || {}); }
    } else if (state.devicePublicKeyJwk && !sessionPartner._helloSent) {
      // Both sides may be attached devices; the hello carries only this device's paperwork.
      sessionPartner._helloSent = true;
      sendSealed({ t: 'proof-hello', device_proof: buildDeviceProof() });
    }
  }
  async function sendSealed(obj) {
    var url = getSessionWitnessUrl(); if (!url || !sessionCode || !sessionSharedKey) return;
    try {
      obj = await HCP.signSealed(obj, state.fingerprint, sessionPartner.fingerprint, sessionSid, state.privateKeyJwk);
      var enc = await HCP.encryptRelayPayload(obj, sessionSharedKey);
      await serverFetch(url + '/session/' + sessionCode + '/thread', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ encrypted_snapshot: enc }) });
      console.log('[session] sealed ' + obj.t + ' sent');
    } catch (e) { console.error('[session] sealed send failed:', e); }
  }
  function startSnapshotPoll(onReceived) {
    stopSnapshotPoll();
    _snapshotSeen = null;
    var url = getSessionWitnessUrl();
    if (!url || !sessionCode) return;
    var attempts = 0;
    function doCheck() {
      if (!sessionSharedKey) return;
      serverFetch(url + '/session/' + sessionCode).then(function(resp) {
        if (!resp.ok) return;
        return resp.json();
      }).then(function(data) {
        if (!data || !data.partner) return;
        if (data.partner.encrypted_snapshot && sessionSharedKey && data.partner.encrypted_snapshot !== _snapshotSeen) {
          _snapshotSeen = data.partner.encrypted_snapshot;
          HCP.decryptRelayPayload(data.partner.encrypted_snapshot, sessionSharedKey).then(async function(decrypted) {
            // v2.138.0: the sealed message must be signed by the partner's key, from the
            // partner's chain, to this chain, in this session.
            var vs = await HCP.verifySealed(decrypted, sessionPartner.fingerprint, state.fingerprint, sessionSid, sessionPartner.public_key);
            if (!vs.ok) {
              stopSnapshotPoll(); console.log('[sess] sealed message refused: ' + vs.error);
              // An unsigned snapshot comes from an app before v2.138.0: ask for an update, do not blame the witness.
              if (vs.error === 'unsigned') { sessionViolation('older app: unsigned snapshot', sessFailMsg({ old: true })); return; }
              sessionViolation('sealed message ' + vs.error, sessFailMsg(null)); return;
            }
            // v2.137.0: a key that is not the fingerprint must prove itself before anything
            // about this person goes out. The proof rides in a sealed hello or in the snapshot.
            if (decrypted && decrypted.t === 'close') { closeIncoming(decrypted); return; } // v2.157.0: a receipt from a reconnect, not the snapshot; keep polling
            if (decrypted && decrypted.t === 'proof-hello') {
              if (!sessionPartner._verified) {
                if (!await sessVerifyProof(sessionPartner, decrypted.device_proof)) { stopSnapshotPoll(); sessionViolation('partner key unproven', sessFailMsg(null)); return; }
                sessionPartner._verified = true; exSendSnapshotIfVerified();
              }
              return; // keep polling for the snapshot
            }
            if (!sessionPartner._verified) {
              if (!await sessVerifyProof(sessionPartner, decrypted && decrypted.device_proof)) { stopSnapshotPoll(); sessionViolation('partner key unproven', sessFailMsg(null)); return; }
              sessionPartner._verified = true; exSendSnapshotIfVerified();
            }
            stopSnapshotPoll();
            sessionPartner.thread_snapshot = decrypted;
            sessionPartner._snapshotDecrypted = true;
            console.log('[session] Partner snapshot decrypted');
            logPartnerBinding(sessionPartner);
            if (onReceived) onReceived(decrypted);
          }).catch(function(de) {
            // v2.138.0: both phones derive the key from the same handshake; a packet that will
            // not open means the handshake was changed in transit. Stop, and count it against the witness.
            console.error('[session] Decrypt partner snapshot failed:', de);
            stopSnapshotPoll(); sessionViolation('sealed packet would not open', sessFailMsg(null));
          });
        }
      }).catch(function(e) {});
    }
    _snapshotPollTimer = setInterval(function() {
      attempts++;
      if (attempts > 40) { stopSnapshotPoll(); return; } // 2 min at 3s
      doCheck();
    }, 3000);
    setTimeout(doCheck, 1000); // immediate first check
  }

  function stopSnapshotPoll() {
    if (_snapshotPollTimer) { clearInterval(_snapshotPollTimer); _snapshotPollTimer = null; }
  }

  // Re-render session connected view when snapshot arrives
  function refreshSessionThreadView() {
    var ts = sessionPartner ? sessionPartner.thread_snapshot : null;
    var content = document.getElementById('session-content');
    if (!content) return;
    var tabBody = document.getElementById('sess-tab-body');
    // If tab body exists, just update tab content
    if (tabBody) {
      tabBody.innerHTML = renderSessionTabContent(sessionActiveTab);
      return;
    }
    // Otherwise re-render connected view
    if (sessionPartner) onSessionConnected();
  }

  function coopReceiveProposal() {
    closeModal('cooperate');
    openExchange();
    document.getElementById('exchange-header').textContent = 'Receive a proposal';
    sessionRole = 'confirmer';
    generateSessionCode();
    showExStep('session');
    document.getElementById('session-status-line').textContent = 'Exchange codes to connect';
    document.getElementById('session-code-input').style.display = '';
    const btn = document.getElementById('session-connect-btn');
    btn.style.display = '';
    btn.textContent = 'Connect';
    btn.disabled = false;
    document.getElementById('session-content').style.display = 'none';
    document.getElementById('session-content').innerHTML = '';
  }

  function startSessionAsProposer() {
    sessionRole = 'proposer';
    generateSessionCode();
    showExStep('session');
    document.getElementById('session-status-line').textContent = 'Exchange codes to connect';
    document.getElementById('session-code-input').style.display = '';
    const btn = document.getElementById('session-connect-btn');
    btn.style.display = '';
    btn.textContent = 'Connect';
    btn.disabled = false;
    document.getElementById('session-content').style.display = 'none';
    document.getElementById('session-content').innerHTML = '';
  }

  function generateSessionCode() {
    sessionWitnessUrl = null; // manual-code sessions always use the default witness
    _sessionWritten = false; // reset for new session
    _pollBusy = false;
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    sessionCode = Array.from(bytes).map(b => PAIR_CHARS[b % PAIR_CHARS.length]).join('');
    document.getElementById('session-my-code').textContent = sessionCode;
    document.getElementById('session-their-code').value = '';
  }

  function sessionCodeInput(el) {
    el.value = el.value.toUpperCase().replace(/[^ACDEFGHJKMNPQRTUVWXYZ]/g, '').substring(0, 4);
  }

  async function sessionConnect() {
    // Immediate visual feedback
    const btn = document.getElementById('session-connect-btn');
    if (btn) { btn.textContent = 'Connecting...'; btn.disabled = true; }

    try {
      const rawVal = document.getElementById('session-their-code').value;
      const theirCode = (rawVal || '').trim().toUpperCase();
      document.getElementById('session-status-line').textContent = 'Connecting...';

      if (!theirCode || theirCode.length !== 4) {
        toast('Enter their 4-character code (got ' + theirCode.length + ')');
        if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
        return;
      }
      if (theirCode === sessionCode) {
        toast("That's your own code");
        if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
        return;
      }

      const url = getSessionWitnessUrl();
      if (!url) {
        toast('No server available');
        if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
        return;
      }

      sessionTheirCode = theirCode;

      // Hide input, show connecting
      document.getElementById('session-code-input').style.display = 'none';
      document.getElementById('session-status-line').textContent = 'Connecting to server...';


      const resp = await serverFetch(url + '/session/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(await sessJoinBody(sessionCode, sessionTheirCode, state.fingerprint, mySigningKeyJwk(), state.privateKeyJwk)),
      });


      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        toast('Server error — try again');
        document.getElementById('session-code-input').style.display = '';
        if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
        document.getElementById('session-status-line').textContent = 'Server error — try again';
        return;
      }

      const data = await resp.json();

      if (data.connected) {
        sessionPartner = data.partner; logPartnerBinding(data.partner);
        await onSessionConnected();
      } else {
        document.getElementById('session-status-line').textContent = 'Waiting for them to connect...';
        document.getElementById('session-content').style.display = 'block';
        document.getElementById('session-content').innerHTML =
          '<div class="pair-status resolving" style="margin-top:16px;">' +
          '<div class="ps-icon"><svg class="icon icon-md"><use href="#icon-hourglass"/></svg></div>' +
          '<div class="ps-text">Your code is submitted. Once they enter their code and connect, you\'ll see each other here.</div>' +
          '</div>';
        startSessionPoll();
      }
    } catch(e) {
      console.error('[session] Connect error:', e);
      document.getElementById('session-status-line').textContent = 'Error: ' + e.message;
      toast('Error: ' + e.message);
      try {
        document.getElementById('session-code-input').style.display = '';
        if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
      } catch(domErr) {}
    }
  }

  function renderThreadSnapshot(ts) {
    if (!ts) return '<div class="session-thread"><div class="st-title">Their chain</div><div class="st-row"><span class="st-label">No chain data shared</span></div></div>';
    let html = '<div class="session-thread">' +
      '<div class="st-title">Their chain</div>' +
      '<div class="st-row"><span class="st-label">Acts recorded</span><span class="st-val">' + (ts.n || 0) + '</span></div>' +
      '<div class="st-row"><span class="st-label">Provided</span><span class="st-val">' + (ts.g || 0) + '</span></div>' +
      '<div class="st-row"><span class="st-label">Received</span><span class="st-val">' + (ts.r || 0) + '</span></div>' +
      '<div class="st-row"><span class="st-label">Position</span><span class="st-val">' + (ts.d || 0) + '</span></div>';
    if (ts.t0) {
      html += '<div class="st-row"><span class="st-label">Active since</span><span class="st-val">' + new Date(ts.t0).toLocaleDateString() + '</span></div>';
    }
    html += '</div>';
    return html;
  }

  // === SESSION THREAD VIEWER (interactive tabs) ===

  function buildSessionTabBar() {
    return '<div class="sess-tabs">' +
      '<button class="sess-tab' + (sessionActiveTab === 'texture' ? ' active' : '') + '" onclick="App.sessionThreadTab(\'texture\')">Texture</button>' +
      '<button class="sess-tab' + (sessionActiveTab === 'words' ? ' active' : '') + '" onclick="App.sessionThreadTab(\'words\')">Words</button>' +
      '<button class="sess-tab' + (sessionActiveTab === 'ratio' ? ' active' : '') + '" onclick="App.sessionThreadTab(\'ratio\')">Rate</button>' +
      '<button class="sess-tab' + (sessionActiveTab === 'time' ? ' active' : '') + '" onclick="App.sessionThreadTab(\'time\')">Time</button>' +
      '<button class="sess-tab' + (sessionActiveTab === 'stability' ? ' active' : '') + '" onclick="App.sessionThreadTab(\'stability\')">Stability</button>' +
      '</div>';
  }

  function sessionThreadTab(tab) {
    sessionActiveTab = tab;
    // Update tab bar active state
    const tabs = document.querySelectorAll('#session-content .sess-tab');
    tabs.forEach(function(t) {
      t.classList.toggle('active', t.textContent.toLowerCase() === tab || (tab === 'ratio' && t.textContent === 'Rate') || (tab === 'texture' && t.textContent === 'Texture') || (tab === 'stability' && t.textContent === 'Stability'));
    });
    // Actually just re-toggle properly
    tabs.forEach(function(t) {
      const tabMap = { 'Texture': 'texture', 'Words': 'words', 'Rate': 'ratio', 'Time': 'time', 'Stability': 'stability' };
      t.classList.toggle('active', tabMap[t.textContent] === tab);
    });
    // Re-render tab content only
    const contentEl = document.getElementById('sess-tab-body');
    if (contentEl) {
      contentEl.innerHTML = renderSessionTabContent(tab);
    }
  }

  function renderSessionTabContent(tab) {
    const ts = sessionPartner ? sessionPartner.thread_snapshot : null;
    if (!ts || !ts.n) return '<div class="empty-state">No chain data shared.</div>';

    if (tab === 'texture') {
      let h = '<div class="review-panel">';
      h += '<div class="review-row"><span class="rlbl">Total Acts</span><span class="rval">' + ts.n + '</span></div>';
      h += '<div class="review-row"><span class="rlbl">Density</span><span class="rval">' + ts.d + ' u/act</span></div>';
      h += '<div class="review-row"><span class="rlbl">Give / Receive</span><span class="rval">' + ts.g + ' / ' + ts.r + '</span></div>';
      h += '<div class="review-row"><span class="rlbl">Chain Age</span><span class="rval">' + (ts.t0 ? new Date(ts.t0).toLocaleDateString() + ' \u2014 ' + (ts.t1 ? new Date(ts.t1).toLocaleDateString() : 'now') : '\u2014') + '</span></div>';
      h += '</div>';
      // Integrity signals
      var ig = ts.integrity;
      if (ig) {
        h += '<h3 style="margin:14px 0 8px;font-size: var(--fs-label);color:var(--text-dim);">Reality signals</h3>';
        h += '<div class="review-panel">';
        h += '<div class="review-row"><span class="rlbl">Genesis photo anchored</span><span class="rval">' + (ig.genesisPhoto ? '\u2713 Yes' + (ig.genesisPhotoSource ? ' (' + ig.genesisPhotoSource + ')' : '') : '\u2014 No') + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Sensor coverage</span><span class="rval">' + ig.sensorCoverage + '%</span></div>';
        h += '<div class="review-row"><span class="rlbl">Platforms</span><span class="rval">' + (ig.platforms && ig.platforms.length ? ig.platforms.join(', ') : '\u2014') + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Distinct devices</span><span class="rval">' + ig.distinctDevices + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Distinct counterparties</span><span class="rval">' + ig.distinctCounterparties + '</span></div>';
        if (ig.distinctCounterpartyDevices > 0) {
          var cpRatio = ig.distinctCounterparties > 0 ? (ig.distinctCounterparties / ig.distinctCounterpartyDevices) : 0;
          var cpDevWarn = cpRatio > 2 ? ' style="color:var(--warning,#e67e22)"' : '';
          h += '<div class="review-row"><span class="rlbl">Counterparty devices</span><span class="rval"' + cpDevWarn + '>' + ig.distinctCounterpartyDevices + '</span></div>';
        }
        h += '<div class="review-row"><span class="rlbl">Pings</span><span class="rval">' + (ts.pings || 0) + '</span></div>';
        if (ig.avgPingGapDays != null) {
          h += '<div class="review-row"><span class="rlbl">Avg ping gap</span><span class="rval">' + ig.avgPingGapDays + ' days</span></div>';
        }
        var ps = ig.photoSources || {};
        if (ps.camera || ps.file) {
          h += '<div class="review-row"><span class="rlbl">Photo sources</span><span class="rval">' + (ps.camera || 0) + ' camera, ' + (ps.file || 0) + ' uploaded</span></div>';
        }
        h += '</div>';
      }
      const cats = ts.cats || {};
      if (Object.keys(cats).length) {
        h += '<h3 style="margin:14px 0 8px;font-size: var(--fs-label);color:var(--text-dim);">Categories</h3>';
        h += '<div class="review-panel">';
        Object.entries(cats).sort(function(a,b){return b[1].n - a[1].n;}).forEach(function(e) {
          var k = e[0], v = e[1];
          var pct = Math.round(v.n / ts.n * 100);
          h += '<div style="margin-bottom:12px;">';
          h += '<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span style="font-size: var(--fs-label);font-weight:500;">' + esc(k) + '</span><span style="font-size: var(--fs-label);color:var(--text-dim);">' + v.n + ' acts \u00b7 ' + pct + '%</span></div>';
          h += '<div style="height:14px;background:var(--bg-input);border-radius:7px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--accent);border-radius:3px;"></div></div>';
          h += '<div style="font-size: var(--fs-label);color:var(--text-faint);margin-top:3px;">avg ' + v.avg + ' units \u00b7 provided ' + v.g + ' \u00b7 received ' + v.r + '</div>';
          h += '</div>';
        });
        h += '</div>';
      }
      return h;
    }

    if (tab === 'words') {
      var words = ts.words || {};
      var entries = Object.entries(words).sort(function(a,b){return b[1]-a[1];});
      if (!entries.length) return '<div class="empty-state">No description data available.</div>';
      var maxCount = entries[0][1];
      var h = '<div style="display:flex;flex-wrap:wrap;gap:8px;padding:8px 0;">';
      entries.forEach(function(e) {
        var word = e[0], count = e[1];
        var size = Math.max(13, Math.min(28, 13 + (count / maxCount) * 15));
        var opacity = 0.5 + (count / maxCount) * 0.5;
        h += '<span style="font-size:' + size + 'px;opacity:' + opacity + ';color:var(--accent);font-weight:500;padding:4px 8px;background:rgba(42,90,143,0.08);border-radius:6px;">' + esc(word) + '<sub style="font-size: var(--fs-label);color:var(--text-faint);margin-left:2px;">' + count + '</sub></span>';
      });
      h += '</div>';
      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;">Words from their exchange descriptions. Larger words appear more often.</p>';
      return h;
    }

    if (tab === 'ratio') {
      return renderSessionExchangeRate(ts);
    }

    if (tab === 'time') {
      var timeData = ts.time || {};
      var months = Object.keys(timeData).sort();
      if (!months.length) return '<div class="empty-state">No time data available.</div>';
      var maxActs = Math.max.apply(null, Object.values(timeData));
      var h = '<div style="padding:4px 0;">';
      months.forEach(function(m) {
        var count = timeData[m];
        var pct = Math.round(count / maxActs * 100);
        var parts = m.split('-');
        var label = parts.length === 1 ? m : new Date(parseInt(parts[0]), parseInt(parts[1]) - 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short' });
        h += '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">';
        h += '<span style="font-size: var(--fs-label);color:var(--text-dim);min-width:70px;">' + label + '</span>';
        h += '<div style="flex:1;height:14px;background:var(--bg-input);border-radius:7px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--accent);border-radius:4px;"></div></div>';
        h += '<span style="font-size: var(--fs-label);font-weight:500;min-width:28px;text-align:right;">' + count + '</span>';
        h += '</div>';
      });
      h += '</div>';
      if (months.length > 1) {
        var gaps = [];
        for (var i = 1; i < months.length; i++) {
          if (months[i].length < 5 || months[i-1].length < 5) continue;
          var prev = months[i-1].split('-').map(Number);
          var curr = months[i].split('-').map(Number);
          var diff = (curr[0] - prev[0]) * 12 + (curr[1] - prev[1]);
          if (diff > 1) gaps.push(diff + ' month gap before ' + months[i]);
        }
        if (gaps.length) {
          h += '<div style="margin-top:12px;padding:10px;background:var(--bg-input);border-radius:var(--radius-sm);font-size: var(--fs-label);color:var(--text-dim);line-height:1.5;">Gaps: ' + gaps.join(', ') + '</div>';
        }
      }
      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;">Activity pattern over time. Consistent activity suggests a stable, active participant.</p>';
      return h;
    }

    if (tab === 'stability') {
      var stab = ts.stab || {};
      var stabCats = Object.keys(stab);
      if (!stabCats.length) return '<div class="empty-state">No stability data available.</div>';
      var h = '';
      stabCats.sort(function(a,b){return (ts.cats[b]||{n:0}).n - (ts.cats[a]||{n:0}).n;}).forEach(function(cat) {
        var d = stab[cat];
        var cv = d[2] > 0 ? (d[3] / d[2] * 100).toFixed(0) : 0;
        h += '<div class="review-panel" style="margin-bottom:10px;">';
        h += '<div style="font-size: var(--fs-label);font-weight:500;margin-bottom:8px;">' + esc(cat) + '</div>';
        h += '<div class="review-row"><span class="rlbl">Average</span><span class="rval">' + d[2] + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Range</span><span class="rval">' + d[0] + ' \u2014 ' + d[1] + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Std Dev</span><span class="rval">' + d[3] + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Variation</span><span class="rval">' + cv + '%</span></div>';
        h += '<div style="margin-top:8px;position:relative;height:24px;background:var(--bg-input);border-radius:4px;">';
        var maxVal = d[1] * 1.2 || 100;
        var minPct = d[0] / maxVal * 100;
        var maxPct = d[1] / maxVal * 100;
        var avgPct = d[2] / maxVal * 100;
        h += '<div style="position:absolute;left:' + minPct + '%;width:' + (maxPct - minPct) + '%;top:4px;height:16px;background:rgba(42,90,143,0.2);border-radius:3px;"></div>';
        h += '<div style="position:absolute;left:' + avgPct + '%;top:2px;width:2px;height:20px;background:var(--accent);border-radius:1px;"></div>';
        h += '</div></div>';
      });
      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;line-height:1.5;">Low variation indicates consistent pricing. High variation may reflect different scopes of work within a category.</p>';
      return h;
    }

    return '';
  }

  function renderSessionExchangeRate(ts) {
    // Cross-thread exchange rate calculation
    var mySnap = state.chain.length > 0 ? HCP.chainSnapshot(state.chain) : null;
    var myDensity = mySnap ? mySnap.d : 0;
    var theirDensity = ts.d || 1;

    if (!mySnap || myDensity === 0) {
      return '<div class="empty-state">You need at least one act in your chain to calculate exchange rates.</div>' +
        '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:8px;line-height:1.5;">Their density: ' + theirDensity + ' u/act. Once you have exchange history, you\'ll see how your valuations compare.</p>';
    }

    var overallRatio = myDensity / theirDensity;
    var isParity = Math.abs(overallRatio - 1) < 0.15;
    var ratioStr = isParity ? '1 : 1' : (overallRatio >= 1 ? '1 : ' + overallRatio.toFixed(2) : (1/overallRatio).toFixed(2) + ' : 1');

    var h = '';

    // Overall exchange rate hero
    h += '<div class="sess-rate-hero ' + (isParity ? 'parity' : 'cross') + '">';
    h += '<div style="font-size: var(--fs-label);color:var(--text-dim);margin-bottom:4px;">Overall Exchange Rate</div>';
    h += '<div class="sess-rate-val" style="color:' + (isParity ? 'var(--green)' : 'var(--blue)') + ';">' + ratioStr + '</div>';
    h += '<div class="sess-rate-sub">You: ' + myDensity.toFixed(1) + ' u/act \u00b7 Them: ' + theirDensity + ' u/act</div>';
    h += '</div>';

    // Category-specific rates — find matching categories
    var myCats = mySnap.cats || {};
    var theirCats = ts.cats || {};
    var matchingCats = [];
    var proposalCat = state.pendingProposal ? (state.pendingProposal.details.category || '') : '';

    Object.keys(theirCats).forEach(function(cat) {
      var theirCat = theirCats[cat];
      var myCat = myCats[cat];
      if (myCat && theirCat) {
        var catRatio = myCat.avg / theirCat.avg;
        matchingCats.push({ name: cat, myAvg: myCat.avg, theirAvg: theirCat.avg, ratio: catRatio, isProposal: cat === proposalCat });
      }
    });

    if (matchingCats.length > 0) {
      h += '<h3 style="font-size: var(--fs-label);color:var(--text-dim);margin-bottom:8px;">Category-Specific Rates</h3>';
      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-bottom:10px;line-height:1.5;">When you both have history in the same category, the rate for that specific work is more precise than the overall.</p>';

      matchingCats.sort(function(a,b) { return a.isProposal ? -1 : (b.isProposal ? 1 : 0); }).forEach(function(mc) {
        var catParity = Math.abs(mc.ratio - 1) < 0.15;
        var catRatioStr = catParity ? '1 : 1' : (mc.ratio >= 1 ? '1 : ' + mc.ratio.toFixed(2) : (1/mc.ratio).toFixed(2) + ' : 1');
        h += '<div class="sess-cat-rate"' + (mc.isProposal ? ' style="border-color:var(--accent);"' : '') + '>';
        if (mc.isProposal) {
          h += '<div style="font-size: var(--fs-label);color:var(--accent);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">This exchange\'s category</div>';
        }
        h += '<div class="sess-cat-rate-row"><span class="cl">' + esc(mc.name) + '</span><span class="cv" style="color:' + (catParity ? 'var(--green)' : 'var(--blue)') + ';">' + catRatioStr + '</span></div>';
        h += '<div class="sess-cat-rate-row"><span class="cl" style="font-size: var(--fs-label);">You avg ' + mc.myAvg + ' \u00b7 They avg ' + mc.theirAvg + '</span></div>';
        h += '</div>';
      });
    }

    // What their prices mean in your units
    h += '<div class="review-panel" style="margin-top:14px;">';
    h += '<div style="font-size: var(--fs-label);color:var(--text-dim);margin-bottom:10px;">What their prices mean in your units</div>';
    [50, 100, 200, 500].forEach(function(val) {
      var inYours = Math.round(val * overallRatio);
      var actsEquiv = myDensity > 0 ? (inYours / myDensity).toFixed(1) : '\u2014';
      h += '<div class="review-row"><span class="rlbl">' + val + ' of theirs</span><span class="rval">' + inYours + ' of yours \u00b7 ~' + actsEquiv + ' avg acts</span></div>';
    });
    h += '</div>';

    // Proposal-specific conversion if we have one
    if (proposalCat && state.pendingProposal) {
      var propVal = state.pendingProposal.details.value;
      var catMatch = matchingCats.find(function(mc) { return mc.name === proposalCat; });
      var conversionRatio = catMatch ? catMatch.ratio : overallRatio;
      var converted = Math.round(propVal * conversionRatio);
      var rateLabel = catMatch ? 'category-specific' : 'overall';
      h += '<div style="margin-top:14px;padding:12px;background:rgba(42,90,143,0.08);border:1px solid var(--accent-dim);border-radius:var(--radius-sm);text-align:center;">';
      h += '<div style="font-size: var(--fs-label);color:var(--text-dim);margin-bottom:4px;">Your proposal: ' + propVal + ' units (' + esc(proposalCat) + ')</div>';
      h += '<div style="font-size:20px;font-weight:500;color:var(--accent);">\u2248 ' + converted + ' in their units</div>';
      h += '<div style="font-size: var(--fs-label);color:var(--text-faint);margin-top:4px;">Using ' + rateLabel + ' rate</div>';
      h += '</div>';
    }

    h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:14px;line-height:1.5;">' + (isParity ? 'Near parity. Your unit scales are roughly equivalent.' : 'Different densities. The ratio adjusts so both sides are honestly represented. Neither unit is worth more \u2014 they measure at different scales.') + '</p>';
    return h;
  }

  async function onSessionConnected() {
    if (sessionPartner && sessionPartner._self) return;
    document.getElementById('session-status-line').textContent = 'Connected';
    const content = document.getElementById('session-content');
    content.style.display = 'block';
    sessionActiveTab = 'texture';

    // v2.137.0: signed fresh session key, transcript-bound channel, binding checked.
    if (!sessionSharedKey) {
      try {
        var est = await sessEstablish(sessionCode, sessionPartner, false);
        if (!est.ok) { sessionViolation('session: ' + est.reason, sessFailMsg(est)); return; }
        sessionSharedKey = est.key; sessionSid = est.sid; sessionPartner._verified = est.verified;
      } catch(ek) { sessionViolation('session: ' + ek.message, sessFailMsg(null)); return; }
    }
    // Our snapshot goes out only once the partner's key is verified.
    if (!sessionPartner._extras) sessionPartner._extras = {};
    exSendSnapshotIfVerified();

    // Partner info
    let html = '<div class="session-partner">' +
      '<div class="sp-label">Connected to</div>' +
      '<div class="sp-fp">' + esc((sessionPartner.fingerprint || '').substring(0, 16) + '...') + '</div>' +
      '</div>';

    // Counterparty context block — chain shape + proof-of-human verdict.
    // Visible to BOTH sides from the moment the session connects, so the
    // proposer sees the same "about them" surface the confirmer will see
    // during proposal review. Only renders if their snapshot has arrived.
    try {
      if (sessionPartner.thread_snapshot && sessionPartner.thread_snapshot.n) {
        html += renderCounterpartyContextBlock(sessionPartner.thread_snapshot);
      }
    } catch(cpe) {
      console.log('[session] Counterparty context render failed on connect:', cpe.message);
    }

    // Interactive thread viewer tabs
    const ts = sessionPartner.thread_snapshot;
    if (ts && ts.n) {
      html += '<div style="margin-bottom:16px;">';
      html += buildSessionTabBar();
      html += '<div class="sess-tab-content" id="sess-tab-body">' + renderSessionTabContent('texture') + '</div>';
      html += '</div>';
    } else if (!sessionPartner._snapshotDecrypted) {
      // Snapshot not yet received -- show loading state
      html += '<div class="session-thread"><div class="st-title">Their chain</div><div class="st-row"><span class="st-label">Loading encrypted chain data...</span></div></div>';
    } else {
      html += '<div class="session-thread"><div class="st-title">Their chain</div><div class="st-row"><span class="st-label">No chain data shared</span></div></div>';
    }

    if (sessionRole === 'proposer') {
      const pp = state.pendingProposal;
      if (pp) {
        html += '<div style="padding:14px; background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius);">' +
          '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-bottom:8px;">Your proposal</div>' +
          '<div style="font-size: var(--fs-body); font-weight:500; color:var(--text);">' + esc(pp.details.description) + '</div>' +
          '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-top:4px;">' +
          (pp.details.energyState === 'provided' ? 'Providing' : 'Receiving') + ' \u00b7 ' + pp.details.value + ' units' +
          (pp.details.category ? ' \u00b7 ' + esc(pp.details.category) : '') +
          '</div></div>';
      }
      if (ts && ts.n) {
        html += '<button class="btn btn-primary" style="margin-top:16px;" onclick="App.sendSessionProposal()">Send proposal</button>';
      } else if (!sessionPartner._snapshotDecrypted) {
        html += '<div style="margin-top:16px;color:var(--text-dim);font-size: var(--fs-label);">Waiting for their chain data before you can send...</div>';
      } else {
        html += '<button class="btn btn-primary" style="margin-top:16px;" onclick="App.sendSessionProposal()">Send proposal</button>';
      }
      content.innerHTML = html;
    } else {
      html += '<div class="pair-status resolving" style="margin-top:16px;" id="session-waiting-proposal">' +
        '<div class="ps-icon"><svg class="icon icon-md"><use href="#icon-hourglass"/></svg></div>' +
        '<div class="ps-text">Exploring their chain. Their proposal will appear here when they send it.</div></div>';
      content.innerHTML = html;
      startSessionPoll();
    }

    // Poll for partner's encrypted snapshot if not yet received
    if (!sessionPartner._snapshotDecrypted && sessionSharedKey) {
      startSnapshotPoll(function() {
        // Re-render the connected view now that we have the snapshot
        onSessionConnected();
      });
    }
  }

  function sendSessionProposal() {
    submitSessionProposal();
    // Update UI to show sending state
    const content = document.getElementById('session-content');
    const btn = content.querySelector('.btn-primary');
    if (btn) {
      btn.textContent = 'Sending...';
      btn.disabled = true;
    }
  }

  async function submitSessionProposal() {
    const url = getSessionWitnessUrl();
    if (!url || !state.pendingProposal) return;

    const pp = state.pendingProposal;
    try {

      // Exchange content to encrypt
      const exchangeContent = {
        value: pp.details.value,
        direction: pp.details.energyState,
        description: pp.details.description,
        category: pp.details.category || '',
        duration: pp.details.duration || 0,
        photo: state.declarations.photo || ''
      };

      // v2.120.0 (Michael, Oct 6): a package's lines travel inside the encrypted content only, never
      // in plaintext and never in the record (the record writer copies named fields).
      if (sessionSharedKey && pp.breakdown) exchangeContent.breakdown = pp.breakdown;
      // Layer 3: Bind random nonce to payload for integrity verification
      var nonceBytes = crypto.getRandomValues(new Uint8Array(16));
      var nonceHex = Array.from(nonceBytes).map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
      exchangeContent._nonce = nonceHex;
      sessionProposalNonce = nonceHex;
      // Hop close rendezvous (Oct 16): where to finish if this witness stalls, named here inside
      // the sealed content so the witness never sees it. Both phones keep the named order.
      sessionMyBackups = closeBackupList();
      exchangeContent.backups = sessionMyBackups;
      // Compute integrity hash: nonce + canonical payload fields
      var integrityInput = nonceHex + '|' + exchangeContent.value + '|' + exchangeContent.direction + '|' + (exchangeContent.description || '') + '|' + (exchangeContent.category || '') + '|' + (exchangeContent.duration || 0);
      var integrityBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(integrityInput));
      sessionProposalIntegrityHash = Array.from(new Uint8Array(integrityBuf)).map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
      console.log('[nonce] Bound nonce to proposal, hash:', sessionProposalIntegrityHash.substring(0, 16) + '...');

      // v2.134.0 (security tenet gate, Oct 13): nothing about this phone travels readable.
      // Location, platform and the device hash ride inside the encrypted content; the
      // witness sees only codes, timestamps, the act hash and signatures, and the blob.
      exchangeContent.xd = {
        sensorHash: _cachedDeviceHash || '',
        platform: navigator.platform || '',
        geo: _cachedGeo || null,
        deviceHash: _cachedDeviceHash || '',
      };
      const body = {
        device_ts: Date.now(),
      };

      // v2.121.0 (Michael, Oct 6): the receipt. The proposer signs the lines together with the act
      // hash, so the kept copy cannot be edited undetected or moved to another exchange. The signature
      // travels inside the encrypted content only; nothing about the lines reaches the record.
      if (sessionSharedKey && exchangeContent.breakdown) {
        try {
          var rcAh = await HCP.computeActHash({ proposerFp: state.fingerprint, confirmerFp: sessionPartner ? sessionPartner.fingerprint : '', value: exchangeContent.value, direction: exchangeContent.direction, description: exchangeContent.description, category: exchangeContent.category, duration: exchangeContent.duration, proposalTs: body.device_ts });
          exchangeContent.breakdownSig = await HCP.signActHash(receiptMessage(rcAh, exchangeContent.breakdown), state.privateKey);
          pp.breakdownSig = exchangeContent.breakdownSig;
        } catch (rsErr) { console.log('[receipt] sign failed:', rsErr.message); }
      }
      if (!sessionSharedKey) {
        // No plaintext fallback (security tenet gate): no secure connection, no exchange.
        console.log('[session] Propose refused: no secure connection');
        toast('Could not set up a secure connection. Nothing was sent. Try again.');
        return;
      }
      {
        // Sealed path, the only path: the witness carries an opaque blob. No placeholder
        // fields (v2.135.0); witness v2.10.0 requires only encrypted_exchange.
        body.encrypted_exchange = await HCP.encryptRelayPayload(exchangeContent, sessionSharedKey);
      }

      // Countersignature, proposer side: hash the act as stated, sign it, and
      // send both so the confirmer can check and countersign the same hash.
      try {
        sessionActHash = await HCP.computeActHash({ proposerFp: state.fingerprint, confirmerFp: sessionPartner ? sessionPartner.fingerprint : '', value: exchangeContent.value, direction: exchangeContent.direction, description: exchangeContent.description, category: exchangeContent.category, duration: exchangeContent.duration, proposalTs: body.device_ts });
        body.act_hash = sessionActHash;
        body.act_sig = await HCP.signActHash(sessionActHash, state.privateKey);
      } catch(ahErr) { console.log('[countersig] proposer act hash failed:', ahErr.message); sessionActHash = null; }

      const resp = await serverFetch(url + '/session/' + sessionCode + '/propose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!resp.ok) {
        toast('Failed to send proposal');
        return;
      }

      document.getElementById('session-status-line').textContent = 'Proposal sent — waiting for their review';

      // Update the status in session content
      const content = document.getElementById('session-content');
      const statusDiv = content.querySelector('.pair-status');
      if (statusDiv) {
        statusDiv.innerHTML = '<div class="ps-icon"><svg class="icon icon-lg"><use href="#icon-hourglass"/></svg></div>' +
          '<div class="ps-text">Your proposal is with them. You\'ll see their response here.</div>';
      }

      // Poll for confirmation
      sessionSetState('awaiting_confirmation');
      startSessionPoll();
    } catch(e) {
      console.log('[session] Propose failed:', e.message);
      toast('Failed to send proposal');
    }
  }

  function startSessionPoll() {
    stopSessionPoll();
    exPresenceStart();
    _pollBusy = false;
    const url = getSessionWitnessUrl();
    if (!url || !sessionCode) return;

    let attempts = 0;
    sessionPollTimer = setInterval(async () => {
      attempts++;
      if (attempts > 240) {
        stopSessionPoll();
        return;
      }
      if (_pollBusy) return; // skip if previous callback still running
      _pollBusy = true;
      try { await checkSessionState(); } finally { _pollBusy = false; }
    }, 5000);

    // Immediate first check after 2 seconds
    setTimeout(async () => {
      if (_pollBusy) return;
      _pollBusy = true;
      try { await checkSessionState(); } finally { _pollBusy = false; }
    }, 2000);
  }

  function stopSessionPoll() {
    if (sessionPollTimer) { clearInterval(sessionPollTimer); sessionPollTimer = null; }
  }

  async function checkSessionState() {
    if (_sessionWritten) return; // already wrote a record for this session
    const url = getSessionWitnessUrl();
    if (!url || !sessionCode) return;

    try {
      const resp = await serverFetch(url + '/session/' + sessionCode);
      if (!resp.ok) return;
      const rawText = await resp.text();

      // Layer 2: Validate response size and state
      var data;
      try { data = JSON.parse(rawText); } catch(pe) { sessionViolation('invalid_json'); return; }
      // Presence and cancel (v2.70.0): read before validation, because a
      // cancelled session carries proposal status 'cancelled'.
      if (exPresenceRead(data)) return;
      var validation = sessionValidateResponse(data, rawText.length);
      if (!validation.valid) { sessionViolation(validation.reason); return; }

      // First: check for connection if not yet connected
      if (!sessionPartner && data.connected) {
        sessionPartner = data.partner; logPartnerBinding(data.partner);
        stopSessionPoll();
        await onSessionConnected();
        return;
      }

      // Check for proposal (confirmer path)
      if (sessionRole === 'confirmer' && data.proposal && data.proposal.status === 'pending') {
        stopSessionPoll();
        sessionProposal = data.proposal;
        console.log('[diag-confirmer-recv] hasEncrypted=' + !!sessionProposal.encrypted_exchange + ' hasKey=' + !!sessionSharedKey + ' rawDesc=' + JSON.stringify(sessionProposal.description) + ' rawValue=' + sessionProposal.value);
        // Decrypt exchange content if encrypted
        if (sessionProposal.encrypted_exchange && sessionSharedKey) {
          try {
            const dec = await HCP.decryptRelayPayload(sessionProposal.encrypted_exchange, sessionSharedKey);
            sessionProposal.value = dec.value;
            sessionProposal.direction = dec.direction;
            sessionProposal.description = dec.description;
            sessionProposal.category = dec.category;
            sessionProposal.duration = dec.duration;
            sessionProposal.proposer_photo = dec.photo;
            sessionProposal.breakdown = dec.breakdown || null;
            sessionProposal.breakdownSig = dec.breakdownSig || null;
            sessionProposal._nonce = dec._nonce || ''; // hop close: the per-exchange nonce, sealed in hop 1
            sessionProposal._backups = Array.isArray(dec.backups) ? dec.backups.slice(0, 3) : []; // rendezvous: the proposer's backup witnesses
            // v2.134.0: the proposer's device fields arrive inside the envelope only.
            sessionProposal.sensor_hash = (dec.xd && dec.xd.sensorHash) || '';
            sessionProposal.platform = (dec.xd && dec.xd.platform) || '';
            sessionProposal.geo = (dec.xd && dec.xd.geo) || '';
            sessionProposal.device_hash = (dec.xd && dec.xd.deviceHash) || '';
            sessionProposal._sealed = true;
            console.log('[diag-confirmer-decrypt-ok] desc=' + JSON.stringify(dec.description) + ' value=' + dec.value);
          } catch(de) { console.log('[session] Decrypt failed:', de.message); }
        }
        if (!sessionProposal._sealed) {
          // Security tenet gate: a proposal that did not arrive sealed is not shown or recorded.
          console.log('[session] Proposal refused: not sealed (encrypted=' + !!sessionProposal.encrypted_exchange + ', key=' + !!sessionSharedKey + ')');
          sessionProposal = null;
          toast('Their proposal did not arrive over a secure connection, so it was not opened. Ask them to try again.');
          return;
        }
        console.log('[diag-confirmer-post] desc=' + JSON.stringify(sessionProposal.description) + ' value=' + sessionProposal.value);
        if (exFlowActive) {
          // Don't auto-render — show a button so receiver can finish browsing
          exShowProposalReady();
        } else {
          renderProposalReview();
        }
        return;
      }

      // Check for confirmation (proposer path)
      if (sessionRole === 'proposer' && data.proposal && data.proposal.status === 'confirmed') {
        _sessionWritten = true; // prevent duplicate writes
        stopSessionPoll();
        completeSessionExchange(data);
        return;
      }

      // Check for rejection
      if (sessionRole === 'proposer' && data.proposal && data.proposal.status === 'rejected') {
        stopSessionPoll();
        // "This doesn't look right" (ruled Oct 2): the sender goes back to
        // the screen they sent from, everything still filled in.
        if (exRVIsShowing()) {
          _sessionWritten = false;
          showExStep('form');
          exRenderBeat(_exBeat.view === 'item' && _exBeat.picked ? 'item' : 3);
          toast(exPartnerName() + ' said this doesn\u2019t look right');
          return;
        }
        document.getElementById('session-status-line').textContent = 'Proposal rejected';
        const content = document.getElementById('session-content');
        const statusDiv = content.querySelector('.pair-status');
        if (statusDiv) {
          statusDiv.className = 'pair-status mismatch';
          statusDiv.innerHTML = '<div class="ps-icon"><svg class="icon icon-md"><use href="#icon-warning"/></svg></div>' +
            '<div class="ps-text">They didn\'t agree to the proposal. You may want to discuss and try again.</div>';
        }
        toast('Proposal rejected');
      }
    } catch(e) {
    }
  }

  function renderProposalReview() {
    if (!sessionProposal) return;

    document.getElementById('session-status-line').textContent = 'Proposal received \u2014 review it';

    const p = sessionProposal;
    const myDirection = p.direction === 'provided' ? 'received' : 'provided';
    const dirLabel = myDirection === 'received' ? 'You received' : 'You provided';
    const dirColor = myDirection === 'provided' ? 'var(--green)' : 'var(--accent)';

    let html = '';
    if (sessionPartner) {
      html += '<div class="session-partner">' +
        '<div class="sp-label">From</div>' +
        '<div class="sp-fp">' + esc((sessionPartner.fingerprint || '').substring(0, 16) + '...') + '</div>';
      var hasGenesis = sessionPartner && sessionPartner.thread_snapshot && sessionPartner.thread_snapshot._genesisPhoto;
      var hasCurrent = p.proposer_photo;
      if (hasGenesis || hasCurrent) {
        var gp = hasGenesis ? sessionPartner.thread_snapshot._genesisPhoto : null;
        html += '<div style="display:flex; justify-content:center; align-items:flex-end; gap:16px; margin-top:10px;">';
        if (gp) {
          html += '<div style="text-align:center;">' +
            '<img src="' + gp + '" style="width:100px; height:100px; border-radius:50%; object-fit:cover; border:2px solid var(--border);">' +
            '<div style="font-size:11px; color:var(--text-faint); margin-top:4px;">Genesis</div></div>';
        }
        if (hasCurrent) {
          html += '<div style="text-align:center;">' +
            '<img src="' + p.proposer_photo + '" style="width:100px; height:100px; border-radius:50%; object-fit:cover; border:2px solid var(--accent-dim);">' +
            '<div style="font-size:11px; color:var(--text-faint); margin-top:4px;">Current</div></div>';
        }
        html += '</div>';
      }
      html += '</div>';
    }

    html += '<div class="session-proposal-review">' +
      '<div class="spr-title">Their proposal</div>' +
      '<div class="spr-row"><span class="spr-label">Description</span><span class="spr-val">' + esc(p.description || '') + '</span></div>' +
      '<div class="spr-row"><span class="spr-label">Your role</span><span class="spr-val" style="color:' + dirColor + ';">' + dirLabel + '</span></div>' +
      '<div class="spr-row"><span class="spr-label">Declared value</span><span class="spr-val">' + p.value + '</span></div>';
    if (p.category) {
      html += '<div class="spr-row"><span class="spr-label">Category</span><span class="spr-val">' + esc(p.category) + '</span></div>';
    }
    if (p.duration) {
      const hrs = Math.floor(p.duration / 60);
      const mins = p.duration % 60;
      const durStr = hrs > 0 ? hrs + 'h ' + (mins > 0 ? mins + 'm' : '') : mins + 'm';
      html += '<div class="spr-row"><span class="spr-label">Duration</span><span class="spr-val">' + durStr + '</span></div>';
    }

    // Inline exchange rate conversion for this proposal
    if (state.chain.length > 0 && sessionPartner && sessionPartner.thread_snapshot && sessionPartner.thread_snapshot.n) {
      var ts = sessionPartner.thread_snapshot;
      var mySnap = HCP.chainSnapshot(state.chain);
      var myDensity = mySnap.d || 1;
      var theirDensity = ts.d || 1;
      var cat = p.category || '';
      var myCats = mySnap.cats || {};
      var theirCats = ts.cats || {};
      var catMatch = cat && myCats[cat] && theirCats[cat];
      var convRatio = catMatch ? (myCats[cat].avg / theirCats[cat].avg) : (myDensity / theirDensity);
      var converted = Math.round(p.value * convRatio);
      var rateLabel = catMatch ? esc(cat) + ' rate' : 'overall rate';
      html += '<div class="spr-row" style="border-top:1px solid var(--bg-input); padding-top:8px; margin-top:4px;">' +
        '<span class="spr-label">In your units</span>' +
        '<span class="spr-val" style="color:var(--accent); font-size:16px;">\u2248 ' + converted + '</span></div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text-faint); text-align:right; margin-top:2px;">Using ' + rateLabel + ' (' + convRatio.toFixed(2) + ':1)</div>';
    }
    html += '</div>';

    // Counterparty context block — chain shape + proof-of-human verdict.
    // Shared helper used on both the connected screen and this proposal
    // review screen so the surfaces are consistent regardless of role.
    try {
      if (sessionPartner && sessionPartner.thread_snapshot) {
        html += renderCounterpartyContextBlock(sessionPartner.thread_snapshot);
      }
    } catch(cpe) {
      console.log('[session] Counterparty context render failed:', cpe.message);
    }

    // Pricing context chart — time-scatter showing my + their + shared
    // history in this category, with today's proposed value pinned.
    // Locked to the proposal's category. Only shown when we have a
    // category on the proposal and either side has any history in it.
    try {
      if (sessionPartner && sessionPartner.thread_snapshot) {
        html += renderPricingContextChart(
          sessionPartner.thread_snapshot,
          p,
          sessionPartner.fingerprint
        );
      }
    } catch(pce) {
      console.log('[session] Pricing context render failed:', pce.message);
    }

    // Confirm / reject buttons
    html += '<div class="session-actions">' +
      '<button class="btn btn-secondary" onclick="App.sessionReject()">Not right</button>' +
      '<button class="btn btn-primary" onclick="App.sessionConfirm()">Confirm</button>' +
      '</div>';

    // Full interactive thread viewer below for exploration
    if (sessionPartner && sessionPartner.thread_snapshot && sessionPartner.thread_snapshot.n) {
      html += '<div style="margin-top:20px; padding-top:16px; border-top:1px solid var(--border);">';
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-bottom:8px;">Explore their chain</div>';
      html += buildSessionTabBar();
      html += '<div class="sess-tab-content" id="sess-tab-body">' + renderSessionTabContent(sessionActiveTab) + '</div>';
      html += '</div>';
    }

    document.getElementById('session-content').innerHTML = html;
  }

  async function sessionConfirm() {
    if (_sessionWritten) return; // prevent duplicate writes
    const url = getSessionWitnessUrl();
    if (!url || !sessionCode) return;

    // Disable button and show spinner
    var acceptBtn = document.getElementById('btn-session-accept');
    if (acceptBtn) { acceptBtn.disabled = true; acceptBtn.textContent = 'Recording...'; acceptBtn.style.opacity = '0.6'; }

    _sessionWritten = true; // set immediately before any async work

    try {
        // v2.134.0 (security tenet gate): this phone's device fields reach the proposer inside
        // the sealed snapshot, refreshed here before confirming; nothing readable goes to the witness.
        if (!sessionSharedKey) { toast('Could not set up a secure connection. Nothing was recorded.'); _sessionWritten = false; if (acceptBtn) { acceptBtn.disabled = false; acceptBtn.textContent = 'Confirm exchange'; acceptBtn.style.opacity = '1'; } return; }
        sessionMyBackups = closeBackupList();
        await sendEncryptedSnapshot({ _xd: { sensorHash: _cachedDeviceHash || '', platform: navigator.platform || '', geo: _cachedGeo || null, deviceHash: _cachedDeviceHash || '' }, _backups: sessionMyBackups });
        // Countersignature, confirmer side. ENFORCED from v2.147.0 (gate a; observe mode
        // since v2.100.0, Oct 5): the proposer's signature over the act hash must be present
        // and verify against the key bound to their fingerprint, and their act hash must equal
        // ours, or nothing is recorded and the confirmation is never sent.
        var confirmActSig = '', csFail = '';
        try {
          if (!sessionProposal) csFail = 'no proposal';
          else {
            sessionActHash = await HCP.computeActHash({ proposerFp: sessionPartner ? sessionPartner.fingerprint : '', confirmerFp: state.fingerprint, value: sessionProposal.value, direction: sessionProposal.direction, description: sessionProposal.description, category: sessionProposal.category || '', duration: sessionProposal.duration || 0, proposalTs: sessionProposal.device_ts });
            if (sessionProposal.act_hash && sessionProposal.act_hash !== sessionActHash) csFail = 'act hash mismatch';
            else if (!sessionProposal.proposer_act_sig || !sessionPartner || !sessionPartner.public_key) csFail = 'no proposer signature';
            else if (!(await HCP.verifyActSig(sessionActHash, sessionProposal.proposer_act_sig, sessionPartner.public_key))) csFail = 'proposer signature failed';
            else { sessionCpActSig = sessionProposal.proposer_act_sig; confirmActSig = await HCP.signActHash(sessionActHash, state.privateKey); }
          }
        } catch(csErr) { csFail = 'check failed: ' + csErr.message; }
        if (csFail) {
          console.log('[countersig] REFUSED (confirmer): ' + csFail + '; nothing recorded');
          _sessionWritten = false; sessionActHash = null; sessionCpActSig = null;
          try { exNotifyCancel(); } catch (_) {}
          exShowEnded('unsigned');
          return;
        }
        console.log('[countersig] proposer signature verified');
        const resp = await serverFetch(url + '/session/' + sessionCode + '/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true, act_sig: confirmActSig, device_ts: Date.now() }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        toast(err.error || 'Confirmation failed');
        _sessionWritten = false;
        if (acceptBtn) { acceptBtn.disabled = false; acceptBtn.textContent = 'Confirm exchange'; acceptBtn.style.opacity = '1'; }
        return;
      }

      const data = await resp.json();
      if (data.confirmed) {
        // Write confirmer's chain
        await writeSessionRecord('confirmer', data);
      }
    } catch(e) {
      console.log('[session] Confirm failed:', e.message);
      toast('Confirmation failed -- try again');
      _sessionWritten = false;
      var acceptBtn2 = document.getElementById('btn-session-accept');
      if (acceptBtn2) { acceptBtn2.disabled = false; acceptBtn2.textContent = 'Confirm exchange'; acceptBtn2.style.opacity = '1'; }
    }
  }

  async function sessionReject() {
    const url = getSessionWitnessUrl();
    if (!url || !sessionCode) return;

    try {
      await serverFetch(url + '/session/' + sessionCode + '/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: false }),
      });
      toast('Proposal rejected');
      document.getElementById('session-status-line').textContent = 'Rejected';
      document.getElementById('session-content').innerHTML =
        '<div class="pair-status mismatch">' +
        '<div class="ps-icon"><svg class="icon icon-md"><use href="#icon-x"/></svg></div>' +
        '<div class="ps-text">You rejected this proposal. You can discuss with the other person and try again.</div>' +
        '</div>';
    } catch(e) {
      console.log('[session] Reject failed:', e.message);
      toast('Failed to send rejection');
    }
  }

  async function completeSessionExchange(data) {
    // Proposer: the confirmer has confirmed. Write proposer's chain.
    if (!data.proposal || !sessionPartner) return;
    console.log('[diag-proposer-recv] hasEncrypted=' + !!data.proposal.encrypted_exchange + ' hasKey=' + !!sessionSharedKey + ' rawDesc=' + JSON.stringify(data.proposal.description) + ' rawValue=' + data.proposal.value);
    // Decrypt exchange content if encrypted
    if (data.proposal.encrypted_exchange && sessionSharedKey) {
      try {
        const dec = await HCP.decryptRelayPayload(data.proposal.encrypted_exchange, sessionSharedKey);

        // Layer 3: Verify nonce-bound integrity hash
        if (sessionProposalNonce && sessionProposalIntegrityHash) {
          if (!dec._nonce || dec._nonce !== sessionProposalNonce) {
            console.error('[nonce] VIOLATION: nonce mismatch or missing. Expected:', sessionProposalNonce, 'Got:', dec._nonce);
            sessionViolation('nonce_mismatch');
            return;
          }
          // Recompute integrity hash and verify
          var verifyInput = dec._nonce + '|' + dec.value + '|' + dec.direction + '|' + (dec.description || '') + '|' + (dec.category || '') + '|' + (dec.duration || 0);
          var verifyBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifyInput));
          var verifyHash = Array.from(new Uint8Array(verifyBuf)).map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
          if (verifyHash !== sessionProposalIntegrityHash) {
            console.error('[nonce] VIOLATION: integrity hash mismatch. Expected:', sessionProposalIntegrityHash.substring(0, 16), 'Got:', verifyHash.substring(0, 16));
            sessionViolation('integrity_hash_mismatch');
            return;
          }
          console.log('[nonce] Integrity verified successfully');
        }

        data.proposal.value = dec.value;
        data.proposal.direction = dec.direction;
        data.proposal.description = dec.description;
        data.proposal.category = dec.category;
        data.proposal.duration = dec.duration;
        data.proposal.proposer_photo = dec.photo;
        console.log('[diag-proposer-decrypt-ok] desc=' + JSON.stringify(dec.description) + ' value=' + dec.value);
      } catch(de) {
        console.log('[diag-proposer-decrypt-fail] err=' + de.message + ' usingPendingFallback=' + !!state.pendingProposal);
        // Fallback: use local pending proposal values
        if (state.pendingProposal) {
          data.proposal.value = state.pendingProposal.details.value;
          data.proposal.direction = state.pendingProposal.details.energyState;
          data.proposal.description = state.pendingProposal.details.description;
          data.proposal.category = state.pendingProposal.details.category;
          data.proposal.duration = state.pendingProposal.details.duration;
        }
      }
    }
    console.log('[diag-proposer-post] desc=' + JSON.stringify(data.proposal.description) + ' value=' + data.proposal.value);
    // v2.134.0: the confirmer's device fields come from its sealed snapshot, refreshed just
    // before it confirmed. Never from readable witness columns.
    data._cpXd = null;
    try {
      if (data.partner && data.partner.encrypted_snapshot && sessionSharedKey) {
        var cpSnap = await HCP.decryptRelayPayload(data.partner.encrypted_snapshot, sessionSharedKey);
        if (cpSnap && cpSnap._xd) data._cpXd = cpSnap._xd;
        data._cpBackups = (cpSnap && Array.isArray(cpSnap._backups)) ? cpSnap._backups.slice(0, 3) : [];
      }
    } catch(xdErr) { console.log('[session] confirmer device fields unavailable:', xdErr.message); }
    sessionSetState('done');
    await writeSessionRecord('proposer', data, '');
  }

  async function writeSessionRecord(role, data) {
    // Source of proposal content depends on role.
    //   Confirmer: sessionProposal was populated and decrypted when the proposal
    //   arrived on this device. data.proposal in the /confirm response only carries
    //   the placeholder zeros that the proposer sent in the encrypted-path body
    //   (real content lived in encrypted_exchange and was decrypted INTO sessionProposal).
    //   Using data.proposal here drops description, value, and direction.
    //
    //   Proposer: completeSessionExchange populated data.proposal.* directly (decrypt
    //   or pendingProposal fallback). sessionProposal is null on this side.
    const p = (role === 'confirmer' && sessionProposal) ? sessionProposal : data.proposal;
    if (!p) return;

    // Determine direction and counterparty based on role
    let myDirection, counterpartyFp, counterpartyKey;

    if (role === 'confirmer') {
      // Confirmer: flip the proposer's direction
      myDirection = p.direction === 'provided' ? 'received' : 'provided';
      counterpartyFp = data.proposer ? data.proposer.fingerprint : sessionPartner.fingerprint;
      counterpartyKey = data.proposer ? data.proposer.public_key : sessionPartner.public_key;
    } else {
      // Proposer: use the direction as stated
      myDirection = p.direction;
      counterpartyFp = sessionPartner.fingerprint;
      counterpartyKey = sessionPartner.public_key;
    }

    // Extract counterparty device hash based on role
    var cpDeviceHash;
    if (role === 'confirmer') {
      cpDeviceHash = p.device_hash || undefined;
    } else {
      cpDeviceHash = (data._cpXd && data._cpXd.deviceHash) || undefined;
    }

    // Counterparty's declared name from their thread snapshot. Both sides have
    // each other's snapshot before either writes their record, so this is
    // symmetric: each chain records what the other side declared. Empty/missing
    // is fine -- record.counterpartyName stays undefined in that case.
    var cpName;
    try {
      if (sessionPartner && sessionPartner.thread_snapshot) {
        var _ts = typeof sessionPartner.thread_snapshot === 'string'
          ? JSON.parse(sessionPartner.thread_snapshot)
          : sessionPartner.thread_snapshot;
        cpName = (_ts && _ts._name) || undefined;
      }
    } catch (e) {
      cpName = undefined;
    }

    console.log('[diag-write] role=' + role + ' desc=' + JSON.stringify(p.description) + ' value=' + p.value + ' direction=' + myDirection + ' cpName=' + JSON.stringify(cpName) + ' myDeclName=' + JSON.stringify(state.declarations && state.declarations.name));

    // Countersignature: the other person's signature over the shared act hash.
    // Proposer reads the confirmer's signature from the session; the confirmer
    // kept the proposer's at confirm time. Verified in passthrough, logged only.
    // ENFORCED from v2.147.0 (gate a): the proposer writes nothing unless the confirmer's
    // signature over the act hash is present and verifies against the confirmer's bound key.
    // The confirmer already checked ours before confirming (sessionConfirm).
    var cpActSig, cpFail = '';
    try {
      if (role === 'proposer') {
        cpActSig = (data.proposal && data.proposal.confirmer_act_sig) || (data.confirmer && data.confirmer.act_sig) || undefined;
        if (!sessionActHash) cpFail = 'no act hash on this side';
        else if (!cpActSig) cpFail = 'no confirmer signature';
        else if (!counterpartyKey) cpFail = 'no confirmer key';
        else if (!(await HCP.verifyActSig(sessionActHash, cpActSig, counterpartyKey))) cpFail = 'confirmer signature failed';
      } else {
        cpActSig = sessionCpActSig || undefined;
        if (!cpActSig || !sessionActHash) cpFail = 'proposer signature not held';
      }
    } catch(cpErr) { cpFail = 'check failed: ' + cpErr.message; }
    if (cpFail) {
      console.log('[countersig] REFUSED (' + role + '): ' + cpFail + '; nothing recorded');
      _sessionWritten = false;
      exShowEnded('unsigned');
      return;
    }
    console.log('[countersig] ' + (role === 'proposer' ? 'confirmer' : 'proposer') + ' signature verified; writing');

    const record = HCP.createRecord({
      type: 'exchange',
      value: p.value,
      energyState: myDirection,
      counterparty: counterpartyFp,
      counterpartyName: cpName,
      description: p.description,
      category: p.category || undefined,
      duration: p.duration || undefined,
      counterpartyDeviceHash: cpDeviceHash,
      actHash: sessionActHash || undefined,
      counterpartySig: cpActSig,
    });

    // Capture sensor data and attach to record
    try {
      var snap = await captureSensor();
      if (snap.geo) record.geo = snap.geo;
      // v2.163.0: a fresh high-accuracy fix can time out (5 s) indoors; the position this phone already holds from
      // its location watch, the same one it sends the other phone sealed, stands in. Own position, own record (ruled Oct 3).
      else if (_cachedGeo && typeof _cachedGeo.lat === 'number') { record.geo = { lat: _cachedGeo.lat, lng: _cachedGeo.lng, acc: _cachedGeo.acc }; console.log('[geo] no fresh fix at the record; used the watched position'); }
      if (snap.device) record.device = snap.device;
      if (snap.sensorHash) record.sensorHash = snap.sensorHash;
      record.pohSnapshot = {
        signalHash: snap.signalHash,
        networkHash: snap.networkHash,
        webglHash: snap.webglHash,
        canvasHash: snap.canvasHash,
        batteryState: snap.batteryState,
        capabilityMask: snap.capabilityMask,
        capturedAt: snap.timestamp
      };
      // Refresh cached geo and device hash for cross-device exchange on next transaction
      if (snap.geo) _cachedGeo = snap.geo;
      try { _cachedDeviceHash = await quickDeviceHash(); } catch(e) {}
    } catch(sensorErr) {
      console.log('[sensor] Capture failed:', sensorErr.message);
    }

    // --- Integrity fields ---
    // 1. Exchange path: how this exchange was initiated
    record.exchangePath = HCP.EXCHANGE_PATHS.SESSION;
    record.connectivityAvailable = navigator.onLine;

    // 2. Entropy chaining: hash of previous record's sensor data
    try {
      var ep = await HCP.chainEntropyPrev(state.chain);
      if (ep) record.entropyPrev = ep;
    } catch(epErr) {
      console.log('[integrity] entropyPrev failed:', epErr.message);
    }

    // 3. Clock skew: delta between counterparty's fresh device_ts and ours.
    // IMPORTANT: we only write clockSkew on the PROPOSER side. The confirmer's
    // view of the proposer's device_ts is polluted by review time — the
    // proposer sent their proposal up to minutes earlier, and at confirmation
    // write time Date.now() - proposer_device_ts = clock_drift + review_time.
    // Writing that would corrupt the chain-wide clock-agreement signal with
    // fake drift any time someone takes a moment to read a proposal.
    //
    // The proposer's side, by contrast, receives the confirmer's device_ts in
    // the confirmation payload with millisecond freshness — that's real clock
    // drift, not elapsed time. So clockSkew is only written on proposer
    // records, and the aggregate still has plenty of samples across a chain
    // of exchanges (each exchange has one proposer).
    try {
      if (role === 'proposer') {
        var counterpartyTs = (data.proposal && data.proposal.confirmer_device_ts) || p.confirmer_device_ts;
        if (typeof counterpartyTs === 'number') {
          record.clockSkew = Date.now() - counterpartyTs;
        }
      }
      // Confirmer: intentionally skipped — see comment above.
    } catch(csErr) {
      console.log('[integrity] clockSkew failed:', csErr.message);
    }

    // 4. Chain Merkle root: snapshot of full chain state at exchange time
    try {
      var mr = await HCP.chainMerkleRoot(state.chain);
      if (mr) record.chainMerkleRoot = mr;
    } catch(mrErr) {
      console.log('[integrity] merkleRoot failed:', mrErr.message);
    }

    // 5. Cross-device sensor hash, platform, and geo (non-serialized metadata)
    try {
      // v2.134.0: read only from sealed content (the decrypted proposal, or the confirmer's snapshot).
      var cx = role === 'confirmer'
        ? { sensorHash: p.sensor_hash, platform: p.platform, geo: p.geo }
        : (data._cpXd || {});
      if (cx.sensorHash) record.counterpartySensorHash = cx.sensorHash;
      if (cx.platform) record.counterpartyPlatform = cx.platform;
      if (cx.geo) { try { record.counterpartyGeo = typeof cx.geo === 'string' ? JSON.parse(cx.geo) : cx.geo; } catch(e) {} }
    } catch(xdErr) {}

    await appendRecord(record);
    // v2.120.0 (Michael, Oct 6): the package's lines stay in the app beside the record, keyed by the
    // shared act hash, never in the chain. Rides in backups with declarations.
    try {
      var bdKeep = role === 'confirmer' ? (sessionProposal && sessionProposal.breakdown) : (state.pendingProposal && state.pendingProposal.breakdown);
      if (bdKeep && sessionActHash) {
        if (!state.declarations.receipts) state.declarations.receipts = {};
        // v2.121.0: the receipt is signed by whoever wrote the lines (the proposer).
        var rcSig = role === 'confirmer' ? (sessionProposal && sessionProposal.breakdownSig) : (state.pendingProposal && state.pendingProposal.breakdownSig);
        var rcKey = role === 'confirmer' ? (sessionPartner && sessionPartner.public_key) : mySigningKeyJwk(); // the key this phone signs with (device key on a second device)
        var rcBy = role === 'confirmer' ? (sessionPartner && sessionPartner.fingerprint) : state.fingerprint;
        var rc = { breakdown: bdKeep, at: Date.now() };
        if (rcSig && rcKey) { rc.sig = rcSig; rc.signerKey = rcKey; rc.signedBy = rcBy || ''; }
        state.declarations.receipts[sessionActHash] = rc;
        if (rc.sig) { var rcAh2 = sessionActHash; receiptCheck(rcAh2, rc).then(function(ok) { rc.checked = ok ? 'ok' : 'changed'; save(); }); }
      }
    } catch (rcErr) { console.log('[receipt] keep failed:', rcErr.message); }
    // Hop close (Oct 16 2026, registry Component 1): write, then sign, then send. Both phones
    // write WAITING here. Ruled Oct 16 (Michael): neither phone carries anything forward until
    // the walk of the hops is done. The confirmer goes FINAL on the proposer's receipt (hop 3),
    // the proposer on the confirmer's receipt (hop 4). A Waiting record counts for nothing.
    // Needs the sealed nonce from hop 1; a partner app without it leaves the record as before.
    var closeCtx = null;
    closeTraceReset(role); // v2.153.1: the trace starts before the gate, so a phone that never builds a context says why on screen
    try {
      var closeNonce = role === 'confirmer' ? (sessionProposal && sessionProposal._nonce) : sessionProposalNonce;
      if (sessionActHash && closeNonce && sessionSharedKey && sessionSid && sessionPartner && sessionPartner.public_key && sessionCode) {
        HCP.setClose(record, HCP.CLOSE_WAITING, 2);
        record.closeRole = role; record.closeNonce = closeNonce; // v2.157.0: so a Waiting record can be finished on a later pipe (reconnect)
        var pList = role === 'proposer' ? (sessionMyBackups || []) : ((sessionProposal && sessionProposal._backups) || []);
        var cList = role === 'proposer' ? (data._cpBackups || []) : (sessionMyBackups || []);
        closeTrace(role === 'proposer' ? 'hop 1 sent (proposal), hop 2 received (their signature): my record is WAITING' : 'hop 1 received (proposal), hop 2 sent (my signature): my record is WAITING');
        closeCtx = { role: role, code: sessionCode, url: getSessionWitnessUrl(), key: sessionSharedKey, sid: sessionSid, partner: { fingerprint: sessionPartner.fingerprint, public_key: sessionPartner.public_key }, nonce: closeNonce, actHash: sessionActHash, record: record, seen: 2,
          servers: closeServerOrder(getSessionWitnessUrl(), pList, cList), alts: [], pendingHop: 0 };
      } else {
        var missing = [];
        if (!sessionActHash) missing.push('act hash'); if (!closeNonce) missing.push('nonce'); if (!sessionSharedKey) missing.push('shared key'); if (!sessionSid) missing.push('session id');
        if (!(sessionPartner && sessionPartner.public_key)) missing.push('partner key'); if (!sessionCode) missing.push('session code');
        console.log('[close] no close context (missing: ' + missing.join(', ') + '); record kept as before');
        closeTrace('NO CLOSE: missing ' + missing.join(', ') + '; record kept as before (not Waiting, not Final)');
      }
    } catch (ce) { console.log('[close] setup failed:', ce.message); closeTrace('close setup FAILED: ' + ce.message); }
    save();

    // Witness attestation
    if (counterpartyKey) {
      submitWitness(record, counterpartyKey);
    }

    // Clean up session state
    stopSessionPoll();
    sessionPartner = null;
    sessionProposal = null;
    sessionActHash = null;
    sessionCpActSig = null;

    // Remove from pending — save code before clearing
    const codeForCleanup = sessionCode;
    const pending = loadPending();
    const idx = pending.findIndex(pi => pi.transport === 'session' && pi.sessionCode === codeForCleanup);
    if (idx >= 0) {
      pending.splice(idx, 1);
      savePending(pending);
    } else {
      // Broader cleanup — remove any session pending items that look stale
      const beforeLen = pending.length;
      const cleaned = pending.filter(pi => pi.transport !== 'session');
      if (cleaned.length < beforeLen) {
        savePending(cleaned);
      }
    }

    sessionCode = null;
    sessionTheirCode = null;
    sessionRole = null;

    // Layer 4: Record success for server reputation
    var witnessUrl = getWitnessUrl();
    if (witnessUrl) recordServerSuccess(witnessUrl);

    // Close the modal directly. The new exchange now lives in the
    // chain and will appear at the top of Home in the In flight card
    // (as a Pending witness row). closeExchange() handles
    // cleanupSession, modal close, refreshHome, and the 'Exchange
    // complete' toast (gated on _sessionWritten which is true by this
    // point). The legacy 'Exchange recorded' Done screen with its
    // 'Return to home' button is no longer shown -- the user lands
    // directly on Home with the new exchange visible.
    // Screens 8 and 9: the holder's number moves, then the check and
    // the sentence stay until Done. Plays only if the layout is on
    // screen; closeExchange then runs the invite pipeline hooks
    // (_exRV.finish). Otherwise finish here as before.
    // v2.155.0 (Michael, Oct 16): with the hop close, the ladder screen shows the steps as they really
    // happen and the wave plays only once this phone's record is Final. Without it (an older partner app),
    // the wave plays as before.
    var played = false;
    if (closeCtx) {
      if (exRVIsShowing()) { try { ldrStart(role); played = true; _exRV.finish = true; } catch(le) { console.log('[ladder] failed:', le.message); } }
      closeRun(closeCtx);
    } else {
      try { played = exPlayCompletion(); } catch(pe) { console.log('[ex-flow] completion play failed:', pe.message); }
    }
    if (!played) {
      closeExchange();
      // Invite pipeline room sweep: return the inviter to the queue.
      try { roomExchangeCompleted(); } catch(_) {}
      // Invite pipeline redeemer side: clear the redeemed record and
      // surface the install step for a fresh invitee.
      try { inviteRedeemedCompleted(); } catch(_) {}
    }

    // Schedule a follow-up refresh so the row exits the In flight
    // hold and drops to Recent at the right moment. Without this,
    // refreshHome only fires when state changes (witness attestation,
    // tab switches), and the row could sit in In flight indefinitely
    // even after the hold window has elapsed. The 4100ms matches the
    // IN_FLIGHT_HOLD_MS in renderHomeTab plus a small margin to make
    // the filter cleanly switch sides.
    setTimeout(function() {
      try { if (typeof refreshHome === 'function') refreshHome(); } catch(_) {}
    }, 4100);
  }

  // ===== The hop close (dev v2.149.0, Oct 16 2026; registry Component 1) =====
  // After both records are written, hops 3 and 4 are signed receipts carried as sealed
  // thread messages (t: 'close') over the witness that relayed the exchange. The witness
  // row changes by nothing: the hop number, nonce and act hash travel inside the sealed
  // content. Proposer: sends hop 3, waits for hop 4 (close confirmed). Confirmer: waits
  // for hop 3 (record goes final), sends hop 4. A hop that does not arrive within
  // CLOSE_TIMEOUT_MS is a stall: the record stays as it is (the rendezvous to another
  // server is the next build step) and the stall is logged.
  var CLOSE_POLL_MS = 2000, CLOSE_TIMEOUT_MS = 25000, CLOSE_MOVE_MS = 15000, CLOSE_MAX_SERVERS = 5, CLOSE_WRAP_MS = 120000;
  var _closeTimer = null;
  // The backup witnesses this phone names: trusted, unquarantined, not the session witness, three at most.
  function closeBackupList(exclude) {
    var cur = exclude || getSessionWitnessUrl();
    try { return attestWitnessOrder().filter(function(u) { return u && u !== cur; }).slice(0, 3); } catch (e) { return []; }
  }
  // The agreed order both phones walk on a stall: the proposer's named list, then the confirmer's,
  // then the built-in seeds, never the witness that stalled, five at most. Deterministic on both phones.
  function closeServerOrder(cur, pList, cList) {
    var out = [], seen = {}; seen[cur] = true;
    function add(u) { if (u && typeof u === 'string' && /^https?:\/\//.test(u) && !seen[u] && out.length < CLOSE_MAX_SERVERS) { seen[u] = true; out.push(u); } }
    (pList || []).forEach(add); (cList || []).forEach(add);
    try { var set = getEffectiveTrustSet(); for (var i = 0; i < set.length; i++) if (set[i] && set[i].url) add(set[i].url); } catch (e) {}
    return out;
  }
  // Box codes: derived from the sealed nonce (which no witness ever sees) and the act hash, one per
  // direction, so both phones find the same slots on any server and a witness cannot guess them.
  async function closeBoxCode(ctx, role) {
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hep-box1|' + ctx.nonce + '|' + ctx.actHash + '|' + role));
    return HCP.bufToHex(buf).slice(0, 32);
  }
  function closeRun(ctx) {
    if (ctx.role === 'proposer') {
      // v2.161.0 (Michael, Oct 18): the test switch is back, dev only: hold hop 3 here and hop 4 on the
      // confirmer for 5 s each, time to flip airplane mode on purpose. Removed in 2.156.0, wanted again
      // for the spoken-code and reconnect walks. Hops 1 and 2 are not delayed (the polling path).
      new Promise(function(res) { setTimeout(res, closeTestDelay(3)); }).then(function() { return closeSendHop(ctx, 3); }).then(function(sentOk) {
        if (sentOk) ldrDone(3);
        closeWait(ctx, 4, function() {
          try { HCP.setClose(ctx.record, HCP.CLOSE_FINAL, 4); } catch (e) { console.log('[close] final failed:', e.message); return; }
          ldrDone(4);
          ctx.record.closeConfirmed = true; save(); console.log('[close] hop 4 received: record final, close confirmed on both'); closeTrace('hop 4 received: my record is FINAL, close confirmed on both'); closeRefresh();
        });
      });
    } else {
      closeWait(ctx, 3, function() {
        try { HCP.setClose(ctx.record, HCP.CLOSE_FINAL, 3); } catch (e) { console.log('[close] final failed:', e.message); return; }
        save(); console.log('[close] hop 3 received: record final'); closeTrace('my record is FINAL'); closeRefresh();
        ldrDone(4);
        setTimeout(function() { closeSendHop(ctx, 4); }, closeTestDelay(4));
      });
    }
  }
  function closeTestDelay(hop) {
    var on = state.settings.testDelayReceipt && /\/dev\//.test(location.pathname);
    if (on) console.log('[close] test switch: holding hop ' + hop + ' for 5 s');
    return on ? 5000 : 0;
  }
  async function closeSealHop(ctx, hop) {
    var h = await HCP.signHop(hop, ctx.nonce, ctx.actHash, state.privateKey);
    var o = await HCP.signSealed({ t: 'close', h: h }, state.fingerprint, ctx.partner.fingerprint, ctx.sid, state.privateKeyJwk);
    return await HCP.encryptRelayPayload(o, ctx.key);
  }
  // Post the hop to the session witness's thread and, if this phone has moved, to the box on
  // every backup tried so far. Posting is idempotent: the same signed bits under the same nonce.
  async function closeSendHop(ctx, hop) {
    ctx.pendingHop = hop;
    try {
      if (!ctx.sealed || ctx.sealed.hop !== hop) ctx.sealed = { hop: hop, enc: await closeSealHop(ctx, hop) };
      var resp = await serverFetch(ctx.url + '/session/' + ctx.code + '/thread', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ encrypted_snapshot: ctx.sealed.enc }) });
      console.log('[close] hop ' + hop + ' sent' + (resp.ok ? '' : ' (server said ' + resp.status + ')'));
      closeTrace('hop ' + hop + ' sent to ' + closeHost(ctx.url) + (resp.ok ? '' : ' (server said ' + resp.status + ')'));
      var took = resp.ok;
    } catch (e) { console.log('[close] hop ' + hop + ' send failed:', e.message); closeTrace('hop ' + hop + ' send FAILED (' + e.message + ')'); }
    for (var i = 0; i < ctx.alts.length; i++) closePostBox(ctx, ctx.alts[i]);
    return !!took;
  }
  async function closePostBox(ctx, alt) {
    if (!ctx.pendingHop) return;
    try {
      if (!ctx.sealed || ctx.sealed.hop !== ctx.pendingHop) ctx.sealed = { hop: ctx.pendingHop, enc: await closeSealHop(ctx, ctx.pendingHop) };
      if (!ctx.boxOut) ctx.boxOut = await closeBoxCode(ctx, ctx.role);
      var r = await serverFetch(alt + '/box/' + ctx.boxOut, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sealed: ctx.sealed.enc }) });
      console.log('[close] hop ' + ctx.pendingHop + ' left at ' + alt + (r.ok ? '' : ' (server said ' + r.status + ')'));
    } catch (e) { console.log('[close] box post failed at ' + alt + ': ' + e.message); }
  }
  // Open and check one sealed packet; true when it is the hop this phone is waiting for.
  async function closeOpen(ctx, hop, blob, from) {
    var o;
    try { o = await HCP.decryptRelayPayload(blob, ctx.key); } catch (de) { console.log('[close] packet from ' + from + ' would not open'); return false; }
    if (!o || o.t !== 'close') return false; // the partner's earlier snapshot; not a hop
    var vs = await HCP.verifySealed(o, ctx.partner.fingerprint, state.fingerprint, ctx.sid, ctx.partner.public_key);
    if (!vs.ok) { console.log('[close] sealed hop from ' + from + ' refused: ' + vs.error); return false; }
    var vh = await HCP.verifyHop(o.h, { hop: hop, nonce: ctx.nonce, actHash: ctx.actHash, seen: ctx.seen }, ctx.partner.public_key);
    if (!vh.ok) { console.log('[close] hop from ' + from + ' refused: ' + vh.error); return false; }
    return true;
  }
  // Wait for a hop. Polls the session witness's thread; after CLOSE_TIMEOUT_MS with nothing, moves
  // to the next agreed backup (and keeps every server tried in the poll, so the two phones cannot
  // drift apart along the list), every CLOSE_MOVE_MS. Blame (Michael, Oct 16): when the hop lands
  // on a backup while the session witness kept answering, the session witness dropped it and is
  // marked down; when it reaches no server, nobody is blamed. Out of servers: a stall, the record
  // stays as written, and the close resumes only while both phones are still in this session.
  function closeWait(ctx, hop, onHop) {
    closeStop();
    var seenBlob = null, seenBox = {}, started = Date.now(), lastMove = started, busy = false, done = false;
    ctx.oldAnswering = false;
    function arrived(from) {
      if (done) return; done = true; ctx.seen = hop; closeStop();
      closeTrace('hop ' + hop + ' received by ' + closeHost(from) + (from !== ctx.url ? (ctx.oldAnswering ? ' (' + closeHost(ctx.url) + ' dropped it)' : ' (' + closeHost(ctx.url) + ' was not answering)') : ''));
      if (from !== ctx.url) {
        if (ctx.oldAnswering) { console.log('[close] hop ' + hop + ' came by ' + from + ' while ' + ctx.url + ' kept answering: it dropped the hop'); recordServerFailure(ctx.url, 'dropped hop ' + hop); }
        else console.log('[close] hop ' + hop + ' came by ' + from + '; ' + ctx.url + ' was not answering, no blame');
      }
      onHop();
    }
    async function tick() {
      if (busy || done) return; busy = true;
      try {
        var now = Date.now();
        var waited = now - lastMove, limit = ctx.wrap ? CLOSE_WRAP_MS : (ctx.alts.length ? CLOSE_MOVE_MS : CLOSE_TIMEOUT_MS);
        if (!ctx.alts.length && now - started > LDR_SLOW_MS && !ctx.slowShown) { ctx.slowShown = true; ldrSub(ctx.wrap ? 'Waiting for ' + (closeFirstName(ctx.record && ctx.record.counterpartyName)) : 'Weak connection. Still trying.'); }
        if (waited > limit) {
          if (ctx.alts.length < ctx.servers.length) {
            var alt = ctx.servers[ctx.alts.length]; ctx.alts.push(alt); lastMove = now;
            console.log('[close] hop ' + hop + ' not here after ' + Math.round(waited / 1000) + ' s; trying ' + alt + ' (' + ctx.alts.length + ' of ' + ctx.servers.length + ')');
            closeTrace('hop ' + hop + ' not here after ' + Math.round(waited / 1000) + 's, trying ' + closeHost(alt) + ' (' + ctx.alts.length + ' of ' + ctx.servers.length + ')');
            ldrSub('Trying another server');
            closeRefresh();
            await closePostBox(ctx, alt);
          } else {
            closeStop(); ctx.stalled = hop;
            console.log('[close] STALL: hop ' + hop + ' reached no server (' + (1 + ctx.servers.length) + ' tried) in ' + Math.round((now - started) / 1000) + ' s');
            closeTrace('STALL: hop ' + hop + ' never arrived, ' + (1 + ctx.servers.length) + ' servers tried; record stays as it is');
            ldrStall(ctx);
            closeRefresh(); return;
          }
        }
        // the session witness's thread
        try {
          var r = await serverFetch(ctx.url + '/session/' + ctx.code);
          if (r.ok) {
            ctx.oldAnswering = true;
            var data = await r.json(); var blob = data && data.partner && data.partner.encrypted_snapshot;
            if (blob && blob !== seenBlob) { seenBlob = blob; if (await closeOpen(ctx, hop, blob, ctx.url)) { arrived(ctx.url); return; } }
          }
        } catch (e) { ctx.oldAnswering = false; }
        // every backup tried so far
        if (!ctx.boxIn) ctx.boxIn = await closeBoxCode(ctx, ctx.role === 'proposer' ? 'confirmer' : 'proposer');
        for (var i = 0; i < ctx.alts.length && !done; i++) {
          var alt = ctx.alts[i];
          try {
            var rb = await serverFetch(alt + '/box/' + ctx.boxIn);
            if (!rb.ok) continue;
            var db = await rb.json(); if (!db || !db.found || !db.sealed || db.sealed === seenBox[alt]) continue;
            seenBox[alt] = db.sealed;
            if (await closeOpen(ctx, hop, db.sealed, alt)) { arrived(alt); return; }
          } catch (e) {}
        }
      } catch (e) { console.log('[close] poll error:', e.message); }
      finally { busy = false; }
    }
    _closeTimer = setInterval(tick, CLOSE_POLL_MS);
    setTimeout(tick, 300);
  }
  function closeStop() { if (_closeTimer) { clearInterval(_closeTimer); _closeTimer = null; } }
  // v2.156.0 (Michael, Oct 16): the dev hop trace on Home is gone; the ladder is the real screen. closeTrace
  // stays as a no-op so the close keeps its call sites; the [close] console lines carry the same story.
  try { sessionStorage.removeItem('hep_dev_trace'); } catch (_) {}
  function closeTrace(line) {}
  function closeTraceReset(role) {}
  function closeTraceHTML() { return ''; }
  function closeHost(u) { try { return new URL(u).host.replace(/\.humanexchangeprotocol\.org$|\.thesitefit\.com$/, ''); } catch (_) { return String(u); } }
  function closeRefresh() { try { if (typeof refreshHome === 'function') refreshHome(); } catch (_) {} }
  function closeFirstName(n) { return String(n || 'them').trim().split(/\s+/)[0] || 'them'; }

  // ===== Reconnect (dev v2.157.0, Oct 17 2026; registry Component 1, one ladder, two carriers) =====
  // A Waiting record is finished the next time the two people open an exchange with each other.
  // The receipts are signed by the chain key, not the session key, so they hold over any pipe:
  // once the new pipe is up and the mark compared, the proposer sends its receipt (hop 3) again,
  // signed to the new session, and waits for hop 4; the confirmer answers a receipt for any
  // record it holds with that act hash, finalising it if it was still waiting. The person
  // chooses nothing: the app finds the record by the other chain's fingerprint. Nothing new
  // reaches the witness: the same sealed thread message as the live close.
  var _closeListen = null, _closeSas = false, _closeHeld = null, _closeWrapping = false;
  function closeRecordsWith(fp) {
    return (state.chain || []).filter(function(r) { return r && HCP.isAct(r) && r.type !== HCP.RECORD_TYPE_REPAIR && r.counterparty === fp && r.closeNonce && r.actHash; });
  }
  function closeWrapCtx(record, role) {
    return { role: role, code: sessionCode, url: getSessionWitnessUrl(), key: sessionSharedKey, sid: sessionSid, partner: { fingerprint: sessionPartner.fingerprint, public_key: sessionPartner.public_key },
      nonce: record.closeNonce, actHash: record.actHash, record: record, seen: 2, servers: [], alts: [], pendingHop: 0, wrap: true };
  }
  // The ladder for a record finished later: the same screen, built from the record instead of the live proposal.
  function closeWrapShow(record, role) {
    _closeWrapping = true;
    try { stopSessionPoll(); } catch (_) {}
    _exRV.p = { breakdown: null, value: Number(record.value) || 0, task: record.description || '', category: record.category || '', duration: record.duration || 0, myDirection: record.energyState };
    _exRV.other = record.counterpartyName || exPartnerName(); _exRV.ts = exRVTs(); _exRV.before = HCP.walletBalance(state.chain); _exRV.finish = true;
    _exRV.shieldOpen = false; _exRV.threadOpen = false; _exRV.similarOpen = false;
    showExStep('rv'); exRenderRV('ladder'); ldrStart(role);
  }
  // Proposer, after the mark: a Waiting record with this person is finished now, instead of a new proposal.
  function closeResumeProposer() {
    if (!sessionPartner || !sessionSharedKey || !sessionSid || !sessionCode) return false;
    var W = closeRecordsWith(sessionPartner.fingerprint).filter(function(r) { return r.closeRole === 'proposer' && !HCP.isFinal(r); });
    if (!W.length) return false;
    var rec = W[W.length - 1]; // the most recent; one at a time
    console.log('[close] reconnect: finishing a waiting record with ' + String(sessionPartner.fingerprint).slice(0, 12) + ' (hop 3 again, wait for 4)');
    closeStop(); closeListenStop();
    closeWrapShow(rec, 'proposer');
    closeRun(closeWrapCtx(rec, 'proposer'));
    return true;
  }
  // Confirmer: a receipt arrived on this pipe. Held until the mark is confirmed; then answered.
  async function closeIncoming(o) {
    if (!o || o.t !== 'close' || !o.h || o.h.hop !== 3) return;
    if (!_closeSas) { _closeHeld = o; return; }
    if (_closeWrapping) return;
    try {
      var vs = await HCP.verifySealed(o, sessionPartner.fingerprint, state.fingerprint, sessionSid, sessionPartner.public_key);
      if (!vs.ok) { console.log('[close] reconnect receipt refused: ' + vs.error); return; }
      var rec = closeRecordsWith(sessionPartner.fingerprint).filter(function(r) { return r.closeRole === 'confirmer' && r.actHash === o.h.actHash; })[0];
      if (!rec) { console.log('[close] reconnect receipt names no record of mine'); return; }
      var vh = await HCP.verifyHop(o.h, { hop: 3, nonce: rec.closeNonce, actHash: rec.actHash, seen: 2 }, sessionPartner.public_key);
      if (!vh.ok) { console.log('[close] reconnect receipt refused: ' + vh.error); return; }
      var was = HCP.isFinal(rec) ? 'already final (their hop 4 was lost)' : 'waiting';
      closeListenStop();
      var ctx = closeWrapCtx(rec, 'confirmer'); ctx.seen = 3;
      closeWrapShow(rec, 'confirmer');
      try { HCP.setClose(rec, HCP.CLOSE_FINAL, 3); } catch (e) { console.log('[close] final failed:', e.message); return; }
      save(); console.log('[close] reconnect: hop 3 received, record was ' + was + ', now final; sending hop 4'); closeRefresh();
      ldrDone(4);
      await closeSendHop(ctx, 4);
    } catch (e) { console.log('[close] reconnect failed:', e.message); }
  }
  function closeFlushHeld() { var o = _closeHeld; _closeHeld = null; if (o) closeIncoming(o); }
  // Listens on the session thread from connect until a proposal or an end: a receipt may come
  // before or after the snapshot, and the snapshot poll stops once the snapshot is in.
  function closeListenStart() {
    closeListenStop();
    var seen = null, ticks = 0, busy = false;
    _closeListen = setInterval(async function() {
      if (busy) return; busy = true;
      try {
        if (!sessionSharedKey || !sessionCode || ++ticks > 240) { closeListenStop(); return; }
        var r = await serverFetch(getSessionWitnessUrl() + '/session/' + sessionCode);
        if (!r.ok) return;
        var d = await r.json(); var blob = d && d.partner && d.partner.encrypted_snapshot;
        if (!blob || blob === seen) return; seen = blob;
        var o = null; try { o = await HCP.decryptRelayPayload(blob, sessionSharedKey); } catch (_) { return; }
        if (o && o.t === 'close') closeIncoming(o);
      } catch (_) {} finally { busy = false; }
    }, CLOSE_POLL_MS);
  }
  function closeListenStop() { if (_closeListen) { clearInterval(_closeListen); _closeListen = null; } }
  function closeReconnectReset() { closeListenStop(); _closeSas = false; _closeHeld = null; _closeWrapping = false; }

  // ===== Session presence and cancel (dev v2.70.0, Batch 2) =====
  // A light heartbeat runs from connection to the end of the session,
  // separate from the main poll (which stops at several points, e.g.
  // while the receiver reads a proposal). It keeps this phone counted
  // as present on the witness and listens for the other person ending
  // the exchange. Needs witness v2.7.0; against an older witness the
  // response carries no presence fields, _exPresenceLive stays false,
  // and the interim behaviour stays (X on Wait, local-only cancel).
  // Never awaited on the proposal/confirm path.
  var _exPresenceTimer = null;
  var _exPresenceLive = false;   // witness reports presence (v2.7.0+)
  var _exEndedBy = null;         // set once the other person ended it
  var _exEndedByMe = false;      // this phone is the one that ended it
  function exPresenceStart() {
    if (_exPresenceTimer) return;
    _exPresenceTimer = setInterval(exPresenceTick, 8000);
  }
  function exPresenceStop() {
    if (_exPresenceTimer) { clearInterval(_exPresenceTimer); _exPresenceTimer = null; }
  }
  function exPresenceTick() {
    if (!sessionCode || _sessionWritten || _exEndedBy) return;
    var url = getSessionWitnessUrl();
    if (!url) return;
    serverFetch(url + '/session/' + sessionCode).then(function(resp) {
      if (!resp.ok) return null;
      return resp.json();
    }).then(function(data) {
      if (data) exPresenceRead(data);
    }).catch(function() {});
  }
  // Reads the additive v2.7.0 fields. Returns true if the session ended.
  function exPresenceRead(data) {
    if (!data || typeof data !== 'object') return false;
    if (Object.prototype.hasOwnProperty.call(data, 'partner_present') && !_exPresenceLive) {
      _exPresenceLive = true;
      exFrameXRefresh();
    }
    if (data.cancelled && !data.cancelled.by_me && !_sessionWritten) {
      exShowEnded(data.cancelled.reason === 'disconnected' ? 'disconnected' : 'cancelled');
      return true;
    }
    return false;
  }
  // Tell the witness this phone is ending the exchange, so the other
  // phone sees the end screen. Fire and forget.
  function exNotifyCancel() {
    try {
      if (!sessionCode || !sessionPartner || _sessionWritten || _exEndedBy) return;
      var url = getSessionWitnessUrl();
      if (!url) return;
      serverFetch(url + '/session/' + sessionCode + '/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'cancelled' })
      }).catch(function() {});
    } catch(_) {}
  }
  // The other person cancelled or disconnected (Oct 2 ruling 6).
  function exShowEnded(reason) {
    if (_exEndedBy) return;
    _exEndedBy = reason;
    _exRV.endedName = sessionPartner ? exPartnerName() : (_exRV.other || 'The other person');
    stopSessionPoll();
    exPresenceStop();
    try { stopSnapshotPoll(); } catch(_) {}
    state.pendingProposal = null;
    localStorage.removeItem('hcp_dev_pending_proposal');
    // Even if they have stepped away to another screen, the end screen
    // opens over it: once piped, both sides must know where they stand.
    exEnsureOverlay();
    showExStep('rv');
    exRenderRV('ended');
  }
  function exEndedHTML() {
    var n = esc(_exRV.endedName || 'The other person');
    var line;
    var sub = 'Nothing was recorded.';
    if (_exEndedBy === 'self') { line = 'This is your own chain'; sub = 'A chain cannot exchange with itself, even from another device. Nothing was recorded.'; }
    else if (_exEndedBy === 'unsigned') { line = 'The signatures did not check'; sub = 'The other phone\u2019s signature on these terms was missing or did not match, so nothing was recorded on this phone. Try again, or try again on a different server.'; }
    else if (_exEndedByMe) line = 'You cancelled the exchange';
    else line = _exEndedBy === 'disconnected' ? n + ' disconnected from the exchange' : n + ' cancelled the exchange';
    var h = '<div class="exs-settle exs-ended" style="align-items:center; text-align:center">';
    h += '<div class="exs-grow"></div>';
    h += '<div class="exs-settle-check exs-ended-x"><svg viewBox="0 0 24 24" width="48" height="48"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg></div>';
    h += '<div class="exs-t" style="margin-top:22px">' + line + '</div>';
    h += '<div class="exs-body" style="margin-top:8px; color:var(--text-faint)">' + sub + '</div>';
    h += '<div class="exs-grow" style="flex:1.2"></div>';
    h += '<div class="exs-settle-btns"><button class="btn btn-primary" style="width:100%;" onclick="App.exRVDone()">Done</button></div>';
    h += '</div>';
    return h;
  }
  // Corner X visibility for the current sheet. Hidden on Processing,
  // Settled and the end screen; hidden on Wait once presence is live
  // (DESIGN.md 2c: the sender waits).
  function exFrameXRefresh() {
    var xb = document.getElementById('exchange-close');
    if (!xb) return;
    var rv = document.getElementById('ex-step-rv');
    var onRV = rv && rv.classList.contains('active');
    var st = _exRV.state;
    var hide = onRV && (st === 'flow' || st === 'done' || st === 'ended' || st === 'ladder' || st === 'notconfirmed' || st === 'saycode' || (st === 'wait' && _exPresenceLive));
    xb.style.visibility = hide ? 'hidden' : '';
  }

  function cleanupSession() {
    clearTimeout(_exJoinCheck); _exJoinCheck = null;
    try { _exRevealOnce = false; _exWaitT0 = 0; } catch(_) {}
    stopSessionPoll();
    exPresenceStop();
    _exPresenceLive = false;
    _exEndedBy = null;
    _exEndedByMe = false;
    sessionWitnessUrl = null;
    try { _exOverlapCache = { salt: null, shared: null }; _exChainReadState = { mine: 0, theirs: 0, shared: 0, shieldOpen: false, threadOpen: false, photoOpen: false }; } catch(_) {}
    stopSnapshotPoll();
    try { closeReconnectReset(); } catch(_) {} // v2.157.0
    sessionCode = null;
    sessionTheirCode = null;
    sessionPartner = null;
    sessionProposal = null;
    sessionRole = null;
    sessionSharedKey = null; sessionSid = null;
    sessionSASHash = null;
    sessionExpectedState = null;
    sessionProposalNonce = null;
    sessionMyBackups = null;
    sessionProposalIntegrityHash = null;
    sessionActiveTab = 'texture';
    _sessionWritten = false;
    _pollBusy = false;
  }


  function initiatorConfirmScan() {
    // User confirms the other person has scanned their QR
    showExStep('waiting');
    document.getElementById('ex-waiting-status').textContent = "They're reviewing your proposal...";
    document.getElementById('ex-waiting-title').textContent = 'Waiting for their response';
    document.getElementById('ex-waiting-desc').textContent = 'Once they confirm, they\'ll show you a return code to scan.';
    document.getElementById('ex-waiting-scan').style.display = 'block';
    document.getElementById('ex-waiting-paste').style.display = 'none';
    // Start relay polling if server available
    startRelayPolling();
  }

  function initiatorConfirmSent() {
    // User confirms they've sent the proposal by message
    showExStep('waiting');
    document.getElementById('ex-waiting-status').textContent = "They're reviewing your proposal...";
    document.getElementById('ex-waiting-title').textContent = 'Waiting for their reply';
    document.getElementById('ex-waiting-desc').textContent = 'When they confirm, they\'ll send you a reply. Paste it below.';
    document.getElementById('ex-waiting-scan').style.display = 'none';
    document.getElementById('ex-waiting-paste').style.display = 'block';
    // Start relay polling if server available
    startRelayPolling();
  }

  function initiatorReadyScan() {
    // The other person is showing a return QR — open camera via URL scheme
    const pp = state.pendingProposal;
    if (!pp) { toast('No pending proposal found'); return; }
    // For now, show paste option as well
    document.getElementById('ex-waiting-title').textContent = 'Scan their code';
    document.getElementById('ex-waiting-desc').textContent = 'Open your phone\'s camera and point it at their QR code.';
    document.getElementById('ex-waiting-status').textContent = 'Ready to scan...';
    // Show paste as fallback
    document.getElementById('ex-waiting-paste').style.display = 'block';
    document.getElementById('ex-waiting-scan').innerHTML = '<button class="btn btn-secondary" style="margin-top:8px;" onclick="App.initiatorGoBack()">Back — they\'re not ready yet</button>';
  }

  function initiatorGoBack() {
    // Go back to waiting state
    if (state.proposalPath === 'inperson') {
      initiatorConfirmScan();
    } else {
      initiatorConfirmSent();
    }
  }

  function startRelayPolling() {
    // Check if relay is available and start polling for settlement
    if (!state.pendingProposal || !state.witnessServers || !state.witnessServers.length) return;
    const pp = state.pendingProposal;
    if (!pp.handshakeId) return;
    // Poll relay for settlement
    if (state.relayPollInterval) clearInterval(state.relayPollInterval);
    state.relayPollInterval = setInterval(async () => {
      try {
        const settlement = await tryRelayGet(pp.handshakeId);
        if (settlement) {
          clearInterval(state.relayPollInterval);
          state.relayPollInterval = null;
          // Auto-complete — relay delivered the settlement
          try {
            const parsed = HCP.parseConfirmationPayload(settlement);
            await completeInitiatorSide(parsed);
          } catch(e) { console.error('Relay settlement parse failed', e); }
        }
      } catch(e) { /* silent */ }
    }, 3000);
  }

  function copyProposal() {
    const p = document.getElementById('proposal-payload').value;
    navigator.clipboard.writeText(p).then(() => toast('Copied')).catch(() => { document.getElementById('proposal-payload').select(); document.execCommand('copy'); toast('Copied'); });
  }

  function shareProposal() {
    const p = document.getElementById('proposal-payload').value;
    if (navigator.share) navigator.share({ text: p }).catch(() => {});
    else copyProposal();
  }

  // Initiator scans confirmation from receiver (legacy — redirects to new flow)
  function scanConfirmation() {
    if (state.proposalPath === 'inperson') {
      initiatorConfirmScan();
    } else {
      initiatorConfirmSent();
    }
  }

  function parseExConfirmation() {
    const raw = document.getElementById('ex-paste-input-msg').value.trim();
    if (!raw) { toast('Paste a confirmation first'); return; }
    try {
      const parsed = HCP.parseConfirmationPayload(raw);
      completeInitiatorSide(parsed);
    } catch(e) { toast('Invalid confirmation'); }
  }

  async function completeInitiatorSide(confirmation) {
    // Verify this confirmation matches our proposal
    if (confirmation.originalFp !== state.fingerprint) {
      toast('This confirmation is for a different person');
      return;
    }

    // Create record with the receiver as counterparty
    const h = state.pendingProposal;
    const record = HCP.createRecord({
      type: h.details.type, value: h.details.value, energyState: h.details.energyState,
      counterparty: confirmation.fp,
      description: h.details.description,
      category: h.details.category, duration: h.details.duration,
      city: h.city, state: h.state_field,
      counterpartyDeviceHash: confirmation.deviceHash || undefined,
    });

    // Capture sensor data
    try {
      var snap = await captureSensor();
      if (snap.geo) record.geo = snap.geo;
      if (snap.device) record.device = snap.device;
      if (snap.sensorHash) record.sensorHash = snap.sensorHash;
      record.pohSnapshot = {
        signalHash: snap.signalHash,
        networkHash: snap.networkHash,
        webglHash: snap.webglHash,
        canvasHash: snap.canvasHash,
        batteryState: snap.batteryState,
        capabilityMask: snap.capabilityMask,
        capturedAt: snap.timestamp
      };
    } catch(sensorErr) {
      console.log('[sensor] Capture failed:', sensorErr.message);
    }

    // --- Integrity fields ---
    record.exchangePath = HCP.EXCHANGE_PATHS.QR;
    record.connectivityAvailable = navigator.onLine;
    try { var ep = await HCP.chainEntropyPrev(state.chain); if (ep) record.entropyPrev = ep; } catch(e) {}
    try { var mr = await HCP.chainMerkleRoot(state.chain); if (mr) record.chainMerkleRoot = mr; } catch(e) {}

    // A writes to chain
    await appendRecord(record);
    save();

    // Witness attestation (non-blocking)
    const counterpartyPub = confirmation.pub;
    submitWitness(record, counterpartyPub);

    // Generate settlement payload for B
    const settlementPayload = await HCP.generateSettlementPayload(state.publicKeyJwk, confirmation.fp, state.privateKey);
    state.settlementPayload = settlementPayload;
    const settlementUrl = getAppBase() + '?st=' + b64Encode(settlementPayload);

    // Settlement relay — push to server so B can auto-receive
    let relayDelivered = false;
    if (getWitnessUrl() && h.payload) {
      try {
        const proposalTs = JSON.parse(h.payload).z;
        const hsId = await HCP.computeHandshakeId(state.publicKeyJwk, counterpartyPub, proposalTs);
        relayDelivered = await relayPut(hsId, settlementPayload);
        if (relayDelivered) console.log('[relay] Settlement deposited for auto-settle');
      } catch(e) { console.log('[relay] Could not deposit settlement:', e.message); }
    }

    // Store done summary
    const dirLabel = h.details.energyState === 'provided' ? 'Provided' : 'Received';
    state.doneSummary = dirLabel + ' ' + h.details.value + ' for "' + h.details.description + '" -- recorded.';
    var _donePartnerName = '';
    if (sessionPartner && sessionPartner.thread_snapshot) {
      var _dts = typeof sessionPartner.thread_snapshot === 'string' ? JSON.parse(sessionPartner.thread_snapshot) : sessionPartner.thread_snapshot;
      _donePartnerName = (_dts && _dts._name) || '';
    }
    state.doneDetails = {
      partner: _donePartnerName,
      direction: h.details.energyState === 'provided' ? 'You provided' : 'You received',
      description: h.details.description || '',
      category: h.details.category || '',
      value: h.details.value,
      witnessed: !!(getWitnessUrl())
    };

    // Clear pending
    const pending = loadPending();
    const match = pending.findIndex(p => p.role === 'initiator' && p.description === h.details.description && p.value === h.details.value);
    if (match >= 0) { pending.splice(match, 1); savePending(pending); }

    // Clear form
    ['ex-desc','ex-value','ex-category','ex-duration','ex-hours','ex-minutes','ex-city','ex-state'].forEach(function(id) { var el = document.getElementById(id); if (el) el.value = ''; });
    state.pendingProposal = null;
    localStorage.removeItem('hcp_dev_pending_proposal');

    if (relayDelivered) {
      // Server delivered the settlement -- skip the QR, go straight to done
      exRenderDoneCard();
      showModal('exchange');
      showExStep('done');
    } else {
      // No server or relay failed — show settlement QR for manual delivery
      const path = state.proposalPath || 'inperson';
      showModal('exchange');
      document.getElementById('settle-inperson').style.display = path === 'inperson' ? 'block' : 'none';
      document.getElementById('settle-message').style.display = path === 'message' ? 'block' : 'none';
      if (path === 'inperson') {
        try { QR.generate(settlementUrl, document.getElementById('settlement-qr'), 300); } catch(e) {}
      }
      document.getElementById('settlement-payload').value = settlementPayload;
      showExStep('settle');
    }
    refreshHome();
  }

  // --- Share Chain (negotiation view) ---
  async function shareChain(fromModal) {
    const snap = HCP.chainSnapshot(state.chain);
    const summaryEl = document.getElementById('chainshare-summary');
    summaryEl.innerHTML = `
      <div class="review-row"><span class="rlbl">Acts</span><span class="rval">${snap.n}</span></div>
      <div class="review-row"><span class="rlbl">Density</span><span class="rval">${snap.d}</span></div>
      <div class="review-row"><span class="rlbl">Give/Receive</span><span class="rval">${snap.g}/${snap.r}</span></div>
      <div class="review-row"><span class="rlbl">Chain Age</span><span class="rval">${snap.t0?new Date(snap.t0).toLocaleDateString():'\u2014'}</span></div>
      ${Object.entries(snap.cats).map(([k,v])=>`<div class="review-row"><span class="rlbl">${esc(k)}</span><span class="rval">${v.n} acts \u00b7 avg ${v.avg}</span></div>`).join('')}
    `;

    // Enriched snapshot payload — balance excluded, all viewer tab data included
    const viewPayload = JSON.stringify({ a:'cv', f:state.fingerprint, s:snap, z:new Date().toISOString() });

    const qrUrl = getAppBase() + '?cv=' + b64Encode(viewPayload);
    document.getElementById('chainshare-payload').value = viewPayload;
    try { QR.generate(qrUrl, document.getElementById('chainshare-qr'), 300); } catch(e) {}
    if (fromModal) closeModal(fromModal);
    showModal('chainshare');
  }

  function shareChainFromViewer() {
    shareChain('chain');
  }

  // --- Incoming Chain Viewer (Five Tabs) ---
  let incomingSnap = null;

  function showIncomingChainView(data) {
    incomingSnap = data.s || {};
    incomingSnap._fp = data.f || '';
    showModal('chainview');
    incomingChainTab('texture');
  }

  function incomingChainTab(tab) {
    ['cv-texture','cv-wordcloud','cv-ratio','cv-time','cv-stability'].forEach(function(t) {
      document.getElementById(t).classList.toggle('active', t === 'cv-' + tab);
    });
    renderIncomingTab(tab);
  }

  function renderIncomingTab(tab) {
    const body = document.getElementById('chainview-body');
    const s = incomingSnap;
    if (!s || !s.n) { body.innerHTML = '<div class="empty-state">No chain data received.</div>'; return; }

    if (tab === 'texture') {
      let h = '<div class="review-panel">';
      h += '<div class="review-row"><span class="rlbl">From</span><span class="rval" style="font-family:var(--font-mono);font-size: var(--fs-label);">' + esc(s._fp) + '</span></div>';
      h += '<div class="review-row"><span class="rlbl">Total Acts</span><span class="rval">' + s.n + '</span></div>';
      h += '<div class="review-row"><span class="rlbl">Density</span><span class="rval">' + s.d + ' u/act</span></div>';
      h += '<div class="review-row"><span class="rlbl">Give / Receive</span><span class="rval">' + s.g + ' / ' + s.r + '</span></div>';
      h += '<div class="review-row"><span class="rlbl">Chain Age</span><span class="rval">' + (s.t0 ? new Date(s.t0).toLocaleDateString() + ' \u2014 ' + new Date(s.t1).toLocaleDateString() : '\u2014') + '</span></div>';
      h += '</div>';
      h += '<h3 style="margin:16px 0 8px;font-size: var(--fs-label);color:var(--text-dim);">Categories</h3>';
      const cats = s.cats || {};
      if (Object.keys(cats).length) {
        h += '<div class="review-panel">';
        Object.entries(cats).sort(function(a,b){return b[1].n - a[1].n;}).forEach(function(e) {
          const k = e[0], v = e[1];
          const pct = Math.round(v.n / s.n * 100);
          h += '<div style="margin-bottom:12px;">';
          h += '<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span style="font-size: var(--fs-label);font-weight:500;">' + esc(k) + '</span><span style="font-size: var(--fs-label);color:var(--text-dim);">' + v.n + ' acts \u00b7 ' + pct + '%</span></div>';
          h += '<div style="height:14px;background:var(--bg-input);border-radius:7px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--accent);border-radius:3px;"></div></div>';
          h += '<div style="font-size: var(--fs-label);color:var(--text-faint);margin-top:3px;">avg ' + v.avg + ' units \u00b7 provided ' + v.g + ' \u00b7 received ' + v.r + '</div>';
          h += '</div>';
        });
        h += '</div>';
      }
      body.innerHTML = h;
    }
    else if (tab === 'wordcloud') {
      const words = s.words || {};
      const entries = Object.entries(words).sort(function(a,b){return b[1]-a[1];});
      if (!entries.length) { body.innerHTML = '<div class="empty-state">No description data available.</div>'; return; }
      const maxCount = entries[0][1];
      let h = '<div style="display:flex;flex-wrap:wrap;gap:8px;padding:8px 0;">';
      entries.forEach(function(e) {
        const word = e[0], count = e[1];
        const size = Math.max(13, Math.min(28, 13 + (count / maxCount) * 15));
        const opacity = 0.5 + (count / maxCount) * 0.5;
        h += '<span style="font-size:' + size + 'px;opacity:' + opacity + ';color:var(--accent);font-weight:500;cursor:pointer;padding:4px 8px;background:rgba(42,90,143,0.08);border-radius:6px;" onclick="App.wordCloudDetail(\'' + esc(word) + '\')">' + esc(word) + '<sub style="font-size: var(--fs-label);color:var(--text-faint);margin-left:2px;">' + count + '</sub></span>';
      });
      h += '</div>';
      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;">Tap a word to see details. Larger words appear more often in their exchange descriptions.</p>';
      body.innerHTML = h;
    }
    else if (tab === 'ratio') {
      const myDensity = HCP.chainDensity(state.chain);
      const theirDensity = s.d || 1;
      const ratio = myDensity / theirDensity;
      const isParity = Math.abs(ratio - 1) < 0.15;
      const ratioStr = isParity ? '1 : 1' : (ratio >= 1 ? '1 : ' + ratio.toFixed(2) : (1/ratio).toFixed(2) + ' : 1');

      let h = '<div style="text-align:center;padding:20px;border-radius:var(--radius);margin-bottom:16px;background:' + (isParity ? 'rgba(43,140,62,0.1)' : 'rgba(42,90,143,0.1)') + ';border:1px solid ' + (isParity ? 'var(--green)' : 'var(--blue)') + ';">';
      h += '<div style="font-size: var(--fs-label);color:var(--text-dim);margin-bottom:4px;">Exchange Ratio</div>';
      h += '<div style="font-size:36px;font-weight:300;color:' + (isParity ? 'var(--green)' : 'var(--blue)') + ';">' + ratioStr + '</div>';
      h += '<div style="font-size: var(--fs-label);color:var(--text-faint);margin-top:6px;">You: ' + myDensity.toFixed(1) + ' u/act \u00b7 Them: ' + theirDensity + ' u/act</div>';
      h += '</div>';

      // What prices mean in your units
      const theirAvg = theirDensity;
      h += '<div class="review-panel" style="margin-bottom:12px;">';
      h += '<div style="font-size: var(--fs-label);color:var(--text-dim);margin-bottom:10px;">What their prices mean in your units</div>';
      [50, 100, 200, 500].forEach(function(val) {
        const inYours = Math.round(val * ratio);
        const hrs = myDensity > 0 ? (inYours / myDensity).toFixed(1) : '\u2014';
        h += '<div class="review-row"><span class="rlbl">' + val + ' of their units</span><span class="rval">' + inYours + ' of yours \u00b7 ~' + hrs + ' avg acts</span></div>';
      });
      h += '</div>';

      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);line-height:1.5;">' + (isParity ? 'Near parity. Your unit scales are roughly equivalent.' : 'Different densities. The ratio adjusts prices so both sides are honestly represented. Neither unit is worth more — they measure at different scales.') + '</p>';
      body.innerHTML = h;
    }
    else if (tab === 'time') {
      const timeData = s.time || {};
      const months = Object.keys(timeData).sort();
      if (!months.length) { body.innerHTML = '<div class="empty-state">No time data available.</div>'; return; }
      const maxActs = Math.max.apply(null, Object.values(timeData));
      let h = '<div style="padding:4px 0;">';
      months.forEach(function(m) {
        const count = timeData[m];
        const pct = Math.round(count / maxActs * 100);
        const parts = m.split('-');
        const label = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short' });
        h += '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">';
        h += '<span style="font-size: var(--fs-label);color:var(--text-dim);min-width:70px;">' + label + '</span>';
        h += '<div style="flex:1;height:14px;background:var(--bg-input);border-radius:7px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--accent);border-radius:4px;"></div></div>';
        h += '<span style="font-size: var(--fs-label);font-weight:500;min-width:28px;text-align:right;">' + count + '</span>';
        h += '</div>';
      });
      h += '</div>';
      // Gap detection
      if (months.length > 1) {
        const gaps = [];
        for (let i = 1; i < months.length; i++) {
          const prev = months[i-1].split('-').map(Number);
          const curr = months[i].split('-').map(Number);
          const diff = (curr[0] - prev[0]) * 12 + (curr[1] - prev[1]);
          if (diff > 1) gaps.push(diff + ' month gap before ' + months[i]);
        }
        if (gaps.length) {
          h += '<div style="margin-top:12px;padding:10px;background:var(--bg-input);border-radius:var(--radius-sm);font-size: var(--fs-label);color:var(--text-dim);line-height:1.5;">Gaps: ' + gaps.join(', ') + '</div>';
        }
      }
      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;">Activity pattern over time. Consistent activity suggests a stable, active participant.</p>';
      body.innerHTML = h;
    }
    else if (tab === 'stability') {
      const stab = s.stab || {};
      const cats = Object.keys(stab);
      if (!cats.length) { body.innerHTML = '<div class="empty-state">No stability data available.</div>'; return; }
      let h = '';
      cats.sort(function(a,b){return (s.cats[b]||{n:0}).n - (s.cats[a]||{n:0}).n;}).forEach(function(cat) {
        const d = stab[cat]; // [min, max, avg, stddev]
        const range = d[1] - d[0];
        const cv = d[2] > 0 ? (d[3] / d[2] * 100).toFixed(0) : 0;
        h += '<div class="review-panel" style="margin-bottom:10px;">';
        h += '<div style="font-size: var(--fs-label);font-weight:500;margin-bottom:8px;">' + esc(cat) + '</div>';
        h += '<div class="review-row"><span class="rlbl">Average</span><span class="rval">' + d[2] + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Range</span><span class="rval">' + d[0] + ' \u2014 ' + d[1] + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Std Dev</span><span class="rval">' + d[3] + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Variation</span><span class="rval">' + cv + '%</span></div>';
        // Visual range bar
        h += '<div style="margin-top:8px;position:relative;height:24px;background:var(--bg-input);border-radius:4px;">';
        const maxVal = d[1] * 1.2 || 100;
        const minPct = d[0] / maxVal * 100;
        const maxPct = d[1] / maxVal * 100;
        const avgPct = d[2] / maxVal * 100;
        h += '<div style="position:absolute;left:' + minPct + '%;width:' + (maxPct - minPct) + '%;top:4px;height:16px;background:rgba(42,90,143,0.2);border-radius:3px;"></div>';
        h += '<div style="position:absolute;left:' + avgPct + '%;top:2px;width:2px;height:20px;background:var(--accent);border-radius:1px;"></div>';
        h += '</div>';
        h += '</div>';
      });
      h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;line-height:1.5;">Low variation indicates consistent pricing. High variation may reflect different scopes of work within a category. The data is raw — you decide what it means.</p>';
      body.innerHTML = h;
    }
  }

  function wordCloudDetail(word) {
    const s = incomingSnap;
    const cats = s.cats || {};
    const count = (s.words || {})[word] || 0;
    const total = Object.values(s.words || {}).reduce(function(a,b){return a+b;}, 0);
    const pct = total > 0 ? Math.round(count / total * 100) : 0;
    // Find which categories likely contain this word
    let detail = word + ': ' + count + ' mentions (' + pct + '% of all words)';
    toast(detail);
  }

  function copyChainShare() {
    const p = document.getElementById('chainshare-payload').value;
    navigator.clipboard.writeText(p).then(() => toast('Copied')).catch(() => toast('Could not copy'));
  }

  function shareChainShareText() {
    const p = document.getElementById('chainshare-payload').value;
    if (navigator.share) navigator.share({ text: p }).catch(() => {});
    else copyChainShare();
  }

  // --- Confirm (Receiver Side) ---
  function showCfStep(step) {
    document.querySelectorAll('#confirm-body .hs-step').forEach(s => s.classList.remove('active'));
    document.getElementById('cf-step-' + step).classList.add('active');
  }

  function openConfirm() {
    showModal('confirm');
    showCfStep('scan');
    state.pendingProposal = null;
  }

  function closeConfirm() {
    state.pendingProposal = null;
    closeModal('confirm');
    refreshHome();
  }

  function parseCfProposal() {
    const raw = document.getElementById('cf-paste-input').value.trim();
    if (!raw) { toast('Paste a payload first'); return; }
    try { showCfReview(HCP.parseHandshakePayload(raw)); } catch(e) { toast('Invalid payload'); }
  }

  // === THREE-TAB NEGOTIATION STATE ===
  let cfStep = 0, cfSeen = [false,false,false], cfRecvCat = '', cfProvCat = '', cfAdjVal = 0, cfOrigVal = 0;

  function showCfReview(parsed) {
    state.pendingProposal = parsed;
    cfStep = 0; cfSeen = [false,false,false]; cfRecvCat = ''; cfProvCat = ''; cfAdjVal = 0;
    cfOrigVal = parsed.exchange.value;
    // Store snapshot for chain drill-down
    if (parsed.snapshot && parsed.snapshot.n) {
      incomingSnap = parsed.snapshot;
      incomingSnap._fp = parsed.fp;
    }
    renderCfStepBar();
    renderCfPage();
    showCfStep('review');
  }

  function cfGoStep(s) {
    if (s > cfStep + 1) return;
    cfSeen[cfStep] = true;
    cfStep = s;
    renderCfStepBar();
    renderCfPage();
  }

  function setCfRecvCat(v) { cfRecvCat = v; renderCfPage(); }
  function setCfProvCat(v) { cfProvCat = v; renderCfPage(); }

  function cfUpdSlider() {
    const sl = document.getElementById('cf-nslider');
    if (!sl) return;
    cfAdjVal = parseInt(sl.value);
    const d = getCfNegoData();
    const el = document.getElementById('cf-nv');
    const sub = document.getElementById('cf-nv-sub');
    if (el) el.textContent = cfAdjVal;
    if (sub) sub.textContent = 'converts to ' + Math.round(cfAdjVal * d.catER) + ' in your units';
  }

  function cfEditValue() {
    const display = document.getElementById('cf-nv');
    const edit = document.getElementById('cf-nedit');
    if (!display || !edit) return;
    edit.value = cfAdjVal || cfOrigVal;
    display.parentElement.style.display = 'none';
    edit.style.display = 'block';
    edit.focus();
    edit.select();
  }

  function cfCommitEdit() {
    const edit = document.getElementById('cf-nedit');
    if (!edit) return;
    const val = parseInt(edit.value);
    if (!isNaN(val) && val >= 0) {
      cfAdjVal = val;
      // Re-render the price page so slider range updates relative to new value
      renderCfPage();
    } else {
      // Invalid — just close the edit
      const display = document.getElementById('cf-nv');
      if (display) display.parentElement.style.display = 'flex';
      edit.style.display = 'none';
    }
  }

  function getCfNegoData() {
    const parsed = state.pendingProposal;
    const mySnap = HCP.chainSnapshot(state.chain);
    const theirSnap = parsed.snapshot || {};
    const myDensity = HCP.chainDensity(state.chain);
    const theirDensity = theirSnap.d || parsed.density || 1;
    const cat = parsed.exchange.category || '';
    // Provider (their) comparison category — selectable
    const theirCompCat = cfProvCat && theirSnap.cats && theirSnap.cats[cfProvCat] ? cfProvCat : (cat && theirSnap.cats && theirSnap.cats[cat] ? cat : '');
    const theirCatData = theirCompCat && theirSnap.cats ? theirSnap.cats[theirCompCat] : null;
    const theirCatAvg = theirCatData ? theirCatData.avg : theirDensity;
    const theirStab = theirCompCat && theirSnap.stab ? theirSnap.stab[theirCompCat] : null;
    const theirCompLabel = theirCompCat || 'overall';
    // Their provided categories for dropdown
    const theirCatList = [];
    if (theirSnap.cats) Object.keys(theirSnap.cats).forEach(function(k) { if (theirSnap.cats[k].g > 0) theirCatList.push(k); });
    // My (receiver) comparison category — selectable
    const myCompCat = cfRecvCat && mySnap.cats[cfRecvCat] ? cfRecvCat : (mySnap.cats[cat] ? cat : '');
    const myCompAvg = myCompCat && mySnap.cats[myCompCat] ? mySnap.cats[myCompCat].avg : myDensity;
    const myCompLabel = myCompCat || 'overall';
    const catER = myCompAvg / theirCatAvg;
    const overallER = myDensity / theirDensity;
    // My provided categories for dropdown
    const myCatList = [];
    Object.keys(mySnap.cats).forEach(function(k) { if (mySnap.cats[k].g > 0) myCatList.push(k); });
    // Build comps from their snapshot acts if available — use stability data
    const proposedVal = cfAdjVal || cfOrigVal;
    const fieldAdj = Math.round(proposedVal * catER);
    // Surplus — walletBalance returns provided_total minus received_total as a single number
    const mySurplus = HCP.walletBalance(state.chain) || 0;
    const afterBalance = mySurplus - fieldAdj;
    return {
      parsed, mySnap, theirSnap, myDensity, theirDensity,
      cat, theirCompCat, theirCompLabel, theirCatData, theirCatAvg, theirStab, theirCatList,
      myCompCat, myCompAvg, myCompLabel, catER, overallER,
      myCatList, proposedVal, fieldAdj, mySurplus, afterBalance
    };
  }

  function renderCfStepBar() {
    const labels = ['The Rate', 'The Price', 'The Record'];
    let h = '';
    for (let i = 0; i < 3; i++) {
      let cls = 'cf-step-tab';
      if (i === cfStep) cls += ' active';
      else if (cfSeen[i]) cls += ' seen';
      else if (i > cfStep + 1 || (i > 0 && !cfSeen[i-1] && i !== cfStep + 1)) cls += ' locked';
      const numC = (cfSeen[i] && i !== cfStep) ? '\u2713' : (i + 1);
      h += '<button class="' + cls + '" onclick="App.cfGoStep(' + i + ')"><span class="cst-num">' + numC + '</span><span class="cst-label">' + labels[i] + '</span></button>';
    }
    document.getElementById('cf-step-bar').innerHTML = h;
  }

  function renderCfPage() {
    const parsed = state.pendingProposal;
    if (!parsed) return;
    const hasSnap = parsed.snapshot && parsed.snapshot.n;
    // Hide all pages
    ['cf-page-rate','cf-page-price','cf-page-record'].forEach(function(id) {
      document.getElementById(id).className = 'cf-page';
      document.getElementById(id).innerHTML = '';
    });
    const pageId = ['cf-page-rate','cf-page-price','cf-page-record'][cfStep];
    document.getElementById(pageId).className = 'cf-page active';

    if (!hasSnap) {
      // No snapshot — simple review fallback
      renderCfSimpleReview();
      return;
    }

    const d = getCfNegoData();

    if (cfStep === 0) renderCfRate(d);
    else if (cfStep === 1) renderCfPrice(d);
    else if (cfStep === 2) renderCfRecord(d);
  }

  function renderCfSimpleReview() {
    // Fallback when no snapshot available — basic proposal info + confirm
    const parsed = state.pendingProposal;
    const flip = parsed.exchange.energyState === 'provided' ? 'You receive' : 'You provide';
    let h = '<div style="text-align:center;padding:12px 0;"><h3>Review this exchange</h3></div>';
    h += '<div class="cf-ctx">';
    h += '<div class="cf-ctx-row"><span class="cl">Value</span><span class="cv">' + parsed.exchange.value + '</span></div>';
    h += '<div class="cf-ctx-row"><span class="cl">Direction</span><span class="cv">' + flip + '</span></div>';
    if (parsed.exchange.description) h += '<div class="cf-ctx-row"><span class="cl">Their description</span><span class="cv">' + esc(parsed.exchange.description) + '</span></div>';
    if (parsed.exchange.category) h += '<div class="cf-ctx-row"><span class="cl">Category</span><span class="cv">' + esc(parsed.exchange.category) + '</span></div>';
    h += '<div class="cf-ctx-row"><span class="cl">Their density</span><span class="cv">' + parsed.density.toFixed(1) + '</span></div>';
    h += '<div class="cf-ctx-row"><span class="cl">Their chain</span><span class="cv">' + parsed.chainLen + ' acts</span></div>';
    h += '</div>';
    h += '<div class="field"><label>Their name (for your records)</label><input type="text" id="cf-name" placeholder="Optional"></div>';
    h += '<button class="btn btn-primary" onclick="App.confirmAndSign()">Confirm & Sign</button>';
    h += '<button class="btn btn-secondary" onclick="App.cancelConfirm()">Decline</button>';
    document.getElementById('cf-page-rate').innerHTML = h;
  }

  function renderCfRate(d) {
    let h = '<div style="font-size: var(--fs-label);color:var(--text);margin-bottom:14px;">What\u2019s the exchange rate for <strong>' + esc(d.cat || 'this work') + '</strong>?</div>';

    // Two rate cards
    h += '<div class="cf-rate-pair">';
    h += '<div class="cf-rate-card overall"><div class="crc-label">Overall Rate</div>';
    h += '<div class="crc-val" style="color:var(--blue)">1 = ' + d.overallER.toFixed(2) + '</div>';
    h += '<div class="crc-sub">All work averaged</div></div>';
    const isPar = Math.abs(d.catER - 1) < 0.15;
    h += '<div class="cf-rate-card specific"><div class="crc-label">' + esc(d.theirCompLabel) + ' \u2194 ' + esc(d.myCompLabel) + '</div>';
    h += '<div class="crc-val" style="color:' + (isPar ? 'var(--green)' : 'var(--accent)') + '">1 = ' + d.catER.toFixed(2) + '</div>';
    h += '<div class="crc-sub">Category-specific</div></div>';
    h += '</div>';

    if (Math.abs(d.catER - d.overallER) > 0.3) {
      h += '<div class="cf-rate-diverge">The category rate differs from the overall \u2014 this comparison has its own honest conversion.</div>';
    }

    // Provider category picker — what work of theirs to base the rate on
    if (d.theirCatList.length > 1) {
      const provDefLabel = d.cat && d.theirSnap.cats[d.cat] ? esc(d.cat) + ' (proposed)' : 'Overall density';
      h += '<div class="cf-recv-comp"><h4>Their work to compare</h4>';
      h += '<div class="rcd">Which of their work categories should set the rate?</div>';
      h += '<select onchange="App.setCfProvCat(this.value)">';
      h += '<option value=""' + (cfProvCat === '' ? ' selected' : '') + '>' + provDefLabel + ' \u2014 default</option>';
      d.theirCatList.forEach(function(k) {
        if (k === d.cat && d.theirSnap.cats[d.cat]) return;
        h += '<option value="' + esc(k) + '"' + (cfProvCat === k ? ' selected' : '') + '>' + esc(k) + ' (avg ' + d.theirSnap.cats[k].avg + ')</option>';
      });
      h += '</select></div>';
    }

    // Receiver category picker — what work of yours to compare against
    if (d.myCatList.length > 1) {
      const defLabel = d.mySnap.cats[d.cat] ? esc(d.cat) + ' (matching)' : 'Overall density';
      h += '<div class="cf-recv-comp"><h4>Your work to compare</h4>';
      h += '<div class="rcd">What does this cost in terms of your own work?</div>';
      h += '<select onchange="App.setCfRecvCat(this.value)">';
      h += '<option value=""' + (cfRecvCat === '' ? ' selected' : '') + '>' + defLabel + ' \u2014 default</option>';
      d.myCatList.forEach(function(k) {
        if (k === d.cat && d.mySnap.cats[d.cat]) return;
        h += '<option value="' + esc(k) + '"' + (cfRecvCat === k ? ' selected' : '') + '>' + esc(k) + ' (avg ' + d.mySnap.cats[k].avg + ')</option>';
      });
      h += '</select></div>';
    }

    // Their selected category context
    if (d.theirCatData) {
      h += '<div class="cf-ctx"><h4>Their ' + esc(d.theirCompCat) + ' history</h4>';
      h += '<div class="cf-ctx-row"><span class="cl">Acts</span><span class="cv">' + d.theirCatData.n + '</span></div>';
      h += '<div class="cf-ctx-row"><span class="cl">Average</span><span class="cv">' + d.theirCatData.avg + '</span></div>';
      if (d.theirStab) h += '<div class="cf-ctx-row"><span class="cl">Range</span><span class="cv">' + d.theirStab[0] + ' \u2014 ' + d.theirStab[1] + '</span></div>';
      h += '</div>';
    }

    // My comparison context
    if (d.myCompCat && d.mySnap.cats[d.myCompCat]) {
      const mc = d.mySnap.cats[d.myCompCat], ms = d.mySnap.stab[d.myCompCat];
      h += '<div class="cf-ctx"><h4>Your ' + esc(d.myCompCat) + ' history</h4>';
      h += '<div class="cf-ctx-row"><span class="cl">Acts</span><span class="cv">' + mc.n + '</span></div>';
      h += '<div class="cf-ctx-row"><span class="cl">Average</span><span class="cv">' + mc.avg + '</span></div>';
      if (ms) h += '<div class="cf-ctx-row"><span class="cl">Range</span><span class="cv">' + ms[0] + ' \u2014 ' + ms[1] + '</span></div>';
      h += '</div>';
    }

    h += '<button class="cf-advance" onclick="App.cfGoStep(1)">Got it \u2014 set the price \u2192</button>';
    h += '<button class="btn btn-secondary" onclick="App.cancelConfirm()" style="margin-top:8px;">Decline</button>';
    document.getElementById('cf-page-rate').innerHTML = h;
  }

  function renderCfPrice(d) {
    let h = '<div style="font-size: var(--fs-label);color:var(--text);margin-bottom:14px;">What is this act of <strong>' + esc(d.cat || 'work') + '</strong> worth?</div>';

    // Slider — range 0 to 3x current value, editable number
    const def = cfAdjVal || cfOrigVal;
    const mx = Math.max(Math.round(def * 3), 100);

    h += '<div class="cf-slider">';
    h += '<div class="cs-label">Proposed value (their units)</div>';
    h += '<div style="display:flex;align-items:center;justify-content:center;gap:6px;">';
    h += '<div class="cs-val" id="cf-nv" onclick="App.cfEditValue()" style="cursor:pointer;">' + def + '</div>';
    h += '<button onclick="App.cfEditValue()" style="background:none;border:none;color:var(--accent);cursor:pointer;padding:4px;" title="Edit value"><svg class="icon icon-md"><use href="#icon-edit"/></svg></button>';
    h += '</div>';
    h += '<input type="number" id="cf-nedit" style="display:none;width:140px;margin:4px auto 8px;text-align:center;padding:10px;font-size:24px;font-weight:300;background:var(--bg-input);border:2px solid var(--accent);border-radius:var(--radius-sm);color:var(--accent);font-family:var(--font);outline:none;" min="0" step="1" inputmode="numeric" onblur="App.cfCommitEdit()" onkeydown="if(event.key===\'Enter\')this.blur()">';
    h += '<div class="cs-sub" id="cf-nv-sub">converts to ' + Math.round(def * d.catER) + ' in your units</div>';
    h += '<input type="range" id="cf-nslider" min="0" max="' + mx + '" value="' + def + '" step="1" oninput="App.cfUpdSlider()">';
    h += '<div class="cf-slider-labels"><span>0</span><span>Proposed: ' + cfOrigVal + '</span><span>' + mx + '</span></div>';
    h += '</div>';

    if (cfAdjVal && cfAdjVal !== cfOrigVal) {
      h += '<div class="cf-revised">You\u2019ve adjusted from ' + cfOrigVal + ' to ' + cfAdjVal + ' \u2014 this will be sent as a revision.</div>';
    }

    // Side-by-side comps from stability data
    h += '<div class="cf-comps">';
    // Left — their acts in this category (from stability)
    h += '<div><div class="cf-comps-title" style="color:var(--accent);">Their ' + esc(d.theirCompLabel) + ' pricing</div>';
    if (d.theirStab) {
      h += '<div class="cf-comp-item"><span class="cd">Highest</span><span class="cv hi">' + d.theirStab[1] + '</span></div>';
      h += '<div class="cf-comp-item"><span class="cd">Average</span><span class="cv">' + d.theirStab[2] + '</span></div>';
      h += '<div class="cf-comp-item"><span class="cd">Lowest</span><span class="cv lo">' + d.theirStab[0] + '</span></div>';
      h += '<div class="cf-comp-item"><span class="cd">Variation</span><span class="cv">' + (d.theirStab[2] > 0 ? Math.round(d.theirStab[3]/d.theirStab[2]*100) : 0) + '%</span></div>';
    } else {
      h += '<div style="font-size: var(--fs-label);color:var(--text-faint);padding:4px 0;">No history</div>';
    }
    h += '</div>';
    // Right — my comparison category
    h += '<div><div class="cf-comps-title" style="color:var(--blue);">Your ' + esc(d.myCompLabel) + ' pricing</div>';
    if (d.myCompCat && d.mySnap.stab[d.myCompCat]) {
      const ms = d.mySnap.stab[d.myCompCat];
      h += '<div class="cf-comp-item"><span class="cd">Highest</span><span class="cv hi">' + ms[1] + '</span></div>';
      h += '<div class="cf-comp-item"><span class="cd">Average</span><span class="cv">' + ms[2] + '</span></div>';
      h += '<div class="cf-comp-item"><span class="cd">Lowest</span><span class="cv lo">' + ms[0] + '</span></div>';
      h += '<div class="cf-comp-item"><span class="cd">Variation</span><span class="cv">' + (ms[2] > 0 ? Math.round(ms[3]/ms[2]*100) : 0) + '%</span></div>';
    } else {
      h += '<div style="font-size: var(--fs-label);color:var(--text-faint);padding:4px 0;">No data</div>';
    }
    h += '</div></div>';

    h += '<button class="cf-advance" onclick="App.cfGoStep(2)" style="margin-top:14px;">See what gets recorded \u2192</button>';
    document.getElementById('cf-page-price').innerHTML = h;
  }

  function renderCfRecord(d) {
    const val = cfAdjVal || cfOrigVal;
    const fieldAdj = Math.round(val * d.catER);
    const mySurplus = HCP.walletBalance(state.chain) || 0;
    const afterBal = mySurplus - fieldAdj;

    let h = '<div style="font-size: var(--fs-label);color:var(--text);margin-bottom:14px;">What does each chain record?</div>';

    if (cfAdjVal && cfAdjVal !== cfOrigVal) {
      h += '<div class="cf-revised">Revised from ' + cfOrigVal + ' to ' + cfAdjVal + ' \u2014 they\u2019ll confirm the new value.</div>';
    }

    // Record cards
    h += '<div class="cf-record-cards">';
    h += '<div class="cf-rec prov"><div class="cfr-label">Their chain</div><div class="cfr-val" style="color:var(--green);">' + val + '</div><div class="cfr-unit">provided</div></div>';
    h += '<div class="cf-rec arrow">\u21c4</div>';
    h += '<div class="cf-rec recv"><div class="cfr-label">Your chain</div><div class="cfr-val" style="color:var(--blue);">' + fieldAdj + '</div><div class="cfr-unit">received</div></div>';
    h += '</div>';

    // Cost
    h += '<div class="cf-cost"><h4>What this costs you</h4>';
    h += '<div class="cf-cost-row"><span class="cl">Field-adjusted cost</span><span class="cv">' + fieldAdj + ' units</span></div>';
    if (d.myCompCat && d.mySnap.cats[d.myCompCat]) {
      const eqActs = d.mySnap.cats[d.myCompCat].avg > 0 ? (fieldAdj / d.mySnap.cats[d.myCompCat].avg).toFixed(1) : '\u2014';
      h += '<div class="cf-cost-row"><span class="cl">Equivalent to</span><span class="cv">~' + eqActs + ' of your ' + esc(d.myCompCat) + '</span></div>';
    } else {
      const eqActs = d.myDensity > 0 ? (fieldAdj / d.myDensity).toFixed(1) : '\u2014';
      h += '<div class="cf-cost-row"><span class="cl">Equivalent avg acts</span><span class="cv">~' + eqActs + '</span></div>';
    }
    // Bite 2 (continued in v2.61.14): position-line valence neutralized.
    // The copy below explicitly says "deficit is an honest position" so the
    // colors above must not contradict that. Positive position is green
    // (gentle affirmation that you have provided more than received in the
    // categories captured by the chain). Negative position is blue rather
    // than red -- a valid honest position, not an alarm.
    h += '<div class="cf-cost-row"><span class="cl">Your current position</span><span class="cv" style="color:' + (mySurplus >= 0 ? 'var(--green)' : 'var(--blue)') + '">' + mySurplus + '</span></div>';
    h += '<div class="cf-cost-row"><span class="cl">After this exchange</span><span class="cv" style="color:' + (afterBal >= 0 ? 'var(--green)' : 'var(--blue)') + '">' + afterBal + '</span></div>';
    if (afterBal < 0) {
      h += '<div class="cf-deficit">You\u2019d move into deficit. This is not blocked \u2014 deficit is an honest position. It records that you received something valuable.</div>';
    }
    h += '</div>';

    // Description + category summary (their description)
    if (d.parsed.exchange.description || d.parsed.exchange.category) {
      h += '<div class="cf-ctx">';
      if (d.parsed.exchange.description) h += '<div class="cf-ctx-row"><span class="cl">Their description</span><span class="cv">' + esc(d.parsed.exchange.description) + '</span></div>';
      if (d.parsed.exchange.category) h += '<div class="cf-ctx-row"><span class="cl">Category</span><span class="cv">' + esc(d.parsed.exchange.category) + '</span></div>';
      h += '</div>';
    }

    // Name field
    h += '<div class="field"><label>Their name (for your records)</label><input type="text" id="cf-name" placeholder="Optional display name"></div>';

    // View chain link
    h += '<div style="text-align:center;margin-bottom:12px;"><button style="font-size: var(--fs-label);color:var(--accent);background:none;border:none;text-decoration:underline;cursor:pointer;" onclick="App.viewProposalChain()">View their full chain \u203a</button></div>';

    h += '<button class="btn btn-primary" onclick="App.confirmAndSign()">Confirm & Sign</button>';
    h += '<button class="btn btn-secondary" onclick="App.cancelConfirm()">Decline</button>';

    h += '<div class="cf-note"><strong>What happens next:</strong> ' +
      (cfAdjVal && cfAdjVal !== cfOrigVal ?
        'Your revised value will be sent to them for confirmation. They\u2019ll see ' + cfAdjVal + ' instead of ' + cfOrigVal + '. If they confirm, the three-touch settlement proceeds normally.' :
        'Your confirmation is sent back. They complete the settlement. Both chains record the exchange in their own units.') +
      '</div>';

    document.getElementById('cf-page-record').innerHTML = h;
  }

  function viewProposalChain() {
    if (incomingSnap && incomingSnap.n) {
      showModal('chainview');
      incomingChainTab('texture');
    }
  }

  async function confirmAndSign() {
    if (state.devicePublicKeyJwk) { toast('Offline codes work from your first phone for now. Use Start or Join here.'); console.log('[bind] offline code refused on an attached device (no paperwork in that path yet)'); return; }
    if (!state.pendingProposal) return;
    const parsed = state.pendingProposal;

    // If value was adjusted, update the exchange before building record
    if (cfAdjVal && cfAdjVal !== cfOrigVal) {
      parsed.exchange.value = cfAdjVal;
      parsed.exchange._revised = true;
      parsed.exchange._originalValue = cfOrigVal;
    }

    // Capture confirmer's own description (dual descriptions)
    // Build the record but DO NOT write to chain yet -- provisional
    const nameEl = document.getElementById('cf-name');
    const record = HCP.recordFromHandshake(parsed, {
      counterpartyName: nameEl ? nameEl.value.trim() || undefined : undefined,
    });

    // Capture sensor data
    try {
      var snap = await captureSensor();
      if (snap.geo) record.geo = snap.geo;
      if (snap.device) record.device = snap.device;
      if (snap.sensorHash) record.sensorHash = snap.sensorHash;
      record.pohSnapshot = {
        signalHash: snap.signalHash,
        networkHash: snap.networkHash,
        webglHash: snap.webglHash,
        canvasHash: snap.canvasHash,
        batteryState: snap.batteryState,
        capabilityMask: snap.capabilityMask,
        capturedAt: snap.timestamp
      };
    } catch(sensorErr) {
      console.log('[sensor] Capture failed:', sensorErr.message);
    }

    // --- Integrity fields ---
    record.exchangePath = HCP.EXCHANGE_PATHS.QR;
    record.connectivityAvailable = navigator.onLine;
    try { var ep = await HCP.chainEntropyPrev(state.chain); if (ep) record.entropyPrev = ep; } catch(e) {}
    try { var mr = await HCP.chainMerkleRoot(state.chain); if (mr) record.chainMerkleRoot = mr; } catch(e) {}

    // Store provisional record — chain writes only on settlement
    const provisional = { record: record, initiatorFp: parsed.fp, initiatorPub: parsed.pub, proposalTs: parsed.ts, created: Date.now() };
    localStorage.setItem('hcp_dev_provisional', JSON.stringify(provisional));

    // Generate return confirmation payload — include confirmer's description
    const returnPayload = await HCP.generateConfirmationPayload(state.publicKeyJwk, state.chain, parsed, state.privateKey, _cachedDeviceHash);
    const returnUrl = getAppBase() + '?cf=' + b64Encode(returnPayload);
    document.getElementById('return-payload').value = returnPayload;
    try { QR.generate(returnUrl, document.getElementById('return-qr'), 300); } catch(e) { console.error('QR gen failed', e); }

    const confirmedDesc = parsed.exchange.description;
    const confirmedVal = parsed.exchange.value;

    // Start relay polling immediately if server configured
    const initiatorPub = parsed.pub;
    const proposalTs = parsed.ts;

    state.pendingProposal = null;
    cfStep = 0; cfSeen = [false,false,false]; cfRecvCat = ''; cfProvCat = ''; cfAdjVal = 0;

    // Update pending item to show as confirmed-provisional
    const cpending = loadPending();
    const cmatch = cpending.findIndex(p => p.role === 'confirmer' && p.description === confirmedDesc && p.value === confirmedVal);
    if (cmatch >= 0) { cpending[cmatch].status = 'provisional'; savePending(cpending); }

    showCfStep('return');
    toast('Confirmed — show them your screen');

    // Begin relay polling in the background while B shows the return QR
    if (getWitnessUrl() && initiatorPub && proposalTs) {
      HCP.computeHandshakeId(initiatorPub, state.publicKeyJwk, proposalTs).then(hsId => {
        startRelayPoll(hsId);
      }).catch(e => console.log('[relay] Could not start polling:', e.message));
    }
  }

  function cancelConfirm() {
    state.pendingProposal = null;
    cfStep = 0; cfSeen = [false,false,false]; cfRecvCat = ''; cfProvCat = ''; cfAdjVal = 0;
    showCfStep('scan');
  }

  function copyReturn() {
    const p = document.getElementById('return-payload').value;
    navigator.clipboard.writeText(p).then(() => toast('Copied')).catch(() => toast('Could not copy'));
  }

  function shareReturn() {
    const p = document.getElementById('return-payload').value;
    if (navigator.share) navigator.share({ text: p }).catch(() => {});
    else copyReturn();
  }

  // --- Proposal Path ---
  function setProposalPath(path) {
    state.proposalPath = path;
    document.getElementById('path-inperson').classList.toggle('active', path === 'inperson');
    document.getElementById('path-message').classList.toggle('active', path === 'message');
    document.getElementById('pv-inperson').classList.toggle('active', path === 'inperson');
    document.getElementById('pv-message').classList.toggle('active', path === 'message');
  }

  function setCfReturnPath(path) {
    document.getElementById('cf-rv-inperson').style.display = path === 'inperson' ? 'block' : 'none';
    document.getElementById('cf-rv-message').style.display = path === 'message' ? 'block' : 'none';
  }

  function cfConfirmTheyScanned() {
    // Confirmer says the other person has received the confirmation
    // Move to waiting for settlement (three-scan) or auto-complete (two-scan relay)
    waitForSettlement();
  }

  // Scan confirmation — context-aware based on path (updated for v2.13.0)
  function scanConfirmation(path) {
    state.proposalPath = path || state.proposalPath || 'inperson';
    if (state.proposalPath === 'inperson') {
      initiatorConfirmScan();
    } else {
      initiatorConfirmSent();
    }
  }

  // Message path paste for confirmation
  function parseExConfirmationMsg() {
    const raw = document.getElementById('ex-paste-input-msg').value.trim();
    if (!raw) { toast('Paste a confirmation first'); return; }
    try {
      const parsed = HCP.parseConfirmationPayload(raw);
      completeInitiatorSide(parsed);
    } catch(e) { toast('Invalid confirmation'); }
  }

  // --- Settlement (B side) ---
  function waitForSettlement() {
    showCfStep('waiting');
    // Start relay polling if witness server configured
    if (getWitnessUrl()) {
      const provRaw = localStorage.getItem('hcp_dev_provisional');
      if (provRaw) {
        try {
          const prov = JSON.parse(provRaw);
          if (prov.initiatorPub && prov.proposalTs) {
            HCP.computeHandshakeId(prov.initiatorPub, state.publicKeyJwk, prov.proposalTs).then(hsId => {
              startRelayPoll(hsId);
            });
          }
        } catch(e) { console.log('[relay] Could not start polling:', e.message); }
      }
    }
  }

  function parseSettlement() {
    const raw = document.getElementById('cf-settle-input').value.trim();
    if (!raw) { toast('Paste settlement first'); return; }
    processSettlement(raw);
  }

  async function processSettlement(payload) {
    try {
      const settlement = HCP.parseSettlementPayload(payload);

      // Load provisional record
      const provRaw = localStorage.getItem('hcp_dev_provisional');
      if (!provRaw) { toast('No provisional record found'); return; }
      const prov = JSON.parse(provRaw);

      // Verify settlement matches — the initiator's fingerprint should match
      if (settlement.fp !== prov.initiatorFp) {
        toast('Settlement does not match your provisional record');
        return;
      }

      // NOW write to chain
      await appendRecord(prov.record);
      save();

      // Stop relay polling
      stopRelayPoll();

      // Witness attestation (non-blocking)
      if (prov.initiatorPub) {
        submitWitness(prov.record, prov.initiatorPub);
      }

      // Clear provisional
      localStorage.removeItem('hcp_dev_provisional');

      // Clear matching pending item
      const cpending = loadPending();
      const cmatch = cpending.findIndex(p => p.role === 'confirmer' && p.status === 'provisional');
      if (cmatch >= 0) { cpending.splice(cmatch, 1); savePending(cpending); }

      // Show settled
      showModal('confirm');
      showCfStep('settled');
      refreshHome();
    } catch(e) {
      toast('Invalid settlement');
    }
  }

  // --- Settlement (A side) ---
  function finishExchange() {
    exRenderDoneCard();
    showExStep('done');
  }

  function exRenderDoneCard() {
    var card = document.getElementById('ex-done-card');
    if (!card) return;
    var d = state.doneDetails;
    if (!d) {
      card.innerHTML = '<div style="font-size: var(--fs-label); color:var(--text-dim);">' + esc(state.doneSummary || 'Exchange recorded.') + '</div>';
      return;
    }
    var rows = [];
    if (d.partner) rows.push(['With', d.partner]);
    rows.push(['Direction', d.direction]);
    if (d.description) rows.push(['Description', d.description]);
    if (d.category) rows.push(['Category', d.category]);
    rows.push(['Value', Number(d.value).toLocaleString()]);
    rows.push(['Witnessed', d.witnessed ? 'Yes' : 'No']);
    var html = '';
    rows.forEach(function(r, i) {
      var valStyle = r[0] === 'Witnessed' && d.witnessed ? ' color:var(--green);' : '';
      html += '<div class="exf-done-row">';
      html += '<span class="exf-done-label">' + esc(r[0]) + '</span>';
      html += '<span class="exf-done-val" style="' + valStyle + '">' + esc(String(r[1])) + '</span>';
      html += '</div>';
    });
    card.innerHTML = html;
  }

  function settleViaMessage() {
    document.getElementById('settle-inperson').style.display = 'none';
    document.getElementById('settle-message').style.display = 'block';
  }

  function shareSettlement() {
    const p = state.settlementPayload;
    if (p && navigator.share) navigator.share({ text: p }).catch(() => {});
    else copySettlement();
  }

  function copySettlement() {
    const p = document.getElementById('settlement-payload').value;
    navigator.clipboard.writeText(p).then(() => toast('Copied')).catch(() => toast('Could not copy'));
  }

  // --- Scanner (shared, prefix-based) ---


  // --- Chain Viewer ---
  function openChainViewer() {
    showModal('chain');
    var filter = document.getElementById('chain-filter');
    if (filter) filter.style.display = '';
    var tabs = document.querySelector('#chain-overlay .tabs');
    if (tabs) tabs.style.display = '';
    chainTab('records');
  }

  function chainDirFilter(dir) {
    var filter = document.getElementById('chain-filter');
    filter.querySelectorAll('[data-dir]').forEach(b => b.classList.remove('active'));
    var btn = filter.querySelector('[data-dir="' + dir + '"]');
    if (btn) btn.classList.add('active');
    renderChainView('records');
  }

  function openMyTexture() {
    showModal('chain');
    // Hide filter bar and tabs
    var filter = document.getElementById('chain-filter');
    if (filter) filter.style.display = 'none';
    var tabs = document.querySelector('#chain-overlay .tabs');
    if (tabs) tabs.style.display = 'none';
    var body = document.getElementById('chain-body');

    if (!state.chain.length) {
      body.innerHTML = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6; padding:16px 0;">You have no exchanges yet. Once you start cooperating, this view will show you how your chain looks to others \u2014 the same assessment they see when deciding whether to exchange with you.</div>';
      return;
    }

    // Build self-snapshot with device data
    var ts = HCP.chainSnapshot(state.chain);
    var pohCount = 0, hasGeo = 0, hasSensor = 0, pingCount = 0;
    state.chain.forEach(function(r) {
      if (r.pohSnapshot) pohCount++;
      if (r.geo) hasGeo++;
      if (r.sensorHash) hasSensor++;
      if (r.type === HCP.RECORD_TYPE_PING) pingCount++;
    });
    var exchangeCount = state.chain.filter(HCP.isAct).length;
    var webgl = getWebGLRenderer();
    ts._device = {
      platform: navigator.platform,
      screen: screen.width + 'x' + screen.height,
      touchPoints: navigator.maxTouchPoints,
      webgl: webgl || null,
      pohSnapshots: pohCount,
      pingRecords: pingCount,
      exchangeRecords: exchangeCount,
      recordsWithGeo: hasGeo,
      recordsWithSensor: hasSensor,
      totalRecords: state.chain.length,
      capabilityMask: (_sensor.accel ? 2 : 0) | (_sensor.gyro ? 4 : 0) | (_sensor.battery ? 8 : 0) | (_sensor.network ? 16 : 0)
    };
    ts._name = state.declarations.name || 'You';

    // Stash for detail views
    _textureTs = ts;
    // Self-chain analyses — only available for own texture, not counterparty
    _textureTs._deltas = analyzePingDeltas(state.chain);
    _textureTs._platforms = analyzeCounterpartyPlatforms(state.chain);

    // Classify and render — but override name for self-view context
    var cl = exClassifyChain(ts);
    var html = '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:12px;">This is how your chain looks to someone considering an exchange with you.</div>';

    // Override the name to frame as self-view
    var selfName = 'Your chain';

    if (cl.state === 'nonhuman') {
      html += exRenderNonhuman(ts, selfName, ts._device, cl);
    } else if (cl.state === 'young') {
      html += exRenderYoung(ts, selfName, ts._device, cl);
    } else if (cl.state === 'unusual') {
      html += exRenderUnusual(ts, selfName, ts._device, cl);
    } else {
      html += exRenderHealthy(ts, selfName, ts._device, cl);
    }

    body.innerHTML = html;
  }

  function exRenderHealthy(ts, name, dev, cl) {
    var months = '';
    if (ts.t0) {
      var m = Math.round((Date.now() - new Date(ts.t0).getTime()) / (1000 * 60 * 60 * 24 * 30));
      if (m >= 1) months = ' over ' + m + ' month' + (m > 1 ? 's' : '');
    }
    var catCount = Object.keys(ts.cats || {}).length;
    var html = '<div style="padding:16px; background:rgba(43,140,62,0.04); border:1px solid rgba(43,140,62,0.12); border-radius:var(--radius); overflow:hidden;">';
    html += '<div style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">';
    html += '<span style="font-size:18px; color:var(--green);"><svg class="icon icon-md"><use href="#icon-check"/></svg></span>';
    html += '<div style="font-size: var(--fs-body); font-weight:600; color:var(--green);">Healthy chain</div>';
    html += '</div>';
    html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">';
    html += esc(name) + ' has ' + ts.n + ' exchanges' + months + ' across ' + catCount + ' categor' + (catCount === 1 ? 'y' : 'ies') + '. Consistent cooperation with diverse counterparties.';
    html += '</div>';
    html += exCoopBar(ts.g, ts.r);
    if (dev.touchPoints > 0 && !exIsEmulator(dev)) {
      html += '<div style="display:flex; align-items:center; gap:6px; margin-top:10px; font-size: var(--fs-caption); color:var(--text-faint);">';
      html += '<span style="color:var(--green);"><svg class="icon icon-md"><use href="#icon-check"/></svg></span> Real phone';
      html += '</div>';
    }
    html += '</div>';
    html += '<div style="padding:0 4px;">';
    html += exDetailLink('&#9679;', 'What the chain shows', 'healthy-signals');
    html += exDetailLink('&#9679;', 'Activity breakdown', 'healthy-categories');
    if (dev.webgl || dev.platform) {
      html += exDetailLink('&#9679;', 'View device details', 'device-signals');
    }
    html += '</div>';
    return html;
  }

  function openMyPricing() {
    showModal('chain');
    var filter = document.getElementById('chain-filter');
    if (filter) filter.style.display = 'none';
    var tabs = document.querySelector('#chain-overlay .tabs');
    if (tabs) tabs.style.display = 'none';
    var body = document.getElementById('chain-body');

    if (!state.chain.length) {
      body.innerHTML = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6; padding:16px 0;">You have no exchanges yet. Once you start cooperating, your services and pricing history will appear here.</div>';
      return;
    }

    // Build service catalog from own chain — provided services only
    var providedMap = {};
    state.chain.forEach(function(r) {
      if (r.energyState !== 'provided') return;
      var desc = (r.description || '').trim();
      if (!desc) return;
      var key = desc.toLowerCase();
      if (!providedMap[key]) {
        providedMap[key] = { desc: desc, cat: r.category || '', n: 0, counterparties: {}, prices: [] };
      }
      providedMap[key].n++;
      providedMap[key].prices.push({ v: r.value, w: r.timestamp });
      if (r.counterparty) providedMap[key].counterparties[r.counterparty] = 1;
    });

    var services = {};
    Object.keys(providedMap).forEach(function(key) {
      var s = providedMap[key];
      var vals = s.prices.map(function(p) { return p.v; });
      services[key] = {
        desc: s.desc, cat: s.cat, n: s.n,
        people: Object.keys(s.counterparties).length,
        low: Math.min.apply(null, vals),
        high: Math.max.apply(null, vals),
        avg: Math.round(vals.reduce(function(a, b) { return a + b; }, 0) / vals.length),
        prices: s.prices.slice(-10)
      };
    });

    var svcKeys = Object.keys(services);
    if (!svcKeys.length) {
      body.innerHTML = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6; padding:16px 0;">You have not provided any services yet. Once you provide something in an exchange, your pricing history will appear here.</div>';
      return;
    }

    // Group by category
    var byCat = {};
    var uncategorized = [];
    svcKeys.forEach(function(key) {
      var s = services[key];
      var cat = (s.cat || '').trim();
      if (!cat) uncategorized.push(s);
      else {
        if (!byCat[cat]) byCat[cat] = [];
        byCat[cat].push(s);
      }
    });

    var html = '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:8px;">Your services and pricing as others see them during an exchange.</div>';
    html += '<div style="font-size: var(--fs-label); font-weight:500; color:var(--text); margin-bottom:12px;">' + svcKeys.length + ' service' + (svcKeys.length > 1 ? 's' : '') + ' you provide</div>';

    Object.keys(byCat).sort().forEach(function(cat) {
      var items = byCat[cat];
      var total = items.reduce(function(sum, s) { return sum + s.n; }, 0);
      html += exRenderServiceCategory(cat, items, total);
    });
    if (uncategorized.length) {
      var total = uncategorized.reduce(function(sum, s) { return sum + s.n; }, 0);
      html += exRenderServiceCategory('Uncategorized', uncategorized, total);
    }

    // Contextual tip
    html += '<div style="margin-top:20px; padding:14px; background:var(--bg-raised); border-radius:var(--radius); border:1px solid var(--border); font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">';
    if (uncategorized.length) {
      html += 'Some of your services have no category. Adding categories to your exchanges helps the person you are cooperating with understand what you offer at a glance. ';
    }
    html += 'You can update your skills and what you offer in your declarations. The clearer your profile, the easier it is for others to see what you do and decide to cooperate with you.';
    html += '<div style="margin-top:10px;"><button style="background:none; border:none; color:var(--accent); font-size: var(--fs-label); font-weight:500; text-decoration:underline; cursor:pointer; padding:0;" onclick="App.closeModal(\'chain\'); App.openDeclarationsEdit();">Update your declarations</button></div>';
    html += '</div>';

    body.innerHTML = html;
  }

  function chainTab(tab) {
    var el = document.getElementById('ctab-records');
    if (el) el.classList.toggle('active', tab === 'records');
    renderChainView(tab);
  }

  function renderChainView(tab) {
    const body = document.getElementById('chain-body'), filter = document.getElementById('chain-filter');
    if (!state.chain.length) {
      let emptyHtml = '';
      if (state.declarations.rangeSimpleVal && state.declarations.rangeComplexVal) {
        const ratio = Math.round(state.declarations.rangeComplexVal / state.declarations.rangeSimpleVal);
        emptyHtml += '<div style="padding:14px 16px; background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); margin-bottom:14px;">';
        emptyHtml += '<div style="font-size: var(--fs-label); color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:10px;">Your Scale Exercise</div>';
        emptyHtml += '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">';
        emptyHtml += '<div><div style="font-size: var(--fs-label); color:var(--text-dim);">A small favor</div><div style="font-size:20px; font-weight:500; color:var(--accent);">' + state.declarations.rangeSimpleVal + '</div></div>';
        emptyHtml += '<div style="font-size: var(--fs-label); color:var(--text-faint);">1 : ' + ratio + '</div>';
        emptyHtml += '<div style="text-align:right;"><div style="font-size: var(--fs-label); color:var(--text-dim);">Your best work</div><div style="font-size:20px; font-weight:500; color:var(--accent);">' + state.declarations.rangeComplexVal + '</div></div>';
        emptyHtml += '</div>';
        if (state.declarations.rangeDailyVal) {
          emptyHtml += '<div style="border-top:1px solid var(--border); padding-top:8px; margin-top:4px; font-size: var(--fs-label); color:var(--text-dim);">A full day of work: <span style="color:var(--accent); font-weight:500;">' + state.declarations.rangeDailyVal + '</span></div>';
        }
        emptyHtml += '</div>';
        emptyHtml += '<div class="empty-state">Your scale is set. Your chain will grow from your first exchange.</div>';
      } else {
        emptyHtml = '<div class="empty-state">Your chain is empty. Your first exchange will appear here.</div>';
      }
      body.innerHTML = emptyHtml; filter.innerHTML = ''; return;
    }

    // Category filter chips and direction filter (for records tab)
    if (tab === 'records') {
      // Direction filter
      var dirFilter = '<div style="display:flex; gap:6px; margin-bottom:10px;">';
      dirFilter += '<button class="filter-chip active" data-dir="all" onclick="App.chainDirFilter(\'all\')">All</button>';
      dirFilter += '<button class="filter-chip" data-dir="provided" onclick="App.chainDirFilter(\'provided\')" style="border-color:rgba(43,140,62,0.3);">Provided</button>';
      dirFilter += '<button class="filter-chip" data-dir="received" onclick="App.chainDirFilter(\'received\')" style="border-color:rgba(42,90,143,0.3);">Received</button>';
      dirFilter += '</div>';

      // Category filter
      const cats = new Set(state.chain.filter(HCP.isAct).map(r => r.category || 'uncategorized'));
      var catFilter = '<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px;">';
      catFilter += '<button class="filter-chip active" data-cat="all">All categories</button>';
      cats.forEach(c => { catFilter += '<button class="filter-chip" data-cat="' + esc(c) + '">' + esc(c) + '</button>'; });
      catFilter += '</div>';

      filter.innerHTML = dirFilter + catFilter;
      filter.querySelectorAll('[data-cat]').forEach(ch => ch.addEventListener('click', () => { filter.querySelectorAll('[data-cat]').forEach(c => c.classList.remove('active')); ch.classList.add('active'); renderChainView(tab); }));
      
      const activeDir = filter.querySelector('[data-dir].active')?.dataset.dir || 'all';
      const ac = filter.querySelector('[data-cat].active')?.dataset.cat || 'all';
      var filtered = state.chain.filter(HCP.isAct);
      if (activeDir !== 'all') filtered = filtered.filter(r => r.energyState === activeDir);
      if (ac !== 'all') filtered = filtered.filter(r => (r.category || 'uncategorized') === ac);

      // Summary
      var totalP = 0, totalR = 0, actsP = 0, actsR = 0;
      state.chain.filter(function(r) { return HCP.isAct(r) && HCP.isFinal(r); }).forEach(r => { if (r.energyState === 'provided') { totalP += r.value; actsP++; } else if (r.energyState === 'received') { totalR += r.value; actsR++; } });
      var summaryHtml = '<div style="padding:12px 14px; background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); margin-bottom:14px;">';
      summaryHtml += '<div style="display:flex; justify-content:space-between; font-size: var(--fs-label); margin-bottom:4px;"><span style="color:var(--text-dim);">Provided</span><span style="color:var(--green); font-weight:500;">' + actsP + ' acts · +' + totalP + '</span></div>';
      summaryHtml += '<div style="display:flex; justify-content:space-between; font-size: var(--fs-label);"><span style="color:var(--text-dim);">Received</span><span style="color:var(--blue); font-weight:500;">' + actsR + ' acts · \u2212' + totalR + '</span></div>';
      summaryHtml += '</div>';

      body.innerHTML = summaryHtml;
      if (!filtered.length) {
        body.innerHTML += '<div style="font-size: var(--fs-label); color:var(--text-faint); text-align:center; padding:20px 0;">No records match this filter.</div>';
      } else {
        filtered.slice().reverse().forEach(r => body.appendChild(makeCard(r)));
      }
    } else {
      filter.innerHTML = '';
      // Generate snapshot from local chain for consistent rendering
      const s = HCP.chainSnapshot(state.chain);

      if (tab === 'texture') {
        let h = '<div class="review-panel">';
        h += '<div class="review-row"><span class="rlbl">Total Acts</span><span class="rval">' + s.n + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Density</span><span class="rval">' + s.d + ' u/act</span></div>';
        h += '<div class="review-row"><span class="rlbl">Give / Receive</span><span class="rval">' + s.g + ' / ' + s.r + '</span></div>';
        h += '<div class="review-row"><span class="rlbl">Chain Age</span><span class="rval">' + (s.t0 ? new Date(s.t0).toLocaleDateString() + ' \u2014 ' + new Date(s.t1).toLocaleDateString() : '\u2014') + '</span></div>';
        if (s.pings > 0) {
          h += '<div class="review-row"><span class="rlbl">Heartbeats</span><span class="rval">' + s.pings + '</span></div>';
        }
        h += '</div>';
        h += '<h3 style="margin:16px 0 8px;font-size: var(--fs-label);color:var(--text-dim);">Categories</h3>';
        const cats = s.cats || {};
        if (Object.keys(cats).length) {
          h += '<div class="review-panel">';
          Object.entries(cats).sort(function(a,b){return b[1].n - a[1].n;}).forEach(function(e) {
            const k = e[0], v = e[1];
            const pct = Math.round(v.n / s.n * 100);
            h += '<div style="margin-bottom:12px;">';
            h += '<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span style="font-size: var(--fs-label);font-weight:500;">' + esc(k) + '</span><span style="font-size: var(--fs-label);color:var(--text-dim);">' + v.n + ' acts \u00b7 ' + pct + '%</span></div>';
            h += '<div style="height:14px;background:var(--bg-input);border-radius:7px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--accent);border-radius:3px;"></div></div>';
            h += '<div style="font-size: var(--fs-label);color:var(--text-faint);margin-top:3px;">avg ' + v.avg + ' units \u00b7 provided ' + v.g + ' \u00b7 received ' + v.r + '</div>';
            h += '</div>';
          });
          h += '</div>';
        }
        body.innerHTML = h;
      }
      else if (tab === 'words') {
        const words = s.words || {};
        const entries = Object.entries(words).sort(function(a,b){return b[1]-a[1];});
        if (!entries.length) { body.innerHTML = '<div class="empty-state">No description data yet. Add descriptions to your exchanges.</div>'; return; }
        const maxCount = entries[0][1];
        let h = '<div style="display:flex;flex-wrap:wrap;gap:8px;padding:8px 0;">';
        entries.forEach(function(e) {
          const word = e[0], count = e[1];
          const size = Math.max(13, Math.min(28, 13 + (count / maxCount) * 15));
          const opacity = 0.5 + (count / maxCount) * 0.5;
          h += '<span style="font-size:' + size + 'px;opacity:' + opacity + ';color:var(--accent);font-weight:500;padding:4px 8px;background:rgba(42,90,143,0.08);border-radius:6px;">' + esc(word) + '<sub style="font-size: var(--fs-label);color:var(--text-faint);margin-left:2px;">' + count + '</sub></span>';
        });
        h += '</div>';
        h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;">Words from your exchange descriptions. Larger words appear more often.</p>';
        body.innerHTML = h;
      }
      else if (tab === 'time') {
        const timeData = s.time || {};
        const months = Object.keys(timeData).sort();
        if (!months.length) { body.innerHTML = '<div class="empty-state">No time data yet.</div>'; return; }
        const maxActs = Math.max.apply(null, Object.values(timeData));
        let h = '<div style="padding:4px 0;">';
        months.forEach(function(m) {
          const count = timeData[m];
          const pct = Math.round(count / maxActs * 100);
          const isYear = m.length === 4;
          const label = isYear ? m : new Date(parseInt(m.split('-')[0]), parseInt(m.split('-')[1]) - 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short' });
          h += '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">';
          h += '<span style="font-size: var(--fs-label);color:var(--text-dim);min-width:70px;">' + label + '</span>';
          h += '<div style="flex:1;height:14px;background:var(--bg-input);border-radius:7px;overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--accent);border-radius:4px;"></div></div>';
          h += '<span style="font-size: var(--fs-label);font-weight:500;min-width:28px;text-align:right;">' + count + '</span>';
          h += '</div>';
        });
        h += '</div>';
        h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;">Your activity pattern over time.</p>';
        body.innerHTML = h;
      }
      else if (tab === 'stability') {
        const stab = s.stab || {};
        const stabCats = Object.keys(stab);
        if (!stabCats.length) { body.innerHTML = '<div class="empty-state">Not enough data for stability analysis.</div>'; return; }
        let h = '';
        stabCats.sort(function(a,b){return (s.cats[b]||{n:0}).n - (s.cats[a]||{n:0}).n;}).forEach(function(cat) {
          const d = stab[cat];
          const cv = d[2] > 0 ? (d[3] / d[2] * 100).toFixed(0) : 0;
          h += '<div class="review-panel" style="margin-bottom:10px;">';
          h += '<div style="font-size: var(--fs-label);font-weight:500;margin-bottom:8px;">' + esc(cat) + '</div>';
          h += '<div class="review-row"><span class="rlbl">Average</span><span class="rval">' + d[2] + '</span></div>';
          h += '<div class="review-row"><span class="rlbl">Range</span><span class="rval">' + d[0] + ' \u2014 ' + d[1] + '</span></div>';
          h += '<div class="review-row"><span class="rlbl">Std Dev</span><span class="rval">' + d[3] + '</span></div>';
          h += '<div class="review-row"><span class="rlbl">Variation</span><span class="rval">' + cv + '%</span></div>';
          h += '<div style="margin-top:8px;position:relative;height:24px;background:var(--bg-input);border-radius:4px;">';
          const maxVal = d[1] * 1.2 || 100;
          const minPct = d[0] / maxVal * 100;
          const maxPct = d[1] / maxVal * 100;
          const avgPct = d[2] / maxVal * 100;
          h += '<div style="position:absolute;left:' + minPct + '%;width:' + (maxPct - minPct) + '%;top:4px;height:16px;background:rgba(42,90,143,0.2);border-radius:3px;"></div>';
          h += '<div style="position:absolute;left:' + avgPct + '%;top:2px;width:2px;height:20px;background:var(--accent);border-radius:1px;"></div>';
          h += '</div></div>';
        });
        h += '<p style="font-size: var(--fs-label);color:var(--text-faint);margin-top:12px;line-height:1.5;">Low variation indicates consistent pricing. High variation may reflect different scopes of work within a category.</p>';
        body.innerHTML = h;
      }
    }
  }

  // --- Declarations Edit: "About you" (v2.81.0) ---
  // Opens over My chain. Everything changed here (photo, name, about, skills) is a draft:
  // Save commits it, X throws it away and returns exactly where you were (DESIGN.md, edit sheets).
  var _declDraft = null;
  function declPhotoDateText(iso) {
    return iso ? 'Photo taken ' + new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No photo yet';
  }
  function renderDeclPhoto() {
    var p = document.getElementById('edit-photo-preview');
    var photo = _declDraft.photo || mcPhoto();
    var name = (document.getElementById('edit-name').value || state.declarations.name || 'Anonymous').trim() || 'Anonymous';
    p.innerHTML = photo ? '<img src="' + photo + '" alt="">' : esc(name.charAt(0).toUpperCase());
    document.getElementById('edit-photo-date').textContent = declPhotoDateText(_declDraft.photoDate);
  }
  function openDeclarationsEdit() {
    var d = state.declarations;
    _declDraft = { photo: d.photo || null, photoDate: d.photoDate || null, photoSource: d.photoSource, skills: (Array.isArray(d.skills) ? d.skills : []).slice(), education: (Array.isArray(d.education) ? d.education : []).slice() };
    document.getElementById('edit-name').value = d.name || '';
    document.getElementById('edit-about').value = d.about || '';
    document.getElementById('edit-skill-input').value = '';
    document.getElementById('edit-edu-input').value = '';
    renderDeclPhoto();
    renderSkillsList('edit');
    renderEduList();
    var body = document.querySelector('#declarations-overlay .modal-body'); if (body) body.scrollTop = 0;
    dcCloseCV(); ['preview','pskills','pedu'].forEach(dcCloseSheet);
    showModal('declarations');
  }
  // v2.86.0: "As others see it" on About you. The About a counterparty sees, drawn from the open draft.
  // aboutSheetHTML / aboutListHTML take plain data so the real counterparty view (sharing, pinned) can reuse them.
  function aboutSheetHTML(d, opts) {
    var name = (d.name || '').trim() || 'Anonymous';
    var photo = d.photo || '';
    var skills = d.skills || [], edu = d.education || [], about = (d.about || '').trim();
    var chev = '<svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg>';
    var h = '<div class="mc-id" style="padding-top:0"><div class="mc-photo">' + (photo ? '<img src="' + photo + '" alt="">' : esc(name.charAt(0).toUpperCase())) + '</div><div class="mc-name">' + esc(name) + '</div><div class="exs-cap">In their own words</div></div>';
    if (!about && !skills.length && !edu.length) {
      return h + '<p class="exs-body">Nothing written yet. With nothing here, the people you exchange with see no about icon at all.</p>';
    }
    if (about) h += '<p class="exs-body dc-about-text">' + esc(about) + '</p><div class="dc-p-gap"></div>';
    if (skills.length) h += '<button class="exs-row" onclick="' + opts.skills + '"><div class="exs-rowmain"><div class="exs-body">Skills and qualifications</div><div class="exs-cap">' + skills.length + ' listed</div></div>' + chev + '</button>';
    if (edu.length) h += '<button class="exs-row" onclick="' + opts.edu + '"><div class="exs-rowmain"><div class="exs-body">Education</div><div class="exs-cap">' + edu.length + ' listed</div></div>' + chev + '</button>';
    h += '<p class="exs-cap" style="margin-top:22px">' + esc(name) + ' wrote this and chose to share it. HEP records exchanges between people; it does not check what anyone says about themselves. The chain shows what has been done.</p>';
    return h;
  }
  function aboutListHTML(name, list) {
    return '<div class="exs-cap" style="margin-bottom:4px">' + esc((name || '').trim() || 'Anonymous') + ', in their own words</div>' +
      list.map(function(x) { return '<div class="exs-row mc-vrow"><div class="exs-rowmain"><div class="exs-body">' + esc(x) + '</div></div></div>'; }).join('');
  }
  function dcPreviewData() {
    return {
      name: document.getElementById('edit-name').value,
      about: document.getElementById('edit-about').value,
      photo: (_declDraft && _declDraft.photo) || mcPhoto(),
      skills: _declDraft ? _declDraft.skills : [], education: _declDraft ? _declDraft.education : []
    };
  }
  function dcOpenPreview() {
    if (!_declDraft) return;
    var d = dcPreviewData();
    document.getElementById('dc-preview-body').innerHTML = aboutSheetHTML(d, { skills: "App.dcOpenPList('skills')", edu: "App.dcOpenPList('edu')" });
    var el = document.getElementById('dc-sheet-preview'); el.hidden = false; el.scrollTop = 0;
  }
  function dcOpenPList(which) {
    var d = dcPreviewData();
    var key = which === 'edu' ? 'pedu' : 'pskills';
    document.getElementById('dc-' + key + '-body').innerHTML = aboutListHTML(d.name, which === 'edu' ? d.education : d.skills);
    var el = document.getElementById('dc-sheet-' + key); el.hidden = false; el.scrollTop = 0;
  }
  function dcCloseSheet(k) { var el = document.getElementById('dc-sheet-' + k); if (el) el.hidden = true; }
  // v2.85.0: "How this is different from a CV", a reading sheet over About you (rules 2, 9). X returns to the edit sheet with the draft untouched.
  function dcOpenCV() { var el = document.getElementById('dc-sheet-cv'); if (el) { el.hidden = false; el.scrollTop = 0; } }
  function dcCloseCV() { var el = document.getElementById('dc-sheet-cv'); if (el) el.hidden = true; }
  function closeDeclarationsEdit() {
    _declDraft = null;
    closeModal('declarations');
  }
  function editCapturePhoto() { document.getElementById('edit-photo-capture').click(); }
  function editUploadPhoto() { document.getElementById('edit-photo-file').click(); }
  function handleEditPhotoFile(event) {
    const file = event.target.files[0]; if (!file || !_declDraft) return;
    const isCamera = event.target.hasAttribute('capture');
    const reader = new FileReader();
    reader.onload = e => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); const max = 400; let w = img.width, h = img.height; if (w > h) { if (w > max) { h = h * max / w; w = max; } } else { if (h > max) { w = w * max / h; h = max; } } c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h); const du = c.toDataURL('image/jpeg', 0.8); if (!_declDraft) return; _declDraft.photo = du; _declDraft.photoDate = new Date().toISOString(); _declDraft.photoSource = isCamera ? 'camera' : 'file'; renderDeclPhoto(); }; img.src = e.target.result; };
    reader.readAsDataURL(file); event.target.value = '';
  }
  function saveDeclarationsEdit() {
    if (!_declDraft) { closeModal('declarations'); return; }
    var d = state.declarations;
    d.name = document.getElementById('edit-name').value.trim();
    d.about = document.getElementById('edit-about').value.trim();
    if (_declDraft.photo !== (d.photo || null)) { d.photo = _declDraft.photo; d.photoDate = _declDraft.photoDate; d.photoSource = _declDraft.photoSource; }
    d.skills = _declDraft.skills.slice();
    d.education = _declDraft.education.slice();
    _declDraft = null;
    save(); closeModal('declarations'); refreshHome();
    var w = document.getElementById('wallet-overlay');
    if (w && w.classList.contains('active')) mcRenderPerson();
    toast('Saved');
  }

  // --- Scale Exercise (standalone modal) ---
  function openDeclareRange() {
    document.getElementById('dr-simple-val').value = '';
    document.getElementById('dr-complex-val').value = '';
    document.getElementById('dr-daily-val').value = '';
    document.getElementById('dr-result').style.display = 'none';
    // Clear all val tags
    ['dr-vt-simple','dr-vt-complex','dr-vt-daily'].forEach(id => {
      document.querySelectorAll('#' + id + ' .val-tag').forEach(t => t.classList.remove('selected'));
    });
    showModal('range');
  }

  function declareRangeUpdate() {
    const sv = parseFloat(document.getElementById('dr-simple-val').value);
    const cv = parseFloat(document.getElementById('dr-complex-val').value);
    const dv = parseFloat(document.getElementById('dr-daily-val').value);
    const result = document.getElementById('dr-result');
    if (sv > 0 && cv > 0 && sv < cv) {
      const ratio = Math.round(cv / sv);
      let summary = 'A small favor at ' + sv;
      if (dv > 0) summary += ', a full day at ' + dv;
      summary += ', your best work at ' + cv;
      document.getElementById('dr-ratio').textContent = '1 : ' + ratio;
      document.getElementById('dr-summary').textContent = summary;
      result.style.display = 'block';
    } else { result.style.display = 'none'; }
  }

  function submitDeclareRange() {
    const sv = parseFloat(document.getElementById('dr-simple-val').value);
    const cv = parseFloat(document.getElementById('dr-complex-val').value);
    if (!sv || !cv || sv >= cv) { toast('Enter a small favor value and a larger best work value'); return; }
    state.declarations.rangeSimpleVal = sv;
    state.declarations.rangeComplexVal = cv;
    state.declarations.rangeDailyVal = parseFloat(document.getElementById('dr-daily-val').value) || 0;
    state.declarations.rangeDeclaredAt = new Date().toISOString();
    // Save valuation method tags
    state.declarations.valTagsSimple = getValTags('dr-vt-simple');
    state.declarations.valTagsComplex = getValTags('dr-vt-complex');
    state.declarations.valTagsDaily = getValTags('dr-vt-daily');
    save(); closeModal('range'); toast('Scale exercise saved'); if (state.fingerprint) refreshHome();
  }

  function dismissRangePrompt() {
    const body = document.getElementById('cooperate-body');
    const prompt = body.querySelector('[style*="rgba(42,90,143"]');
    if (prompt) prompt.style.display = 'none';
  }

  // --- Witness Client ---
  let relayPollTimer = null;

  function getWitnessUrl() {
    const raw = (state.settings.witnessUrl || '').trim().replace(/\/+$/, '');
    if (!raw) return DEFAULT_WITNESS_URL;
    // Local network addresses are never valid witness servers in production
    if (/^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|127\.|localhost)/i.test(raw)) {
      return DEFAULT_WITNESS_URL;
    }
    return raw;
  }

  // === PHASE C.1: ATTESTATION SIGNATURE VERIFICATION ===
  // Look up the trusted Ed25519 pubkey for a witness URL, sourced from
  // the user's effective trust set (HEP_SEEDS plus any servers the
  // user has added in Settings). Returns null when the URL is not in
  // the trusted set; submitWitness treats that as "verification
  // skipped, user is talking to a witness they chose manually."
  //
  // URL normalization mirrors getWitnessUrl: trailing slash stripped,
  // case-insensitive scheme/host comparison.
  function getTrustedPubkeyForUrl(url) {
    if (!url || typeof url !== 'string') return null;
    var set = getEffectiveTrustSet();
    if (!Array.isArray(set) || set.length === 0) return null;
    const normalized = url.trim().replace(/\/+$/, '').toLowerCase();
    for (var i = 0; i < set.length; i++) {
      var entry = set[i];
      if (entry && entry.url && entry.pubkey) {
        var entryUrl = entry.url.trim().replace(/\/+$/, '').toLowerCase();
        if (entryUrl === normalized) return entry.pubkey;
      }
    }
    return null;
  }

  // Phase C.1 ships in observe-only mode: verification runs on every
  // attestation against real production traffic, the result is logged
  // with [phase-c] tags, but the attestation is stored regardless of
  // verdict and reputation is not touched on failure. Flipping this to
  // true rejects unverified attestations (no witnessAttestation stored,
  // record stays as a valid local-only mint) and records the failure
  // against the server's reputation. Pattern follows the May 7
  // Phase B observe-before-enforce cycle pinned in registry under
  // "Observe before enforce."
  //
  // Flipped to true in v2.61.59 (slice C.1.1) after the May 12
  // validation exchange logged a clean [phase-c] OK against IONOS
  // production traffic on v2.61.58.
  const PHASE_C_ENFORCE = true;


  // Wrapper for all server fetch calls - adds headers needed for tunneling services
  function serverFetch(url, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'ngrok-skip-browser-warning': '1' }, opts.headers || {});
    return fetch(url, opts);
  }

  // === PHASE B: PASSTHROUGH SIGNED-PEER VERIFICATION (slice B.3) ===
  // Probes every seeded witness with a bootstrap url, fetches
  // /peers?signed=1 from each, and verifies the signed envelope
  // against that seed's pubkey. Logs the outcome per witness without
  // affecting app behavior: legacy responses, signature failures, and
  // network errors are all observed-but-not-enforced. Phase C will
  // flip the failure path from log to reject.
  //
  // Runs once at boot, on a delay so it does not contend with the
  // initial UI render. Detached fire-and-forget; never throws.
  // Each seeded witness is probed in parallel.
  //
  // Response-shape detection. Three known shapes from witnesses:
  //   1. Legacy /peers (v2.3.0 and current slice-4-9 legacy path):
  //      { peers: [...], count: N } -- object, no signature field.
  //   2. Signed /peers?signed=1 (slice 5):
  //      { server_pubkey, peers, as_of, signed_at, sequence, signature }
  //      -- object with hex-string signature field.
  //   3. Bare array [ {url, pubkey, ...}, ... ] -- some hand-rolled
  //      witnesses might still emit this. Defensive case.
  async function probeOneSeed(seed) {
    var url = seed.url + '/peers?signed=1';
    try {
      var resp = await fetch(url, { method: 'GET' });
      if (!resp.ok) {
        console.log('[phase-b] ' + seed.url + ' returned HTTP ' + resp.status + '; verification not exercised');
        return;
      }
      var data = await resp.json();
      // Shape 2: signed envelope.
      if (data && typeof data === 'object' && !Array.isArray(data) && typeof data.signature === 'string') {
        var valid = await HCP.verifyWitnessPayload(data, seed.pubkey);
        var peerCount = Array.isArray(data.peers) ? data.peers.length : 0;
        if (valid) {
          console.log('[phase-b] OK signature verified for ' + seed.url + '; peers=' + peerCount);
        } else {
          console.warn('[phase-b] SIGNATURE FAILED for ' + seed.url + ' against pubkey ' + seed.pubkey.substring(0, 16) + '...; peers=' + peerCount);
        }
        return;
      }
      // Shape 1: legacy { peers, count } object.
      if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray(data.peers)) {
        console.log('[phase-b] ' + seed.url + ' returned legacy unsigned peers (count=' + data.peers.length + '); verification not exercised');
        return;
      }
      // Shape 3: bare array.
      if (Array.isArray(data)) {
        console.log('[phase-b] ' + seed.url + ' returned bare-array peers (length=' + data.length + '); verification not exercised');
        return;
      }
      console.log('[phase-b] ' + seed.url + ' returned unrecognized response shape');
    } catch (err) {
      console.log('[phase-b] fetch failed for ' + seed.url + ': ' + (err && err.message ? err.message : err));
    }
  }
  async function checkSeedWitnessSignedPeers() {
    var set = getEffectiveTrustSet();
    if (!Array.isArray(set) || set.length === 0) {
      console.log('[phase-b] effective trust set empty; skipping');
      return;
    }
    var entriesWithUrl = set.filter(function(s) { return s && s.url; });
    if (entriesWithUrl.length === 0) {
      console.log('[phase-b] no entries with bootstrap URL; skipping');
      return;
    }
    // Probe all reachable witnesses in parallel; per-entry logging
    // happens inside probeOneSeed. Promise.all completes when every
    // probe has resolved (each one swallows its own errors), so this
    // never rejects.
    await Promise.all(entriesWithUrl.map(probeOneSeed));
  }

  // === LAYER 4: Server Reputation Tracking ===
  // Per-server trust scores stored locally. Integrity failures reduce trust.
  // When multiple servers available, deprioritized servers are skipped.
  const SERVER_REPUTATION_KEY = 'hep_server_reputation';
  const SERVER_TRUST_INITIAL = 100;
  const SERVER_TRUST_PENALTY = 25;
  const SERVER_TRUST_THRESHOLD = 25;

  function getServerReputation() {
    try {
      var raw = localStorage.getItem(SERVER_REPUTATION_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch(e) { return {}; }
  }

  function saveServerReputation(rep) {
    try { localStorage.setItem(SERVER_REPUTATION_KEY, JSON.stringify(rep)); } catch(e) {}
  }

  function recordServerFailure(url, reason) {
    var rep = getServerReputation();
    if (!rep[url]) rep[url] = { trust: SERVER_TRUST_INITIAL, failures: 0, successes: 0, lastFailure: null };
    rep[url].failures++;
    rep[url].trust = Math.max(0, rep[url].trust - SERVER_TRUST_PENALTY);
    rep[url].lastFailure = new Date().toISOString();
    rep[url].lastReason = reason;
    console.log('[reputation] Server', url, 'trust now:', rep[url].trust, 'reason:', reason);
    saveServerReputation(rep);
  }

  function recordServerIntegrityFailure(url, reason) {
    var rep = getServerReputation();
    if (!rep[url]) rep[url] = { trust: SERVER_TRUST_INITIAL, failures: 0, successes: 0, lastFailure: null };
    rep[url].trust = 0; rep[url].integrity = (rep[url].integrity || 0) + 1;
    rep[url].lastFailure = new Date().toISOString(); rep[url].lastReason = reason;
    console.log('[reputation] Server', url, 'QUARANTINED on this phone, integrity check failed:', reason);
    saveServerReputation(rep);
  }

  function recordServerSuccess(url) {
    var rep = getServerReputation();
    if (!rep[url]) rep[url] = { trust: SERVER_TRUST_INITIAL, failures: 0, successes: 0, lastFailure: null };
    rep[url].successes++;
    // Slowly recover trust on success (max initial)
    if (!rep[url].integrity) rep[url].trust = Math.min(SERVER_TRUST_INITIAL, rep[url].trust + 5); // v2.138.0: a quarantine does not wear off
    saveServerReputation(rep);
  }

  function getServerTrust(url) {
    var rep = getServerReputation();
    if (!rep[url]) return SERVER_TRUST_INITIAL;
    return rep[url].trust;
  }

  // === USER-ADDED WITNESSES (Component 2 build, May 2026) ===
  // Operator self-registration channel: an operator who has stood up a
  // witness server adds its URL and pubkey here. The entry joins the
  // user's effective trust set on top of HEP_SEEDS. In a later slice,
  // these entries propagate to recipients via the share flow.
  //
  // Verification happens at add time: caller fetches /status from the
  // URL, confirms server_pubkey matches what was entered, and only on
  // match calls addUserWitness. Both pieces (URL and pubkey) must come
  // from a source consistent with a live, signing witness; a single
  // piece alone cannot land.
  //
  // Storage shape: localStorage array of { url, pubkey, addedAt }.
  // Dedup by pubkey (server identity) and by url (an operator who
  // re-registers with a new URL replaces the old entry).
  const USER_WITNESSES_KEY = 'hep_user_witnesses';

  function getUserWitnesses() {
    try {
      var raw = localStorage.getItem(USER_WITNESSES_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch(e) { return []; }
  }

  function saveUserWitnesses(list) {
    try { localStorage.setItem(USER_WITNESSES_KEY, JSON.stringify(list)); } catch(e) {}
  }

  // Caller is responsible for /status verification before this is called.
  function addUserWitness(url, pubkey) {
    var list = getUserWitnesses();
    var normUrl = String(url || '').trim().replace(/\/+$/, '');
    var normPubkey = String(pubkey || '').trim().toLowerCase();
    if (!normUrl || !normPubkey) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].pubkey === normPubkey || list[i].url === normUrl) {
        list[i] = { url: normUrl, pubkey: normPubkey, addedAt: new Date().toISOString() };
        saveUserWitnesses(list);
        return list[i];
      }
    }
    var entry = { url: normUrl, pubkey: normPubkey, addedAt: new Date().toISOString() };
    list.push(entry);
    saveUserWitnesses(list);
    return entry;
  }

  function removeUserWitness(pubkey) {
    var list = getUserWitnesses();
    var normPubkey = String(pubkey || '').trim().toLowerCase();
    var filtered = list.filter(function(w) { return w.pubkey !== normPubkey; });
    saveUserWitnesses(filtered);
    return filtered.length !== list.length;
  }

  // Effective trust set: HEP_SEEDS + user-added, deduplicated by pubkey
  // with HEP_SEEDS winning on collision (a user-added entry cannot
  // shadow a hardcoded trust anchor with a different URL). Each entry
  // carries a source tag so UI and Phase B/C logging can distinguish
  // seed vs user-added witnesses.
  function getEffectiveTrustSet() {
    var set = [];
    var seenPubkeys = {};
    if (typeof HEP_SEEDS !== 'undefined' && Array.isArray(HEP_SEEDS)) {
      for (var i = 0; i < HEP_SEEDS.length; i++) {
        var s = HEP_SEEDS[i];
        if (s && s.pubkey) {
          set.push({ url: s.url || null, pubkey: s.pubkey, source: 'seed' });
          seenPubkeys[s.pubkey] = true;
        }
      }
    }
    var userList = getUserWitnesses();
    for (var j = 0; j < userList.length; j++) {
      var u = userList[j];
      if (u && u.pubkey && !seenPubkeys[u.pubkey]) {
        set.push({ url: u.url, pubkey: u.pubkey, source: 'user', addedAt: u.addedAt });
        seenPubkeys[u.pubkey] = true;
      }
    }
    return set;
  }

  // === SLICE 5: WITNESS SUGGESTIONS IN SHARE PAYLOAD (May 13, 2026) ===
  // When the user shares the app, the share URL carries the sender's
  // user-added witnesses as suggestions. The recipient sees a consent
  // prompt on first run (slice 6) and re-verifies each accepted entry
  // before adding to their own trust set. HEP_SEEDS is NOT propagated
  // through shares because both sender and receiver already ship with
  // it compiled into hep-core.js; only user-added witnesses are net-new
  // information for the receiver.
  //
  // Soft cap: at most MAX_SHARED_WITNESSES entries per share. The cap is
  // a UX boundary (URL length and QR density), not a security boundary;
  // the user's own trust set can hold more entries for personal use.
  // When the user has more than the cap, the most recently added ones
  // ride along (matches operator intent: "I just added these new ones").
  // See registry.md "Witness network takedown resistance as a marketable
  // property" pin (May 13, 2026) for the design rationale.
  const MAX_SHARED_WITNESSES = 10;

  function encodeWitnessSuggestionsForShare() {
    try {
      var list = getUserWitnesses();
      if (!list || list.length === 0) return '';
      // Most recently added first. Defensive: addedAt may be missing on
      // legacy entries; fall back to original order for those.
      var sorted = list.slice().sort(function(a, b) {
        var ta = a.addedAt ? Date.parse(a.addedAt) : 0;
        var tb = b.addedAt ? Date.parse(b.addedAt) : 0;
        return tb - ta;
      });
      var capped = sorted.slice(0, MAX_SHARED_WITNESSES);
      // Compact shape: { u: url, p: pubkey }. Omit addedAt (local metadata
      // with no value to the receiver) and source (always 'user' here).
      var payload = capped.map(function(w) { return { u: w.url, p: w.pubkey }; });
      var json = JSON.stringify(payload);
      // base64url: standard base64 with -/_ swap and trimmed padding
      return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch(e) {
      console.log('[slice-5] encodeWitnessSuggestionsForShare failed:', e.message);
      return '';
    }
  }

  function appendWitnessSuggestionsToShareUrl(url) {
    var encoded = encodeWitnessSuggestionsForShare();
    if (!encoded) return url;
    var separator = url.indexOf('?') >= 0 ? '&' : '?';
    return url + separator + 'hw=' + encoded;
  }

  // === SLICE 6: WITNESS SUGGESTIONS SILENT MERGE (May 13, 2026) ===
  // When the app boots with a '?hw=' query param, decode the suggestion
  // list and silently verify-and-add each entry to the user's trust set.
  // No consent UI: per the project's "surfaces that satisfy designer
  // concern rather than user need" principle, asking a new user to
  // approve "witness servers" raises friction without giving them any
  // basis for a real decision. The verification at use (every /status
  // probe, every signed-peer check) is what protects them, not a one-
  // shot modal at add-time.
  //
  // Each entry runs the same /status + pubkey-match check used by the
  // Settings-UI verifyAndAddWitness. On match: added via addUserWitness
  // (which dedupes by pubkey, so a re-share with a refreshed entry
  // overwrites the older one). On failure: silently dropped. A tampered
  // share carrying a fake URL+pubkey pair fails at the recipient and is
  // not added.
  //
  // Entries already in HEP_SEEDS or the user-added list are skipped.
  function ingestWitnessSuggestionsFromShareParam(encoded) {
    if (!encoded || typeof encoded !== 'string') return;
    var clean;
    try {
      // base64url decode (reverse of encoder)
      var base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      while (base64.length % 4) base64 += '=';
      var json = atob(base64);
      var parsed = JSON.parse(json);
      if (!Array.isArray(parsed)) return;
      // Validate each entry: url must look like http(s), pubkey 64 hex.
      clean = [];
      for (var i = 0; i < parsed.length; i++) {
        var entry = parsed[i];
        if (!entry || typeof entry !== 'object') continue;
        var u = String(entry.u || '').trim().replace(/\/+$/, '');
        var p = String(entry.p || '').trim().toLowerCase();
        if (!/^https?:\/\//i.test(u)) continue;
        if (!/^[0-9a-f]{64}$/.test(p)) continue;
        clean.push({ u: u, p: p });
      }
    } catch(e) {
      console.log('[slice-6] decode failed:', e.message);
      return;
    }
    if (!clean || clean.length === 0) return;
    // Filter out entries already in the effective trust set.
    var trusted = {};
    var effective = getEffectiveTrustSet();
    for (var t = 0; t < effective.length; t++) trusted[effective[t].pubkey] = true;
    var toVerify = clean.filter(function(s) { return !trusted[s.p]; });
    if (toVerify.length === 0) {
      console.log('[slice-6] All ' + clean.length + ' suggestion(s) already trusted; nothing to do.');
      return;
    }
    console.log('[slice-6] Silent-verifying ' + toVerify.length + ' witness suggestion(s) from share URL');
    // Fire and forget. Each verify is independent; failures don't block
    // siblings. Logged for debugging, no UI surface.
    toVerify.forEach(function(s) {
      silentVerifyAndAddWitness(s.u, s.p).catch(function(e) {
        console.log('[slice-6] verify failed for ' + s.u + ':', e && e.message ? e.message : e);
      });
    });
  }

  // Pure verification + add. Returns Promise<bool> for success.
  // Same /status + pubkey-match check used by the Settings UI's
  // verifyAndAddWitness, without DOM coupling.
  async function silentVerifyAndAddWitness(url, pubkey) {
    try {
      var resp = await serverFetch(url + '/status', { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) {
        console.log('[slice-6] ' + url + ' returned HTTP ' + resp.status);
        return false;
      }
      var data = await resp.json();
      if (!data || typeof data.server_pubkey !== 'string') {
        console.log('[slice-6] ' + url + ' /status missing server_pubkey');
        return false;
      }
      var serverPubkey = data.server_pubkey.trim().toLowerCase();
      if (serverPubkey !== pubkey) {
        console.log('[slice-6] ' + url + ' pubkey mismatch (got ' + serverPubkey.substring(0,16) + '...)');
        return false;
      }
      addUserWitness(url, pubkey);
      console.log('[slice-6] Added ' + url + ' (' + pubkey.substring(0,12) + '...) to trust set');
      return true;
    } catch(e) {
      var msg = (e && e.message) ? e.message : 'unknown';
      if (e && e.name === 'TimeoutError') msg = 'timeout';
      console.log('[slice-6] ' + url + ' unreachable: ' + msg);
      return false;
    }
  }

  async function witnessPost(mintHash, pubkeyA, pubkeyB, deviceTs, chainSig, urlOverride, actHash) {
    const url = urlOverride || getWitnessUrl();
    if (!url) return null;
    try {
      const resp = await serverFetch(url + '/witness', {
        method: 'POST',
        signal: AbortSignal.timeout(8000), // v2.144.0: a dead witness hands over to the next, not a hang
        headers: { 'Content-Type': 'application/json' },
        // v2.135.0: only the hash, the time and the act hash; the keys and chain signature
        // were never needed to attest a hash, and witness v2.10.0 drops them.
        body: JSON.stringify({ mint_hash: mintHash, device_timestamp: deviceTs, act_hash: actHash || undefined }),
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch(e) { console.log('[witness] POST failed:', e.message); return null; }
  }

  async function relayPut(handshakeId, encryptedPayload) {
    const url = getWitnessUrl();
    if (!url) return false;
    try {
      const resp = await serverFetch(url + '/relay/' + handshakeId, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ encrypted_payload: encryptedPayload }),
      });
      return resp.ok;
    } catch(e) { console.log('[relay] PUT failed:', e.message); return false; }
  }

  async function relayGet(handshakeId) {
    const url = getWitnessUrl();
    if (!url) return null;
    try {
      const resp = await serverFetch(url + '/relay/' + handshakeId);
      if (resp.status === 404) return null;
      if (!resp.ok) return null;
      const data = await resp.json();
      return data.found ? data.encrypted_payload : null;
    } catch(e) { console.log('[relay] GET failed:', e.message); return null; }
  }

  async function witnessStatus() {
    const url = getWitnessUrl();
    if (!url) return null;
    try {
      const resp = await serverFetch(url + '/status', { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) return null;
      return await resp.json();
    } catch(e) { return null; }
  }

  // submitWitnessOnce: a single attestation attempt with verification.
  // Returns true if the witness produced a verifiable attestation that
  // was attached to the record, false otherwise. Used by both the live
  // exchange flow (via the submitWitness wrapper below) and the deferred
  // retry loop (retryPendingAttestations). Does NOT enqueue on failure;
  // the wrapper handles that for the live path, and the retry path
  // manages its own queue.
  async function submitWitnessOnce(record, counterpartyPub, witnessUrlOverride) {
    try {
      const witnessUrl = witnessUrlOverride || getWitnessUrl();
      if (!witnessUrl) return false;
      // v2.107.0: the key this device signed with (the device key on an attached device),
      // matching what the other phone received as this side's public_key.
      const myKey = mySigningKeyJwk();
      const mintHash = await HCP.computeMintHash(myKey, counterpartyPub, record.timestamp, record.actHash || undefined);
      const pubA = HCP.bufToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(myKey)))));
      const pubB = HCP.bufToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(counterpartyPub)))));
      const rttStart = Date.now();
      const attestation = await witnessPost(mintHash, pubA, pubB, Math.floor(Date.now() / 1000), record.signature || 'none', witnessUrl, record.actHash || undefined);
      const rttMs = Date.now() - rttStart;
      if (attestation && attestation.witnessed) {
        // === PHASE C.1: VERIFY THE WITNESS SIGNATURE ===
        // Look up the trusted pubkey for the witness we just spoke to.
        // Build the same UTF-8 message the witness signed
        // (mint_hash + ':' + server_timestamp), verify the Ed25519
        // signature against the trusted pubkey. Behavior is gated on
        // PHASE_C_ENFORCE (defined near getWitnessUrl above): observe-
        // only logs and stores regardless; enforce mode rejects on
        // failure and records server reputation hit.
        const expectedPubkey = getTrustedPubkeyForUrl(witnessUrl);
        if (!expectedPubkey) {
          console.log('[phase-c] no trusted pubkey for ' + witnessUrl + '; verification skipped');
        } else if (typeof attestation.server_signature !== 'string' || typeof attestation.server_timestamp === 'undefined') {
          console.warn('[phase-c] attestation from ' + witnessUrl + ' is missing signature or timestamp fields');
          if (PHASE_C_ENFORCE) {
            recordServerFailure(witnessUrl, 'malformed attestation');
            return false;
          }
        } else {
          const verifyMessage = mintHash + ':' + attestation.server_timestamp;
          const verified = await HCP.verifyWitnessAttestation(verifyMessage, attestation.server_signature, expectedPubkey);
          if (verified) {
            console.log('[phase-c] OK signature verified on attestation from ' + witnessUrl);
          } else {
            console.warn('[phase-c] SIGNATURE FAILED on attestation from ' + witnessUrl + ' against pubkey ' + expectedPubkey.substring(0, 16) + '...');
            if (PHASE_C_ENFORCE) {
              recordServerFailure(witnessUrl, 'invalid signature on attestation');
              return false;
            }
          }
        }
        record.witnessAttestation = {
          server_pubkey: attestation.server_pubkey,
          server_timestamp: attestation.server_timestamp,
          server_signature: attestation.server_signature,
          rtt_ms: rttMs,
        };
        save();
        // Refresh Home so the row that was just rendered as Pending
        // (no witnessAttestation) re-renders without the Pending pill
        // and with its normal timestamp subtitle. This is the visible
        // settle moment for the user.
        try { if (typeof refreshHome === 'function') refreshHome(); } catch(rhe) {}
        console.log('[witness] Attestation received from ' + witnessUrl + ':', mintHash.substring(0, 16) + '...');
        return true;
      }
    } catch(e) { console.log('[witness] Submit failed:', e.message); }
    return false;
  }

  // submitWitness: live-path entry point. Tries once via submitWitnessOnce,
  // and on failure enqueues the record for asynchronous retry. The retry
  // queue persists across app restarts and is walked on boot and on
  // every 'online' window event, so a record whose attestation didn't
  // land at exchange time eventually catches up the next time any
  // witness in the trusted set is reachable.
  //
  // Refinement from the May 12 design conversation: failures stop being
  // terminal. The local-only mint is a valid record on both phones'
  // chains the moment they sign it; the witness attestation is an
  // additive overlay that can land at any later moment, from any
  // witness, on either phone's timeline independently. Multi-witness
  // attestation later in the roadmap composes naturally: each pending
  // entry collects signatures from multiple witnesses over time.
  //
  // v2.144.0 (May 12 pin, carried): attestation no longer goes to the configured
  // witness first. The trusted, unquarantined witnesses are tried in a fresh random
  // order each time, so no single server sees all first-attempt traffic and a
  // quarantined one is never asked. The two phones in one exchange may attest on
  // different witnesses; that is fine, each record carries its own attestation.
  // The configured witness is only the fallback when the trust set is empty.
  function attestWitnessOrder() {
    var rep = getServerReputation(), out = [];
    var set = getEffectiveTrustSet();
    for (var i = 0; i < set.length; i++) {
      var w = set[i];
      if (!w || !w.url || !w.pubkey) continue;
      if (rep[w.url] && rep[w.url].integrity) continue;           // quarantined (v2.138.0)
      if (getServerTrust(w.url) < SERVER_TRUST_THRESHOLD) continue; // below the trust floor
      out.push(w.url);
    }
    for (var j = out.length - 1; j > 0; j--) {                    // Fisher-Yates, crypto random
      var k = crypto.getRandomValues(new Uint32Array(1))[0] % (j + 1);
      var t = out[j]; out[j] = out[k]; out[k] = t;
    }
    if (out.length === 0 && getWitnessUrl()) out.push(getWitnessUrl());
    return out;
  }

  async function submitWitness(record, counterpartyPub) {
    var order = attestWitnessOrder(), ok = false;
    for (var i = 0; i < order.length && !ok; i++) {
      ok = await submitWitnessOnce(record, counterpartyPub, order[i]);
    }
    if (!ok) {
      enqueuePendingAttestation(record, counterpartyPub);
    }
    return ok;
  }

  // === PENDING ATTESTATIONS QUEUE ===
  // Records whose witness attestation didn't land at exchange time are
  // queued here for asynchronous retry. localStorage-persisted so the
  // queue survives app restarts.
  //
  // Entry shape:
  //   recordTimestamp:  number, primary key (matches record.timestamp)
  //   counterpartyJwk:  object, the counterparty pubkey JWK needed to
  //                     recompute mintHash for resubmission
  //   firstAttemptAt:   ISO date, when the entry was first enqueued
  //   lastAttemptAt:    ISO date | null, last retry attempt
  //   attempts:         number, count of retry attempts
  //
  // The chain record itself remains canonical for the exchange data.
  // This queue holds only what's needed to re-derive the mintHash and
  // resubmit. When attestation lands, the witnessAttestation field is
  // written to the chain record and the queue entry is removed.

  const PENDING_ATTESTATIONS_KEY = 'hep_pending_attestations';

  function getPendingAttestations() {
    try {
      var raw = localStorage.getItem(PENDING_ATTESTATIONS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch(e) { return []; }
  }

  function setPendingAttestations(list) {
    try { localStorage.setItem(PENDING_ATTESTATIONS_KEY, JSON.stringify(list)); } catch(e) {}
  }

  function enqueuePendingAttestation(record, counterpartyPub) {
    // v2.146.0: records carry ISO-string timestamps (hep-core now()), and this guard asked for a
    // number, so nothing was ever queued on any path. Found by the offline harness (queue 0).
    if (!record || record.timestamp == null || !counterpartyPub) return;
    var list = getPendingAttestations();
    // De-duplicate: a record only needs one queue entry, even if it
    // failed multiple times during the live flow.
    for (var i = 0; i < list.length; i++) {
      if (list[i].recordTimestamp === record.timestamp) return;
    }
    list.push({
      recordTimestamp: record.timestamp,
      counterpartyJwk: counterpartyPub,
      firstAttemptAt: new Date().toISOString(),
      lastAttemptAt: null,
      attempts: 0,
    });
    setPendingAttestations(list);
    console.log('[attest-queue] enqueued record ts=' + record.timestamp + '; queue size=' + list.length);
  }

  // retryPendingAttestations: walk the queue, attempt to attest each
  // pending record against every trusted witness in the effective trust
  // set (HEP_SEEDS + user-added) that has a bootstrap URL and isn't
  // currently quarantined by reputation. The first witness to produce
  // a verifiable attestation wins; later witnesses are skipped for
  // that record. Called on boot (delayed past initial render) and on
  // the 'online' window event. Idempotent and concurrent-safe: the
  // same record attested in parallel by the live flow and the retry
  // just produces two identical /witness POSTs, which the server's
  // idempotency at /witness already handles (same mint_hash returns
  // the same stored attestation).
  //
  // Cross-witness retry is what makes the queue self-healing. C.2.1
  // shipped retry against the configured witness only, which left
  // records stuck if that single witness was permanently dead. C.2.2
  // (this slice) iterates the full trusted set, so as long as ANY
  // trusted witness is reachable, every pending record catches up
  // eventually.
  async function retryPendingAttestations() {
    if (!navigator.onLine) {
      console.log('[attest-retry] offline; skipping');
      return;
    }
    var pending = getPendingAttestations();
    if (pending.length === 0) return;

    // Build the candidate witness list: every entry in the effective
    // trust set (HEP_SEEDS + user-added) that has a bootstrap URL and
    // is neither quarantined nor below the trust threshold.
    // v2.144.0: same random order as the live path (trusted, unquarantined, shuffled).
    var candidates = attestWitnessOrder().map(function(u) { return { url: u }; });
    if (candidates.length === 0) {
      console.log('[attest-retry] no candidate witnesses available; skipping');
      return;
    }

    console.log('[attest-retry] walking queue, ' + pending.length + ' record(s) pending, ' + candidates.length + ' candidate(s)');

    var succeeded = 0;
    var remaining = [];

    for (var i = 0; i < pending.length; i++) {
      var entry = pending[i];
      var record = null;
      for (var j = 0; j < state.chain.length; j++) {
        if (state.chain[j].timestamp === entry.recordTimestamp) {
          record = state.chain[j];
          break;
        }
      }
      if (!record) {
        console.warn('[attest-retry] no chain record for ts=' + entry.recordTimestamp + '; dropping queue entry');
        continue;
      }
      if (record.witnessAttestation) {
        // Already attested through some other path. Drop the entry.
        continue;
      }

      entry.attempts = (entry.attempts || 0) + 1;
      entry.lastAttemptAt = new Date().toISOString();

      // Try each candidate until one produces a verifiable attestation
      // or all of them fail. The first success short-circuits.
      var attested = false;
      for (var c = 0; c < candidates.length; c++) {
        var ok = await submitWitnessOnce(record, entry.counterpartyJwk, candidates[c].url);
        if (ok) {
          attested = true;
          break;
        }
      }

      if (attested) {
        succeeded++;
      } else {
        remaining.push(entry);
      }
    }

    setPendingAttestations(remaining);
    if (succeeded > 0) {
      console.log('[attest-retry] ' + succeeded + ' attestation(s) caught up; ' + remaining.length + ' still pending');
      try { if (typeof refreshHome === 'function') refreshHome(); } catch(e) {}
    }
  }

  // Re-attempt pending attestations when the browser reports we have
  // network again. Catches the case where the user has the app open and
  // moves from offline to online; without this, the queue would only
  // get walked on next app launch.
  window.addEventListener('online', function() {
    console.log('[attest-retry] online event; walking queue');
    retryPendingAttestations();
  });

  // ==========================================================
  // GENESIS PING — Proof-of-Human Heartbeat
  // ==========================================================
  // Randomized sensor snapshots embedded into the chain between
  // exchanges. Makes retroactive chain fabrication geometrically
  // harder over time. Absence of pings is itself a signal.

  const PING_MIN_SPACING_MS = 24 * 60 * 60 * 1000; // 1 day minimum between pings
  const PING_LAST_KEY = 'hcp_dev_last_ping';
  var _cachedDeviceHash = ''; // Pre-computed on login for cross-device exchange
  var _cachedGeo = null; // Continuously updated from GPS watch
  var _geoWatchId = null;

  function lastPingTimestamp() {
    // Check localStorage first (fast), fall back to chain scan
    var stored = localStorage.getItem(PING_LAST_KEY);
    if (stored) return parseInt(stored, 10);
    // Scan chain for most recent ping
    for (var i = state.chain.length - 1; i >= 0; i--) {
      if (state.chain[i].type === HCP.RECORD_TYPE_PING) {
        var ts = new Date(state.chain[i].timestamp).getTime();
        localStorage.setItem(PING_LAST_KEY, String(ts));
        return ts;
      }
    }
    return 0; // No pings ever
  }

  async function computePingSeed() {
    // Deterministic seed from chain state + current date
    // Verifiable after the fact: given chain state and date, anyone can recompute
    var lastHash = '';
    if (state.chain.length > 0) {
      try { lastHash = await HCP.hashRecord(state.chain[state.chain.length - 1]); } catch(e) {}
    }
    var dateStr = new Date().toISOString().substring(0, 10); // YYYY-MM-DD
    var seedInput = lastHash + ':' + dateStr + ':' + state.fingerprint;
    var hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seedInput));
    return new Uint8Array(hashBuf);
  }

  var PHOTO_NUDGE_DAYS = 180;
  function checkPhotoNudge() {
    if (!state.initialized || !state.declarations) return;
    var photoDate = state.declarations.photoDate;
    if (!photoDate) return;
    var daysSince = Math.floor((Date.now() - new Date(photoDate).getTime()) / (1000 * 60 * 60 * 24));
    if (daysSince < PHOTO_NUDGE_DAYS) return;
    var dismissed = sessionStorage.getItem('hep_photo_nudge_dismissed');
    if (dismissed) return;
    var months = Math.floor(daysSince / 30);
    var bar = document.createElement('div');
    bar.id = 'photo-nudge-bar';
    bar.style.cssText = 'position:fixed; bottom:0; left:0; right:0; background:var(--bg-raised); border-top:1px solid var(--border); padding:14px 20px; padding-bottom:calc(14px + var(--safe-bottom)); z-index:900; display:flex; align-items:center; gap:12px;';
    bar.innerHTML = '<div style="flex:1; font-size: var(--fs-label); color:var(--text-dim); line-height:1.4;">'
      + 'Your photo is ' + months + ' months old. Updating it strengthens your chain\'s integrity.'
      + '</div>'
      + '<button onclick="sessionStorage.setItem(\'hep_photo_nudge_dismissed\',\'1\'); document.getElementById(\'photo-nudge-bar\').remove();" style="background:none; border:none; color:var(--text-faint); font-size:18px; cursor:pointer; padding:4px;"><svg class="icon icon-md"><use href="#icon-x"/></svg></button>';
    document.body.appendChild(bar);
  }

  async function checkPingOnOpen() {
    if (!state.initialized || !state.privateKey) return;

    // Pre-compute device hash for cross-device comparison during exchanges
    try { _cachedDeviceHash = await quickDeviceHash(); } catch(e) {}
    // Start watching geo for cross-device location sharing — updates continuously
    try {
      if ('geolocation' in navigator) {
        if (_geoWatchId) navigator.geolocation.clearWatch(_geoWatchId);
        // Immediate grab — accepts any OS-cached position from last 2 minutes
        navigator.geolocation.getCurrentPosition(
          function(pos) { if (!_cachedGeo) _cachedGeo = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }; },
          function() {},
          { enableHighAccuracy: false, timeout: 3000, maximumAge: 120000 }
        );
        // Continuous watch for higher accuracy updates
        _geoWatchId = navigator.geolocation.watchPosition(
          function(pos) { _cachedGeo = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }; },
          function() {},
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
        );
      }
    } catch(e) {}

    if (!state.chain.length) return; // No chain yet — wait for first exchange

    var now = Date.now();
    var lastPing = lastPingTimestamp();
    var elapsed = now - lastPing;

    // Minimum spacing: never more than one ping per day
    if (lastPing > 0 && elapsed < PING_MIN_SPACING_MS) {
      return;
    }

    // Days since last ping (0 if never pinged)
    var days = lastPing > 0 ? elapsed / (24 * 60 * 60 * 1000) : 14;

    // Probability ramp: increases with days elapsed
    // 1 day: ~10%, 3 days: ~29%, 5 days: ~49%, 7 days: ~69%, 10 days: ~98%, 11+: guaranteed
    var threshold = Math.min(255, Math.floor(days * 25));

    // Deterministic seed from chain state — verifiable after the fact
    var seedBytes = await computePingSeed();
    var roll = seedBytes[0]; // 0-255

    if (roll < threshold) {
      console.log('[ping] Gate passed: roll=' + roll + ' threshold=' + threshold + ' days=' + days.toFixed(1));
      setTimeout(function() { captureAndWritePing(seedBytes); }, 1500);
    } else {
      console.log('[ping] Gate held: roll=' + roll + ' threshold=' + threshold + ' days=' + days.toFixed(1));
    }
  }

  function pingStats(chain) {
    // Count exchanges and distinct counterparties since the last ping
    let exchanges = 0;
    const counterparties = new Set();
    for (let i = chain.length - 1; i >= 0; i--) {
      if (chain[i].type === HCP.RECORD_TYPE_PING) break;
      if (HCP.isAct(chain[i])) {
        exchanges++;
        if (chain[i].counterparty) counterparties.add(chain[i].counterparty);
      }
    }
    return { exchanges: exchanges, counterparties: counterparties.size };
  }

  async function counterpartySetHash(chain) {
    // SHA-256 of sorted counterparty keys since last ping
    const keys = [];
    for (let i = chain.length - 1; i >= 0; i--) {
      if (chain[i].type === HCP.RECORD_TYPE_PING) break;
      if (HCP.isAct(chain[i]) && chain[i].counterparty) keys.push(chain[i].counterparty);
    }
    keys.sort();
    return await sensorSha256(keys.join(':'));
  }

  async function captureAndWritePing(seedBytes) {
    if (!state.initialized || !state.privateKey) {
      console.log('[ping] Not initialized, skipping');
      return;
    }
    console.log('[ping] Capturing heartbeat...');

    try {
      // Capture sensor data (same as exchange records — fresh snapshot right now)
      var snap = await captureSensor();
      // Refresh cache for cross-device exchange
      if (snap.geo) _cachedGeo = snap.geo;
      try { _cachedDeviceHash = await quickDeviceHash(); } catch(e) {}

      // Compute integrity fields
      var entropyPrev = null;
      try { entropyPrev = await HCP.chainEntropyPrev(state.chain); } catch(e) {}

      var merkleRoot = null;
      try { merkleRoot = await HCP.chainMerkleRoot(state.chain); } catch(e) {}

      // Compute ping-specific network participation fields
      var ps = pingStats(state.chain);
      var cpSetHash = null;
      try { cpSetHash = await counterpartySetHash(state.chain); } catch(e) {}

      // Record the seed for verification (first 8 bytes as hex)
      var seedHex = seedBytes ? HCP.bufToHex(seedBytes.slice(0, 8)) : '';

      // Compute photo hash for continuity (hash of current stored photo)
      var pingPhotoHash = null;
      try {
        if (state.declarations.photo) {
          pingPhotoHash = await sensorSha256(state.declarations.photo);
        }
      } catch(pe) {}

      // Create the ping record
      var record = HCP.createPingRecord({
        geo: snap.geo,
        device: snap.device,
        sensorHash: snap.sensorHash,
        entropyPrev: entropyPrev,
        exchangePath: 'ping',
        chainMerkleRoot: merkleRoot,
        photoHash: pingPhotoHash,
        pohSnapshot: {
          signalHash: snap.signalHash,
          networkHash: snap.networkHash,
          webglHash: snap.webglHash,
          canvasHash: snap.canvasHash,
          batteryState: snap.batteryState,
          capabilityMask: snap.capabilityMask,
          capturedAt: snap.timestamp,
          exchangesSinceLastPing: ps.exchanges,
          distinctCounterpartiesSinceLastPing: ps.counterparties,
          counterpartySetHash: cpSetHash,
          gateSeed: seedHex,
          photoSource: state.declarations.photoSource || 'unknown',
        }
      });

      // Append to chain (hash-linked, signed)
      await appendRecord(record);
      console.log('[ping] Record appended at seq ' + (state.chain.length - 1));

      // Update last ping timestamp
      localStorage.setItem(PING_LAST_KEY, String(Date.now()));

      // Submit ping attestation to witness server
      try {
        await submitPing(record);
      } catch(e) {
        console.log('[ping] Server attestation failed (record still in chain):', e.message);
      }

      save();
      console.log('[ping] Heartbeat complete');

    } catch(err) {
      console.log('[ping] Capture failed:', err.message);
    }
  }

  async function submitPing(record) {
    var url = getWitnessUrl();
    if (!url) return;
    try {
      var chainFp = state.fingerprint;

      // Request challenge nonce first
      var challengeNonce = null;
      try {
        var challengeResp = await serverFetch(url + '/ping/challenge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chain_fingerprint: chainFp }),
        });
        if (challengeResp.ok) {
          var challengeData = await challengeResp.json();
          challengeNonce = challengeData.nonce;
        }
      } catch(ce) {
        console.log('[ping] Challenge request failed, submitting without:', ce.message);
      }

      // v2.135.0 (registry Component 1, "PING ANCHORS THE CHAIN'S HISTORY"): the ping carries
      // the hash of the ping record itself, which is linked to everything before it, and the
      // witness signs it in. Rewriting any earlier record then breaks this signature. The
      // signature stays on the phone; the witness keeps nothing. No sensor hash or sequence is
      // sent (security tenet gate: not on the witness allowlist).
      var headHash = await HCP.hashRecord(record);
      var rttStart = Date.now();
      var resp = await serverFetch(url + '/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chain_fingerprint: chainFp,
          device_ts: Math.floor(Date.now() / 1000),
          challenge_nonce: challengeNonce,
          head_hash: headHash,
        }),
      });
      var rttMs = Date.now() - rttStart;
      if (resp.ok) {
        var data = await resp.json();
        if (data && data.attested) {
          record.witnessAttestation = {
            server_pubkey: data.server_pubkey,
            server_timestamp: data.server_timestamp,
            server_signature: data.server_signature,
            rtt_ms: rttMs,
            challenged: data.challenged || false,
          };
          // Witness v2.10.0 and later echo the head and sign it in; older witnesses do not.
          if (data.head_hash) record.witnessAttestation.head_hash = data.head_hash;
          // Observe before enforce: check the anchor now and log; nothing is refused yet.
          try {
            var anc = await HCP.verifyPingAnchor(record, state.fingerprint);
            console.log('[ping-anchor] ' + anc.status + (anc.detail ? ' (' + anc.detail + ')' : ''));
          } catch (ae) { console.log('[ping-anchor] check failed:', ae.message); }
          save();
          console.log('[ping] Server attestation received, RTT ' + rttMs + 'ms, challenged=' + (data.challenged || false));
        }
      }
    } catch(e) {
      console.log('[ping] Server submit failed:', e.message);
    }
  }

  function startRelayPoll(handshakeId) {
    stopRelayPoll();
    if (!getWitnessUrl()) return;
    console.log('[relay] Polling for settlement:', handshakeId.substring(0, 16) + '...');
    const pollEl = document.getElementById('cf-relay-status');
    const returnPollEl = document.getElementById('cf-return-relay-status');
    if (pollEl) pollEl.style.display = 'block';
    if (returnPollEl) returnPollEl.style.display = 'block';

    let attempts = 0;
    relayPollTimer = setInterval(async () => {
      attempts++;
      const payload = await relayGet(handshakeId);
      if (payload) {
        stopRelayPoll();
        console.log('[relay] Settlement received via relay');
        toast('Settlement received');
        processSettlement(payload);
      } else if (attempts > 120) {
        // Stop after ~60 minutes (30s intervals)
        stopRelayPoll();
        if (pollEl) pollEl.textContent = 'Auto-settle timed out. Use manual method.';
      }
    }, 30000); // Every 30 seconds
    // Also do one immediate check
    setTimeout(async () => {
      const payload = await relayGet(handshakeId);
      if (payload) {
        stopRelayPoll();
        toast('Settlement received');
        processSettlement(payload);
      }
    }, 2000);
  }

  function stopRelayPoll() {
    if (relayPollTimer) { clearInterval(relayPollTimer); relayPollTimer = null; }
    const pollEl = document.getElementById('cf-relay-status');
    const returnPollEl = document.getElementById('cf-return-relay-status');
    if (pollEl) pollEl.style.display = 'none';
    if (returnPollEl) returnPollEl.style.display = 'none';
  }

  // Compare two version strings of the form 'X.Y.Z'.
  // Returns 1 if a > b, -1 if a < b, 0 if equal. Non-numeric or
  // missing parts are treated as 0 so degenerate inputs do not throw.
  function compareVersions(a, b) {
    var pa = String(a || '0').split('.').map(function(x) { return parseInt(x, 10) || 0; });
    var pb = String(b || '0').split('.').map(function(x) { return parseInt(x, 10) || 0; });
    for (var i = 0; i < 3; i++) {
      var na = pa[i] || 0, nb = pb[i] || 0;
      if (na > nb) return 1;
      if (na < nb) return -1;
    }
    return 0;
  }

  async function checkForUpdates() {
    try {
      const resp = await fetch(VERSION_CHECK_URL, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      // Only show the banner when the served version is actually NEWER than
      // local. Stale service-worker caches can return an older version.json
      // for a window after a fresh deploy; without this guard the banner
      // would falsely advertise an "update" while the local app is in fact
      // already on a higher version.
      if (data.version && compareVersions(data.version, APP_VERSION) > 0) {
        showUpdateBanner('Version ' + data.version + ' is available.');
        // Trigger SW update check so new files are cached
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistration().then(function(reg) {
            if (reg) reg.update();
          });
        }
      } else {
        // Local is current or ahead -- dismiss any stale banner.
        var banner = document.getElementById('update-banner');
        if (banner) banner.classList.remove('show');
        _pendingUpdateMsg = null;
      }
    } catch(e) { /* silent -- version check is optional */ }
  }

  var _pendingUpdateMsg = null;

  function showUpdateBanner(msg) {
    // Only show after PIN unlock (home screen visible)
    var homeEl = document.getElementById('home');
    if (!homeEl || homeEl.style.display === 'none') {
      _pendingUpdateMsg = msg;
      return;
    }
    var banner = document.getElementById('update-banner');
    var bannerText = document.getElementById('update-banner-text');
    if (banner && bannerText) {
      bannerText.textContent = msg || 'A new version is available.';
      banner.classList.add('show');
    }
  }

  function showPendingUpdateBanner() {
    if (_pendingUpdateMsg) {
      showUpdateBanner(_pendingUpdateMsg);
      _pendingUpdateMsg = null;
    }
  }

  // Dismiss the update banner without reloading. Useful when the banner
  // is stuck (e.g. stale-cache false positive) or the user just wants
  // to defer the update. Does not suppress future banners on subsequent
  // version checks.
  function dismissUpdateBanner() {
    var banner = document.getElementById('update-banner');
    if (banner) banner.classList.remove('show');
    _pendingUpdateMsg = null;
  }

  // --- Settings ---
  function toggleTestDelayReceipt() {
    state.settings.testDelayReceipt = !state.settings.testDelayReceipt;
    var el = document.getElementById('switch-test-delay-receipt');
    if (el) el.classList.toggle('on', !!state.settings.testDelayReceipt);
    save();
  }
  function togglePrivacy(key) {
    if (!key) key = 'hideNames'; // default for tab toggle
    state.settings[key] = !state.settings[key];
    var el = document.getElementById('switch-hide-names-tab');
    if (el) el.classList.toggle('on', state.settings.hideNames);
    save();
  }

  async function toggleMotionTab() {
    if (state.settings.sensorMotion) {
      state.settings.sensorMotion = false;
      save();
      renderSettingsTab();
      refreshHome();
      return;
    }
    var granted = await requestMotionPermission();
    if (granted) {
      toast('Motion sensors enabled');
    } else {
      toast('Motion permission denied by browser');
    }
    renderSettingsTab();
    refreshHome();
  }

  // Turn location ON or OFF from the Settings tab / Standing tile.
  //
  // Previously this flipped the toggle visible-state, fired getCurrentPosition,
  // then flipped back on denial. On a PC where the browser has location
  // pre-blocked, the flip + revert was near-instant and invisible, making
  // the toggle appear broken. Michael reported: "it kind of toggles off
  // rapidly, it's hard to see if it works, but when I go back it's usually
  // off."
  //
  // New behavior:
  //  1. If Permissions API is available and state is 'denied', DON'T flip
  //     the toggle at all. Show a persistent-style error message with
  //     instructions specific to the browser. Toggle state stays OFF,
  //     visibly consistent with reality.
  //  2. If state is 'prompt' or unknown, flip the toggle optimistically
  //     and request the position. On denial, flip back with clear error.
  //  3. If state is 'granted', flip on without the permission roundtrip.
  //  4. Turning OFF is immediate, no permission check needed.
  async function toggleLocationTab() {
    // Turning OFF is always immediate
    if (state.settings.locationAuto) {
      state.settings.locationAuto = false;
      save();
      renderSettingsTab();
      refreshHome();
      return;
    }

    // Turning ON: check permission state first
    if (!navigator.geolocation) {
      toast('Location not available on this device');
      return;
    }

    // Query Permissions API when available — avoids visible toggle flicker
    // when permission is pre-denied
    try {
      if (navigator.permissions && navigator.permissions.query) {
        var perm = await navigator.permissions.query({ name: 'geolocation' });
        if (perm.state === 'denied') {
          toast('Browser blocked location \u2014 enable it in the browser\'s site permissions');
          return;
        }
      }
    } catch(e) {
      // Permissions API unavailable or errored — fall through to request
    }

    // Optimistic flip, then request position
    state.settings.locationAuto = true;
    save();
    renderSettingsTab();
    refreshHome();

    navigator.geolocation.getCurrentPosition(
      function() {
        toast('Location enabled');
      },
      function(err) {
        // Revert and explain
        state.settings.locationAuto = false;
        save();
        renderSettingsTab();
        refreshHome();
        var msg;
        if (err && err.code === 1) msg = 'Browser blocked location \u2014 enable it in the browser\'s site permissions';
        else if (err && err.code === 2) msg = 'Location unavailable on this device right now';
        else if (err && err.code === 3) msg = 'Location request timed out \u2014 try again';
        else msg = 'Location could not be enabled';
        toast(msg);
      },
      { timeout: 10000 }
    );
  }

  function updateSensorStatus() {
    var el = document.getElementById('sensor-status');
    if (!el) return;
    var parts = [];
    // Passive sensors that are always on
    if (_sensor.battery) parts.push('Battery: active');
    if (_sensor.network) parts.push('Network: active');
    if (_sensor.light !== null) parts.push('Light sensor: active');
    if (_sensor.pressure !== null) parts.push('Pressure sensor: active');
    // Active sensors
    if (state.settings.sensorMotion && (_sensor.accel || state.settings.sensorMotionGranted)) {
      parts.push('Motion: active');
    } else if (needsMotionPermission()) {
      parts.push('Motion: requires permission');
    }
    if (state.settings.locationAuto) parts.push('Location: active');
    if (!parts.length) {
      el.textContent = 'Passive sensors (battery, network) are captured automatically when available.';
    } else {
      el.textContent = 'Active: ' + parts.join(', ') + '. Battery and network are captured automatically.';
    }
  }

  // v2.94.0 (Michael, Oct 3): one tap does both. The share panel opens with
  // the file (Mail, Messages, Files, any cloud: the person's own inbox
  // becomes the central place for backups, no server), and a copy is saved
  // to this phone. Share first, because it needs the tap; the local copy
  // follows when the panel closes, whether they shared or cancelled.
  // v2.111.2: the backup is locked under the PIN (PBKDF2, slow on purpose). Browsers open
  // the share panel only right after a tap, and the locking could outlast that window on a
  // phone, so the share silently failed into a download. The Backup sheet now builds the
  // file as it opens; the tap shares at once. Rebuilt if the chain changed meanwhile.
  var _bkPrep = null;
  // v2.112.0 (Michael, Oct 5): one backup action, the device's share panel (email, Drive,
  // messages, files: whatever the device offers). Browsers open the share panel only right
  // after a tap, so the locked file is built as the Backup sheet opens and the button stays
  // disabled until it is ready; the tap then calls navigator.share with nothing awaited first.
  // Where a browser cannot share a file, the button saves it instead and the sheet says so.
  async function bkBuild() {
    var bk = await HCP.exportBackup(state.chain, state.publicKeyJwk, state.privateKeyJwk, state.pin, state.devicePublicKeyJwk || null);
    bk.declarations = state.declarations;
    bk.settings = state.settings;
    // v2.113.0 (Michael, Oct 6): HEP-<name>-<device name>-<YYYYMMDD>-<HHMM>, local time, 24-hour,
    // so a search for the name lists every backup and the newest sorts last.
    var slug = function(t) { return String(t || '').trim().replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, ''); };
    var d = new Date(), p2 = function(n) { return (n < 10 ? '0' : '') + n; };
    var stamp = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes());
    var name = ['HEP', slug(state.declarations.name) || state.fingerprint.slice(0, 8), slug(syMyName()), stamp].filter(Boolean).join('-') + '.json';
    var text = JSON.stringify(bk, null, 2);
    // v2.113.1 (Michael, Oct 6): the share title becomes the email subject in Gmail on Android:
    // 'HEP backup, <name>, <device>, Oct 6 2026, 14:32'. Same moment as the file name.
    var subject = 'HEP backup, ' + ((state.declarations.name || '').trim() || state.fingerprint.slice(0, 8)) + ', ' + syMyName() + ', '
      + d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).replace(',', '') + ', ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
    // Chrome on Android shares only some file types and .json is not one; .txt is. Import accepts both.
    var file = null;
    try {
      if (navigator.share && navigator.canShare) {
        // v2.112.3: always share as .txt. Michael's Pixel (Chrome 154, installed): canShare said yes
        // to .json, then share() refused it with NotAllowedError 'Permission denied' (Chrome's
        // shareable-type list has no .json). text/plain is on that list everywhere; restore reads it.
        var f2 = new File([text], name.replace(/\.json$/, '.txt'), { type: 'text/plain' });
        if (navigator.canShare({ files: [f2] })) file = f2;
      }
    } catch (e) { file = null; }
    return { text: text, name: name, file: file, subject: subject, len: state.chain.length };
  }
  function bkButton() {
    var ib = document.getElementById('rec-bk-go'); if (ib) { ib.disabled = !_bkPrep; var ir = document.getElementById('rec-bk-sendrow'); if (ir) ir.style.display = (_bkPrep && !_bkPrep.file) ? 'none' : ''; } // no share panel in this browser: Save only
    var b = document.getElementById('bk-go'), sv = document.getElementById('bk-save'), note = document.getElementById('bk-how');
    if (!b) return;
    if (!_bkPrep) { b.disabled = true; b.textContent = 'Preparing your backup\u2026'; return; }
    b.disabled = false;
    if (_bkPrep.file) {
      b.textContent = 'Share a backup';
      if (sv) sv.style.display = '';
      if (note) note.textContent = 'Share a backup opens this device\u2019s share panel. Choose email and send it to yourself, or Google Drive, or anywhere else you keep files outside this device.';
    } else {
      b.textContent = 'Save a backup';
      if (sv) sv.style.display = 'none';
      if (note) note.textContent = 'This browser cannot open a share panel, so the backup saves as a file, usually to Downloads. Then move it somewhere outside this device, like your email or Google Drive.';
    }
  }
  function bkPrepare() {
    _bkPrep = null; bkButton();
    var len = state.chain.length;
    bkBuild().then(function(b) { if (state.chain.length === len) { _bkPrep = b; bkButton(); console.log('[backup] ready, ' + (b.file ? 'share ' + b.file.name : 'no share panel, save only')); } })
      .catch(function(e) { console.log('[backup] prepare failed', e.message); toast('Backup failed: ' + e.message); });
  }
  function bkSaveLocal(text, name) {
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function() { URL.revokeObjectURL(a.href); }, 4000);
      return true;
    } catch (e) { return false; }
  }
  // mode 'share' (the Backup sheet's button): share panel if this browser has one, else save.
  // mode 'save': save the file. No mode (delete-chain's safety copy): save.
  // Where a downloaded file usually lands, by device. Defaults only: a person may have changed them.
  function bkWhere() {
    var ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua)) return 'Usually in the Files app, in Downloads.';
    if (/Android/.test(ua)) return 'Usually in your Downloads folder. Open the Files app and look under Downloads.';
    if (/Windows|Macintosh|Linux/.test(ua)) return 'Usually in your Downloads folder, unless your browser asked where to save it.';
    return 'On this device.';
  }
  function bkSavedSheet(name) {
    var h = '<div class="exs-sheet-head"><div class="exs-h">Backup saved</div><button class="exs-x" aria-label="Close" onclick="App.rsClose()">&#215;</button></div>';
    h += '<div style="display:flex;gap:10px;align-items:center;margin-top:4px"><svg width="22" height="22" style="color:var(--green);flex:none"><use href="#icon-check"/></svg><div class="exs-t" style="margin:0">Saved to this device</div></div>';
    h += '<div class="exs-cap mc-group">Where it is</div><p class="exs-body">' + esc(bkWhere()) + '</p>';
    h += '<div class="exs-cap mc-group">The file</div><p class="exs-body" style="word-break:break-all">' + esc(name) + '</p>';
    h += '<div class="exs-cap mc-group">Finding it later</div><p class="exs-body">Open your files and search for HEP. Every backup starts with that name.</p>';
    h += '<p class="exs-body" style="margin-top:18px">This copy is still on this device. If you lose the device, you lose the copy, so send one to yourself as well.</p>';
    h += '<p class="mc-link" style="margin-top:16px"><a href="#" onclick="App.faqOpen(\'backup\');return false">Why keep a backup off this device?</a></p>';
    rsShow(h, 'bksaved');
  }
  async function exportBackupAction(mode) {
    var b = _bkPrep && _bkPrep.len === state.chain.length ? _bkPrep : null;
    if (mode === 'share' && b && b.file) {
      try {
        await navigator.share({ files: [b.file], title: b.subject });
        markBackedUp(b.file.name); renderBrowserStorageBanner(); toast('Backup shared');
        console.log('[backup] shared ' + b.file.name);
        return true;
      } catch (e) {
        console.log('[backup] share failed: ' + (e && e.name) + ' ' + (e && e.message));
        if (e && e.name === 'AbortError') return false; // the panel was closed: nothing sent, nothing marked
        toast('The share panel did not open (' + (e && e.name) + ').');
        return false; // v2.112.2: stay on the sheet so the test info shows; Save to this device is right below
      }
    }
    try { if (!b) b = await bkBuild(); } catch (e) { toast('Backup failed'); return false; }
    if (!bkSaveLocal(b.text, b.name)) { toast('Backup failed'); return false; }
    markBackedUp(b.name); renderBrowserStorageBanner();
    bkSavedSheet(b.name); // v2.127.0 (Michael, Oct 6 walk): say where it went, its name, and how to find it later
    console.log('[backup] saved ' + b.name);
    return true;
  }

  // v2.95.0 (Michael, Oct 3): import replaces this phone's chain (there is no
  // merge yet), so if the phone already holds exchanges, say so first.
  function importBackupAction() {
    var acts = (state.chain || []).filter(HCP.isAct).length;
    if (!acts) { document.getElementById('import-file').click(); return; }
    var el = document.getElementById('import-sheet'); if (!el) { document.getElementById('import-file').click(); return; }
    document.getElementById('import-sheet-count').textContent = 'This phone has ' + acts + (acts === 1 ? ' exchange' : ' exchanges') + '.';
    el.hidden = false; el.scrollTop = 0;
  }
  function closeImportSheet() { var el = document.getElementById('import-sheet'); if (el) el.hidden = true; }
  function importChooseFile() { closeImportSheet(); document.getElementById('import-file').click(); }
  function importBackUpFirst() { closeImportSheet(); bkOpenHome(); } // v2.111.4: the one Backup sheet, with the email choice

  async function handleImportFile(event) {
    const file = event.target.files[0]; if (!file) return;
    try {
      const bk = JSON.parse(await file.text());
      const pin = prompt('Enter the PIN used to create this backup:');
      if (!pin) return;
      const r = await HCP.importBackup(bk, pin);
      state.chain = r.chain; state.publicKey = r.publicKey; state.privateKey = r.privateKey;
      state.publicKeyJwk = r.publicKeyJwk; state.privateKeyJwk = r.privateKeyJwk;
      // v2.107.0: a backup made on an attached device restores as that device.
      state.devicePublicKeyJwk = r.devicePublicKeyJwk || null;
      state.fingerprint = await HCP.keyFingerprint(r.publicKeyJwk);
      if (bk.declarations) state.declarations = Object.assign(state.declarations, bk.declarations);
      if (bk.settings) state.settings = Object.assign(state.settings, bk.settings);
      // Witness URL is a device setting, not a chain property — never import it
      state.settings.witnessUrl = DEFAULT_WITNESS_URL;
      state.pin = pin; await saveKeys(pin); save(); markBackedUp(); state.initialized = true; refreshHome();
      showScreen('home'); toast('Restored \u2014 ' + state.chain.filter(HCP.isAct).length + ' acts');
      handleIncomingPayload(); checkPendingInvite(); checkPingOnOpen(); checkPhotoNudge();
    } catch(e) { console.error('Import error:', e); toast('Import failed: ' + e.message); }
    event.target.value = '';
  }

  function changePIN() { toast('PIN change \u2014 next update'); }

  function installFromSettings() {
    if (deferredInstallPrompt) {
      installApp();
    } else {
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
      if (isStandalone) {
        toast('Already installed');
      } else if (isIOS) {
        toast('Tap the share button below, then "Add to Home Screen"');
      } else {
        toast('Open this page in Chrome, then use the browser menu to add to home screen');
      }
    }
  }

  function forceUpdate() {
    toast('Checking for updates...');
    // Step 1: Check version.json for newer version
    fetch(VERSION_CHECK_URL, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then(function(resp) { return resp.ok ? resp.json() : null; })
      .then(function(data) {
        if (data && data.version) {
          var cmp = compareVersions(data.version, APP_VERSION);
          if (cmp > 0) {
            // Served version is genuinely newer.
            toast('Version ' + data.version + ' found. Updating...');
          } else if (cmp === 0) {
            toast('Already on latest version (v' + APP_VERSION + ')');
            return;
          } else {
            // Served version is older than local. This happens when the SW is
            // still caching a stale version.json after a fresh deploy, or in
            // any window where the cache is behind. Tell the user the truth:
            // they are already on a higher version. Do NOT proceed to reload,
            // because reloading would not change anything yet.
            toast('Already on v' + APP_VERSION + ' (cache catching up)');
            return;
          }
        }
        // Step 2: Tell SW to check for new version
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistration().then(function(reg) {
            if (reg) reg.update();
          });
        }
        // Step 3: Reload to pick up new files (network-first SW will fetch fresh)
        setTimeout(function() { window.location.reload(); }, 1000);
      })
      .catch(function() {
        // Offline or error -- fall back to nuclear option
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then(function(regs) {
            return Promise.all(regs.map(function(r) { return r.unregister(); }));
          }).then(function() {
            return caches.keys();
          }).then(function(keys) {
            return Promise.all(keys.map(function(k) { return caches.delete(k); }));
          }).then(function() {
            toast('Caches cleared. Reloading...');
            setTimeout(function() { window.location.reload(true); }, 800);
          });
        } else {
          window.location.reload(true);
        }
      });
  }

  function deleteChain() {
    // Step 1: Offer backup first
    const hasChain = state.chain.length > 0;
    const exCount = state.chain.filter(HCP.isAct).length;
    const msg = hasChain
      ? 'You have ' + exCount + ' acts on your chain. Before deleting, you should save a backup.\n\nWould you like to export a backup first?'
      : 'This will delete your identity and all data from this device.\n\nWould you like to export a backup first?';

    const wantsBackup = confirm(msg);
    if (wantsBackup) {
      // Trigger backup download, then come back
      exportBackupAction().then(() => {
        setTimeout(() => proceedWithDelete(), 1000);
      });
      return;
    }

    proceedWithDelete();
  }

  function proceedWithDelete() {
    if (!confirm('Your chain will be permanently erased from this device. If you have not saved a backup, it is gone forever.\n\nContinue?')) return;
    const typed = prompt('Type DELETE to confirm:');
    if (typed !== 'DELETE') { toast('Deletion cancelled'); return; }

    // Scorched earth
    localStorage.removeItem(SK);
    localStorage.removeItem(SK + '_keys');
    localStorage.removeItem(SK + '_parent');
    localStorage.removeItem('hcp_dev_install_dismissed');

    // Unregister service worker
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(regs => {
        regs.forEach(r => r.unregister());
      });
    }

    // Clear caches
    if ('caches' in window) {
      caches.keys().then(keys => {
        keys.forEach(k => caches.delete(k));
      });
    }

    // Reset state
    state.chain = [];
    state.publicKey = null; state.privateKey = null;
    state.publicKeyJwk = null; state.privateKeyJwk = null;
    state.fingerprint = '';
    state.pin = '';
    state.declarations = { name: '', about: '', photo: null, photoDate: null };
    state.initialized = false;

    showScreen('setup');
    toast('Everything deleted');
  }

  // --- Share / Onboarding ---
  function openShare() {
    showModal('share');
    const baseUrl = appendWitnessSuggestionsToShareUrl(getAppBase());
    const refUrl = appendWitnessSuggestionsToShareUrl(getAppBase() + '?ref=' + state.fingerprint);
    document.getElementById('share-url').textContent = baseUrl;
    document.getElementById('share-url-ref').textContent = refUrl;
    try { QR.generate(baseUrl, document.getElementById('share-qr'), 280); } catch(e) {}
  }

  function copyShareLink() {
    navigator.clipboard.writeText(appendWitnessSuggestionsToShareUrl(getAppBase())).then(() => toast('Link copied')).catch(() => toast('Could not copy'));
  }

  function copyShareLinkRef() {
    const url = appendWitnessSuggestionsToShareUrl(getAppBase() + '?ref=' + state.fingerprint);
    navigator.clipboard.writeText(url).then(() => toast('Introduction link copied')).catch(() => toast('Could not copy'));
  }

  function shareViaSystem() {
    if (navigator.share) {
      navigator.share({ title: 'Human Exchange Protocol', text: 'Record your cooperative acts. The value trust creates.', url: appendWitnessSuggestionsToShareUrl(getAppBase()) }).catch(() => {});
    } else { copyShareLink(); }
  }

  // === INVITE PIPELINE SLICE 1 (June 2026) ===
  // One QR does two jobs: front door for someone without the app, and an
  // open exchange pipe so the invitation and the first cooperative act
  // are the same gesture. The QR carries the pipe (a temporary rendezvous
  // reference), never the exchange; the mint always requires the second
  // leg after the invitee has keys. Design: writing/invite-pipeline.md in
  // hep-project-state. Server half: witness-server v2.6.0 pipe endpoints.
  //
  // The pipe lives on exactly one witness server (wherever the inviter's
  // app created it), so the QR cargo names that host explicitly (pw=).
  // Without it, redemption breaks whenever the two phones have different
  // witness settings -- and during the v2.6.0 rollout only part of the
  // cohort speaks the pipe protocol at all.
  //
  // Cargo params: pi (10-char pipe code), pw (pipe host URL, base64url),
  // pf (inviter fingerprint, for cross-checking the redeem response so a
  // hostile pipe host cannot substitute a different inviter), pn (inviter
  // display name). The existing ?hw= witness suggestions ride along
  // unchanged (silent merge, registry pin 141).

  var OPEN_PIPE_KEY = 'hcp_dev_open_pipe';
  var PENDING_INVITE_KEY = 'hcp_dev_pending_invite';
  var REDEEMED_INVITE_KEY = 'hcp_dev_redeemed_invite';
  var PIPE_TTL_MS = 24 * 60 * 60 * 1000; // mirror of server-side retention

  function hasPendingInvite() {
    try {
      var inv = JSON.parse(localStorage.getItem(PENDING_INVITE_KEY) || 'null');
      return !!(inv && inv.pi && inv.pw && (!inv.ts || Date.now() - inv.ts < PIPE_TTL_MS));
    } catch(_) { return false; }
  }
  // True only during onboarding of a person who arrived via an invite.
  function inviteOnboardingActive() {
    return !state.initialized && hasPendingInvite();
  }

  function generatePipeCode() {
    // 10 chars from the language-proof charset; matches the server's
    // validPipeCode. Longer than session codes because a pipe is
    // semi-public (displayed in a room) and lives up to 24 hours.
    var bytes = crypto.getRandomValues(new Uint8Array(10));
    var out = '';
    for (var i = 0; i < 10; i++) out += PAIR_CHARS[bytes[i] % PAIR_CHARS.length];
    return out;
  }

  function buildInviteUrl(pipeCode, witnessUrl) {
    var url = getAppBase() +
      '?pi=' + pipeCode +
      '&pw=' + b64Encode(witnessUrl) +
      '&pf=' + encodeURIComponent(state.fingerprint || '');
    var name = (state.declarations.name || '').trim().slice(0, 40);
    if (name) url += '&pn=' + encodeURIComponent(name);
    return appendWitnessSuggestionsToShareUrl(url);
  }

  // Attempt pipe creation on one witness. Returns 'created',
  // 'not_supported' (server predates the pipe protocol), or 'error'.
  async function tryCreatePipeOn(witnessUrl, pipeCode, cap) {
    try {
      var resp = await serverFetch(witnessUrl + '/pipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pipe_code: pipeCode,
          fingerprint: state.fingerprint,
          public_key: mySigningKeyJwk(),
          max_redemptions: (cap === undefined ? 1 : cap), // 1 = single invite, 0 = uncapped room
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (resp.status === 404) return 'not_supported';
      if (!resp.ok) return 'error';
      var data = await resp.json();
      return (data && data.created) ? 'created' : 'error';
    } catch(e) {
      console.log('[invite] ' + witnessUrl + ' unreachable:', e && e.message ? e.message : e);
      return 'error';
    }
  }

  function loadOpenPipe() {
    try {
      var p = JSON.parse(localStorage.getItem(OPEN_PIPE_KEY) || 'null');
      if (p && p.code && p.witness && p.openedAt && (Date.now() - p.openedAt < PIPE_TTL_MS)) return p;
    } catch(_) {}
    return null;
  }
  function saveOpenPipe(p) {
    try { localStorage.setItem(OPEN_PIPE_KEY, JSON.stringify(p)); } catch(_) {}
  }

  function inviteTimeAgo(ts) {
    if (!ts) return '';
    var delta = Math.max(0, Date.now() - ts);
    var min = Math.floor(delta / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    var hr = Math.floor(min / 60);
    if (hr < 24) return hr + (hr === 1 ? ' hour ago' : ' hours ago');
    return Math.floor(hr / 24) + ' days ago';
  }

  // Start a fresh invite: close the open pipe and reopen the chooser.
  function inviteStartFresh() {
    stopInvitePoll();
    var open = loadOpenPipe();
    try { localStorage.removeItem(OPEN_PIPE_KEY); } catch(_) {}
    _roomRedemptions = [];
    _pipeRedemption = null;
    _pipeHost = null;
    if (open) {
      serverFetch(open.witness + '/pipe/' + open.code + '/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fingerprint: state.fingerprint }),
      }).catch(function(_) {});
    }
    openInvite();
  }

  function inviteResetSurfaces() {
    document.getElementById('invite-qr-wrap').style.display = 'none';
    document.getElementById('invite-url').style.display = 'none';
    document.getElementById('invite-close-pipe').style.display = 'none';
    document.getElementById('invite-queue').innerHTML = '';
  }

  function openInvite() {
    showModal('invite');
    inviteResetSurfaces();
    var intro = document.getElementById('invite-intro');
    var status = document.getElementById('invite-status');

    // Resume an open pipe instead of orphaning it. A room must survive
    // the inviter wandering off mid-evening; a single invite must
    // survive a closed modal while the invited person installs.
    var open = loadOpenPipe();
    if (open) {
      if (intro) intro.style.display = 'none';
      resumeInvitePipe(open);
      // Make the resumption visible. The user came in expecting either
      // a fresh chooser or their active room; either way they deserve
      // to know which pipe they are looking at.
      var openedAgo = inviteTimeAgo(open.openedAt);
      var resumeBanner = '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:10px 12px; margin-bottom:14px; font-size: var(--fs-label); color:var(--text-dim); line-height:1.5;">You have an invite open from earlier (' + esc(openedAgo) + '). <span style="color:var(--accent); cursor:pointer;" onclick="App.inviteStartFresh()">Start a new invite instead</span></div>';
      var statusEl = document.getElementById('invite-status');
      statusEl.innerHTML = resumeBanner + statusEl.innerHTML;
      return;
    }

    if (intro) intro.style.display = '';
    status.innerHTML =
      '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-bottom:12px;">How many people are you inviting?</div>' +
      '<div style="display:flex; flex-direction:column; gap:10px;">' +
      '<button class="btn btn-primary" onclick="App.createInvitePipe(\'single\')">One person</button>' +
      '<button class="btn btn-secondary" onclick="App.createInvitePipe(\'room\')">Several people, same code</button>' +
      '</div>';
  }

  async function createInvitePipe(mode) {
    var status = document.getElementById('invite-status');
    var intro = document.getElementById('invite-intro');
    if (intro) intro.style.display = 'none';
    inviteResetSurfaces();
    status.textContent = 'Creating invite...';

    var candidates = [];
    var seen = {};
    var primary = getWitnessUrl();
    // v2.138.0: a witness this phone has quarantined never carries an invite.
    if (primary && getServerTrust(primary) >= SERVER_TRUST_THRESHOLD) { candidates.push(primary); seen[primary.toLowerCase()] = true; }
    var trustSet = getEffectiveTrustSet();
    for (var i = 0; i < trustSet.length; i++) {
      var u = trustSet[i] && trustSet[i].url ? trustSet[i].url.trim().replace(/\/+$/, '') : null;
      if (!u || seen[u.toLowerCase()] || getServerTrust(u) < SERVER_TRUST_THRESHOLD) continue;
      seen[u.toLowerCase()] = true;
      candidates.push(u);
    }
    if (candidates.length === 0) {
      status.textContent = 'No server available. An invite needs a witness server to carry the introduction.';
      return;
    }

    var pipeCode = generatePipeCode();
    var cap = (mode === 'room') ? 0 : 1; // server: 0 = uncapped room
    var host = null;
    var sawNotSupported = false;
    for (var c = 0; c < candidates.length; c++) {
      var result = await tryCreatePipeOn(candidates[c], pipeCode, cap);
      if (result === 'created') { host = candidates[c]; break; }
      if (result === 'not_supported') sawNotSupported = true;
      console.log('[invite] ' + candidates[c] + ': ' + result + ', trying next');
    }

    if (!host) {
      status.textContent = sawNotSupported
        ? 'None of your witness servers support invites yet. This feature needs an updated server.'
        : 'Could not reach a witness server. Check your connection and try again.';
      return;
    }

    var inviteUrl = buildInviteUrl(pipeCode, host);
    var open = { code: pipeCode, witness: host, openedAt: Date.now(), mode: mode, inviteUrl: inviteUrl, done: {} };
    saveOpenPipe(open);
    console.log('[invite] Pipe opened: ' + pipeCode + ' on ' + host + ' (mode ' + mode + ')');
    renderInviteLive(open);
    startInvitePoll(open);
  }

  function renderInviteLive(open) {
    inviteResetSurfaces();
    var status = document.getElementById('invite-status');
    var hint = (open.mode === 'room')
      ? 'Anyone can scan it. People appear below as they come in.'
      : "When they scan, they'll appear here";
    status.innerHTML = '<div style="font-size:16px; font-weight:600; color:var(--text);">Have them scan this code</div>' +
      '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-top:4px;">' + hint + '</div>';
    document.getElementById('invite-qr-wrap').style.display = '';
    var urlEl = document.getElementById('invite-url');
    urlEl.style.display = '';
    urlEl.textContent = open.inviteUrl;
    try { QR.generate(open.inviteUrl, document.getElementById('invite-qr'), 280); } catch(e) {}
    document.getElementById('invite-close-pipe').style.display = '';
    if (open.mode === 'room') renderRoomQueue(open);
  }

  function resumeInvitePipe(open) {
    renderInviteLive(open);
    startInvitePoll(open);
  }

  function closeInvitePipe() {
    stopInvitePoll();
    var open = loadOpenPipe();
    try { localStorage.removeItem(OPEN_PIPE_KEY); } catch(_) {}
    _roomRedemptions = [];
    _pipeRedemption = null;
    _pipeHost = null;
    _activeRedemption = null;
    closeModal('invite');
    if (!open) return;
    // Fire and forget. Redemptions already made stay valid; the server
    // TTL cleans up if this request never lands.
    serverFetch(open.witness + '/pipe/' + open.code + '/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fingerprint: state.fingerprint }),
    }).catch(function(_) {});
    toast('Invite closed');
    console.log('[invite] Pipe closed: ' + open.code);
  }

  // --- Inviter side: poll the pipe for redemptions ---
  var invitePollTimer = null;
  var _pipeRedemption = null;  // single mode: held until direction chosen
  var _pipeHost = null;
  var _roomRedemptions = [];   // room mode: live list from the server
  var _activeRedemption = null; // the redemption whose exchange is in progress

  function stopInvitePoll() {
    if (invitePollTimer) { clearInterval(invitePollTimer); invitePollTimer = null; }
  }

  function startInvitePoll(open) {
    stopInvitePoll();
    var attempts = 0;
    invitePollTimer = setInterval(async function() {
      attempts++;
      if (attempts > 2400) { stopInvitePoll(); return; } // ~2h; server TTL is the real lifetime
      try {
        // v2.135.0: fingerprint in the body, never the URL (needs witness v2.10.0).
        var resp = await serverFetch(open.witness + '/pipe/' + open.code + '/owner', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fingerprint: state.fingerprint }), signal: AbortSignal.timeout(8000) });
        if (!resp.ok) return;
        var data = await resp.json();
        if (!data || !data.found || !Array.isArray(data.redemptions)) return;
        if (open.mode === 'room') {
          _roomRedemptions = data.redemptions;
          renderRoomQueue(open);
        } else if (data.redemptions.length > 0) {
          stopInvitePoll();
          inviteRedemptionArrived(open, data.redemptions[0]);
        }
      } catch(e) {}
    }, 3000);
  }

  // Room mode: the QR stays on the table; the queue grows beneath it.
  function renderRoomQueue(open) {
    var el = document.getElementById('invite-queue');
    if (!el) return;
    var current = loadOpenPipe();
    var done = (current && current.done) || open.done || {};
    if (_roomRedemptions.length === 0) { el.innerHTML = ''; return; }
    var html = '<div style="margin-top:16px; border-top:1px solid var(--border); padding-top:12px;">';
    for (var i = 0; i < _roomRedemptions.length; i++) {
      var r = _roomRedemptions[i];
      var who = r.name ? esc(String(r.name).slice(0, 40)) : 'Someone';
      var ago = inviteTimeAgo(r.created_at);
      html += '<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 0;">';
      html += '<div style="min-width:0; flex:1;"><div style="font-size: var(--fs-body); color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + who + '</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint);">' + esc(ago) + '</div></div>';
      if (done[r.redeemer_code]) {
        html += '<div style="font-size: var(--fs-label); color:var(--text-dim); flex-shrink:0;">Recorded</div>';
      } else {
        html += '<button class="btn btn-primary" style="flex-shrink:0; padding:8px 14px; font-size: var(--fs-label);" onclick="App.roomStartExchange(\'' + esc(r.redeemer_code) + '\')">Start exchange</button>';
      }
      html += '</div>';
    }
    html += '</div>';
    el.innerHTML = html;
  }

  function roomStartExchange(redeemerCode) {
    var open = loadOpenPipe();
    if (!open) { toast('The invite is no longer open'); return; }
    var r = null;
    for (var i = 0; i < _roomRedemptions.length; i++) {
      if (_roomRedemptions[i].redeemer_code === redeemerCode) { r = _roomRedemptions[i]; break; }
    }
    if (!r) return;
    _pipeRedemption = r;
    _pipeHost = open.witness;
    var who = r.name ? esc(String(r.name).slice(0, 40)) : 'Someone';
    document.getElementById('invite-qr-wrap').style.display = 'none';
    document.getElementById('invite-url').style.display = 'none';
    document.getElementById('invite-queue').innerHTML = '';
    document.getElementById('invite-close-pipe').style.display = 'none';
    var status = document.getElementById('invite-status');
    status.innerHTML =
      '<div style="font-size:17px; font-weight:600; color:var(--text); margin-bottom:14px;">' + who + '</div>' +
      '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-bottom:12px;">Your side of this exchange:</div>' +
      '<div style="display:flex; flex-direction:column; gap:10px;">' +
      '<button class="btn btn-primary" style="white-space:normal; line-height:1.4;" onclick="App.invitePipeConnect(\'provider\')">I provided something to ' + who + '</button>' +
      '<button class="btn btn-secondary" style="white-space:normal; line-height:1.4;" onclick="App.invitePipeConnect(\'receiver\')">I received something from ' + who + '</button>' +
      '</div>' +
      '<div style="text-align:center; margin-top:14px;"><span style="font-size: var(--fs-label); color:var(--accent); cursor:pointer;" onclick="App.roomBackToQueue()">Back to the list</span></div>';
  }

  function roomBackToQueue() {
    _pipeRedemption = null;
    _pipeHost = null;
    var open = loadOpenPipe();
    if (open) renderInviteLive(open);
  }

  // Single mode: first redemption claims the pipe.
  function inviteRedemptionArrived(open, r) {
    _pipeRedemption = r;
    _pipeHost = open.witness;
    // The pipe is claimed (cap 1); its job is done.
    try { localStorage.removeItem(OPEN_PIPE_KEY); } catch(_) {}
    var overlay = document.getElementById('invite-overlay');
    if (!overlay || !overlay.classList.contains('active')) showModal('invite');
    var who = r.name ? esc(String(r.name).slice(0, 40)) : 'Someone';
    inviteResetSurfaces();
    var intro2 = document.getElementById('invite-intro');
    if (intro2) intro2.style.display = 'none';
    var status = document.getElementById('invite-status');
    status.innerHTML =
      '<div style="font-size:17px; font-weight:600; color:var(--text); margin-bottom:14px;">' + who + ' is in</div>' +
      '<div style="font-size: var(--fs-label); color:var(--text-dim); margin-bottom:12px;">Your side of this first exchange:</div>' +
      '<div style="display:flex; flex-direction:column; gap:10px;">' +
      '<button class="btn btn-primary" style="white-space:normal; line-height:1.4;" onclick="App.invitePipeConnect(\'provider\')">I provided something to ' + who + '</button>' +
      '<button class="btn btn-secondary" style="white-space:normal; line-height:1.4;" onclick="App.invitePipeConnect(\'receiver\')">I received something from ' + who + '</button>' +
      '</div>';
  }

  function invitePipeConnect(role) {
    var r = _pipeRedemption;
    var host = _pipeHost;
    _pipeRedemption = null;
    _pipeHost = null;
    if (!r || !host) { toast('The connection details were lost. Open a new invite.'); closeModal('invite'); return; }
    cleanupSession();
    sessionWitnessUrl = host; // the session lives where the pipe lives
    _activeRedemption = r;    // marked done on record write (room sweep)
    exFlowActive = true;
    exConnectMode = 'start';
    exInitiatorRole = role;
    sessionRole = 'proposer';
    sessionCode = r.owner_code;       // server-allocated for this pairing
    sessionTheirCode = r.redeemer_code;
    closeModal('invite');
    showModal('exchange');
    document.getElementById('exchange-header').textContent = 'New exchange';
    showExStep('connect');
    var who = r.name ? esc(String(r.name).slice(0, 40)) : 'them';
    document.getElementById('ex-connect-content').innerHTML =
      '<div style="text-align:center; padding:24px 0;">' +
      '<div style="display:flex; align-items:center; gap:8px; justify-content:center;">' +
      '<div style="width:8px; height:8px; border-radius:50%; background:var(--accent); animation:pulse 1.5s infinite;"></div>' +
      '<span style="font-size: var(--fs-label); color:var(--accent);">Connecting with ' + who + '...</span>' +
      '</div></div>';
    exPostJoin(sessionCode, sessionTheirCode);
  }

  // Called from writeSessionRecord after a completed exchange. In room
  // mode, mark this person recorded and return to the queue so the
  // inviter can sweep to the next; in single mode, a no-op beyond
  // clearing the active marker.
  function roomExchangeCompleted() {
    var r = _activeRedemption;
    _activeRedemption = null;
    if (!r) return;
    var open = loadOpenPipe();
    if (!open || open.mode !== 'room') return;
    open.done = open.done || {};
    open.done[r.redeemer_code] = true;
    saveOpenPipe(open);
    setTimeout(function() {
      showModal('invite');
      var intro = document.getElementById('invite-intro');
      if (intro) intro.style.display = 'none';
      renderInviteLive(open);
      if (!invitePollTimer) startInvitePoll(open);
    }, 800);
  }

  // --- Redeemer side: redeem a pending invite on app open ---
  // Called after init/unlock alongside handleIncomingPayload. For an
  // initialized person this is the fast path: scan, open, connected.
  // For a brand-new person the invite waits here through onboarding
  // (slice 1c). Timing discipline: this runs at app load, never inside
  // the proposal/confirm path.
  async function checkPendingInvite(fromForeground) {
    if (!state.initialized) return;
    if (exFlowActive) return; // never interrupt a live exchange

    // A redemption that already happened resumes with its ORIGINAL
    // code pair. The server is idempotent per person but returns the
    // first owner_code; re-redeeming with a fresh code would pair the
    // two phones on different codes and they would never connect.
    var rec = null;
    try { rec = JSON.parse(localStorage.getItem(REDEEMED_INVITE_KEY) || 'null'); } catch(_) {}
    if (rec && rec.redeemer_code && rec.owner_code && rec.host) {
      if (rec.ts && (Date.now() - rec.ts > PIPE_TTL_MS)) {
        localStorage.removeItem(REDEEMED_INVITE_KEY);
      } else if (rec.dismissed && fromForeground) {
        return; // they backed out; only a full app open retries
      } else {
        enterRedeemedSession(rec);
        return;
      }
    }

    var inv = null;
    try { inv = JSON.parse(localStorage.getItem(PENDING_INVITE_KEY) || 'null'); } catch(_) {}
    if (!inv || !inv.pi || !inv.pw) return;

    if (inv.ts && (Date.now() - inv.ts > PIPE_TTL_MS)) {
      localStorage.removeItem(PENDING_INVITE_KEY);
      return;
    }
    // Self-scan guard: redeeming your own pipe would be a confusing
    // self-exchange. The server would allow it; the app declines.
    if (inv.pf && inv.pf === state.fingerprint) {
      localStorage.removeItem(PENDING_INVITE_KEY);
      console.log('[invite] Self-scan discarded for pipe ' + inv.pi);
      return;
    }

    var bytes = crypto.getRandomValues(new Uint8Array(4));
    var redeemerCode = Array.from(bytes).map(function(b) { return PAIR_CHARS[b % PAIR_CHARS.length]; }).join('');

    var data;
    try {
      var resp = await serverFetch(inv.pw + '/pipe/' + inv.pi + '/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redeemer_code: redeemerCode,
          fingerprint: state.fingerprint,
          public_key: mySigningKeyJwk(),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (resp.status === 404) { localStorage.removeItem(PENDING_INVITE_KEY); toast('That invite is no longer available'); return; }
      if (!resp.ok) { console.log('[invite] Redeem HTTP ' + resp.status + '; will retry next open'); return; }
      data = await resp.json();
    } catch(e) {
      // Network trouble: keep the invite and retry on next open.
      console.log('[invite] Redeem failed, keeping for retry:', e && e.message ? e.message : e);
      return;
    }

    if (!data || !data.accepted) {
      localStorage.removeItem(PENDING_INVITE_KEY);
      var reason = data && data.reason;
      if (reason === 'claimed') toast('That invite was already used');
      else if (reason === 'expired' || reason === 'closed') toast('That invite has expired or was closed');
      else toast('That invite is no longer available');
      return;
    }

    // Hostile-host guard: the redeem response must describe the same
    // inviter the QR named. A pipe host cannot substitute a different
    // owner without detection (the per-record signature downstream is
    // still the real gate; this just fails fast and loud).
    if (inv.pf && data.owner && data.owner.fingerprint && data.owner.fingerprint !== inv.pf) {
      localStorage.removeItem(PENDING_INVITE_KEY);
      console.warn('[invite] Owner fingerprint mismatch: cargo ' + inv.pf + ' vs server ' + data.owner.fingerprint);
      toast('Invite could not be verified');
      return;
    }

    localStorage.removeItem(PENDING_INVITE_KEY);
    var rec2 = {
      pi: inv.pi,
      host: inv.pw,
      redeemer_code: redeemerCode,
      owner_code: data.owner_code,
      owner_name: (data.owner && data.owner.name) ? data.owner.name : (inv.pn || ''),
      ts: Date.now(),
    };
    try { localStorage.setItem(REDEEMED_INVITE_KEY, JSON.stringify(rec2)); } catch(_) {}
    console.log('[invite] Redeemed pipe ' + inv.pi + '; joining session as ' + redeemerCode + ' -> ' + data.owner_code);
    enterRedeemedSession(rec2);
  }

  function enterRedeemedSession(rec) {
    cleanupSession();
    sessionWitnessUrl = rec.host; // the session lives where the pipe lives
    exFlowActive = true;
    exConnectMode = 'join';
    exInitiatorRole = null; // joiner; role announced by the inviter
    sessionRole = 'confirmer';
    sessionCode = rec.redeemer_code;
    sessionTheirCode = rec.owner_code;
    showModal('exchange');
    document.getElementById('exchange-header').textContent = 'New exchange';
    showExStep('connect');
    var who = rec.owner_name ? esc(String(rec.owner_name).slice(0, 40)) : 'them';
    document.getElementById('ex-connect-content').innerHTML =
      '<div style="text-align:center; padding:24px 0;">' +
      '<div style="display:flex; align-items:center; gap:8px; justify-content:center;">' +
      '<div style="width:8px; height:8px; border-radius:50%; background:var(--accent); animation:pulse 1.5s infinite;"></div>' +
      '<span style="font-size: var(--fs-label); color:var(--accent);">Connecting with ' + who + '...</span>' +
      '</div></div>';
    exPostJoin(sessionCode, sessionTheirCode);
  }

  // Called on every session record write. Clears the redeemed-invite
  // record and, for a fresh invitee still in the browser, surfaces the
  // install step now that the exchange they came for is on their chain.
  function inviteRedeemedCompleted() {
    var rec = null;
    try { rec = JSON.parse(localStorage.getItem(REDEEMED_INVITE_KEY) || 'null'); } catch(_) {}
    if (!rec) return;
    localStorage.removeItem(REDEEMED_INVITE_KEY);
    try { localStorage.removeItem(PENDING_INVITE_KEY); } catch(_) {}
    if (detectInstallPlatform() !== 'installed') {
      setTimeout(function() {
        if (deferredInstallPrompt) {
          try { deferredInstallPrompt.prompt(); return; } catch(_) {}
        }
        var banner = document.getElementById('install-banner');
        if (banner) banner.classList.add('show');
        toast('Your exchange is recorded. Install HEP to keep your chain with you.');
      }, 1500);
    }
  }


  // Canonical app URL — all share surfaces, QR codes, and clipboard links
  // resolve to this URL regardless of where the user is running from
  // (local dev, alternate domain, installed PWA). Sharing always points
  // people to the live app, not to a local dev build or the marketing
  // root. Marketing site is at humanexchangeprotocol.org; app is at the
  // subdomain below.
  var CANONICAL_APP_URL = 'https://app.humanexchangeprotocol.org/';

  function getAppBase() {
    // If running from the /dev/ staging branch, preserve that path so
    // shared QR codes land on /dev/ on the second device. Otherwise
    // always return the canonical production URL.
    if (window.location.pathname.indexOf('/dev/') === 0) {
      return CANONICAL_APP_URL + 'dev/';
    }
    return CANONICAL_APP_URL;
  }

  function b64Encode(str) { return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64Decode(str) { str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '='; return atob(str); }

  function checkReferral() {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref && ref.length === 16) {
      state.referrer = ref;
    }
    // v2.145.0 (Michael, Oct 15): the QR and offline exchange links (hs, cf, st) are
    // retired until the path is rebuilt to the session standard (registry, Component 1:
    // signatures checked, key bound to fingerprint, act hash and both signatures carried,
    // one-shot). The old handlers never checked a signature or a key binding, and no
    // screen in the app reaches them any more; a crafted link was the only way in.
    // The chain view link (cv) is unrelated and stays.
    if (params.get('hs') || params.get('cf') || params.get('st')) {
      console.log('[offline] old exchange link ignored (hs/cf/st were retired in v2.145.0)');
    }
    // v2.146.0: the rebuilt path. Three scans: o1 offer, o2 answer, o3 seal. Handled after unlock.
    ['o1', 'o2', 'o3'].forEach(function(k) {
      var v = params.get(k);
      if (v && OFFLINE_SCAN_PARKED) { console.log('[offline] scan ' + k + ' link ignored (the scan path is parked, v2.160.0)'); return; }
      if (v) { try { state.pendingIncoming = { type: k, payload: b64Decode(v) }; console.log('[offline] scan ' + k + ' link received'); } catch (e) { console.log('[offline] bad ' + k + ' link'); } }
    });
    // Check for incoming chain view
    const cv = params.get('cv');
    if (cv) {
      try {
        state.pendingIncoming = { type: 'chainview', payload: b64Decode(cv) };
      } catch(e) {}
    }
    // Check for witness suggestions (slice 6). Silently verifies each
    // entry against /status and adds matches to the user's trust set.
    // No UI surface: failures are dropped and logged to console.
    const hw = params.get('hw');
    if (hw) {
      try { ingestWitnessSuggestionsFromShareParam(hw); } catch(e) {}
    }
    // Invite pipeline (slice 1): a scanned invite QR carries a pipe
    // reference. Persist it immediately -- the URL is stripped below,
    // and for a brand-new person redemption happens minutes from now,
    // at onboarding completion. One pending invite; a newer scan wins.
    const pi = params.get('pi');
    if (pi && /^[ACDEFGHJKMNPQRTUVWXYZ]{10}$/.test(pi)) {
      try {
        const pw = b64Decode(params.get('pw') || '');
        if (/^https?:\/\//i.test(pw)) {
          localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({
            pi: pi,
            pw: pw.trim().replace(/\/+$/, ''),
            pf: (params.get('pf') || '').trim(),
            pn: (params.get('pn') || '').trim().slice(0, 80),
            ts: Date.now(),
          }));
          console.log('[invite] Pending invite stored for pipe ' + pi);
        }
      } catch(e) { console.log('[invite] Could not parse invite cargo:', e.message); }
    }
    // Clean URL without reload
    // v2.145.2: hs, cf and st were removed with the retired links; this line still read them and threw at every load.
    if (ref || cv || hw || pi || params.get('hs') || params.get('cf') || params.get('st') || params.get('o1') || params.get('o2') || params.get('o3')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }

  function handleIncomingPayload() {
    if (!state.pendingIncoming || !state.initialized) return;
    const inc = state.pendingIncoming;
    state.pendingIncoming = null;
    if (inc.type === 'o1' || inc.type === 'o2' || inc.type === 'o3') console.log('[offline] handling scan ' + inc.type);

    setTimeout(() => {
      try {
        if (inc.type === 'proposal') {
          const parsed = HCP.parseHandshakePayload(inc.payload);
          // Save as pending confirmer item
          addPendingItem({
            role: 'confirmer',
            direction: parsed.exchange.energyState === 'provided' ? 'received' : 'provided',
            description: parsed.exchange.description,
            value: parsed.exchange.value,
            category: parsed.exchange.category,
            payload: inc.payload,
          });
          openConfirm();
          setTimeout(() => showCfReview(parsed), 300);
        } else if (inc.type === 'confirmation') {
          // Restore pending proposal from localStorage
          const saved = localStorage.getItem('hcp_dev_pending_proposal');
          if (saved) {
            state.pendingProposal = JSON.parse(saved);
            // Arrived via URL scan — in-person path
            state.proposalPath = 'inperson';
            const parsed = HCP.parseConfirmationPayload(inc.payload);
            completeInitiatorSide(parsed);
          } else {
            toast('No pending proposal found');
          }
        } else if (inc.type === 'chainview') {
          const data = JSON.parse(inc.payload);
          showIncomingChainView(data);
        } else if (inc.type === 'settlement') {
          processSettlement(inc.payload);
        } else if (inc.type === 'o1') {
          exOffReceive1(inc.payload).catch(function(e) { toast('Could not read that code: ' + e.message); });
        } else if (inc.type === 'o2') {
          exOffReceive2(inc.payload).catch(function(e) { console.log('[offline] scan 2 failed: ' + e.message + ' ' + (e.stack || '').split('\n')[1]); toast('Could not read that code: ' + e.message); });
        } else if (inc.type === 'o3') {
          exOffReceive3(inc.payload).catch(function(e) { toast('Could not read that code: ' + e.message); });
        }
      } catch(e) {
        toast('Could not read the exchange data');
      }
    }, 400);
  }

  function showGuidedIntro() {
    if (!state.referrer) return;
    // After setup, prompt the new user with a guided first exchange
    const ref = state.referrer;
    state.referrer = null;
    setTimeout(() => {
      if (confirm('You were introduced by someone. Would you like to record a practice exchange to see how it works?')) {
        // Pre-populate exchange
        showModal('exchange');
        setDirection('received');
        document.getElementById('ex-desc').value = 'Introduction to HEP';
        document.getElementById('ex-value').value = '1';
        document.getElementById('ex-category').value = 'introduction';
        toast('Fields pre-filled \u2014 tap Generate to try it');
      }
    }, 500);
  }

  // --- Learn ---
  // Lesson content lives in dev/lessons.json (loaded at boot via loadLessons()).
  // Single-source-of-truth so app and (future) website Learn surfaces consume
  // the same data. Strip emojis at the data layer; renderers add no fallbacks.
  let LEARN_TOPICS = {};
  let LESSON_GROUPS = [];
  let LEARN_DATA = null;
  let lessonsReady = false;
  let _lessonsLoadPromise = null;

  function loadLessons() {
    if (_lessonsLoadPromise) return _lessonsLoadPromise;
    _lessonsLoadPromise = fetch('./lessons.json', { cache: 'no-cache' })
      .then(function(r) {
        if (!r.ok) throw new Error('lessons.json HTTP ' + r.status);
        return r.json();
      })
      .then(function(data) {
        LEARN_TOPICS = data.topics || {};
        LESSON_GROUPS = data.groups || [];
        LEARN_DATA = data;
        lessonsReady = true;
      })
      .catch(function(err) {
        console.error('[lessons] load failed:', err && err.message);
        // Promise resolves regardless; consumers gate on lessonsReady.
      });
    return _lessonsLoadPromise;
  }


  // Calibration exercise state
  let calData = { simpleDesc: '', simpleVal: 0, skilledDesc: '', skilledVal: 0, midDesc: '', midVal: 0, recvDesc: '', recvVal: 0 };

  function calUpdate() {
    // Read all inputs
    const sd = document.getElementById('cal-simple-desc');
    const sv = document.getElementById('cal-simple-val');
    const skd = document.getElementById('cal-skilled-desc');
    const skv = document.getElementById('cal-skilled-val');
    const md = document.getElementById('cal-mid-desc');
    const mv = document.getElementById('cal-mid-val');
    const rd = document.getElementById('cal-recv-desc');
    const rv = document.getElementById('cal-recv-val');

    if (sd) calData.simpleDesc = sd.value;
    if (sv) calData.simpleVal = parseInt(sv.value) || 0;
    if (skd) calData.skilledDesc = skd.value;
    if (skv) calData.skilledVal = parseInt(skv.value) || 0;
    if (md) calData.midDesc = md.value;
    if (mv) calData.midVal = parseInt(mv.value) || 0;
    if (rd) calData.recvDesc = rd.value;
    if (rv) calData.recvVal = parseInt(rv.value) || 0;

    // Update echoes on slide 2
    const ae = document.getElementById('cal-anchor-echo');
    const ave = document.getElementById('cal-anchor-val-echo');
    if (ae) ae.textContent = calData.simpleDesc || 'your simple act';
    if (ave) ave.textContent = calData.simpleVal ? calData.simpleVal.toString() : 'your number';

    // Ratio note on slide 2
    const rn = document.getElementById('cal-ratio-note');
    if (rn && calData.simpleVal > 0 && calData.skilledVal > 0) {
      const ratio = Math.round(calData.skilledVal / calData.simpleVal * 10) / 10;
      rn.textContent = 'That\u2019s ' + ratio + 'x your simple act. Does that feel right?';
    } else if (rn) {
      rn.textContent = '';
    }

    // Mid note on slide 3
    const mn = document.getElementById('cal-mid-note');
    if (mn && calData.simpleVal > 0 && calData.midVal > 0) {
      const ratio = Math.round(calData.midVal / calData.simpleVal * 10) / 10;
      mn.textContent = 'That\u2019s ' + ratio + 'x your simple act.';
    } else if (mn) {
      mn.textContent = '';
    }

    // Build summary on slide 5
    calBuildSummary();
  }

  function calBuildSummary() {
    const el = document.getElementById('cal-summary');
    if (!el) return;

    const items = [];
    if (calData.simpleDesc && calData.simpleVal > 0) items.push({ desc: calData.simpleDesc, val: calData.simpleVal, type: 'provided' });
    if (calData.midDesc && calData.midVal > 0) items.push({ desc: calData.midDesc, val: calData.midVal, type: 'provided' });
    if (calData.skilledDesc && calData.skilledVal > 0) items.push({ desc: calData.skilledDesc, val: calData.skilledVal, type: 'provided' });
    if (calData.recvDesc && calData.recvVal > 0) items.push({ desc: calData.recvDesc, val: calData.recvVal, type: 'received' });

    if (items.length === 0) {
      el.innerHTML = '<div class="cal-empty">Go back and fill in your acts to see your map here.</div>';
      return;
    }

    // Sort provided by value ascending, received at end
    const provided = items.filter(i => i.type === 'provided').sort((a, b) => a.val - b.val);
    const received = items.filter(i => i.type === 'received');
    const sorted = [...provided, ...received];

    let h = '<div class="cal-reflect">';
    sorted.forEach(item => {
      const ratio = calData.simpleVal > 0 ? Math.round(item.val / calData.simpleVal * 10) / 10 : 0;
      const ratioStr = ratio > 0 && item !== sorted[0] && item.type === 'provided' ? ratio + 'x' : '';
      const dirLabel = item.type === 'received' ? ' \u2190' : '';
      h += '<div class="cal-reflect-row">';
      h += '<div class="cal-reflect-desc">' + item.desc + dirLabel + '</div>';
      if (ratioStr) h += '<div class="cal-reflect-ratio">' + ratioStr + '</div>';
      h += '<div class="cal-reflect-val">' + item.val + '</div>';
      h += '</div>';
    });
    h += '</div>';
    el.innerHTML = h;
  }

  function calRestoreInputs() {
    // After a slide renders, restore any saved values
    setTimeout(() => {
      const fields = [
        ['cal-simple-desc', 'simpleDesc'], ['cal-simple-val', 'simpleVal'],
        ['cal-skilled-desc', 'skilledDesc'], ['cal-skilled-val', 'skilledVal'],
        ['cal-mid-desc', 'midDesc'], ['cal-mid-val', 'midVal'],
        ['cal-recv-desc', 'recvDesc'], ['cal-recv-val', 'recvVal'],
      ];
      fields.forEach(([id, key]) => {
        const el = document.getElementById(id);
        if (el && calData[key]) el.value = calData[key];
      });
      calUpdate();
    }, 50);
  }

  let currentLearnTopic = null;
  let currentLearnSlide = 0;

  // Lesson modal state (new tile-based system for Learn tab)
  var _lessonTopicKey = null;
  var _lessonSlideIdx = 0;
  var _lessonTouchStartX = null;

  function _getLessonCompleted() {
    try { return JSON.parse(localStorage.getItem('hep_dev_lessons_done') || '{}'); } catch(e) { return {}; }
  }
  function _setLessonCompleted(key) {
    var done = _getLessonCompleted();
    done[key] = true;
    localStorage.setItem('hep_dev_lessons_done', JSON.stringify(done));
  }

  function openLessonTile(topicKey) {
    // v2.99.0: the old tile lessons are replaced; old keys route to the new Learn.
    if (topicKey === 'sovereignty') { lrOpenFromOutside('gs-web'); return; }
    if (!lrLes(topicKey)) { lrOpenFromOutside(null); return; }
    lrOpenFromOutside(topicKey); return;
    if (!lessonsReady) {
      loadLessons().then(function() { openLessonTile(topicKey); });
      return;
    }
    var topic = LEARN_TOPICS[topicKey];
    if (!topic) return;
    _lessonTopicKey = topicKey;
    _lessonSlideIdx = 0;
    var modal = document.getElementById('lesson-modal');
    modal.classList.add('active');
    _lessonRenderTile();

    // Touch swipe
    var content = document.getElementById('lesson-content');
    content.ontouchstart = function(e) { _lessonTouchStartX = e.touches[0].clientX; };
    content.ontouchmove = function(e) { e.preventDefault(); };
    content.ontouchend = function(e) {
      if (_lessonTouchStartX === null) return;
      var dx = e.changedTouches[0].clientX - _lessonTouchStartX;
      _lessonTouchStartX = null;
      if (Math.abs(dx) > 60) {
        if (dx < 0) lessonNext();
        else lessonPrev();
      }
    };
  }

  function _lessonRenderTile() {
    var topic = LEARN_TOPICS[_lessonTopicKey];
    if (!topic) return;
    var slides = topic.slides;
    var total = slides.length;
    var idx = _lessonSlideIdx;

    // Counter
    document.getElementById('lesson-counter').textContent = (idx + 1) + ' of ' + total;

    // Progress bar
    document.getElementById('lesson-bar-fill').style.width = ((idx + 1) / total * 100) + '%';

    // Back button opacity
    var backBtn = document.getElementById('lesson-back-btn');
    if (backBtn) backBtn.style.opacity = idx === 0 ? '0.3' : '1';

    // Content
    var s = slides[idx];
    // Slide icon rendering removed in v2.61.51 -- the previous emoji
    // icons clashed with the new SVG iconography system. Slide-icon
    // visual treatment is pinned for future design pass; data preserved
    // in slide objects (s.icon) for when we revisit.
    var content = document.getElementById('lesson-content');
    content.innerHTML = '<h3 class="lesson-tile-heading" key="h' + idx + '">' + s.title + '</h3>' +
      '<div class="lesson-tile-body" key="b' + idx + '">' + _lessonStripHTML(s.body) + '</div>';

    // Bottom (dots + button)
    var bottom = document.getElementById('lesson-bottom');
    var dotsHtml = '<div style="display:flex; gap:8px; justify-content:center; align-items:center;">';
    for (var i = 0; i < total; i++) {
      var cls = i === idx ? 'lesson-dot current' : (i < idx ? 'lesson-dot done' : 'lesson-dot');
      dotsHtml += '<div class="' + cls + '"></div>';
    }
    dotsHtml += '</div>';
    var btnLabel = idx === total - 1 ? 'Finish' : 'Next';
    dotsHtml += '<button class="btn btn-primary" style="width:100%; max-width:320px; padding:14px;" onclick="App.lessonNext()">' + btnLabel + '</button>';
    bottom.innerHTML = dotsHtml;
  }

  function _lessonStripHTML(body) {
    // Extract plain text from the rich HTML slides, keeping it concise for tile display
    var tmp = document.createElement('div');
    tmp.innerHTML = body;
    var text = tmp.textContent || tmp.innerText || '';
    // Truncate to ~200 chars for tile readability
    if (text.length > 250) text = text.substring(0, 247) + '...';
    return text;
  }

  function _lessonShowComplete() {
    _setLessonCompleted(_lessonTopicKey);
    var topic = LEARN_TOPICS[_lessonTopicKey];
    var content = document.getElementById('lesson-content');
    content.innerHTML = '<div class="lesson-complete">' +
      '<div class="lesson-complete-icon"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--green)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>' +
      '<h2 style="font-size:var(--fs-xl); font-weight:500; color:var(--text); margin:0 0 12px;">Lesson complete</h2>' +
      '<p style="font-size:var(--fs-md); color:var(--text-dim); line-height:1.5; margin:0 0 8px; max-width:280px;">Great job taking the time to learn about this. Every bit of understanding strengthens the network.</p>' +
      '<p style="font-size:var(--fs-sm); color:var(--text-faint); margin:0;">' + esc(topic.title) + '</p>' +
      '</div>';
    document.getElementById('lesson-counter').textContent = '';
    document.getElementById('lesson-bar-fill').style.width = '100%';
    var bottom = document.getElementById('lesson-bottom');
    bottom.innerHTML = '<button class="btn btn-primary" style="width:100%; max-width:320px; padding:14px;" onclick="App.lessonClose()">Continue learning</button>';
  }

  function lessonNext() {
    var topic = LEARN_TOPICS[_lessonTopicKey];
    if (!topic) return;
    if (_lessonSlideIdx < topic.slides.length - 1) {
      _lessonSlideIdx++;
      _lessonRenderTile();
    } else {
      _lessonShowComplete();
    }
  }

  function lessonPrev() {
    if (_lessonSlideIdx > 0) {
      _lessonSlideIdx--;
      _lessonRenderTile();
    }
  }

  function lessonClose() {
    var modal = document.getElementById('lesson-modal');
    modal.classList.remove('active');
    _lessonTopicKey = null;
    _lessonSlideIdx = 0;
    // Re-render learn tab to reflect completion state
    var el = document.getElementById('tab-learn-content');
    if (el) el.removeAttribute('data-rendered');
    renderLearnTab();
  }

  function openLearn() { lrOpenFromOutside(null); }

  function learnShowMenu() {
    currentLearnTopic = null;
    document.getElementById('learn-menu').style.display = 'block';
    document.getElementById('learn-slides').classList.remove('active');
    document.getElementById('learn-title').textContent = 'Learn';
    document.getElementById('learn-close-btn').onclick = () => closeModal('learn');
  }

  function learnOpen(topicKey) {
    if (!lessonsReady) {
      loadLessons().then(function() { learnOpen(topicKey); });
      return;
    }
    const topic = LEARN_TOPICS[topicKey];
    if (!topic) return;
    currentLearnTopic = topicKey;
    currentLearnSlide = 0;

    // Reset calibration data when entering calibration fresh
    if (topicKey === 'calibrate') {
      calData = { simpleDesc: '', simpleVal: 0, skilledDesc: '', skilledVal: 0, midDesc: '', midVal: 0, recvDesc: '', recvVal: 0 };
    }

    document.getElementById('learn-menu').style.display = 'none';
    document.getElementById('learn-title').textContent = topic.title;
    document.getElementById('learn-close-btn').onclick = () => App.learnBack();

    const carousel = document.getElementById('learn-carousel');
    carousel.innerHTML = '';
    topic.slides.forEach(s => {
      const tile = document.createElement('div');
      tile.className = 'learn-tile';
      tile.innerHTML = '<div class="learn-tile-icon">' + s.icon + '</div><h3>' + s.title + '</h3>' + s.body;
      carousel.appendChild(tile);
    });

    const dots = document.getElementById('learn-dots');
    dots.innerHTML = '';
    topic.slides.forEach((_, i) => {
      const d = document.createElement('div');
      d.className = 'learn-dot' + (i === 0 ? ' active' : '');
      dots.appendChild(d);
    });

    document.getElementById('learn-slides').classList.add('active');
    carousel.scrollLeft = 0;
    learnUpdateNav();

    // Restore calibration inputs if returning to calibrate
    if (topicKey === 'calibrate') calRestoreInputs();

    carousel.onscroll = () => {
      const idx = Math.round(carousel.scrollLeft / carousel.offsetWidth);
      if (idx !== currentLearnSlide) {
        currentLearnSlide = idx;
        dots.querySelectorAll('.learn-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
        learnUpdateNav();
        if (currentLearnTopic === 'calibrate') calRestoreInputs();
      }
    };
  }

  function learnUpdateNav() {
    const topic = LEARN_TOPICS[currentLearnTopic];
    if (!topic) return;
    const total = topic.slides.length;
    document.getElementById('learn-prev').disabled = currentLearnSlide === 0;
    const nextBtn = document.getElementById('learn-next');
    if (currentLearnSlide === total - 1) {
      nextBtn.textContent = 'Done';
      nextBtn.disabled = false;
    } else {
      nextBtn.innerHTML = 'Next \u203A';
      nextBtn.disabled = false;
    }
  }

  function learnPrev() {
    if (currentLearnSlide > 0) {
      currentLearnSlide--;
      const carousel = document.getElementById('learn-carousel');
      carousel.scrollTo({ left: currentLearnSlide * carousel.offsetWidth, behavior: 'smooth' });
      if (currentLearnTopic === 'calibrate') calRestoreInputs();
    }
  }

  function learnNext() {
    const topic = LEARN_TOPICS[currentLearnTopic];
    if (!topic) return;
    if (currentLearnSlide < topic.slides.length - 1) {
      currentLearnSlide++;
      const carousel = document.getElementById('learn-carousel');
      carousel.scrollTo({ left: currentLearnSlide * carousel.offsetWidth, behavior: 'smooth' });
      if (currentLearnTopic === 'calibrate') calRestoreInputs();
    } else {
      learnBack();
    }
  }

  function learnBack() {
    if (currentLearnTopic) {
      learnShowMenu();
    } else {
      closeModal('learn');
    }
  }

  // --- Install Prompt ---
  let deferredInstallPrompt = null;

  function setupInstallPrompt() {
    // Android/Chrome — capture the native install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (!localStorage.getItem('hcp_dev_install_dismissed')) {
        document.getElementById('install-banner').classList.add('show');
      }
    });

    // iOS detection — show manual instructions
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    if (isIOS && !isStandalone && !localStorage.getItem('hcp_dev_install_dismissed')) {
      const banner = document.getElementById('install-banner');
      document.getElementById('install-sub').textContent = 'Tap the share button, then "Add to Home Screen"';
      document.getElementById('install-btn').textContent = 'Got it';
      document.getElementById('install-btn').onclick = () => { banner.classList.remove('show'); };
      banner.classList.add('show');
    }
  }

  function installApp() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(choice => {
        if (choice.outcome === 'accepted') {
          toast('Installing...');
        }
        deferredInstallPrompt = null;
        document.getElementById('install-banner').classList.remove('show');
      });
    } else {
      // Fallback — just dismiss with instructions
      document.getElementById('install-banner').classList.remove('show');
    }
  }

  function dismissInstall() {
    document.getElementById('install-banner').classList.remove('show');
    localStorage.setItem('hcp_dev_install_dismissed', '1');
  }

  function isIOSBrowser() {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    return isIOS && !isStandalone;
  }

  // Returns 'installed' (already in standalone), 'ios', 'android', or 'desktop'
  function detectInstallPlatform() {
    const ua = navigator.userAgent;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    if (isStandalone) return 'installed';
    if (/iPad|iPhone|iPod/.test(ua) && !window.MSStream) return 'ios';
    if (/Android/.test(ua)) return 'android';
    return 'desktop';
  }

  // Populates the install-first instructions block based on the user's platform.
  function renderInstallInstructions() {
    const el = document.getElementById('install-instructions');
    if (!el) return;
    const platform = detectInstallPlatform();
    if (platform === 'ios') {
      el.innerHTML = '<strong>iPhone or iPad:</strong> Tap the <strong>Share</strong> button at the bottom of your screen, then tap <strong>"Add to Home Screen."</strong> Once installed, open HEP from your home screen and start setup there.';
    } else if (platform === 'android') {
      el.innerHTML = '<strong>Android:</strong> Open your browser menu (the three dots), then tap <strong>"Install app"</strong> or <strong>"Add to Home screen."</strong> Once installed, open HEP from your home screen and start setup there.';
    } else {
      el.innerHTML = '<strong>Desktop:</strong> Look for an install icon in your address bar, or open your browser menu and find <strong>"Install Human Exchange Protocol."</strong> If your browser does not offer install, you can continue in the browser instead.';
    }
  }

  // Welcome screen Get Started routing: install-first if installable and not skipped, otherwise straight to PIN.
  function goToInstallOrPin() {
    // Invite pipeline 1c: an invited new person stays in the browser.
    // The pending invite lives in this tab's storage, and on iOS the
    // installed app cannot see it. Install comes after the first
    // exchange, not before.
    if (inviteOnboardingActive()) { setupStep('pin'); return; }
    const platform = detectInstallPlatform();
    if (platform === 'installed' || localStorage.getItem('hcp_dev_skip_install')) {
      setupStep('pin');
    } else {
      document.querySelectorAll('#setup .step').forEach(s => s.classList.remove('active'));
      document.getElementById('setup-install-first').classList.add('active');
      renderInstallInstructions();
    }
  }

  function skipInstallFirst() {
    // iPhone/iPad: the browser and the installed app are separate storage
    // boxes. Anything created here does not carry over on install. Warn
    // plainly before letting an iOS user proceed in the browser.
    if (detectInstallPlatform() === 'ios') {
      var ok = window.confirm('On iPhone, anything you create in the browser stays in the browser. When you install HEP later, you will start fresh unless you export a backup first. Continue in the browser only if you are just looking.');
      if (!ok) return;
    }
    localStorage.setItem('hcp_dev_skip_install', '1');
    setupStep('pin');
  }

  // --- Init ---
  function isDesktopBrowser() {
    var hasTouchScreen = navigator.maxTouchPoints > 0;
    var isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    return !hasTouchScreen && !isStandalone;
  }

function init() {
    // Kick off lesson content fetch immediately. Promise resolves before user
    // can reach the Learn tab in normal flow; consumers gate on lessonsReady
    // and retry once the promise resolves if not yet loaded.
    loadLessons();

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function(reg) {
        // SW lifecycle events no longer trigger user banners.
        // Network-first strategy means files are already fresh on load.
        // Version check (checkForUpdates) handles the rare edge case.
      }).catch(function(e) {
        console.log('[SW] Registration failed:', e.message);
      });
    }

    // Check for updates when app comes back to foreground
    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'visible' && state.fingerprint) {
        checkForUpdates();
        // Invite pipeline: an invite scanned in another tab lands in
        // shared storage; pick it up when this tab comes forward
        // instead of only at boot.
        try { checkPendingInvite(true); } catch(_) {}
      }
    });

    initSensors();
    checkReferral();
    setupInstallPrompt();
    if (load() && state.fingerprint) {
      checkForUpdates();
      showLockScreen();
    } else {
      showScreen('setup');
      // Desktop: make import prominent
      if (isDesktopBrowser()) {
        var importBtns = document.querySelectorAll('#setup .step button[onclick*="importBackup"]:not(.exs-quiet)');
        importBtns.forEach(function(btn) {
          btn.style.background = 'var(--accent)';
          btn.style.color = '#fff';
          btn.style.textDecoration = 'none';
          btn.style.padding = '12px 24px';
          btn.style.borderRadius = '8px';
          btn.style.fontSize = '15px';
          btn.textContent = 'Import an existing chain';
        });
      }
    }
    // Phase B passthrough verification: probe a seeded witness for a
    // signed peer list and log the outcome. Delayed by 5s so it does
    // not contend with initial UI render. Fire-and-forget; the
    // function swallows its own errors.
    setTimeout(function() { checkSeedWitnessSignedPeers(); }, 5000);
    // C.2.1 deferred attestation retry: walk the pending-attestations
    // queue and resubmit each record to the currently-configured
    // witness. Delayed by 7s so it runs after Phase B has had a chance
    // to confirm the witness is reachable. Fire-and-forget; the
    // function swallows its own errors.
    setTimeout(function() { retryPendingAttestations(); }, 7000);
    setTimeout(function() { carriersRefresh(false); }, 12000); // v2.143.0: keep the saved carrier list fresh (at most every 6 h)
  }
  
  // After setup completes, check for guided intro
  const _origComplete = completeSetup;
  function completeSetupWrapped() {
    showScreen('home');
    refreshHome();
    showPendingUpdateBanner();
    showGuidedIntro();
    resumePendingPair();
  }

  // ============================================================
  // NEW 8-STEP EXCHANGE FLOW
  // connect → verify → texture → role → service → proposal → confirm → done
  // Steps 1-3 built here. Steps 4-8 coming next.
  // ============================================================

  let exFlowActive = false;
  let exConnectMode = null; // 'start' or 'join'
  let exInitiatorRole = null; // 'provider' or 'receiver' — set by initiator before connection

  function deriveJoinCode(code) {
    return code.split('').map(function(c) {
      var idx = PAIR_CHARS.indexOf(c);
      return PAIR_CHARS[(idx + 1) % PAIR_CHARS.length];
    }).join('');
  }

  function toggleCoopStart() {
    var s = document.getElementById('coop-sub-opts');
    var c = document.getElementById('coop-chevron');
    if (s && c) { s.classList.toggle('open'); c.classList.toggle('open'); }
  }

  var _exJoinCheck = null;
  var EX_JOIN_GRACE_MS = 4000;
  function exJoinWrongCode() {
    _exJoinCheck = null;
    if (exConnectMode !== 'join' || sessionPartner) return;
    exStopConnectPoll();
    sessionCode = null; sessionTheirCode = null;
    var st = document.getElementById('ex-join-status'); if (st) { st.style.display = 'none'; st.innerHTML = ''; }
    var inp = document.getElementById('ex-join-code');
    var cells = document.getElementById('ex-join-cells');
    if (cells) { cells.classList.remove('shake'); void cells.offsetWidth; cells.classList.add('shake'); }
    setTimeout(function() {
      if (cells) cells.classList.remove('shake');
      if (inp) { inp.value = ''; inp._exConnecting = false; exCodeInput(inp); inp.focus(); }
    }, 450);
  }
  // v2.139.0 (Michael, Oct 13, wording ruled): remember the people you have met. The
  // fingerprint is the identity; the name is only what someone typed. Same chain: say so.
  // A familiar name on a different chain: say so in red, never block (the person decides).
  // Reads this phone's own records only; nothing is stored or sent.
  function exKnownLine(fp, name) {
    var el = document.getElementById('ex-verify-known'); if (!el) return;
    el.style.display = 'none'; el.classList.remove('rec-warn'); el.textContent = '';
    if (!fp) return;
    var same = 0, other = false, nm = String(name || '').trim().toLowerCase();
    (state.chain || []).forEach(function(r) {
      if (!HCP.isAct(r) || !r.counterparty) return;
      if (r.counterparty === fp) same++;
      else if (nm && String(r.counterpartyName || '').trim().toLowerCase() === nm) other = true;
    });
    if (same) { el.textContent = 'You\u2019ve exchanged with ' + (name || 'them') + ' before.'; el.style.display = ''; }
    else if (other) { el.textContent = 'You\u2019ve exchanged with a ' + name + ' before, on a different chain. If this is the same person, ask them why before you go on.'; el.classList.add('rec-warn'); el.style.display = ''; }
    console.log('[known] ' + (same ? 'same chain, ' + same + ' before' : (other ? 'familiar name on a different chain' : 'new')));
  }
  function exVerifyWords(name) {
    var t = document.getElementById('ex-verify-title'), l = document.getElementById('ex-verify-line');
    if (t) t.textContent = name ? 'Confirm ' + name + ' has this mark' : 'Confirm they have this mark';
    if (l) l.textContent = name ? 'Ask ' + name + ' if this mark is on their screen.' : 'Ask them if this mark is on their screen.';
  }
  // Start screen invite buttons. Interim: they open the existing invite
  // pipe, which carries its own code; unifying it with the Start code is
  // an open question for Michael.
  function exInviteQR() {
    closeExchange();
    setTimeout(function() { openInvite(); }, 150);
  }
  async function exSendInvite() {
    closeExchange();
    openInvite();
    try { await createInvitePipe('single'); } catch(_) {}
    var open = loadOpenPipe();
    if (!open || !open.inviteUrl) return;
    var msg = 'Join me on the Human Exchange Protocol: ' + open.inviteUrl;
    if (navigator.share) { navigator.share({ title: 'Human Exchange Protocol', text: msg }).catch(function() {}); }
    else if (navigator.clipboard) { navigator.clipboard.writeText(open.inviteUrl).then(function() { toast('Invite link copied'); }).catch(function() {}); }
  }

  // === OFFLINE CODES: THREE SCANS, COUNTERSIGNED (v2.146.0, Michael Oct 15, registry Component 1) ===
  // No server reachable: the two phones show each other screens. Scan 1 carries the offer
  // (key, fingerprint, name, terms, a compact chain read, nonce); scan 2 the confirmer's
  // answer (key, fingerprint, nonce, act hash, signature over it); scan 3 the proposer's seal
  // (its signature over the same act hash). The other phone's camera opens the link; the
  // service worker opens the app without a network. Every signature is checked on receipt
  // (hep-core verifyOffer / verifyAnswer / verifySeal), each step is tied to the offer's nonce,
  // and both records carry actHash and counterpartySig exactly as the session path writes them.
  // The witness timestamp comes later through the attestation queue. Nothing here reaches a
  // witness in clear: the code is read by the person across the table (security tenet gate).
  // Honest limits: one phone each, HEP installed on both; an added device is refused until its
  // certificate rides in scan 1; whoever can see a screen can read the terms on it.
  var OFF_KEY = 'hep_offline_pending';
  var exOffActive = false;
  function exOffLoad() { try { return JSON.parse(localStorage.getItem(OFF_KEY) || 'null'); } catch (_) { return null; } }
  function exOffSave(o) { try { if (o) localStorage.setItem(OFF_KEY, JSON.stringify(o)); else localStorage.removeItem(OFF_KEY); } catch (_) {} }
  function exOffUrl(param, payload) { return getAppBase() + '?' + param + '=' + b64Encode(payload); }
  function exOffMyName() { return (state.declarations && state.declarations.name) || ''; }
  function exOffRefuseDevice() {
    if (!state.devicePublicKeyJwk) return false;
    toast('Scan codes work from your first phone for now. On an added device use a server.');
    return true;
  }
  function exOffOpenModal() {
    exFlowActive = true; exOffActive = true;
    showModal('exchange');
    document.getElementById('exchange-header').textContent = 'Exchange by scanning';
    showExStep('rv');
  }
  function exOffHost(html) { var h = document.getElementById('ex-rv'); if (h) h.innerHTML = html; }
  function exOffQR(id, url) { try { var c = document.getElementById(id); if (c) QR.generate(url, c, 260); } catch (e) { console.error('QR gen failed', e); } }
  function exOffQRHTML(id) {
    return '<div class="hs-qr" style="text-align:center"><canvas id="' + id + '-qr"></canvas><br><button class="hs-qr-expand" onclick="event.stopPropagation(); App.showFullQR(\'' + id + '\')"><svg class="icon icon-md"><use href="#icon-expand"/></svg> Make bigger for scanning</button></div>';
  }
  // v2.159.0: the scanner lives inside the app. Found Oct 18 on devices: the phone camera hands a
  // scan link to a browser the OS picks (iOS always; Android 12+ unless the app is a verified link
  // handler, which a Chrome-built PWA cannot be), and that browser does not share the installed
  // app's storage, so it sees no chain. The camera opens here, the code is read here, and the
  // payload takes the same path a link would (state.pendingIncoming, handleIncomingPayload).
  // Decoding: BarcodeDetector where Chrome has it, jsQR (vendor/jsqr.js, bundled, offline)
  // elsewhere; Safari has no BarcodeDetector. Nothing here leaves the phone.
  var _scan = null;
  var SCAN_LABEL = { o1: 'Scan the code on their screen', o2: 'Scan their answer', o3: 'Scan their last code' };
  var SCAN_NUM = { o1: 1, o2: 2, o3: 3 };
  function exScanOpen(expect) {
    if (OFFLINE_SCAN_PARKED) { toast('Exchanging with no connection is not ready yet.'); return; }
    if (_scan) exScanClose();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('This phone cannot open the camera from here.'); return; }
    var wrap = document.createElement('div');
    wrap.id = 'ex-scan';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:5000;background:#000;display:flex;flex-direction:column;';
    wrap.innerHTML = '<video id="ex-scan-v" playsinline muted autoplay style="flex:1;width:100%;min-height:0;object-fit:cover;background:#000"></video>'
      + '<div style="position:absolute;left:0;right:0;top:0;padding:calc(env(safe-area-inset-top,0px) + 16px) 18px 14px;color:#fff;font-size:17px;text-align:center;background:linear-gradient(rgba(0,0,0,.7),rgba(0,0,0,0))">' + esc(SCAN_LABEL[expect] || 'Scan their code') + '</div>'
      + '<div id="ex-scan-msg" style="position:absolute;left:18px;right:18px;bottom:calc(env(safe-area-inset-bottom,0px) + 84px);color:#fff;font-size:15px;text-align:center;opacity:0;transition:opacity .2s"></div>'
      + '<button class="btn" style="position:absolute;left:18px;right:18px;bottom:calc(env(safe-area-inset-bottom,0px) + 18px);width:auto" onclick="App.exScanClose()">Cancel</button>';
    document.body.appendChild(wrap);
    _scan = { expect: expect, wrap: wrap, stream: null, raf: 0, detector: null, canvas: document.createElement('canvas'), busy: false, done: false, lastMsg: 0, last: 0 };
    try { if (window.BarcodeDetector) _scan.detector = new BarcodeDetector({ formats: ['qr_code'] }); } catch (_) { _scan.detector = null; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(function(stream) {
      if (!_scan) { stream.getTracks().forEach(function(t) { t.stop(); }); return; }
      _scan.stream = stream;
      var v = document.getElementById('ex-scan-v');
      v.setAttribute('playsinline', ''); v.muted = true; v.srcObject = stream;
      var pl = v.play(); if (pl && pl.catch) pl.catch(function() {});
      _scan.raf = requestAnimationFrame(exScanTick);
      console.log('[scan] camera open, ' + (_scan.detector ? 'BarcodeDetector' : 'jsQR'));
    }).catch(function(e) {
      console.log('[scan] camera failed: ' + e.name + ' ' + e.message);
      exScanClose();
      toast(e.name === 'NotAllowedError' ? 'The camera was not allowed. Allow it for HEP in your phone settings and try again.' : 'Could not open the camera: ' + e.message);
    });
  }
  function exScanClose() {
    var sc = _scan; _scan = null; if (!sc) return;
    try { if (sc.raf) cancelAnimationFrame(sc.raf); } catch (_) {}
    try { if (sc.stream) sc.stream.getTracks().forEach(function(t) { t.stop(); }); } catch (_) {}
    try { var v = document.getElementById('ex-scan-v'); if (v) v.srcObject = null; } catch (_) {}
    try { sc.wrap.remove(); } catch (_) {}
  }
  function exScanMsg(text) {
    var sc = _scan; if (!sc) return;
    var now = Date.now(); if (now - sc.lastMsg < 2500) return; sc.lastMsg = now;
    var m = document.getElementById('ex-scan-msg'); if (!m) return;
    m.textContent = text; m.style.opacity = '1';
    setTimeout(function() { if (m) m.style.opacity = '0'; }, 2200);
  }
  function exScanTick() {
    var sc = _scan; if (!sc || sc.done) return;
    sc.raf = requestAnimationFrame(exScanTick);
    var now = Date.now(); if (sc.busy || now - sc.last < 150) return; sc.last = now;
    var v = document.getElementById('ex-scan-v'); if (!v || v.readyState < 2 || !v.videoWidth) return;
    if (sc.detector) {
      sc.busy = true;
      sc.detector.detect(v).then(function(codes) { sc.busy = false; if (codes && codes.length) exScanFound(codes[0].rawValue); })
        .catch(function(e) { sc.busy = false; console.log('[scan] detector failed, falling back to jsQR: ' + e.message); sc.detector = null; });
      return;
    }
    if (typeof jsQR !== 'function') { exScanMsg('The code reader did not load. Open the app once with internet, then try again.'); return; }
    var scale = Math.min(1, 1280 / v.videoWidth) // scan 1 is a dense code (about 105 modules a side); jsQR needs about six pixels per module, so sample the full 1280 frame
   , w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale);
    var c = sc.canvas; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    var ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(v, 0, 0, w, h);
    var img = ctx.getImageData(0, 0, w, h);
    var r = null; try { r = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' }); } catch (_) {}
    if (r && r.data) exScanFound(r.data);
  }
  // A code was read. It must be a HEP scan link; the type must be the one this screen waits for.
  function exScanFound(text) {
    var sc = _scan; if (!sc || sc.done) return;
    var type = null, raw = null;
    try {
      var u = new URL(String(text));
      ['o1', 'o2', 'o3'].forEach(function(k) { var v = u.searchParams.get(k); if (v && !type) { type = k; raw = v; } });
    } catch (_) {}
    if (!type) { exScanMsg('That is not a HEP code.'); return; }
    if (type !== sc.expect) { exScanMsg('That is scan ' + SCAN_NUM[type] + ' of 3. This phone needs scan ' + SCAN_NUM[sc.expect] + '.'); return; }
    var payload; try { payload = b64Decode(raw); } catch (_) { exScanMsg('That code could not be read.'); return; }
    sc.done = true; exScanClose();
    state.pendingIncoming = { type: type, payload: payload };
    console.log('[scan] read scan ' + type + ' in the app');
    handleIncomingPayload();
  }
  function exOffTerms(ex, iProvide, other) {
    var kd = exKindDur(ex.category, ex.duration ? formatDuration(ex.duration) : '');
    var h = '<div class="exs-cap">' + (iProvide ? 'You are providing to ' + esc(other || 'them') : esc(other || 'They') + (other ? ' is' : ' are') + ' providing to you') + '</div>';
    h += '<div class="exs-t" style="margin-top:2px">' + esc(ex.description || 'Exchange') + '</div>';
    if (kd) h += '<div class="exs-lab" style="margin-top:4px">' + esc(kd) + '</div>';
    h += '<div style="height:16px"></div>';
    h += '<div class="exs-lab">' + (iProvide ? esc(other || 'They') + (other ? ' gives' : ' give') : 'You give') + '</div>';
    h += '<div class="exs-disp">' + (Number(ex.value) || 0).toLocaleString() + exMarkSVG(16) + '</div>';
    return h;
  }
  function exOffReadLine(r, name) {
    if (!r || !r.n) return '<div class="exs-f">' + esc(name || 'This chain') + ' has no exchanges yet. A new chain reads as new.</div>';
    var since = r.t0 ? new Date(r.t0).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '';
    return '<div class="exs-f">' + esc(name || 'Their chain') + ': ' + r.n + (r.n === 1 ? ' exchange' : ' exchanges') + (since ? ' since ' + esc(since) : '') + ', ' + (r.g || 0) + ' provided, ' + (r.r || 0) + ' received' + (r.p ? ', ' + r.p + ' heartbeats' : '') + '. Not checked by a server; this is what the code says.</div>';
  }
  // The Start door (no trusted witness, no carrier answered).
  function exOffDoorHTML() {
    var h = '<div class="exs-grow"></div>';
    h += '<div class="exs-h" style="text-align:center">No server reached</div>';
    if (OFFLINE_SCAN_PARKED) {
      h += '<div class="exs-m" style="text-align:center">An exchange needs a connection for now: wifi or mobile data on at least one of the two phones. A way to exchange with no connection at all is coming.</div>';
      h += '<div style="height:24px"></div>';
      h += '<button class="btn btn-primary" style="width:100%" onclick="App.exOffRetry()">Try again</button>';
      h += '<button class="exs-quiet" onclick="App.closeExchange()">Not now</button>';
      h += '<div class="exs-grow"></div>';
      return h;
    }
    h += '<div class="exs-m" style="text-align:center">You can still exchange. The two of you scan each other\u2019s screens from inside HEP. The record is kept on both phones and a server stamps it the next time either phone is online.</div>';
    h += '<div style="height:24px"></div>';
    h += '<button class="btn btn-primary" style="width:100%" onclick="App.exOffStart()">Exchange by scanning</button>';
    h += '<button class="btn btn-secondary" style="width:100%; margin-top:10px" onclick="App.exScanOpen(\'o1\')">Scan the code on their screen</button>';
    h += '<button class="exs-quiet" onclick="App.exOffRetry()">Try the servers again</button>';
    h += '<div class="exs-grow"></div>';
    return h;
  }
  function exOffRetry() { closeExchange(); setTimeout(function() { exBeginStart(); }, 120); }
  // Proposer: compose the terms with the ordinary beats, then show scan 1.
  function exOffStart() {
    if (OFFLINE_SCAN_PARKED) { toast('Exchanging with no connection is not ready yet.'); return; }
    if (exOffRefuseDevice()) return;
    var held = exOffLoad();
    if (held) { exOffResume(); return; }
    exFlowActive = true; exOffActive = true;
    exConnectMode = null; sessionRole = 'proposer';
    try { cleanupSession(); } catch (_) {}
    showModal('exchange');
    document.getElementById('exchange-header').textContent = 'Exchange by scanning';
    showExStep('form');
    exBeatsOpen();
  }
  async function exOffOffer(details) {
    var ex = { type: 'exchange', value: details.value, energyState: details.energyState, description: details.description, category: details.category || '', duration: details.duration || 0 };
    var payload = await HCP.offlineOffer(state.publicKeyJwk, state.chain, ex, exOffMyName(), state.privateKey);
    var parsed = await HCP.verifyOffer(payload); // our own code, checked the way the other phone will
    exOffSave({ role: 'proposer', stage: 'offered', nonce: parsed.nonce, o1: payload, ex: ex, at: Date.now() });
    state.pendingProposal = null; try { localStorage.removeItem('hcp_dev_pending_proposal'); } catch (_) {}
    exOffShowOffer();
  }
  function exOffShowOffer() {
    var held = exOffLoad(); if (!held || held.role !== 'proposer' || held.stage !== 'offered') return;
    exOffOpenModal();
    var h = '<div class="exs-cap">Scan 1 of 3</div>';
    h += '<div class="exs-t">They scan this from inside HEP: Exchange, then Scan the code on their screen</div>';
    h += '<div style="height:12px"></div>' + exOffQRHTML('off1');
    h += '<div style="height:12px"></div>';
    h += exOffTerms(held.ex, held.ex.energyState === 'provided', '');
    h += '<div style="height:16px"></div>';
    h += '<div class="exs-f">When they confirm, their phone shows a code. Scan it here and this phone records the exchange.</div>';
    h += '<div class="exs-grow"></div>';
    h += '<button class="btn btn-primary" style="width:100%" onclick="App.exScanOpen(\'o2\')">Scan their answer</button>';
    h += '<button class="btn btn-secondary" style="width:100%; margin-top:10px" onclick="App.exOffClose()">Done for now</button>';
    h += '<button class="exs-quiet" onclick="App.exOffCancel()">Cancel this exchange</button>';
    exOffHost(h);
    exOffQR('off1-qr', exOffUrl('o1', held.o1));
  }
  // Confirmer: scan 1 arrived.
  async function exOffReceive1(payload) {
    if (exOffRefuseDevice()) return;
    var p;
    try { p = await HCP.verifyOffer(payload); } catch (e) { console.log('[offline] offer refused: ' + e.message); toast('That code could not be checked: ' + e.message); return; }
    if (HCP.sameOwner({ fp: state.fingerprint }, { fp: p.fp })) { toast('That code is from this same chain.'); return; }
    var held = exOffLoad();
    if (held && held.role === 'confirmer' && held.nonce === p.nonce) { exOffShowAnswer(); return; } // the same offer scanned twice: show the answer again
    exOffSave({ role: 'confirmer', stage: 'reviewing', nonce: p.nonce, proposerPub: p.pub, proposerFp: p.fp, proposerName: p.name, ex: p.exchange, read: p.read, ts: p.ts, at: Date.now() });
    exOffShowReview();
  }
  function exOffShowReview() {
    var held = exOffLoad(); if (!held || held.role !== 'confirmer' || held.stage !== 'reviewing') return;
    exOffOpenModal(); sessionRole = 'confirmer'; renderIndicator(3, 'confirmer');
    var other = held.proposerName || 'The other person', iProvide = held.ex.energyState === 'received';
    var h = '<div class="exs-cap">Scan 1 of 3 received</div>';
    h += exOffTerms(held.ex, iProvide, other);
    h += '<div style="height:12px"></div>' + exOffReadLine(held.read, held.proposerName ? held.proposerName + '\u2019s chain' : 'Their chain');
    h += '<div style="height:24px"></div>';
    h += '<button class="btn btn-primary" style="width:100%" onclick="App.exOffConfirm()">Confirm</button>';
    h += '<button class="exs-quiet" onclick="App.exOffCancel()">This doesn\u2019t look right</button>';
    h += '<div class="exs-grow"></div>';
    exOffHost(h);
  }
  async function exOffConfirm() {
    var held = exOffLoad(); if (!held || held.role !== 'confirmer' || held.stage !== 'reviewing') return;
    var o1 = { fp: held.proposerFp, nonce: held.nonce, ts: held.ts, exchange: held.ex };
    var a;
    try { a = await HCP.offlineAnswer(state.publicKeyJwk, state.chain, o1, exOffMyName(), state.privateKey); } catch (e) { toast('Could not sign: ' + e.message); return; }
    held.stage = 'answered'; held.o2 = a.payload; held.actHash = a.actHash; held.myFp = state.fingerprint;
    exOffSave(held);
    exOffShowAnswer();
  }
  function exOffShowAnswer() {
    var held = exOffLoad(); if (!held || held.role !== 'confirmer' || held.stage !== 'answered') return;
    exOffOpenModal(); sessionRole = 'confirmer'; renderIndicator(3, 'confirmer');
    var h = '<div class="exs-cap">Scan 2 of 3</div>';
    h += '<div class="exs-t">They scan this from their screen: Scan their answer</div>';
    h += '<div style="height:12px"></div>' + exOffQRHTML('off2');
    h += '<div style="height:12px"></div>';
    h += '<div class="exs-f">Their phone records the exchange and shows one last code. Scan it here and this phone records it too.</div>';
    h += '<div class="exs-grow"></div>';
    h += '<button class="btn btn-primary" style="width:100%" onclick="App.exScanOpen(\'o3\')">Scan their last code</button>';
    h += '<button class="btn btn-secondary" style="width:100%; margin-top:10px" onclick="App.exOffClose()">Done for now</button>';
    h += '<button class="exs-quiet" onclick="App.exOffCancel()">Cancel this exchange</button>';
    exOffHost(h);
    exOffQR('off2-qr', exOffUrl('o2', held.o2));
  }
  // Proposer: scan 2 arrived. Check it, write the record, show the seal.
  async function exOffReceive2(payload) {
    var held = exOffLoad();
    if (held && held.role === 'proposer' && held.stage === 'sealed') { exOffShowSeal(); return; } // the answer scanned again after the record was written: show the seal again, write nothing
    if (!held || held.role !== 'proposer' || held.stage !== 'offered') { toast('Nothing is waiting for this code. Start the exchange again.'); return; }
    var o1 = await HCP.verifyOffer(held.o1);
    var p;
    try { p = await HCP.verifyAnswer(payload, o1, state.fingerprint); } catch (e) { console.log('[offline] answer refused: ' + e.message); toast('That code could not be checked: ' + e.message); return; }
    if (HCP.sameOwner({ fp: state.fingerprint }, { fp: p.fp })) { toast('That code is from this same chain.'); return; }
    var record = await exOffWriteRecord(held.ex, held.ex.energyState, p.fp, p.name, p.actHash, p.actSig, p.pub);
    try { HCP.setClose(record, HCP.CLOSE_WAITING, 2); record.closeRole = 'proposer'; record.closeNonce = held.nonce; save(); } catch (e) { console.log('[offline] close state failed:', e.message); } // v2.158.0: the same ladder as online; final on the spoken code (hop 4)
    var o3 = await HCP.offlineSeal(state.publicKeyJwk, p, state.privateKey);
    exOffSave({ role: 'proposer', stage: 'sealed', nonce: held.nonce, o3: o3, ex: held.ex, other: p.name, recordTs: record.timestamp, at: Date.now() });
    exOffShowSeal();
  }
  function exOffShowSeal() {
    var held = exOffLoad(); if (!held || held.role !== 'proposer' || held.stage !== 'sealed') return;
    exOffOpenModal(); sessionRole = 'proposer'; renderIndicator(4, 'proposer');
    var h = '<div class="exs-cap">Scan 3 of 3</div>';
    h += '<div class="exs-t">Recorded on your phone. They scan this from their screen: Scan their last code</div>';
    h += '<div style="height:12px"></div>' + exOffQRHTML('off3');
    h += '<div style="height:12px"></div>';
    h += exOffTerms(held.ex, held.ex.energyState === 'provided', held.other || '');
    h += '<div class="exs-grow"></div>';
    h += '<button class="btn btn-primary" style="width:100%" onclick="App.exOffShowCode()">They have scanned it</button>';
    exOffHost(h);
    exOffQR('off3-qr', exOffUrl('o3', held.o3));
  }
  // Proposer, hop 4 by voice (Michael, Oct 17): after scan 3 the other phone shows a two-digit code drawn
  // from the record; this phone shows the same; the proposer asks, and Yes makes this record final.
  function exOffRecordFor(held) {
    var fp = held.o3 ? null : null;
    for (var i = state.chain.length - 1; i >= 0; i--) { var r = state.chain[i]; if (r && HCP.isAct(r) && r.closeNonce === held.nonce && r.closeRole === 'proposer') return r; }
    return null;
  }
  async function exOffShowCode() {
    var held = exOffLoad(); if (!held || held.role !== 'proposer' || held.stage !== 'sealed') return;
    var rec = exOffRecordFor(held); if (!rec) { exOffFinish(); return; }
    var code = ''; try { code = await HCP.closeCode(rec.actHash, held.nonce); } catch (_) {}
    if (!code) { exOffFinish(); return; }
    var o = String(held.other || 'them').trim().split(/\s+/)[0] || 'them';
    exOffOpenModal(); sessionRole = 'proposer'; renderIndicator(4, 'proposer');
    var h = '<div class="exs-settle" style="align-items:center; text-align:center">';
    h += '<div style="height:28px"></div>';
    h += '<div class="exs-h">Check with ' + esc(o) + '</div>';
    h += '<div class="exs-body" style="color:var(--text-dim); margin-top:22px">Their phone shows a code once the record is saved. Both phones should show the same one.</div>';
    h += '<div class="exs-code" style="margin-top:18px; font-size:44px; letter-spacing:0.12em">' + esc(code) + '</div>';
    h += '<div class="exs-body" style="margin-top:14px">Does ' + esc(o) + '\u2019s phone show ' + esc(code) + '?</div>';
    h += '<div class="exs-grow"></div>';
    h += '<div class="exs-settle-btns" style="animation:none; flex-direction:column; gap:10px"><button class="btn btn-primary" style="width:100%;" onclick="App.exOffCodeYes()">Yes, it matches</button>'
       + '<button class="btn" style="width:100%;" onclick="App.exOffFinish()">Not now</button></div>';
    h += '</div>';
    exOffHost(h);
  }
  function exOffCodeYes() {
    var held = exOffLoad(); var rec = held && exOffRecordFor(held);
    if (rec) { try { HCP.setClose(rec, HCP.CLOSE_FINAL, 4); rec.closeVoice = true; save(); console.log('[offline] proposer final by voice'); } catch (e) { toast('Could not finish: ' + e.message); return; } }
    exOffSave(null); exOffActive = false; _sessionWritten = true;
    exOffHost(exOffDoneHTML(null));
    try { refreshHome(); } catch (_) {}
  }
  // Confirmer: scan 3 arrived. Check it, write the record.
  async function exOffReceive3(payload) {
    var held = exOffLoad();
    if (!held || held.role !== 'confirmer' || held.stage !== 'answered') { toast('Nothing is waiting for this code.'); return; }
    var p;
    try { p = await HCP.verifySeal(payload, { nonce: held.nonce, proposerFp: held.proposerFp, proposerPub: held.proposerPub, myFp: state.fingerprint, actHash: held.actHash }); } catch (e) { console.log('[offline] seal refused: ' + e.message); toast('That code could not be checked: ' + e.message); return; }
    var myDir = held.ex.energyState === 'provided' ? 'received' : 'provided';
    var rec = await exOffWriteRecord(held.ex, myDir, held.proposerFp, held.proposerName, p.actHash, p.actSig, held.proposerPub);
    var code = '';
    try { HCP.setClose(rec, HCP.CLOSE_FINAL, 3); rec.closeRole = 'confirmer'; rec.closeNonce = held.nonce; save(); code = await HCP.closeCode(rec.actHash, held.nonce); } catch (e) { console.log('[offline] close state failed:', e.message); } // v2.158.0: final on the seal (hop 3), then the code for them
    exOffSave(null);
    exOffOpenModal(); sessionRole = 'confirmer'; renderIndicator(4, 'confirmer');
    _sessionWritten = true;
    exOffHost(exOffDoneHTML(code, held.proposerName));
  }
  function exOffDoneHTML(code, other) {
    var o = String(other || 'them').trim().split(/\s+/)[0] || 'them';
    var h = '<div class="exs-settle" style="align-items:center; text-align:center">';
    h += '<div class="exs-grow"></div>';
    h += '<div class="exs-settle-check"><span class="ring"></span><svg viewBox="0 0 24 24" width="56" height="56"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';
    h += '<div class="exs-settle-t1">Transaction</div>';
    h += '<div class="exs-settle-t2">Recorded</div>';
    h += '<div class="exs-settle-t3">Signed by both of you, on both phones. A server will stamp it when a phone is next online.</div>';
    if (code) h += '<div class="exs-body" style="margin-top:18px">Read this code to ' + esc(o) + '</div><div class="exs-code" style="margin-top:6px; font-size:44px; letter-spacing:0.12em">' + esc(code) + '</div>';
    h += '<div class="exs-grow" style="flex:1.2"></div>';
    h += '<div class="exs-settle-btns"><button class="btn btn-primary" style="width:100%;" onclick="App.exOffFinish()">Done</button></div>';
    h += '</div>';
    return h;
  }
  // One record, the same fields the session path writes, exchangePath qr.
  async function exOffWriteRecord(ex, myDir, cpFp, cpName, actHash, cpSig, cpPub) {
    var record = HCP.createRecord({
      type: 'exchange', value: ex.value, energyState: myDir, counterparty: cpFp, counterpartyName: cpName || undefined,
      description: ex.description, category: ex.category || undefined, duration: ex.duration || undefined,
      actHash: actHash, counterpartySig: cpSig,
    });
    try {
      var snap = await captureSensor();
      if (snap.geo) record.geo = snap.geo;
      if (snap.device) record.device = snap.device;
      if (snap.sensorHash) record.sensorHash = snap.sensorHash;
      record.pohSnapshot = { signalHash: snap.signalHash, networkHash: snap.networkHash, webglHash: snap.webglHash, canvasHash: snap.canvasHash, batteryState: snap.batteryState, capabilityMask: snap.capabilityMask, capturedAt: snap.timestamp };
    } catch (e) { console.log('[sensor] Capture failed:', e.message); }
    record.exchangePath = HCP.EXCHANGE_PATHS.QR;
    record.connectivityAvailable = navigator.onLine;
    try { var ep = await HCP.chainEntropyPrev(state.chain); if (ep) record.entropyPrev = ep; } catch (_) {}
    try { var mr = await HCP.chainMerkleRoot(state.chain); if (mr) record.chainMerkleRoot = mr; } catch (_) {}
    await appendRecord(record);
    save();
    console.log('[offline] record written: ' + myDir + ' ' + ex.value + ' with ' + cpFp + ', countersigned, path qr');
    try { submitWitness(record, cpPub); } catch (e) { console.log('[offline] attestation deferred: ' + e.message); }
    try { refreshHome(); } catch (_) {}
    return record;
  }
  function exOffFinish() { exOffSave(null); exOffActive = false; _sessionWritten = true; closeExchange(); _sessionWritten = false; }
  function exOffClose() { exOffActive = false; closeModal('exchange'); exFlowActive = false; }
  function exOffCancel() { exOffSave(null); exOffActive = false; closeExchange(); toast('Exchange cancelled'); }
  // The Exchange doors show a waiting scan exchange so it can be reshown or dropped.
  function exOffResume() {
    var held = exOffLoad(); if (!held) return;
    if (held.role === 'proposer' && held.stage === 'offered') exOffShowOffer();
    else if (held.role === 'proposer' && held.stage === 'sealed') exOffShowSeal();
    else if (held.role === 'confirmer' && held.stage === 'reviewing') exOffShowReview();
    else if (held.role === 'confirmer' && held.stage === 'answered') exOffShowAnswer();
    else exOffSave(null);
  }
  function exOffWaitingHTML() {
    if (OFFLINE_SCAN_PARKED) return '';
    var held = exOffLoad(); if (!held) return '';
    var what = held.role === 'proposer' ? (held.stage === 'sealed' ? 'Scan 3 is waiting for them' : 'Scan 1 is waiting for them') : (held.stage === 'answered' ? 'Scan 2 is waiting for them' : 'An offer is waiting for you');
    return '<p class="exs-cap" style="text-align:center;margin:18px 0 0">' + esc(what) + ': <button class="exs-quiet" style="display:inline;padding:0;margin:0" onclick="App.rsClose();App.exOffResume()">show it</button></p>';
  }

  // v2.124.0 (Michael, Oct 6, twenty-fifth session): one Exchange tab in the bar. Tapping it asks the one
  // question Start and Join used to answer with two buttons: are you starting, or joining with a code?
  // A moment screen (rule 7): centred, two primary-sized choices with a one-line caption each, X back.
  function exDoorsOpen() {
    var h = atHead('Exchange', true, 'rsClose');
    h += '<div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:14px;padding-bottom:40px;">';
    h += '<button class="btn btn-primary" style="width:100%;margin:0" onclick="App.rsClose();App.exStartProviding()">Start</button>';
    h += '<p class="exs-cap" style="text-align:center;margin:0 0 14px">You will get a code to share with the other person.</p>';
    h += '<button class="btn btn-primary" style="width:100%;margin:0" onclick="App.rsClose();App.exJoinExchange()">Join</button>';
    h += '<p class="exs-cap" style="text-align:center;margin:0">You have a code from the other person.</p>';
    h += exOffWaitingHTML();
    if (state.initialized && !state.devicePublicKeyJwk && !state.chain.some(function(r) { return r.type === HCP.RECORD_TYPE_DEVICE; })) h += '<button class="exs-quiet" style="margin-top:24px;font-size:var(--fs-caption)" onclick="App.rsClose();App.attachOldStart()">Use HEP on another device too</button>';
    h += '</div>';
    rsShow(h, 'exdoors');
  }
  function exStartProviding() {
    exInitiatorRole = 'provider';
    exBeginStart();
  }

  function exStartReceiving() {
    exInitiatorRole = 'receiver';
    exBeginStart();
  }

  // === THE STREET CODE (v2.141.0, ruled by Michael Oct 13) ===
  // A code is STREET + SESSION. The street is the leading letters of a hash of the
  // witness's public key (two today; more as the network grows, the session is always
  // the last four). The starter posts its session on a random live witness it trusts and
  // shows the full code; the joiner reads the street, joins on every known witness on
  // that street at once, and the one that pairs wins. Nothing new leaves the phone: the
  // join itself goes to a few witnesses instead of one, and the street names a server,
  // not a person. A street this phone does not know is looked up through gossip (v2.142.0, below).
  var EX_STREET_LEN = 2;
  var _streetCache = {};
  async function witnessStreet(pubkey, len) {
    len = len || EX_STREET_LEN;
    var k = pubkey + ':' + len; if (_streetCache[k]) return _streetCache[k];
    var h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hep-street1|' + pubkey)));
    var out = ''; for (var i = 0; i < len; i++) out += PAIR_CHARS[h[i] % PAIR_CHARS.length];
    _streetCache[k] = out; return out;
  }
  function exWitnessCandidates() {
    var rep = getServerReputation();
    return getEffectiveTrustSet().filter(function(w) { return w.url && w.pubkey && !(rep[w.url] && rep[w.url].integrity); });
  }
  // The starter's witness: every trusted, unquarantined witness is probed at once (3 s);
  // one of the live ones is chosen at random. Falls back to the configured witness.
  async function exPickStartWitness() {
    var cands = exWitnessCandidates();
    var probes = cands.map(function(w) {
      return serverFetch(w.url + '/status', { signal: AbortSignal.timeout(3000) }).then(function(r) { return r.ok ? w : null; }).catch(function() { return null; });
    });
    var live = (await Promise.all(probes)).filter(Boolean);
    if (live.length === 0) {
      // v2.143.0: no trusted witness answered; start on a saved carrier (it carries, never signs).
      var cs = carriersPick().slice(0, 16), proved = await Promise.all(cs.map(carrierProves));
      var c = null; for (var ci = 0; ci < cs.length; ci++) { if (proved[ci]) { c = cs[ci]; break; } }
      if (c) { c.street = await witnessStreet(c.pubkey); console.log('[street] no trusted witness answered; starting on saved carrier ' + c.url + ' (street ' + c.street + ')'); return c; }
      console.log('[street] no witness answered; using the configured one'); return null;
    }
    var pick = live[crypto.getRandomValues(new Uint8Array(1))[0] % live.length];
    pick.street = await witnessStreet(pick.pubkey);
    console.log('[street] ' + live.length + ' live of ' + cands.length + '; starting on ' + pick.url + ' (street ' + pick.street + ')');
    return pick;
  }
  // The joiner's bundle: every known witness whose street starts with the typed street
  // (a shorter local list still matches on its leading letters).
  async function exStreetBundle(street) {
    var cands = exWitnessCandidates(), out = [];
    for (var i = 0; i < cands.length; i++) {
      var st = await witnessStreet(cands[i].pubkey, Math.max(street.length, EX_STREET_LEN));
      if (st.indexOf(street) === 0 || street.indexOf(st) === 0) out.push(cands[i].url);
    }
    if (out.length === 0) out = await carrierStreetBundle(street);
    if (out.length === 0) out = await gossipStreetBundle(street);
    return out;
  }
  // v2.143.0: a typed street that no trusted witness matches is checked against the saved
  // carriers next; a match must prove its key at /status before the phone joins through it.
  async function carrierStreetBundle(street) {
    var cs = carriersPick(), m = [];
    for (var i = 0; i < cs.length; i++) {
      var st = await witnessStreet(cs[i].pubkey, Math.max(street.length, EX_STREET_LEN));
      if (st.indexOf(street) === 0 || street.indexOf(st) === 0) m.push(cs[i]);
    }
    var ok = await Promise.all(m.map(carrierProves));
    var out = m.filter(function(c, k) { return ok[k]; }).map(function(c) { return c.url; });
    if (m.length) console.log('[carriers] street ' + street + ': ' + m.length + ' saved match(es), ' + out.length + ' proved their key');
    return out;
  }

  // === THE GOSSIP STREET LOOKUP (v2.142.0, Michael Oct 14) ===
  // When a typed street matches no witness this phone knows, the phone asks the witnesses
  // it trusts for their signed peer lists (/peers?signed=1), checks each list's signature
  // against that witness's own key, and looks for the street among the peers. A matching
  // peer must then answer /status with the key it was announced under. A learned witness
  // carries this one join only: it is never added to the trust set, never stored, never
  // attests (attestation goes to a trusted witness), and faces every handshake check
  // (signed session keys, the mark, signed sealed snapshots, quarantine on failure).
  // Usable peers: a name on port 443 (https). Loopback only when the app itself runs on
  // loopback (the headless harness), so a hostile peer list cannot make a real phone probe
  // ports on its own machine. Bare IPs and other ports cannot be called from an https page.
  // Security tenet gate: /peers and /status carry no body and nothing about the person.
  // A replayed old list is harmless: its peers still have to prove their key at /status.
  var GOSSIP_TTL_MS = 10 * 60 * 1000, _gossipPeers = null, _gossipAt = 0;
  function gossipPeerUrl(ep) {
    if (!ep || typeof ep.host !== 'string' || !Number.isInteger(ep.port)) return null;
    var h = ep.host.trim().toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1') {
      var here = (typeof location !== 'undefined' && location.hostname) || '';
      return (here === 'localhost' || here === '127.0.0.1') ? 'http://' + h + ':' + ep.port : null;
    }
    if (ep.port !== 443) return null;
    if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(h) || /^[0-9.]+$/.test(h)) return null;
    return 'https://' + h;
  }
  async function gossipLearn(srcOverride) {
    if (!srcOverride && _gossipPeers && Date.now() - _gossipAt < GOSSIP_TTL_MS) return _gossipPeers;
    var sources = srcOverride || exWitnessCandidates(), rep = getServerReputation(), known = {};
    getEffectiveTrustSet().forEach(function(w) { if (w.pubkey) known[String(w.pubkey).toLowerCase()] = true; });
    // null = the source did not answer or failed its signature; [] = it answered with no peers.
    var lists = await Promise.all(sources.map(function(w) {
      return serverFetch(w.url + '/peers?signed=1', { signal: AbortSignal.timeout(4000) })
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(async function(d) {
          if (!d || typeof d.signature !== 'string' || !Array.isArray(d.peers)) return null;
          if (String(d.server_pubkey || '').toLowerCase() !== String(w.pubkey).toLowerCase()) return null;
          if (!(await HCP.verifyWitnessPayload(d, w.pubkey))) { console.warn('[gossip] signature failed on the peer list from ' + w.url); return null; }
          return d.peers;
        }).catch(function() { return null; });
    }));
    // v2.143.0: no trusted witness answered, so ask the saved carriers for their lists instead.
    if (!srcOverride && lists.every(function(l) { return l === null; })) {
      var cs = carriersPick().slice(0, CARRIER_PER_SOURCE);
      if (cs.length) { console.log('[carriers] no trusted witness answered; asking ' + cs.length + ' saved carrier(s) for peers'); return gossipLearn(cs); }
    }
    var out = [], seen = {};
    lists.forEach(function(peers, k) {
      var mine = [];
      (peers || []).forEach(function(p) {
        var pk = (p && typeof p.pubkey === 'string') ? p.pubkey.toLowerCase() : '';
        if (!/^[0-9a-f]{64}$/.test(pk) || known[pk]) return;
        var u = gossipPeerUrl(p.endpoint);
        if (!u || (rep[u] && rep[u].integrity)) return;
        mine.push({ url: u, pubkey: pk });
        if (!seen[pk]) { seen[pk] = true; out.push({ url: u, pubkey: pk }); }
      });
      if (mine.length) carriersAdd(sources[k].url, mine);
    });
    console.log('[gossip] ' + out.length + ' usable peer(s) learned from ' + sources.length + ' ' + (srcOverride ? 'saved carrier(s)' : 'trusted witness(es)'));
    if (!srcOverride) { _gossipPeers = out; _gossipAt = Date.now(); }
    return out;
  }

  // === THE SAVED CARRIER LIST (v2.143.0; shape ruled Oct 14, flood defenses ruled Oct 15) ===
  // Witnesses learned from the signed peer lists are saved on this phone as CARRIERS: they
  // can pair two phones and relay sealed packets, and they never sign. Attestation stays with
  // the trusted set (seeds and hand-added): submitWitnessOnce uses the configured witness and
  // retryPendingAttestations walks only getEffectiveTrustSet(). Carriers are used only when no
  // trusted witness answers. Flood defenses (fixed numbers, so instance count stops mattering):
  // at most CARRIER_PER_SOURCE from any one source; grouped by owner (registrable domain), at
  // most CARRIER_PER_GROUP per group, a free name service counts as one owner with
  // CARRIER_PER_FREE; two tiers, heard-of and worked (completed a verified handshake), and
  // heard-of never evicts worked; a fixed table; a newcomer replaces a random heard-of entry of
  // its own group (or, when the table is full, of the largest group); picking is random across
  // groups, worked first, then older; never newest first. Limit: a web page cannot see a
  // server's IP, so grouping is by name. Invisible to the person; Settings shows one count.
  // Security tenet gate: all of this lives on the phone; /peers and /status carry no body.
  var CARRIERS_KEY = 'hep_carriers' + ((typeof location !== 'undefined' && /\/dev\//.test(location.pathname)) ? '_dev' : '');
  var CARRIERS_REFRESH_KEY = CARRIERS_KEY + '_at';
  var CARRIER_MAX = 64, CARRIER_PER_SOURCE = 8, CARRIER_PER_GROUP = 2, CARRIER_PER_FREE = 4;
  var CARRIER_STALE_MS = 14 * 24 * 3600 * 1000, CARRIER_REFRESH_MS = 6 * 3600 * 1000;
  var CARRIER_FREE_NAMES = ['duckdns.org', 'ddns.net', 'no-ip.org', 'no-ip.com', 'noip.me', 'hopto.org', 'zapto.org', 'sytes.net', 'servebeer.com', 'afraid.org', 'mooo.com', 'dynu.net', 'dynv6.net', 'freeddns.org', 'nip.io', 'sslip.io', 'ngrok.io', 'ngrok-free.app', 'ngrok.app', 'trycloudflare.com', 'loca.lt', 'serveo.net', 'github.io', 'netlify.app', 'vercel.app', 'pages.dev', 'workers.dev', 'herokuapp.com', 'onrender.com', 'fly.dev', 'glitch.me', 'repl.co', 'replit.dev', 'deno.dev', 'tailscale.net', 'ts.net'];
  var CARRIER_TWO_LEVEL = ['co.uk', 'org.uk', 'ac.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'co.in', 'net.in', 'org.in', 'firm.in', 'co.jp', 'ne.jp', 'or.jp', 'com.br', 'co.nz', 'co.za', 'com.mx', 'com.ar', 'com.cn', 'com.tw', 'co.kr', 'com.sg', 'com.tr', 'com.hk', 'co.id', 'com.my', 'com.ph', 'com.ng', 'co.ke', 'com.pk', 'com.bd', 'com.np', 'com.co', 'com.pe', 'com.ve', 'com.ua', 'com.eg', 'co.il', 'co.th', 'com.vn'];
  function carrierGroup(url) {
    var host = ''; try { host = new URL(url).hostname.toLowerCase(); } catch (e) { return { g: 'bad:' + url, cap: 1 }; }
    for (var i = 0; i < CARRIER_FREE_NAMES.length; i++) {
      var f = CARRIER_FREE_NAMES[i];
      if (host === f || host.slice(-(f.length + 1)) === '.' + f) return { g: 'free:' + f, cap: CARRIER_PER_FREE };
    }
    var lab = host.split('.'), two = lab.slice(-2).join('.');
    var owner = (lab.length >= 3 && CARRIER_TWO_LEVEL.indexOf(two) >= 0) ? lab.slice(-3).join('.') : two;
    return { g: owner, cap: CARRIER_PER_GROUP };
  }
  function carriersLoad() {
    try { var a = JSON.parse(localStorage.getItem(CARRIERS_KEY) || '[]'); return Array.isArray(a) ? a.filter(function(c) { return c && c.url && c.pubkey; }) : []; } catch (e) { return []; }
  }
  function carriersSave(list) { try { localStorage.setItem(CARRIERS_KEY, JSON.stringify(list)); } catch (e) {} }
  function carrierRand(n) { return n > 0 ? crypto.getRandomValues(new Uint32Array(1))[0] % n : 0; }
  function carrierShuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = carrierRand(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function carriersAdd(sourceUrl, peers) {
    var now = Date.now(), list = carriersLoad(), trusted = {}, added = 0, swapped = 0;
    getEffectiveTrustSet().forEach(function(w) { if (w.pubkey) trusted[String(w.pubkey).toLowerCase()] = true; });
    // Heard-of entries nobody has repeated for two weeks age out; worked entries stay.
    list = list.filter(function(c) { return c.worked || now - (c.heard || c.seen || 0) < CARRIER_STALE_MS; });
    var src = ''; try { src = new URL(sourceUrl).host; } catch (e) { src = String(sourceUrl); }
    // The source controls the order of its own list, so shuffle before taking any.
    carrierShuffle(peers.slice()).forEach(function(p) {
      if (trusted[p.pubkey]) return;
      var have = null;
      for (var i = 0; i < list.length; i++) { if (list[i].pubkey === p.pubkey) { have = list[i]; break; } }
      if (have) { have.heard = now; return; } // repeated by someone: still alive; first URL kept
      if (list.filter(function(c) { return c.src === src; }).length >= CARRIER_PER_SOURCE) return;
      var grp = carrierGroup(p.url), inGroup = list.filter(function(c) { return c.g === grp.g; });
      var entry = { url: p.url, pubkey: p.pubkey, src: src, g: grp.g, seen: now, heard: now, worked: 0 };
      if (inGroup.length >= grp.cap || list.length >= CARRIER_MAX) {
        var pool = inGroup.length >= grp.cap ? inGroup : null;
        if (!pool) { // table full: take from the largest group
          var counts = {}, big = null;
          list.forEach(function(c) { counts[c.g] = (counts[c.g] || 0) + 1; });
          Object.keys(counts).forEach(function(g) { if (!big || counts[g] > counts[big]) big = g; });
          pool = list.filter(function(c) { return c.g === big; });
        }
        var heardOnly = pool.filter(function(c) { return !c.worked; });
        if (!heardOnly.length) return; // heard-of never evicts worked
        var out = heardOnly[carrierRand(heardOnly.length)];
        list.splice(list.indexOf(out), 1); swapped++;
      } else added++;
      list.push(entry);
    });
    carriersSave(list);
    if (added || swapped) console.log('[carriers] from ' + src + ': ' + added + ' new, ' + swapped + ' swapped within a full group; ' + list.length + ' carrier(s) on this phone');
  }
  // One per group, groups in random order with worked groups first; within a group worked
  // first, then the oldest. Quarantined servers are skipped.
  function carriersPick() {
    var rep = getServerReputation(), groups = {};
    carriersLoad().forEach(function(c) { if (!(rep[c.url] && rep[c.url].integrity)) (groups[c.g] = groups[c.g] || []).push(c); });
    var picks = Object.keys(groups).map(function(g) {
      return groups[g].sort(function(a, b) { return (b.worked ? 1 : 0) - (a.worked ? 1 : 0) || (a.seen || 0) - (b.seen || 0); })[0];
    });
    var worked = carrierShuffle(picks.filter(function(c) { return c.worked; }));
    var heard = carrierShuffle(picks.filter(function(c) { return !c.worked; }));
    return worked.concat(heard).map(function(c) { return { url: c.url, pubkey: c.pubkey }; });
  }
  async function carrierProves(c) {
    try {
      var r = await serverFetch(c.url + '/status', { signal: AbortSignal.timeout(3000) });
      if (!r.ok) return false;
      var d = await r.json();
      return !!(d && typeof d.server_pubkey === 'string' && d.server_pubkey.trim().toLowerCase() === c.pubkey);
    } catch (e) { return false; }
  }
  function carrierMarkWorked(url) {
    if (!url) return;
    var list = carriersLoad(), hit = false, now = Date.now();
    list.forEach(function(c) { if (c.url === url) { c.worked = now; c.heard = now; hit = true; } });
    if (hit) { carriersSave(list); console.log('[carriers] ' + url + ' paired an exchange; kept as worked'); }
  }
  function carriersCount() { return carriersLoad().length; }
  async function carriersRefresh(force) {
    try {
      var last = +(localStorage.getItem(CARRIERS_REFRESH_KEY) || 0);
      if (!force && Date.now() - last < CARRIER_REFRESH_MS) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      localStorage.setItem(CARRIERS_REFRESH_KEY, String(Date.now()));
      _gossipPeers = null; await gossipLearn();
    } catch (e) { console.log('[carriers] refresh failed:', e.message); }
  }
  async function gossipStreetBundle(street) {
    var learned = await gossipLearn(), matches = [];
    for (var i = 0; i < learned.length; i++) {
      var st = await witnessStreet(learned[i].pubkey, Math.max(street.length, EX_STREET_LEN));
      if (st.indexOf(street) === 0 || street.indexOf(st) === 0) matches.push(learned[i]);
    }
    var ok = await Promise.all(matches.map(function(c) {
      return serverFetch(c.url + '/status', { signal: AbortSignal.timeout(3000) })
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(function(d) { return !!(d && typeof d.server_pubkey === 'string' && d.server_pubkey.trim().toLowerCase() === c.pubkey); })
        .catch(function() { return false; });
    }));
    var out = matches.filter(function(c, k) { return ok[k]; }).map(function(c) { return c.url; });
    console.log('[gossip] street ' + street + ': ' + matches.length + ' learned match(es), ' + out.length + ' proved their key');
    return out;
  }
  var sessionStreet = '';
  function exCodeHtml(street, code) {
    return '<div class="exs-code">' + (street ? '<span style="color:var(--text-dim)">' + esc(street) + '</span>&thinsp;&thinsp;' : '') + esc(code) + '</div>';
  }

  async function exBeginStart() {
    var url = getWitnessUrl();
    if (!url) { openCooperate(); return; }

    exFlowActive = true;
    exConnectMode = 'start';
    cleanupSession();
    // Set the role provisionally so the indicator renders in the
    // proposer's green from the moment Connect appears. The
    // authoritative role assignment still happens in exOnConnected
    // once partner data is exchanged; this just keeps the indicator
    // honest during the wait-for-partner phase.
    sessionRole = 'proposer';
    showModal('exchange');
    document.getElementById('exchange-header').textContent = 'New exchange';
    showExStep('connect');

    // Generate the visible code
    var bytes = crypto.getRandomValues(new Uint8Array(4));
    sessionCode = Array.from(bytes).map(b => PAIR_CHARS[b % PAIR_CHARS.length]).join('');
    sessionTheirCode = deriveJoinCode(sessionCode);

    // v2.141.0: the street. Pick a live witness first; the code screen waits for it.
    document.getElementById('ex-connect-content').innerHTML = '<div class="exs-grow"></div><div class="exs-wait" style="justify-content:center"><i></i><span>Finding a server</span></div><div class="exs-grow"></div>';
    var picked = null;
    try { picked = await exPickStartWitness(); } catch (e) { console.log('[street] pick failed:', e.message); }
    if (!exFlowActive || exConnectMode !== 'start') return; // left while probing
    // v2.146.0 (Michael, Oct 15): no trusted witness and no carrier answered. Offer the codes
    // instead of starting on a server nobody reached (the old fallback posted anyway and waited).
    if (!picked) { showExStep('rv'); document.getElementById('exchange-header').textContent = 'New exchange'; exOffHost(exOffDoorHTML()); return; }
    sessionWitnessUrl = picked ? picked.url : null;
    sessionStreet = picked ? picked.street : '';

    // Start (ruled Oct 2, tenth session): centered, "Your code", the
    // code at display size, the pulsing wait, and two invite buttons for
    // someone not in the room. X top right leaves (first screen).
    var html = '<div class="exs-h" style="text-align:center;">Your code</div>';
    html += '<div style="height:40px"></div>';
    html += exCodeHtml(sessionStreet, sessionCode);
    html += '<div style="height:30px"></div>';
    html += '<div class="exs-wait"><i></i><span>Waiting for them to join</span></div>';
    html += '<div class="exs-grow"></div>';
    html += '<button class="btn btn-secondary" style="width:100%;" onclick="App.exInviteQR()">Invite QR</button>';
    html += '<button class="btn btn-secondary" style="width:100%; margin-top:8px;" onclick="App.exSendInvite()">Send invite</button>';
    document.getElementById('ex-connect-content').innerHTML = html;

    // Post to server immediately
    exPostJoin(sessionCode, sessionTheirCode);
  }

  function startCooperateFlow() {
    // Legacy entry — redirect to providing by default
    exStartProviding();
  }

  function exSwitchToJoin() {
    // Stop polling for the code we generated, switch to join mode
    exStopConnectPoll();
    cleanupSession();
    // Close and reopen as joiner
    closeModal('exchange');
    setTimeout(function() { exJoinExchange(); }, 100);
  }

  function exJoinExchange() {
    var url = getWitnessUrl();
    if (!url) { openCooperate(); return; }

    exFlowActive = true;
    exConnectMode = 'join';
    exInitiatorRole = null; // joiner — role determined by partner
    cleanupSession();
    // Set the role provisionally so the indicator renders in
    // confirmer-blue from the moment the Join screen appears.
    // exOnConnected will reaffirm or overwrite based on the
    // partner's announced role; this just keeps the indicator
    // correct during the code-entry phase.
    sessionRole = 'confirmer';
    showModal('exchange');
    document.getElementById('exchange-header').textContent = 'New exchange';
    showExStep('connect');

    // Screen 2, joiner side (ruled Oct 1): four cells. The real input
    // sits invisibly over the cells so the keyboard opens on tap; the
    // fourth character connects by itself, no Connect button. "Scan
    // their code instead" (ruled Oct 1) is the in-app scanner, v2.159.0.
    var html = '<div class="exs-h" style="text-align:center;">Join</div>';
    html += '<div class="exs-m" style="text-align:center;">The six characters on their screen.</div>';
    html += '<div style="height:30px"></div>';
    html += '<div class="exs-cells six" id="ex-join-cells">';
    for (var ci = 0; ci < 6; ci++) html += '<div class="exs-cell empty' + (ci < EX_STREET_LEN ? ' street' : '') + '" id="ex-join-cell-' + ci + '">&middot;</div>';
    html += '<input type="text" id="ex-join-code" maxlength="6" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" inputmode="text" oninput="App.exCodeInput(this)" aria-label="Their code">';
    html += '</div>';
    html += '<div id="ex-join-status" style="display:none; margin-top:22px;"></div>';
    html += '<button class="btn btn-primary" id="ex-join-btn" style="display:none;" onclick="App.exConnect()">Connect</button>';
    html += '<div class="exs-grow"></div>';
    if (!OFFLINE_SCAN_PARKED) html += '<button class="exs-quiet" onclick="App.exScanOpen(\'o1\')">Their screen shows a square code? Scan it instead</button>';
    document.getElementById('ex-connect-content').innerHTML = html;
    setTimeout(function() {
      var inp = document.getElementById('ex-join-code');
      if (inp) inp.focus();
    }, 100);
  }

  function exCodeInput(el) {
    el.value = el.value.toUpperCase().replace(/[^ACDEFGHJKMNPQRTUVWXYZ]/g, '').substring(0, 6);
    // Paint the six cells; the sixth character connects by itself. A four-letter code
    // (an older app's) connects through the Connect button on the configured witness.
    for (var i = 0; i < 6; i++) {
      var cell = document.getElementById('ex-join-cell-' + i);
      if (!cell) continue;
      var ch = el.value.charAt(i);
      cell.textContent = ch || '\u00b7';
      cell.classList.toggle('empty', !ch);
      cell.classList.toggle('on', i === el.value.length || (i === 5 && el.value.length === 6));
    }
    var btn = document.getElementById('ex-join-btn'); if (btn) btn.style.display = (el.value.length === 4) ? '' : 'none';
    if (el.value.length === 6 && !el._exConnecting) {
      el._exConnecting = true;
      exConnect().finally(function() { el._exConnecting = false; });
    }
  }

  async function exConnect() {
    // Joiner path: they typed the starter's code
    var btn = document.getElementById('ex-join-btn');
    if (btn) { btn.textContent = 'Connecting...'; btn.disabled = true; }

    var rawVal = (document.getElementById('ex-join-code') || {}).value;
    var typed = (rawVal || '').trim().toUpperCase();
    if (!typed || (typed.length !== 4 && typed.length !== 6)) {
      toast('Enter the code on their screen');
      if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
      return;
    }
    // v2.141.0: the last four letters are the session, anything before is the street.
    var starterCode = typed.slice(-4), street = typed.slice(0, -4), bundle;
    if (street) {
      bundle = await exStreetBundle(street);
      if (bundle.length === 0) {
        toast('No server known for that code. Ask them to start again.');
        if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
        exJoinWrongCode();
        return;
      }
    } else {
      bundle = [getWitnessUrl()]; // an older app's four-letter code meets on the configured witness
    }

    // Joiner's my_code is derived from the starter's code
    sessionCode = deriveJoinCode(starterCode);
    sessionTheirCode = starterCode;
    sessionStreet = street;

    await exPostJoin(sessionCode, sessionTheirCode, bundle);
  }

  async function exPostJoin(myCode, theirCode, bundle) {
    try {
      // v2.141.0: the joiner posts the same join to every witness on the street at once;
      // the first that already holds the starter wins and becomes the session witness.
      // The starter posts to the witness it picked. Leftover joins expire in ten minutes.
      bundle = (bundle && bundle.length) ? bundle : [getSessionWitnessUrl()];
      var url = bundle[0];
      if (!url) { toast('No server available'); return; }

      var joinPayload = await sessJoinBody(myCode, theirCode, state.fingerprint, mySigningKeyJwk(), state.privateKeyJwk, true);
      // v2.134.0 (security tenet gate): the role (who is giving) never goes to the witness.
      // It travels sealed in the snapshot as _role; the joiner reads it there.
      console.log('[ex-flow] Posting to /session/join:', JSON.stringify({
        my_code: myCode, their_code: theirCode,
        fingerprint: (state.fingerprint || '').substring(0, 16) + '...',
        has_pubkey: !!mySigningKeyJwk(), device_key: !!state.devicePublicKeyJwk,
      }));

      var resp = null;
      if (bundle.length > 1) {
        var results = await Promise.all(bundle.map(function(u) {
          return serverFetch(u + '/session/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(joinPayload), signal: AbortSignal.timeout(8000) })
            .then(function(r) { return r.ok ? r.clone().json().then(function(j) { return { u: u, r: r, j: j }; }) : { u: u, r: r, j: null }; })
            .catch(function() { return { u: u, r: null, j: null }; });
        }));
        var hit = results.filter(function(x) { return x.j && x.j.connected; })[0] || results.filter(function(x) { return x.r && x.r.ok; })[0] || results[0];
        url = hit.u; resp = hit.r;
        console.log('[street] joined ' + bundle.length + ' witnesses on ' + sessionStreet + '; ' + (hit.j && hit.j.connected ? 'paired on ' : 'none paired, polling ') + url);
        if (!resp) { toast('No server answered. Try again.'); if (exConnectMode === 'join') { var b0 = document.getElementById('ex-join-btn'); if (b0) { b0.textContent = 'Connect'; b0.disabled = false; } } return; }
      } else {
        resp = await serverFetch(url + '/session/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(joinPayload),
        });
      }
      sessionWitnessUrl = url;

      if (!resp.ok) {
        var errBody = '';
        try { errBody = await resp.text(); } catch(e2) {}
        console.error('[ex-flow] Server returned ' + resp.status + ':', errBody);
        toast('Server error (' + resp.status + '): ' + (errBody || 'unknown'));
        if (exConnectMode === 'join') {
          var btn = document.getElementById('ex-join-btn');
          if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
        }
        return;
      }

      var data = await resp.json();

      if (data.connected && exOnConnectData(data)) {
        // handled: either moved on, or revealed and polling for the other key
      } else if (!data.connected) {
        // Show waiting and poll
        if (exConnectMode === 'join') {
          var statusEl = document.getElementById('ex-join-status');
          if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.innerHTML = '<div class="exs-wait"><i></i><span>Connecting</span></div>';
          }
          var btn = document.getElementById('ex-join-btn');
          if (btn) btn.style.display = 'none';
        }
        exStartConnectPoll();
        sessionSetState('awaiting_connection');
        // A wrong Join code (ruled Oct 2): the starter registers before
        // anyone can read the code, so a code that finds no one within a
        // short grace is wrong. Shake, clear, stay on Join.
        if (exConnectMode === 'join') {
          clearTimeout(_exJoinCheck);
          _exJoinCheck = setTimeout(exJoinWrongCode, EX_JOIN_GRACE_MS);
        }
      }
    } catch(e) {
      console.error('[ex-flow] Connect error:', e);
      toast('Error: ' + e.message);
      if (exConnectMode === 'join') {
        var btn = document.getElementById('ex-join-btn');
        if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
      }
    }
  }

  let exConnectPollTimer = null;

  // v2.140.0: a connected answer on the exchange path. Older app on the other side
  // (no commitment): stop, ask for an update, blame no witness. Committed but not yet
  // revealed: send our reveal (once) and keep polling. Both in: establish the session.
  // Returns true when the poll should keep going or has moved on.
  var _exRevealOnce = false, _exWaitT0 = 0;
  var EX_REVEAL_STALL_MS = 30000; // a committed partner whose key never arrives: end it, blame no one
  function exOnConnectData(data) {
    var stage = sessPartnerStage(data.partner);
    if (stage === 'older') { exStopConnectPoll(); sessionViolation('session: no session key', sessFailMsg({ old: true })); return true; }
    sessionPartner = data.partner;
    if (stage === 'waiting') {
      if (!_exRevealOnce) { _exRevealOnce = true; _exWaitT0 = Date.now(); sessReveal(sessionCode); }
      else if (Date.now() - _exWaitT0 > EX_REVEAL_STALL_MS) { exStopConnectPoll(); sessionViolation('session stalled: key never revealed', 'The other phone did not finish connecting. Nothing was shared. Try again.'); return true; }
      if (!exConnectPollTimer) exStartConnectPoll();
      return true;
    }
    exStopConnectPoll();
    if (!_exRevealOnce) { _exRevealOnce = true; sessReveal(sessionCode); }
    logPartnerBinding(data.partner);
    exOnConnected();
    return true;
  }
  function exStartConnectPoll() {
    exStopConnectPoll();
    const url = getSessionWitnessUrl();
    if (!url || !sessionCode) return;

    let attempts = 0;
    exConnectPollTimer = setInterval(async () => {
      attempts++;
      if (attempts > 120) { exStopConnectPoll(); return; }
      try {
        const resp = await serverFetch(url + '/session/' + sessionCode);
        if (!resp.ok) return;
        const rawText = await resp.text();
        var data;
        try { data = JSON.parse(rawText); } catch(pe) { sessionViolation('invalid_json'); return; }
        var validation = sessionValidateResponse(data, rawText.length);
        if (!validation.valid) { sessionViolation(validation.reason); return; }
        if (data.connected && data.partner) exOnConnectData(data);
      } catch(e) {}
    }, 3000);

    // Immediate check
    setTimeout(async () => {
      try {
        const resp = await serverFetch(url + '/session/' + sessionCode);
        if (!resp.ok) return;
        const rawText = await resp.text();
        var data;
        try { data = JSON.parse(rawText); } catch(pe) { sessionViolation('invalid_json'); return; }
        var validation = sessionValidateResponse(data, rawText.length);
        if (!validation.valid) { sessionViolation(validation.reason); return; }
        if (data.connected && data.partner) exOnConnectData(data);
      } catch(e) {}
    }, 1500);
  }

  function exStopConnectPoll() {
    if (exConnectPollTimer) { clearInterval(exConnectPollTimer); exConnectPollTimer = null; }
  }

  // v2.126.0 (Michael, Oct 6 walk; registry C2 connecting state): between the code and the mark,
  // the lock and "Setting up a secure connection"; "Secure connection open" only once the key
  // agreement has finished on this phone, then the mark. Display only, nothing awaited here.
  var _exConnT0 = 0;
  function exShowConnecting(open) {
    var el = document.getElementById('ex-connect-content'); if (!el) return;
    var h = '<div class="exs-grow"></div><div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:16px;">';
    h += '<div style="width:72px;height:72px;border-radius:50%;background:' + (open ? 'var(--green)' : 'var(--surface-2, var(--border))') + ';display:flex;align-items:center;justify-content:center;transition:background .3s;' + (open ? '' : 'animation:pulse 1.5s infinite;') + '"><svg class="icon" width="30" height="30" style="color:' + (open ? '#fff' : 'var(--text-dim)') + '"><use href="#icon-lock"/></svg></div>';
    h += '<div class="exs-h">' + (open ? 'Secure connection open' : 'Setting up a secure connection') + '</div>';
    h += '<div class="exs-m">' + (open ? 'Next, check you both see the same mark.' : 'Between the two of you, for this exchange.') + '</div>';
    h += '</div><div class="exs-grow"></div>';
    el.innerHTML = h;
    showExStep('connect');
  }
  function exShowVerifyAfterConnect() {
    // Honest: only say open if the key agreement actually produced a key.
    if (!sessionSharedKey) { showExStep('verify'); return; }
    var wait = Math.max(0, 900 - (Date.now() - _exConnT0));
    setTimeout(function() {
      if (!sessionPartner) return;
      exShowConnecting(true);
      setTimeout(function() { if (sessionPartner) showExStep('verify'); }, 900);
    }, wait);
  }

  async function exOnConnected() {
    clearTimeout(_exJoinCheck); _exJoinCheck = null;
    if (!sessionPartner || sessionPartner._self) return;
    try { exKnownLine(null); } catch (_) {}
    sessionSetState('connected');
    _exConnT0 = Date.now(); try { exShowConnecting(false); } catch(_) {}
    // The pipe exists from here, so listen for the other side ending it
    // from here too, not only once Verify is confirmed (ruled Oct 2).
    try { exPresenceStart(); } catch(_) {}

    // v2.137.0: signed fresh session key, transcript-bound channel, binding checked.
    if (!sessionSharedKey) {
      try {
        var est = await sessEstablish(sessionCode, sessionPartner, false);
        if (!est.ok) { console.log('[ex-flow] session refused: ' + est.reason); sessionViolation('session: ' + est.reason, sessFailMsg(est)); return; }
        sessionSharedKey = est.key; sessionSid = est.sid; sessionPartner._verified = est.verified;
      } catch(ek) { console.log('[ex-flow] session key failed:', ek.message); sessionViolation('session: ' + ek.message, sessFailMsg(null)); return; }
    }
    try { carrierMarkWorked(sessionWitnessUrl); } catch (_) {} // v2.143.0: a carrier that carried a verified handshake is kept
    _closeSas = false; _closeHeld = null; _closeWrapping = false; closeListenStart(); // v2.157.0: a receipt from a reconnect may arrive on this pipe

    // Build our snapshot extras once; it is sent only once the partner's key is verified.
    if (!sessionPartner._extras && sessionSharedKey) {
      // Build ex-flow extras: role, device reality, service pricing
      var extras = {};
      if (exInitiatorRole) extras._role = exInitiatorRole;
      // Device reality summary
      var pohCount = 0, hasGeo = 0, hasSensor = 0, hasDevice = 0;
      state.chain.forEach(function(r) {
        if (r.pohSnapshot) pohCount++;
        if (r.geo) hasGeo++;
        if (r.sensorHash) hasSensor++;
        if (r.device) hasDevice++;
      });
      var webgl = getWebGLRenderer();
      extras._device = {
        platform: navigator.platform,
        screen: screen.width + 'x' + screen.height,
        touchPoints: navigator.maxTouchPoints,
        webgl: webgl || null,
        pohSnapshots: pohCount,
        recordsWithGeo: hasGeo,
        recordsWithSensor: hasSensor,
        recordsWithDevice: hasDevice,
        totalRecords: state.chain.length,
        capabilityMask: (_sensor.accel ? 2 : 0) | (_sensor.gyro ? 4 : 0) | (_sensor.battery ? 8 : 0) | (_sensor.network ? 16 : 0)
      };
      // Per-service pricing data
      if (state.chain.length > 0) {
        var svcMap = {};
        state.chain.forEach(function(r) {
          var desc = (r.description || '').trim();
          if (!desc) return;
          var key = desc.toLowerCase();
          if (!svcMap[key]) {
            svcMap[key] = { description: desc, prices: [], counterparties: {}, category: r.category || '' };
          }
          svcMap[key].prices.push({ value: r.value, dir: r.energyState, when: r.timestamp });
          if (r.counterparty) svcMap[key].counterparties[r.counterparty] = 1;
        });
        var services = {};
        Object.keys(svcMap).forEach(function(key) {
          var s = svcMap[key];
          var vals = s.prices.map(function(p) { return p.value; });
          var provided = s.prices.filter(function(p) { return p.dir === 'provided'; });
          var received = s.prices.filter(function(p) { return p.dir === 'received'; });
          services[key] = {
            desc: s.description,
            cat: s.category,
            n: s.prices.length,
            g: provided.length,
            r: received.length,
            people: Object.keys(s.counterparties).length,
            low: Math.min.apply(null, vals),
            high: Math.max.apply(null, vals),
            avg: Math.round(vals.reduce(function(a, b) { return a + b; }, 0) / vals.length),
            prices: s.prices.slice(-10).map(function(p) { return { v: p.value, d: p.dir, w: p.when }; })
          };
        });
        extras._services = services;
      }
      // Screen 4 overlap (ruled Oct 1, count only, never names). We send
      // how many distinct people this chain has exchanged with, and a
      // list of their fingerprints hashed with a salt derived from both
      // session fingerprints. The other phone can only match an entry
      // against fingerprints it already holds (its own counterparties),
      // and the hashes mean nothing outside this one session. The app
      // shows the size of the match, never which people matched.
      try {
        var _ppl = exDistinctPeople(state.chain);
        extras._people = _ppl.length;
        var _salt = exOverlapSalt();
        var _hashes = [];
        for (var _pi = 0; _pi < _ppl.length && _pi < 2000; _pi++) {
          _hashes.push((await sensorSha256(_salt + ':' + _ppl[_pi])).substring(0, 16));
        }
        extras._ppl = _hashes;
      } catch(ope) { console.log('[ex-flow] overlap extras failed:', ope.message); }
      sessionPartner._extras = extras;
      exSendSnapshotIfVerified();
    }

    // Determine session role
    if (exInitiatorRole) {
      // I'm the initiator -- I already chose my role
      sessionRole = exInitiatorRole === 'provider' ? 'proposer' : 'confirmer';
    } else {
      // I'm the joiner -- take complement of partner's role
      // Check partner.role field first (Option B), fall back to snapshot._role (old clients)
      var partnerRole = sessionPartner.role || null;
      if (!partnerRole) {
        try { partnerRole = sessionPartner.thread_snapshot ? (typeof sessionPartner.thread_snapshot === 'string' ? JSON.parse(sessionPartner.thread_snapshot) : sessionPartner.thread_snapshot)._role : null; } catch(e) {}
      }
      if (partnerRole === 'provider') {
        sessionRole = 'confirmer'; // partner provides, I receive
      } else if (partnerRole === 'receiver') {
        sessionRole = 'proposer'; // partner receives, I provide
      } else {
        sessionRole = 'confirmer'; // fallback: wait for proposal
      }
    }

    // Compute SAS from both fingerprints
    const myFp = state.fingerprint || '';
    const theirFp = sessionPartner.fingerprint || '';
    // v2.140.0: the mark is drawn from the session id (the whole handshake transcript,
    // both session keys included), 4 characters, never from the fingerprints alone.
    const sasResult = { code: await HCP.sessionMark(sessionSid), fullHash: sessionSid };
    sessionSASHash = sasResult.fullHash;

    // Get partner name from snapshot (may not be available yet)
    let partnerName = 'Connected';
    let partnerInitial = '?';
    try {
      const snap = sessionPartner.thread_snapshot;
      if (snap && snap._name) {
        partnerName = snap._name;
        partnerInitial = partnerName.charAt(0).toUpperCase();
      }
    } catch(e) {}

    // Show verify step: name + 2-char SAS code
    exVerifyAvatarFill(sessionPartner.thread_snapshot, partnerInitial);
    document.getElementById('ex-verify-name').textContent = partnerName;
    exVerifyWords(partnerName === 'Connected' ? '' : partnerName);
    document.getElementById('ex-sas-code').textContent = sasResult.code;
    exShowVerifyAfterConnect();

    // Poll for partner's encrypted snapshot if not yet received
    if (!sessionPartner._snapshotDecrypted && sessionSharedKey) {
      startSnapshotPoll(function(decrypted) {
        // v2.134.0: the joiner learns the starter's role from the sealed snapshot.
        if (!exInitiatorRole && decrypted && decrypted._role) {
          sessionRole = decrypted._role === 'provider' ? 'confirmer' : (decrypted._role === 'receiver' ? 'proposer' : sessionRole);
          console.log('[ex-flow] Role from sealed snapshot: ' + sessionRole);
        }
        // Update verify screen with partner name if still showing
        try { exKnownLine(sessionPartner && sessionPartner.fingerprint, decrypted && decrypted._name); } catch (ke) { console.log('[known] failed:', ke.message); }
        if (decrypted && decrypted._name) {
          var nameEl = document.getElementById('ex-verify-name');
          var avatarEl = document.getElementById('ex-verify-avatar');
          if (nameEl) nameEl.textContent = decrypted._name;
          exVerifyWords(decrypted._name);
          if (avatarEl) exVerifyAvatarFill(decrypted, decrypted._name.charAt(0).toUpperCase());
        }
        // If the user already confirmed SAS and the Review screen is
        // showing (ex-review-container exists and is visible), the
        // counterparty context block may have been rendered without
        // data. Re-invoke exConfirmSAS now so the context cards fill
        // in from the newly arrived snapshot. Same for the receiver-
        // wait screen if we're past Review.
        var textureStep = document.getElementById('ex-step-texture');
        if (textureStep && textureStep.classList.contains('active')) {
          _textureTs = decrypted || _textureTs;
          try { exRenderChainRead(); } catch(e) { console.log('[ex-flow] Re-render after snapshot failed:', e.message); }
        }
        var rwTiles = document.getElementById('ex-rw-tiles');
        if (rwTiles) {
          try { exRenderReceiverWait(); } catch(e) { console.log('[ex-flow] Wait re-render after snapshot failed:', e.message); }
        }
      });
    }
  }

  // v2.139.1 (Michael, Oct 13 walk): the mark screen shows their photo, not only the
  // initial. Read from the sealed snapshot already on this phone (current photo, else the
  // first). Plain picture, no tap: the side-by-side photo check lives on the chain read.
  function exVerifyAvatarFill(snap, initial) {
    var el = document.getElementById('ex-verify-avatar'); if (!el) return;
    var src = (snap && (snap._photo || snap._genesisPhoto)) || '';
    if (src && /^data:image\//.test(src)) {
      el.textContent = '';
      var img = document.createElement('img');
      img.src = src; img.alt = '';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;';
      el.appendChild(img);
      el.style.overflow = 'hidden';
    } else {
      el.textContent = initial || '?';
    }
  }

  async function computeSAS(fpA, fpB) {
    // Sort fingerprints for canonical ordering -- both phones compute the same
    const sorted = [fpA, fpB].sort();
    const input = sorted[0] + '|' + sorted[1];
    const encoded = new TextEncoder().encode(input);
    const hashBuf = await crypto.subtle.digest('SHA-256', encoded);
    const hashArr = new Uint8Array(hashBuf);
    // Internal: 16-byte hash for automatic collision detection
    const fullHash = Array.from(hashArr.slice(0, 16)).map(b => b.toString(16).padStart(2, '0')).join('');
    // Display: 2-char alphanumeric code from first 2 bytes
    const CHARS = 'ABCDEFGHJKMNPQRTUVWXYZ23456789'; // no ambiguous chars (0/O, 1/I/L, S/5)
    const char1 = CHARS[hashArr[0] % CHARS.length];
    const char2 = CHARS[hashArr[1] % CHARS.length];
    const code = char1 + char2;
    return { code: code, fullHash: fullHash };
  }

  function exConfirmSAS() {
    // "It matches" (screen 3) leads to the chain read (screen 4, ruled
    // Oct 1). The legacy review builder below is kept as
    // exConfirmSAS_legacyReview and is no longer called.
    var ts = sessionPartner ? sessionPartner.thread_snapshot : null;
    if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) {} }
    _textureTs = ts;
    _closeSas = true; closeFlushHeld(); // v2.157.0: a held receipt is answered once the mark is confirmed
    if (closeResumeProposer()) return; // v2.157.0: a waiting record with this person is finished instead of a new proposal
    if (sessionRole === 'proposer') exBeatsReset();
    showExStep('texture');
    exRenderChainRead();
    if (typeof startSessionPoll === 'function') {
      try { startSessionPoll(); } catch(spe) { console.log('[ex-flow] Session poll start failed:', spe.message); }
    }
  }

  function exConfirmSAS_legacyReview() {
    // SAS confirmed — render the Review screen. Partner identity block
    // at top, then counterparty context (chain shape + POH verdict),
    // then the primary Confirm action. All the legacy assessment logic
    // that used to live here (exClassifyChain, exIsEmulator, healthBadge,
    // pohOk, ad-hoc signal interpretation) was removed in v2.54.0 once
    // the registry-backed POH card took over and made it redundant.
    var ts = sessionPartner ? sessionPartner.thread_snapshot : null;
    if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) {} }
    _textureTs = ts;
    var name = (ts && ts._name) || 'Partner';
    var initial = name.charAt(0).toUpperCase();
    var sasCode = document.getElementById('ex-sas-code') ? document.getElementById('ex-sas-code').textContent : '--';
    var fp = sessionPartner ? (sessionPartner.fingerprint || '').substring(0, 16) : '';

    var html = '';

    // Partner identity + SAS (compact)
    html += '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:16px; margin-bottom:10px; box-shadow:var(--shadow);">';
    html += '<div style="display:flex; gap:14px; align-items:center;">';
    html += '<div style="width:48px; height:48px; border-radius:50%; background:linear-gradient(135deg, var(--accent), var(--accent-dim)); display:flex; align-items:center; justify-content:center; color:#fff; font-size:20px; flex-shrink:0;">' + initial + '</div>';
    html += '<div style="flex:1; min-width:0;">';
    html += '<div style="font-size:17px; font-weight:600; color:var(--text);">' + esc(name) + '</div>';
    html += '<div style="font-size:11px; color:var(--text-faint); font-family:var(--font-mono);">' + esc(fp) + '</div>';
    html += '</div>';
    html += '<div style="background:var(--accent-light); border-radius:8px; padding:6px 14px; text-align:center;">';
    html += '<div style="font-size:9px; color:var(--text-dim); font-weight:500; letter-spacing:0.5px;">CODE</div>';
    html += '<div style="font-size:24px; font-weight:700; color:var(--accent); font-family:var(--font-mono); letter-spacing:4px;">' + esc(sasCode) + '</div>';
    html += '</div></div></div>';

    // Counterparty context block — chain shape card + POH verdict card.
    // Placed above the Confirm button so it's visible without scrolling
    // past the primary action. If the snapshot hasn't arrived yet (rare
    // but possible on fast SAS verification), the block is simply
    // omitted and will appear when exConfirmSAS is re-invoked from the
    // snapshot poll callback in exOnConnected.
    if (ts) {
      try { html += renderCounterpartyContextBlock(ts); } catch(cpe) {
        console.log('[ex-flow] Counterparty context render failed:', cpe.message);
      }
    }

    // Confirm button
    html += '<button class="btn btn-primary" style="width:100%; margin-bottom:4px;" onclick="App.exReviewConfirm()">Confirm</button>';
    html += '<div style="text-align:center; margin-bottom:14px;"><span style="font-size: var(--fs-label); color:var(--text-faint); cursor:pointer;" onclick="App.exRejectSAS()">Not the right person?</span></div>';

    // Render into the verify step container (replacing the SAS-only view)
    var verifyStep = document.getElementById('ex-step-verify');
    // Clear old progress bar and content, replace with review
    var oldProg = verifyStep.querySelector('.ex-progress');
    if (oldProg) oldProg.style.display = 'none';
    var verifyPartner = document.getElementById('ex-verify-partner');
    if (verifyPartner) verifyPartner.style.display = 'none';
    // Hide old buttons
    verifyStep.querySelectorAll('button, div').forEach(function(el) {
      if (el.id !== 'ex-review-container') el.style.display = 'none';
    });
    // Insert review content
    var reviewContainer = document.getElementById('ex-review-container');
    if (!reviewContainer) {
      reviewContainer = document.createElement('div');
      reviewContainer.id = 'ex-review-container';
      verifyStep.appendChild(reviewContainer);
    }
    reviewContainer.style.display = 'block';
    reviewContainer.innerHTML = html;

    // Advance the indicator to step 2 (Read). The SAS confirmation is
    // the actual Connect -> Read hand-off from the user's standpoint:
    // the visible content has just swapped from SAS codes to the
    // counterparty review (chain shape + POH). The user is still on
    // the 'verify' hs-step in the modal (the modern path injects the
    // review here rather than navigating to the legacy texture step),
    // but the indicator should reflect what they're actually doing.
    // Idempotent on re-invoke (e.g. when a late snapshot triggers a
    // re-render through the exOnConnected snapshot-poll callback).
    var roleNow = (typeof sessionRole !== 'undefined' && sessionRole === 'confirmer') ? 'confirmer' : 'proposer';
    renderIndicator(2, roleNow);

    // Start session polling now -- the confirmer needs to be able to
    // detect an incoming proposal while still on Read, not only after
    // advancing to receiver-wait. Pre-v2.61.27 the poll only started
    // in exContinueFromTexture (when the user tapped through past
    // Read), which meant the "proposal arrives while confirmer is
    // browsing the counterparty's chain" path -- the entire reason
    // for the on-Read pulse and button-transform -- never fired,
    // because the client had no listener running yet. startSessionPoll
    // is idempotent (calls stopSessionPoll first) so the later call
    // in exContinueFromTexture is harmless. For the proposer this is
    // also harmless: checkSessionState only acts on data.proposal
    // status, and the proposer hasn't sent one yet at this point.
    if (typeof startSessionPoll === 'function') {
      try { startSessionPoll(); } catch(spe) { console.log('[ex-flow] Session poll start failed:', spe.message); }
    }
  }

  function exReviewConfirm() {
    // Skip texture step, go directly to exchange form
    exContinueFromTexture();
  }

  function exRejectSAS() {
    closeExchange();   // piped: shows the end screen and tells the other phone
  }

  // =====================================================
  // CHAIN TEXTURE REVIEW — Four-state classification
  // =====================================================
  var YOUNG_THRESHOLD = 6;

  function exIsEmulator(dev) {
    if (!dev || !dev.webgl) return false;
    var w = dev.webgl.toLowerCase();
    return w.indexOf('swiftshader') >= 0 || w.indexOf('llvmpipe') >= 0 || w.indexOf('microsoft basic') >= 0;
  }

  function exClassifyChain(ts) {
    var dev = ts._device || {};
    var observations = [];

    // --- Non-human: device-level signals ---
    if (exIsEmulator(dev)) {
      observations.push({ signal: 'emulator', text: 'This device does not have a real graphics chip. It is using software to pretend it has one. Real phones have physical hardware built by companies like Qualcomm or Apple. This device is using a simulated environment \u2014 the kind used by emulators and virtual machines that can run without a person present.' });
    }
    if (dev.touchPoints === 0 && dev.totalRecords > 0) {
      observations.push({ signal: 'no-touch', text: 'This device has no touch screen. Every smartphone has one. A device with zero touch capability is a computer, a server, or a simulated phone \u2014 not a phone someone carries in their pocket.' });
    }
    if (dev.totalRecords >= 5 && dev.recordsWithSensor === 0 && dev.recordsWithGeo === 0) {
      observations.push({ signal: 'no-sensors', text: 'Across ' + dev.totalRecords + ' exchanges, this device has never recorded any physical sensor data \u2014 no motion, no location, no orientation. A real phone constantly senses the world around it. This phone appears to exist in a place where physics does not apply.' });
    }
    var hasNonHumanSignal = observations.some(function(o) { return o.signal === 'emulator' || o.signal === 'no-touch'; });
    if (hasNonHumanSignal) {
      return { state: 'nonhuman', observations: observations };
    }

    // --- Young: low record count ---
    if (!ts.n || ts.n < YOUNG_THRESHOLD) {
      // Still gather behavioral observations within young
      if (ts.n >= 2 && ts.r > 0 && ts.g === 0) {
        observations.push({ signal: 'receive-only', text: 'This person has received ' + ts.r + ' time' + (ts.r > 1 ? 's' : '') + ' but has not provided anything yet. They have only been on the receiving end so far.' });
      }
      if (ts.n >= 2 && ts.g > 0 && ts.r === 0) {
        observations.push({ signal: 'provide-only', text: 'This person has provided ' + ts.g + ' time' + (ts.g > 1 ? 's' : '') + ' but has not received anything. They have only been giving so far.' });
      }
      var uniquePeople = {};
      // Estimate counterparty diversity from category data
      var catCount = Object.keys(ts.cats || {}).length;
      if (ts.n >= 3 && catCount <= 1) {
        observations.push({ signal: 'single-cat', text: 'So far, all exchanges fall in one category. This is normal if this is what the person does for their work or daily life. As their chain grows, more variety may appear naturally.' });
      }
      return { state: 'young', observations: observations };
    }

    // --- Unusual: behavioral patterns on a mature-enough chain ---
    if (ts.g > 0 && ts.r === 0) {
      observations.push({ signal: 'provide-only', text: 'This person has provided ' + ts.g + ' times but has never received. In real cooperative relationships, people both give and receive. A chain that only flows in one direction is unusual.' });
    }
    if (ts.r > 0 && ts.g === 0) {
      observations.push({ signal: 'receive-only', text: 'This person has received ' + ts.r + ' times but has never provided anything to anyone. They have only taken so far, never given.' });
    }
    var catCount = Object.keys(ts.cats || {}).length;
    if (catCount <= 1) {
      var catName = Object.keys(ts.cats || {})[0] || 'one type of service';
      var catText = 'This person\u2019s exchanges are all in one category: ' + esc(catName) + '. This is not unusual if it is what they do for their profession or life\u2019s work.';
      if (ts.g > 0 && ts.r > 0) {
        catText += ' They both provide and receive, which shows real cooperative activity.';
      } else if (ts.g > 0 && ts.r === 0) {
        catText += ' They have only provided so far \u2014 they may be early in building their cooperative network.';
      }
      observations.push({ signal: 'single-cat', text: catText });
    }
    var timeKeys = Object.keys(ts.time || {});
    if (ts.n >= 10 && timeKeys.length <= 1) {
      observations.push({ signal: 'burst', text: 'All ' + ts.n + ' exchanges happened in a single short period. Real cooperation happens over days, weeks, months. When everything appears at once, it can mean the records were created together rather than lived.' });
    }
    // Low sensor coverage on a real device
    if (dev.totalRecords >= 5) {
      var sensorPct = Math.round(dev.recordsWithSensor / dev.totalRecords * 100);
      var hasSensorCapability = (dev.capabilityMask || 0) & 6; // bits 2 (accel) + 4 (gyro)
      if (sensorPct < 30 && hasSensorCapability) {
        // Device CAN read sensors but most records don't have them
        observations.push({ signal: 'low-sensor', text: 'Only ' + sensorPct + '% of this person\u2019s exchanges carry physical sensor data. Their device is capable of reading sensors, but most exchanges are missing this data. The phone may have been sitting still, or the exchanges may not have involved a person actively holding the device.' });
      } else if (sensorPct < 30 && !hasSensorCapability) {
        // Device CANNOT read sensors — platform limitation (e.g. iOS Safari)
        // Do not flag as unusual — this is expected behavior
        // Optionally add informational note without triggering unusual state
      }
    }

    if (observations.length > 0) {
      return { state: 'unusual', observations: observations };
    }

    // --- Healthy ---
    return { state: 'healthy', observations: [] };
  }

  // Cooperation ratio bar (used across states)
  function exCoopBar(g, r) {
    var total = g + r;
    if (total === 0) return '';
    var gPct = Math.round(g / total * 100);
    var rPct = 100 - gPct;
    var html = '<div style="margin-top:12px;">';
    html += '<div style="display:flex; justify-content:space-between; margin-bottom:4px;">';
    html += '<span style="font-size:11px; color:var(--text-faint);">provided ' + g + '</span>';
    html += '<span style="font-size:11px; color:var(--text-faint);">received ' + r + '</span>';
    html += '</div>';
    html += '<div style="height:14px; background:var(--bg-input); border-radius:7px; overflow:hidden; display:flex;">';
    if (gPct > 0) html += '<div style="width:' + gPct + '%; background:var(--accent); border-radius:7px 0 0 7px;"></div>';
    if (rPct > 0) html += '<div style="width:' + rPct + '%; background:var(--blue); border-radius:0 7px 7px 0;"></div>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  // Detail link row (chevron-style)
  function exDetailLink(icon, label, detailKey, highlight) {
    var labelColor = highlight ? 'var(--text)' : 'var(--text-dim)';
    var labelWeight = highlight ? 'font-weight:500;' : '';
    var iconColor = highlight ? 'var(--accent)' : 'var(--text-faint)';
    return '<div style="display:flex; align-items:center; gap:10px; padding:12px 0; border-bottom:1px solid var(--border); cursor:pointer;" onclick="App.showTextureDetail(\'' + detailKey + '\')">' +
      '<span style="font-size:10px; flex-shrink:0; width:20px; text-align:center; color:' + iconColor + ';">' + icon + '</span>' +
      '<span style="flex:1; font-size: var(--fs-label); color:' + labelColor + '; line-height:1.4;' + labelWeight + '">' + label + '</span>' +
      '<span style="font-size: var(--fs-label); color:var(--text-faint); flex-shrink:0;"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>' +
      '</div>';
  }

  // --- Texture detail modal ---
  var _textureTs = null; // stashed for detail views

  function showTextureDetail(key) {
    var title = '', body = '';

    // Handle keys that don't need texture snapshot
    if (key === 'wallet-position-explain') {
      var bal = HCP.walletBalance(state.chain);
      var balStr = (bal >= 0 ? '+' : '') + bal.toFixed(0);
      // Bite 2 (continued in v2.61.14): the body copy below says "this number
      // does not mean you have received less or more than others." The colors
      // must agree. Positive green, negative blue, zero text-dim. No red.
      var balClass = bal > 0 ? 'var(--green)' : bal < 0 ? 'var(--blue)' : 'var(--text-dim)';
      title = 'What this number means';
      body = '<div style="text-align:center; margin-bottom:16px;">' +
        '<div style="font-size:36px; font-weight:600; color:' + balClass + ';">' + balStr + '</div>' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-bottom:14px;">' +
        'This number represents your cooperative position right now. It does not mean you have received less or more than others. It may simply mean that what you received was deeply valuable to the person who provided it, and you agreed.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-bottom:14px;">' +
        'This is not debt. No one will ever come for this balance. Human beings receive far more than they give for most of their early life, and when we get old, we will again. There are seasons of providing and seasons of receiving.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">' +
        'This number does not stop you from cooperating with anyone. You can provide, you can receive. Your chain continues to grow regardless of where this number sits.' +
        '</div>';
      document.getElementById('texture-detail-title').textContent = title;
      document.getElementById('texture-detail-body').innerHTML = body;
      var el = document.getElementById('texture-detail-overlay');
      el.style.display = 'flex';
      requestAnimationFrame(function() { requestAnimationFrame(function() { el.classList.add('active'); }); });
      return;
    }

    var ts = _textureTs;
    if (!ts) return;
    var dev = ts._device || {};
    var name = (ts._name) || 'This person';

    if (key === 'healthy-signals') {
      title = 'What the chain shows';
      body = exDetailSignals(ts, dev);
    } else if (key === 'healthy-categories') {
      title = 'Activity breakdown';
      body = exDetailCategories(ts);
    } else if (key === 'young-thin') {
      title = 'What makes a chain young';
      body = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">' +
        'A young chain simply means this person has not been using the protocol for long. There are few exchanges on record, which means less history to read.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'This is not a concern on its own. Everyone starts with an empty chain. What matters is whether what is here looks genuine and whether the context makes sense for your exchange.' +
        '</div>';
    } else if (key === 'young-depth') {
      title = 'Why network depth matters';
      body = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">' +
        'A chain builds credibility through diversity \u2014 different people, different services, different times. A person who has exchanged with many different people across months is harder to fabricate than one with a few exchanges in a single week.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'Depth comes with time. A young chain will grow if the person continues to cooperate genuinely.' +
        '</div>';
    } else if (key === 'young-questions') {
      title = 'Questions to consider';
      body = exDetailQuestions([
        { q: 'Do you know this person?', a: 'If you know them personally, a thin chain is less concerning. You have context the chain has not built yet.' },
        { q: 'Is this your first exchange with them?', a: 'First exchanges are normal. If the stakes are high, you might want to start small and build trust over time.' },
        { q: 'Does their chain match their story?', a: 'If someone says they have been doing this for a year but their chain is two weeks old, that is worth asking about.' },
      ]);
    } else if (key === 'unusual-attention') {
      title = 'What caught our attention';
      body = exDetailObservations(ts);
    } else if (key === 'unusual-means') {
      title = 'What this means for you';
      body = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">' +
        'Unusual patterns do not mean this person is dishonest. There are many legitimate reasons a chain might look one-sided or concentrated \u2014 someone new to their area, someone who primarily offers one skill, or simply someone early in their journey.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'What it does mean is that you have less history to rely on. The chain is giving you less information than a more established one would. Factor that into your decision.' +
        '</div>';
    } else if (key === 'unusual-questions') {
      title = 'Questions to consider';
      body = exDetailQuestions([
        { q: 'Is the pattern consistent with what they told you?', a: 'If someone says they are a plumber and their chain shows only plumbing, that one-category pattern makes sense. If they claim variety but the chain says otherwise, notice that.' },
        { q: 'Are you comfortable with the stakes?', a: 'A small exchange with someone whose chain raises questions is different from a large one. Match your commitment to your confidence.' },
        { q: 'Would you do this exchange outside of HEP?', a: 'The protocol gives you more information than you would have without it. If you would trust this person anyway, the chain observations are just additional context.' },
      ]);
    } else if (key === 'unusual-gaming') {
      title = 'How gaming works \u2014 and what it costs';
      body = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">' +
        'To inflate a chain, a person needs accomplices. Say three people agree to fake exchanges to build each other\u2019s records.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'Each fake exchange creates a real record \u2014 with a real deficit for the person issuing the value. That deficit is permanent and visible. They have sacrificed their own record to build someone else\u2019s.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'The beneficiary now has a chain where all exchanges are with the same two people. Anyone reviewing it will see this immediately \u2014 deep relationship, tiny network.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'The effort required to game the system costs more than genuine cooperation would. And the result tells a story any community member can read.' +
        '</div>';
    } else if (key === 'nonhuman-what') {
      title = 'What makes this non-human';
      body = exDetailNonhumanSignals(dev);
    } else if (key === 'nonhuman-means') {
      title = 'What this means for you';
      body = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">' +
        'The device on the other end of this exchange is not behaving like a real phone carried by a person. This does not necessarily mean the person is fake \u2014 but the tool they are using is not a normal phone.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'Emulators and virtual machines can generate exchanges without a human being present. They can run around the clock, from anywhere, and simulate interactions that never happened in the physical world.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'You decide whether to proceed. The chain is showing you what it sees.' +
        '</div>';
    } else if (key === 'nonhuman-questions') {
      title = 'Questions to consider';
      body = exDetailQuestions([
        { q: 'Is this person physically in front of you?', a: 'If you can see them holding a device, consider whether the device matches what the data describes. A person on a laptop claiming to be on a phone is worth noticing.' },
        { q: 'Do they have a reason to use an emulator?', a: 'Some developers test on emulators. But exchanging value through an emulator removes the physical reality layer that protects both of you.' },
        { q: 'What are the stakes of this exchange?', a: 'The higher the value involved, the more this signal matters.' },
      ]);
    } else if (key === 'nonhuman-extract') {
      title = 'How fabricated chains extract from communities';
      body = '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">' +
        'A fabricated chain is a script \u2014 an automated system producing exchanges that never involved real cooperation. The chain looks populated but the work never happened.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px;">' +
        'When someone with a fabricated chain enters a genuine community, they receive real cooperation in exchange for a record that was manufactured. Your real effort gets recorded against their artificial history.' +
        '</div>' +
        '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-top:12px; color:var(--accent); font-weight:500;">' +
        'The deeper your own network grows \u2014 more people, more diversity, more genuine exchanges \u2014 the more your chain speaks for itself, and the harder it becomes for anyone to extract value from your community.' +
        '</div>';
    } else if (key === 'device-signals') {
      title = 'Device details';
      body = exDetailDeviceSignals(dev);
    }

    if (!title) return;
    document.getElementById('texture-detail-title').textContent = title;
    document.getElementById('texture-detail-body').innerHTML = body;
    var el = document.getElementById('texture-detail-overlay');
    el.style.display = 'flex';
    requestAnimationFrame(function() { requestAnimationFrame(function() { el.classList.add('active'); }); });
  }

  function closeTextureDetail() {
    var el = document.getElementById('texture-detail-overlay');
    el.classList.remove('active');
    setTimeout(function() { if (!el.classList.contains('active')) el.style.display = 'none'; }, 320);
  }

  // --- Detail content builders ---

  function exDetailSignals(ts, dev) {
    var html = '';
    // Device reality
    var isPhone = dev.touchPoints > 0;
    if (isPhone) {
      html += '<div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">';
      html += '<span style="color:var(--green); font-size: var(--fs-label);"><svg class="icon icon-md"><use href="#icon-check"/></svg></span>';
      html += '<span style="font-size: var(--fs-label); color:var(--text-dim);">Real phone confirmed</span>';
      html += '</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:16px; line-height:1.5;">This device has a touch screen, a hardware graphics chip, and physical sensors. It behaves like a real phone carried by a person.</div>';
    }
    // Sensor coverage
    if (dev.totalRecords > 0) {
      var sensorPct = Math.round(dev.recordsWithSensor / dev.totalRecords * 100);
      var geoPct = Math.round(dev.recordsWithGeo / dev.totalRecords * 100);
      html += '<div style="font-size: var(--fs-label); font-weight:500; color:var(--text); margin-bottom:8px;">Physical reality signals</div>';
      var hasSensorCap = (dev.capabilityMask || 0) & 6;
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-bottom:10px;">';
      html += '<strong style="color:var(--accent);">' + sensorPct + '%</strong> of exchanges carry sensor data \u2014 ';
      if (!hasSensorCap && sensorPct < 30) {
        html += 'this device\u2019s operating system does not allow apps to read physical sensors like accelerometers and gyroscopes. This is a platform limitation (common on iPhones), not a concern about the person.';
      } else if (sensorPct >= 80) {
        html += 'this phone is consistently sensing the real world during exchanges. Motion, gravity, air pressure \u2014 the physics of a person holding a phone.';
      } else if (sensorPct >= 50) {
        html += 'most exchanges show physical reality. Some older records may not have captured sensors.';
      } else if (sensorPct > 0) {
        html += 'many exchanges are missing physical sensor data. This could mean the phone was sitting still, or sensors were not available at the time.';
      } else {
        html += 'no exchanges carry physical sensor data. The phone has not recorded any motion, gravity, or air pressure during exchanges.';
      }
      html += '</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-bottom:10px;">';
      html += '<strong style="color:var(--accent);">' + geoPct + '%</strong> carry location data \u2014 ';
      if (geoPct >= 80) {
        html += 'exchanges are happening in real, locatable places. The phone knows where it is.';
      } else if (geoPct >= 30) {
        html += 'some exchanges have location, some do not. The person may have location permissions off sometimes, or may be indoors.';
      } else if (geoPct > 0) {
        html += 'very few exchanges have location. This does not mean the person is not real, but it does mean there is less geographic evidence to work with.';
      } else {
        html += 'no exchanges have location data. The person may not have granted location permission.';
      }
      html += '</div>';
      if (dev.pohSnapshots > 0) {
        html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">';
        html += '<strong style="color:var(--accent);">' + dev.pohSnapshots + '</strong> proof-of-human snapshot' + (dev.pohSnapshots > 1 ? 's' : '') + ' \u2014 ';
        if (dev.pingRecords > 0) {
          html += '<strong style="color:var(--accent);">' + dev.pingRecords + '</strong> standalone heartbeat' + (dev.pingRecords > 1 ? 's' : '') + ' between exchanges. ';
          html += 'The phone proved it exists in the physical world at unpredictable intervals, independent of any exchange.';
        } else {
          html += 'periodic check-ins where the phone proved it exists in the physical world, independent of any exchange.';
        }
        html += '</div>';
      }
    }
    // --- Heartbeat drift analysis ---
    var deltas = ts._deltas;
    if (deltas && deltas.length > 0) {
      html += '<div style="font-size: var(--fs-label); font-weight:500; color:var(--text); margin:16px 0 8px;">Heartbeat drift</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">';
      var identicalCount = 0;
      deltas.forEach(function(d) {
        if (d.gpsIdentical) identicalCount++;
        if (d.sensorIdentical) identicalCount++;
        if (d.batteryIdentical && d.gapMin > 2) identicalCount++;
      });
      if (identicalCount === 0 && deltas.length > 0) {
        html += '<span style="color:var(--green);">\u2713</span> Across <strong style="color:var(--accent);">' + deltas.length + '</strong> heartbeat-to-exchange pair' + (deltas.length > 1 ? 's' : '') + ', ';
        html += 'the phone shows natural drift \u2014 GPS shifts, battery drains, sensor readings change. This is what a real phone in a real hand looks like.';
      } else if (identicalCount > 0) {
        html += '<span style="color:var(--red);">\u26a0</span> <strong style="color:var(--red);">' + identicalCount + '</strong> identical reading' + (identicalCount > 1 ? 's' : '') + ' between heartbeat and exchange. ';
        html += 'Real phones produce different readings minutes apart. Identical readings suggest a device that didn\u2019t move.';
      }
      html += '</div>';
    }
    // --- Counterparty platform distribution ---
    var plat = ts._platforms;
    if (plat && plat.total > 0) {
      html += '<div style="font-size: var(--fs-label); font-weight:500; color:var(--text); margin:16px 0 8px;">Counterparty devices</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7;">';
      var platEntries = Object.entries(plat.platforms).sort(function(a,b) { return b[1] - a[1]; });
      platEntries.forEach(function(e) {
        var pct = Math.round(e[1] / plat.total * 100);
        html += '<strong style="color:var(--accent);">' + e[0] + '</strong>: ' + e[1] + ' (' + pct + '%) \u00b7 ';
      });
      html = html.replace(/ \u00b7 $/, '');
      if (plat.identicalSensorHash > 0) {
        html += '<div style="margin-top:6px; color:var(--red);"><span>\u26a0</span> <strong>' + plat.identicalSensorHash + '</strong> exchange' + (plat.identicalSensorHash > 1 ? 's' : '') + ' where both devices produced identical sensor readings. Real phones in different hands produce different physics.</div>';
      }
      html += '</div>';
    }
    return html;
  }

  // --- Delta analysis: ping-to-exchange drift ---
  function analyzePingDeltas(chain) {
    var deltas = [];
    for (var i = 0; i < chain.length - 1; i++) {
      if (chain[i].type !== HCP.RECORD_TYPE_PING) continue;
      // Find the next non-ping record
      var ping = chain[i];
      var next = null;
      for (var j = i + 1; j < chain.length; j++) {
        if (chain[j].type !== HCP.RECORD_TYPE_PING) { next = chain[j]; break; }
      }
      if (!next) continue;
      var gap = Math.abs(new Date(next.timestamp).getTime() - new Date(ping.timestamp).getTime());
      var d = { gapMs: gap, gapMin: Math.round(gap / 60000) };
      // GPS drift
      if (ping.geo && next.geo) {
        var dlat = Math.abs(ping.geo.lat - next.geo.lat);
        var dlng = Math.abs(ping.geo.lng - next.geo.lng);
        d.gpsDrift = Math.round(Math.sqrt(dlat * dlat + dlng * dlng) * 111000); // rough meters
        d.gpsIdentical = (dlat < 0.000001 && dlng < 0.000001);
      }
      // Sensor hash comparison
      if (ping.sensorHash && next.sensorHash) {
        d.sensorIdentical = (ping.sensorHash === next.sensorHash);
      }
      // Battery drift
      var pingBat = ping.pohSnapshot && ping.pohSnapshot.batteryState;
      var nextBat = next.pohSnapshot && next.pohSnapshot.batteryState;
      if (pingBat && nextBat && typeof pingBat.level === 'number' && typeof nextBat.level === 'number') {
        d.batteryDelta = Math.round((nextBat.level - pingBat.level) * 10000) / 100; // percent change
        d.batteryIdentical = (Math.abs(d.batteryDelta) < 0.01);
      }
      deltas.push(d);
    }
    return deltas;
  }

  // --- Cross-device platform distribution ---
  function analyzeCounterpartyPlatforms(chain) {
    var platforms = {};
    var total = 0;
    var hasSensorHash = 0, identicalHash = 0;
    chain.forEach(function(r) {
      if (r.type === HCP.RECORD_TYPE_PING) return;
      if (r.counterpartyPlatform) {
        var p = r.counterpartyPlatform;
        // Simplify platform string
        if (p.indexOf('iPhone') >= 0 || p.indexOf('iPad') >= 0 || p.indexOf('iOS') >= 0) p = 'iOS';
        else if (p.indexOf('Linux arm') >= 0 || p.indexOf('Android') >= 0) p = 'Android';
        else if (p.indexOf('Win') >= 0) p = 'Windows';
        else if (p.indexOf('Mac') >= 0) p = 'macOS';
        platforms[p] = (platforms[p] || 0) + 1;
        total++;
      }
      if (r.counterpartySensorHash && r.sensorHash) {
        hasSensorHash++;
        if (r.counterpartySensorHash === r.sensorHash) identicalHash++;
      }
    });
    return { platforms: platforms, total: total, hasSensorHash: hasSensorHash, identicalSensorHash: identicalHash };
  }

  function exDetailCategories(ts) {
    var cats = ts.cats || {};
    var keys = Object.keys(cats);
    if (!keys.length) return '<div style="font-size: var(--fs-label); color:var(--text-faint);">No category data available.</div>';
    var html = '';
    Object.entries(cats).sort(function(a,b) { return b[1].n - a[1].n; }).forEach(function(e) {
      var k = e[0], v = e[1];
      var pct = Math.round(v.n / ts.n * 100);
      html += '<div style="margin-bottom:14px;">';
      html += '<div style="display:flex; justify-content:space-between; margin-bottom:4px;">';
      html += '<span style="font-size: var(--fs-label); font-weight:500; color:var(--text);">' + esc(k) + '</span>';
      html += '<span style="font-size: var(--fs-caption); color:var(--text-faint);">' + v.n + ' acts \u00b7 ' + pct + '%</span>';
      html += '</div>';
      html += '<div style="height:5px; background:var(--bg-input); border-radius:3px; overflow:hidden;">';
      html += '<div style="height:100%; width:' + pct + '%; background:var(--accent); border-radius:3px;"></div>';
      html += '</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-top:3px;">provided ' + v.g + ' \u00b7 received ' + v.r + ' \u00b7 avg ' + (v.avg || 0) + ' units</div>';
      html += '</div>';
    });
    return html;
  }

  function exDetailObservations(ts) {
    var cl = exClassifyChain(ts);
    if (!cl.observations.length) return '<div style="font-size: var(--fs-label); color:var(--text-faint);">No specific observations.</div>';
    var html = '';
    cl.observations.forEach(function(obs) {
      html += '<div style="display:flex; align-items:flex-start; gap:10px; margin-bottom:14px; padding-bottom:14px; border-bottom:1px solid var(--border);">';
      html += '<span style="color:var(--accent); font-size: var(--fs-label); flex-shrink:0; margin-top:2px;">&#9679;</span>';
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">' + obs.text + '</div>';
      html += '</div>';
    });
    return html;
  }

  function exDetailQuestions(items) {
    var html = '';
    items.forEach(function(item) {
      html += '<div style="margin-bottom:16px;">';
      html += '<div style="font-size: var(--fs-label); font-weight:500; color:var(--text); margin-bottom:6px;">' + item.q + '</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">' + item.a + '</div>';
      html += '</div>';
    });
    return html;
  }

  function exDetailNonhumanSignals(dev) {
    var html = '';
    var webgl = dev.webgl || '';
    if (exIsEmulator(dev)) {
      html += '<div style="display:flex; align-items:flex-start; gap:10px; margin-bottom:14px;">';
      html += '<span style="color:var(--red); font-size: var(--fs-label); flex-shrink:0; margin-top:2px;">&#9679;</span>';
      html += '<div><div style="font-size: var(--fs-label); color:var(--text); font-weight:500; margin-bottom:4px;">This is not a real phone</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">The graphics chip in this device is software pretending to be hardware. Real phones have physical chips made by companies like Qualcomm, ARM, or Apple. This device reports: ' + esc(webgl) + '. This is the signature of an emulator or virtual machine \u2014 a program that imitates a phone without being one.</div></div>';
      html += '</div>';
    }
    if (dev.touchPoints === 0) {
      html += '<div style="display:flex; align-items:flex-start; gap:10px; margin-bottom:14px;">';
      html += '<span style="color:var(--red); font-size: var(--fs-label); flex-shrink:0; margin-top:2px;">&#9679;</span>';
      html += '<div><div style="font-size: var(--fs-label); color:var(--text); font-weight:500; margin-bottom:4px;">No touch screen</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">Every smartphone has a touch screen. This device reports zero touch capability. That means it is either a desktop computer, a server, or a virtual machine. None of those are phones that a person carries and uses in daily life.</div></div>';
      html += '</div>';
    }
    if (dev.totalRecords >= 5 && dev.recordsWithSensor === 0) {
      html += '<div style="display:flex; align-items:flex-start; gap:10px; margin-bottom:14px;">';
      html += '<span style="color:var(--red); font-size: var(--fs-label); flex-shrink:0; margin-top:2px;">&#9679;</span>';
      html += '<div><div style="font-size: var(--fs-label); color:var(--text); font-weight:500; margin-bottom:4px;">No physical reality in any exchange</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">Across ' + dev.totalRecords + ' exchanges, this device has never recorded any motion, gravity, air pressure, or orientation. A real phone constantly feels the world around it \u2014 every tilt, every step, every change in altitude or weather. This phone appears to exist in a place where none of that happens.</div></div>';
      html += '</div>';
    }
    if (!html) {
      html = '<div style="font-size: var(--fs-label); color:var(--text-faint);">Device signals flagged during classification.</div>';
    }
    return html;
  }

  function exDetailDeviceSignals(dev) {
    var html = '';
    html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.7; margin-bottom:12px;">These are the physical characteristics of the device on the other end of this exchange. Each one tells you something about whether this is a real phone in a real person\u2019s hand.</div>';
    // Platform
    html += '<div style="padding:10px 0; border-bottom:1px solid var(--border);">';
    html += '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span style="font-size: var(--fs-label); color:var(--text-faint);">Platform</span><span style="font-size: var(--fs-label); color:var(--text); font-family:var(--font-mono);">' + esc(dev.platform || '\u2014') + '</span></div>';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">The operating system. Android and iOS are phones. Linux or Win32 is a computer.</div>';
    html += '</div>';
    // Screen
    html += '<div style="padding:10px 0; border-bottom:1px solid var(--border);">';
    html += '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span style="font-size: var(--fs-label); color:var(--text-faint);">Screen</span><span style="font-size: var(--fs-label); color:var(--text); font-family:var(--font-mono);">' + esc(dev.screen || '\u2014') + '</span></div>';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">The screen resolution. Phone screens are typically narrow and tall. Very large or square resolutions suggest a desktop monitor.</div>';
    html += '</div>';
    // Touch points
    html += '<div style="padding:10px 0; border-bottom:1px solid var(--border);">';
    html += '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span style="font-size: var(--fs-label); color:var(--text-faint);">Touch points</span><span style="font-size: var(--fs-label); color:var(--text); font-family:var(--font-mono);">' + (dev.touchPoints != null ? '' + dev.touchPoints : '\u2014') + '</span></div>';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">How many fingers the screen can detect at once. Phones report 5 or more. Zero means no touch screen at all.</div>';
    html += '</div>';
    // GPU
    html += '<div style="padding:10px 0; border-bottom:1px solid var(--border);">';
    html += '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span style="font-size: var(--fs-label); color:var(--text-faint);">Graphics chip</span><span style="font-size: var(--fs-label); color:var(--text); font-family:var(--font-mono); max-width:60%; text-align:right; word-break:break-word;">' + esc(dev.webgl || '\u2014') + '</span></div>';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">The hardware that draws the screen. Real phones have chips from Qualcomm (Adreno), ARM (Mali), or Apple. Software renderers like SwiftShader or llvmpipe mean the device is simulated.</div>';
    html += '</div>';
    if (dev.totalRecords > 0) {
      var sensorPct = Math.round(dev.recordsWithSensor / dev.totalRecords * 100);
      var geoPct = Math.round(dev.recordsWithGeo / dev.totalRecords * 100);
      html += '<div style="margin-top:12px; font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">';
      html += 'Sensor coverage: <strong style="color:var(--accent);">' + sensorPct + '%</strong> \u00b7 Location: <strong style="color:var(--accent);">' + geoPct + '%</strong>';
      if (dev.pohSnapshots > 0) html += ' \u00b7 Proof-of-human: <strong style="color:var(--accent);">' + dev.pohSnapshots + '</strong>';
      if (dev.pingRecords > 0) html += ' (' + dev.pingRecords + ' heartbeat' + (dev.pingRecords > 1 ? 's' : '') + ')';
      html += '</div>';
    }
    return html;
  }

  // =====================================================
  // MAIN TEXTURE RENDER — Four states
  // =====================================================

  // ===== Screen 4: the chain read (ruled Oct 1) =====
  // The overlap drawing: you on the left, them on the right, dots are
  // people each has exchanged with, the middle is people you both know,
  // labelled by count only. One line about the two of you. Two bare
  // icons: the shield reads the device, the thread reads the chain.
  function exDistinctPeople(chain) {
    var seen = {};
    (chain || []).forEach(function(r) {
      if (!HCP.isAct(r)) return;
      var k = r.counterparty || '';
      if (k) seen[k] = 1;
    });
    return Object.keys(seen);
  }
  function exOverlapSalt() {
    var a = state.fingerprint || '', b = (sessionPartner && sessionPartner.fingerprint) || '';
    return a < b ? a + '|' + b : b + '|' + a;
  }
  var _exOverlapCache = { salt: null, shared: null };
  async function exComputeShared(theirHashes) {
    var salt = exOverlapSalt();
    if (_exOverlapCache.salt === salt && _exOverlapCache.shared !== null) return _exOverlapCache.shared;
    var set = {};
    (theirHashes || []).forEach(function(h) { set[h] = 1; });
    var mine = exDistinctPeople(state.chain);
    var n = 0;
    for (var i = 0; i < mine.length; i++) {
      var h = (await sensorSha256(salt + ':' + mine[i])).substring(0, 16);
      if (set[h]) n++;
    }
    _exOverlapCache = { salt: salt, shared: n };
    return n;
  }
  function exOverlapSVG(mine, theirs, shared, seed) {
    var s = seed || 7; function rnd() { s = (s * 9301 + 49297) % 233280; return s / 233280; }
    var W = 264, H = 150, r = 62, cx1 = 92, cx2 = 172, cy = 75;
    // Past a few hundred the dots become a tone and the figure carries it.
    var cap = 300, dr = 2.2;
    function scaleN(n) { if (n <= 60) return n; if (n <= cap) return Math.round(60 + (n - 60) * 0.5); return cap; }
    var dots = '';
    function inC(x, y, cx) { return (x - cx) * (x - cx) + (y - cy) * (y - cy) < r * r; }
    function place(n, want) {
      var k = 0, tries = 0;
      while (k < n && tries < 6000) {
        tries++;
        var x = 20 + rnd() * (W - 40), y = 10 + rnd() * (H - 20);
        var a = inC(x, y, cx1), b = inC(x, y, cx2);
        var ok = want === 'B' ? (a && b) : want === 'L' ? (a && !b) : (!a && b);
        if (ok) { dots += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + dr + '" fill="var(--text-dim)"/>'; k++; }
      }
    }
    place(scaleN(Math.max(0, mine - shared)), 'L');
    place(scaleN(Math.max(0, theirs - shared)), 'R');
    place(scaleN(shared), 'B');
    var mid = shared > 0 ? shared + ' ' + (shared === 1 ? 'person' : 'people') + ' you both know' : 'no one in common yet';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%; max-width:300px; display:block; margin:0 auto;">'
      + '<circle cx="' + cx1 + '" cy="' + cy + '" r="' + r + '" fill="var(--accent-light)" stroke="var(--border)"/>'
      + '<circle cx="' + cx2 + '" cy="' + cy + '" r="' + r + '" fill="var(--accent-light)" stroke="var(--border)"/>'
      + dots
      + '<text x="' + ((cx1 + cx2) / 2) + '" y="' + (cy + r + 12) + '" text-anchor="middle" font-size="11" fill="var(--text-dim)">' + mid + '</text>'
      + '<text x="' + (cx1 - r) + '" y="' + (cy + r + 12) + '" font-size="11" fill="var(--text-faint)">you</text>'
      + '<text x="' + (cx2 + r) + '" y="' + (cy + r + 12) + '" text-anchor="end" font-size="11" fill="var(--text-faint)">them</text>'
      + '</svg>';
  }
  function exShieldSVG(color, size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24"><path d="M12 2 4 5.5v6c0 5 3.4 8.6 8 10.5 4.6-1.9 8-5.5 8-10.5v-6L12 2z" fill="' + color + '"/></svg>';
  }
  function exThreadSVG(size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"><path d="M3 12c3-6 6-6 9 0s6 6 9 0"/><path d="M3 17c3-6 6-6 9 0s6 6 9 0" opacity=".45"/></svg>';
  }
  // The shield reads the device: green when the phone behaves like a
  // phone, red when the signals alarm, gray when there is not enough to
  // tell. It says nothing about the person.
  function exShieldRead(ts) {
    var v = ts && ts.pohVerdict;
    if (!v) return { color: '#9B948C', title: 'Not enough history to tell yet.', body: 'This phone is new to HEP. Nothing is wrong; there is just not much to read.' };
    if (v.tone === 'alarming') return { color: 'var(--red)', title: 'This phone does not behave like a phone.', body: 'Its signals over the last weeks look unlike a person carrying it. That is all this says. It is worth asking about before you continue.' };
    if (v.tone === 'strong') return { color: 'var(--green)', title: 'This phone behaves like a phone.', body: 'Its movement, timing and sensors over the last weeks look like a person carrying it. That is all this says. It says nothing about the person.' };
    return { color: '#9B948C', title: 'Not enough history to tell yet.', body: 'This phone has not given HEP much to read. Nothing is wrong; there is just not much there.' };
  }
  function exMonthYear(ts) {
    if (!ts) return '';
    var d = new Date(ts); if (isNaN(d)) return '';
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  function exAgo(ts) {
    if (!ts) return '';
    var d = new Date(ts); if (isNaN(d)) return '';
    var days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days <= 0) return 'today'; if (days === 1) return 'yesterday';
    if (days < 30) return days + ' days ago';
    var months = Math.floor(days / 30); if (months < 12) return months + (months === 1 ? ' month ago' : ' months ago');
    var years = Math.floor(days / 365); return years + (years === 1 ? ' year ago' : ' years ago');
  }
  var _exChainReadState = { mine: 0, theirs: 0, shared: 0, shieldOpen: false, threadOpen: false, photoOpen: false };
  function exRenderChainRead() {
    var container = document.getElementById('ex-texture-content');
    if (!container) return;
    var ts = _textureTs;
    if (!ts && sessionPartner && sessionPartner.thread_snapshot) {
      ts = sessionPartner.thread_snapshot;
      if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) { ts = null; } }
    }
    var name = (ts && ts._name) || 'The other person';
    var mine = exDistinctPeople(state.chain).length;
    var theirs = (ts && typeof ts._people === 'number') ? ts._people : null;
    var st = _exChainReadState;
    st.mine = mine; st.theirs = theirs === null ? 0 : theirs;
    var shared = st.shared;
    var theirN = (ts && ts.n) || 0;

    // One line about the two of you
    var line;
    if (!ts) line = 'Reading their chain';
    else if (theirs === null) line = 'Their app is an older version, so their reach cannot be drawn yet.';
    else if (theirN === 0) line = name + '\'s chain is new. No one in common yet; this is new ground.';
    else {
      var union = mine + st.theirs - shared;
      line = 'Your networks hold ' + union + ' ' + (union === 1 ? 'person' : 'people') + ' between them';
      line += shared > 0 ? '; ' + shared + ' ' + (shared === 1 ? 'is the same person.' : 'are the same people.') : '.';
    }

    var sh = exShieldRead(ts);
    // v2.133.0 (Michael, Oct 13): the photo check. Their current photo above the name,
    // the first photo peeking out behind it; tap opens both (exPhotoSheetHTML). No words
    // (DESIGN.md rule 15 exception, ruled Oct 13). One photo: no fringe. None: the initial.
    var html = exPhotoStackHTML(ts, name);
    html += '<div class="exs-h" style="text-align:center;">' + esc(name) + '</div>';
    html += '<div style="height:8px"></div>';
    html += exOverlapSVG(mine, st.theirs, shared, 11); // v2.126.0 (Michael, Oct 6 walk): both phones see the rings; the starter had only the line.
    html += '<div style="height:10px"></div><div class="exs-m" style="text-align:center;">' + esc(line) + '</div>';
    html += '<div style="height:16px"></div>';
    html += '<div class="exs-icons">';
    html += '<button class="exs-icon" onclick="App.exToggleShieldPop()">' + exShieldSVG(sh.color, 34) + '<div class="exs-f">device</div></button>';
    html += '<button class="exs-icon" onclick="App.exToggleThreadPanel()">' + exThreadSVG(34) + '<div class="exs-f">chain</div></button>';
    html += '</div>';
    html += '<div class="exs-grow"></div>';
    html += '<div id="ex-cr-action">' + exCRActionHTML() + '</div>';
    html += '<div class="exs-cancelrow"><button class="exs-cancel" onclick="App.exCancelExchange()">Cancel exchange</button></div>';
    if (st.shieldOpen) html += exShieldSheetHTML(ts, 'App.exToggleShieldPop()');
    if (st.threadOpen) html += exThreadPanelHTML(ts, name, shared);
    if (st.photoOpen) html += exPhotoSheetHTML(ts);
    container.innerHTML = html;

    exChainReadXRefresh();

    // The shared count needs hashing, so it lands a moment after the
    // first paint. Not on the proposal/confirm path.
    if (ts && ts._ppl && _exOverlapCache.salt !== exOverlapSalt()) {
      exComputeShared(ts._ppl).then(function(n) {
        if (n !== st.shared) { st.shared = n; var t = document.getElementById('ex-step-texture'); if (t && t.classList.contains('active')) exRenderChainRead(); }
      }).catch(function(e) { console.log('[ex-flow] overlap compute failed:', e.message); });
    }
  }
  // The six-line summary behind the thread icon. The productive pattern
  // texture replaces most of this when it is built; this is the slot.
  // The one surface for anything that opens over an exchange screen
  // (Michael, Oct 2): a full sheet, title at the top, X top right,
  // content below. Nothing else closes it.
  function exSheetHTML(title, body, closeFn) {
    return '<div class="exs-sheet"><div class="exs-sheet-head"><div class="exs-h">' + title + '</div><button class="exs-x" aria-label="Close" onclick="' + closeFn + '">&#215;</button></div>' + body + '</div>';
  }
  function exShieldSheetHTML(ts, closeFn) {
    var sh = exShieldRead(ts);
    var body = '<div style="display:flex; justify-content:center; margin:10px 0 18px">' + exShieldSVG(sh.color, 56) + '</div>';
    body += '<div class="exs-h" style="text-align:center; font-size:17px">' + esc(sh.title) + '</div>';
    body += '<div class="exs-m" style="text-align:center; margin-top:10px">' + esc(sh.body) + '</div>';
    body += '<div class="exs-f" style="text-align:center; margin-top:18px">The shield reads the phone. It never reads the person.</div>';
    return exSheetHTML('Device', body, closeFn);
  }
  function exThreadPanelHTML(ts, name, shared, extra, closeFn) {
    var lines = [];
    if (ts) {
      if (ts.t0) lines.push('Chain started <b>' + esc(exMonthYear(ts.t0)) + '</b>');
      lines.push('<b>' + (ts.n || 0) + '</b> ' + ((ts.n || 0) === 1 ? 'exchange' : 'exchanges'));
      if (typeof ts._people === 'number') lines.push('with <b>' + ts._people + '</b> ' + (ts._people === 1 ? 'person' : 'people'));
      var cats = ts.cats ? Object.keys(ts.cats).filter(function(k) { return k !== 'uncategorized' && k !== 'other'; }).sort(function(a, b) { return ts.cats[b].n - ts.cats[a].n; }).slice(0, 2) : [];
      if (cats.length) lines.push('mostly ' + cats.map(function(c) { return '<b>' + esc(c.toLowerCase()) + '</b>'; }).join(' and '));
      lines.push('<b>' + shared + '</b> ' + (shared === 1 ? 'person' : 'people') + ' you both know');
      if (ts.t1) lines.push('last exchange <b>' + esc(exAgo(ts.t1)) + '</b>');
    } else {
      lines.push('Still reading their chain');
    }
    // "See the whole chain" (walkthrough) has nothing behind it yet: the
    // snapshot carries a summary, not records. Added when the productive
    // pattern texture lands here.
    var h = '<div class="exs-lines">' + lines.map(function(l) { return '<div>' + l + '</div>'; }).join('') + '</div>' + (extra || '');
    return exSheetHTML('Chain', h, closeFn || 'App.exToggleThreadPanel()');
  }
  // The photo check (v2.133.0). Two photos travel in the snapshot: the first, fixed in
  // genesis and unchangeable, and the current one the person chose to show. Someone who
  // copied a chain can swap the second but not the first. The app shows both; the person
  // decides. It never says this is or is not them.
  function exPhotosOf(ts) {
    var first = (ts && ts._genesisPhoto) || '';
    var now = (ts && ts._photo) || '';
    if (now && first && now === first) now = '';
    return { first: first, now: now, firstTs: ts && ts._genesisPhotoTs, nowTs: ts && ts._photoTs };
  }
  function exPhotoStackHTML(ts, name) {
    var p = exPhotosOf(ts);
    var h = '<div class="exs-person">';
    if (!p.first && !p.now) {
      h += '<div class="exs-stack single"><div class="exs-av">' + esc(exInitial(name)) + '</div></div>';
    } else if (p.first && p.now) {
      h += '<button class="exs-stack" aria-label="Photo check" onclick="App.exTogglePhotoSheet()"><div class="exs-av behind"><img src="' + p.first + '" alt=""></div><div class="exs-av"><img src="' + p.now + '" alt=""></div></button>';
    } else {
      h += '<button class="exs-stack single" aria-label="Photo check" onclick="App.exTogglePhotoSheet()"><div class="exs-av"><img src="' + (p.first || p.now) + '" alt=""></div></button>';
    }
    h += '</div><div style="height:8px"></div>';
    return h;
  }
  function exPhotoSheetHTML(ts) {
    var p = exPhotosOf(ts);
    var one = function(src, lab, when) { return '<div class="exs-cmp-one"><div class="exs-cmp-pic"><img src="' + src + '" alt=""></div><div class="exs-cmp-lab">' + lab + '</div><div class="exs-f">' + esc(when ? exMonthYear(when) : '') + '</div></div>'; };
    var body = '<div class="exs-cmp">';
    if (p.first) body += one(p.first, 'First photo', p.firstTs);
    if (p.now) body += one(p.now, 'Now', p.nowTs);
    body += '</div>';
    return exSheetHTML('Photo check', body, 'App.exTogglePhotoSheet()');
  }
  function exTogglePhotoSheet() { _exChainReadState.photoOpen = !_exChainReadState.photoOpen; _exChainReadState.shieldOpen = false; _exChainReadState.threadOpen = false; exRenderChainRead(); }
  function exToggleShieldPop() { _exChainReadState.shieldOpen = !_exChainReadState.shieldOpen; _exChainReadState.threadOpen = false; _exChainReadState.photoOpen = false; exRenderChainRead(); }
  function exToggleThreadPanel() { _exChainReadState.threadOpen = !_exChainReadState.threadOpen; _exChainReadState.shieldOpen = false; _exChainReadState.photoOpen = false; exRenderChainRead(); }

  function exRenderTexture() {
    var container = document.getElementById('ex-texture-content');
    if (!sessionPartner) {
      container.innerHTML = '<div class="empty-state">No partner data available.</div>';
      return;
    }

    var ts = sessionPartner.thread_snapshot;
    if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) {} }
    _textureTs = ts; // stash for detail views
    var name = (ts && ts._name) || 'This person';
    var dev = (ts && ts._device) || {};
    var html = '';

    // --- Brand new participant (zero records) ---
    if (!ts || !ts.n) {
      var cl = ts ? exClassifyChain(ts) : { state: 'young', observations: [] };
      // Check non-human even on empty chain
      if (cl.state === 'nonhuman') {
        html += exRenderNonhuman(ts, name, dev, cl);
      } else {
        html += exRenderNew(ts, name, dev);
      }
      container.innerHTML = html;
      return;
    }

    // --- Classify ---
    var cl = exClassifyChain(ts);

    if (cl.state === 'nonhuman') {
      html = exRenderNonhuman(ts, name, dev, cl);
    } else if (cl.state === 'young') {
      html = exRenderYoung(ts, name, dev, cl);
    } else if (cl.state === 'unusual') {
      html = exRenderUnusual(ts, name, dev, cl);
    } else {
      html = exRenderHealthy(ts, name, dev, cl);
    }

    container.innerHTML = html;
  }

  // --- State: Brand new (0 records, real device) ---
  function exRenderNew(ts, name, dev) {
    var html = '<div style="padding:16px; background:rgba(42,90,143,0.04); border:1px solid rgba(42,90,143,0.12); border-radius:var(--radius); overflow:hidden;">';
    html += '<div style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">';
    html += '<span style="font-size:18px; color:var(--blue);">&#9679;</span>';
    html += '<div style="font-size: var(--fs-body); font-weight:600; color:var(--blue);">New participant</div>';
    html += '</div>';
    html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">';
    html += esc(name) + ' has no exchange history yet. Everyone starts somewhere.';
    html += '</div>';
    // Device check even on new
    if (dev.touchPoints > 0 && !exIsEmulator(dev)) {
      html += '<div style="display:flex; align-items:center; gap:6px; margin-top:10px; font-size: var(--fs-caption); color:var(--text-faint);">';
      html += '<span style="color:var(--green);"><svg class="icon icon-md"><use href="#icon-check"/></svg></span> Real phone';
      html += '</div>';
    }
    html += '</div>';
    // Detail links
    html += '<div style="padding:0 4px;">';
    html += exDetailLink('&#9679;', 'Learn what makes a chain young', 'young-thin');
    html += exDetailLink('&#9679;', 'Why network depth matters', 'young-depth');
    html += exDetailLink('&#9679;', 'Questions to consider asking this person', 'young-questions');
    if (dev.webgl || dev.platform) {
      html += exDetailLink('&#9679;', 'View device details', 'device-signals');
    }
    html += '</div>';
    return html;
  }

  // --- State: Young ---
  function exRenderYoung(ts, name, dev, cl) {
    var html = '<div style="padding:16px; background:rgba(42,90,143,0.04); border:1px solid rgba(42,90,143,0.12); border-radius:var(--radius); overflow:hidden;">';
    html += '<div style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">';
    html += '<span style="font-size:18px; color:var(--blue);">&#9679;</span>';
    html += '<div style="font-size: var(--fs-body); font-weight:600; color:var(--blue);">This chain is young.</div>';
    html += '</div>';
    html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">';
    html += esc(name) + ' has ' + ts.n + ' exchange' + (ts.n > 1 ? 's' : '') + ' on record. What is here looks genuine \u2014 the chain just has not had time to build depth yet.';
    html += '</div>';

    // Observations within young
    if (cl.observations.length > 0) {
      html += '<div style="margin-top:12px; padding-top:10px; border-top:1px solid rgba(42,90,143,0.12);">';
      cl.observations.forEach(function(obs) {
        html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5; margin-bottom:4px;">\u2022 ' + obs.text + '</div>';
      });
      html += '</div>';
    }

    // Cooperation bar
    html += exCoopBar(ts.g, ts.r);

    // Device confirmation
    if (dev.touchPoints > 0 && !exIsEmulator(dev)) {
      html += '<div style="display:flex; align-items:center; gap:6px; margin-top:10px; font-size: var(--fs-caption); color:var(--text-faint);">';
      html += '<span style="color:var(--green);"><svg class="icon icon-md"><use href="#icon-check"/></svg></span> Real phone';
      html += '</div>';
    }

    html += '</div>';

    // Detail links
    html += '<div style="padding:0 4px;">';
    html += exDetailLink('&#9679;', 'Learn what makes a chain young', 'young-thin');
    html += exDetailLink('&#9679;', 'Why network depth matters', 'young-depth');
    html += exDetailLink('&#9679;', 'Questions to consider asking this person', 'young-questions');
    if (dev.webgl || dev.platform) {
      html += exDetailLink('&#9679;', 'View device details', 'device-signals');
    }
    html += '</div>';
    return html;
  }

  // --- State: Unusual ---
  function exRenderUnusual(ts, name, dev, cl) {
    var months = '';
    if (ts.t0) {
      var m = Math.round((Date.now() - new Date(ts.t0).getTime()) / (1000 * 60 * 60 * 24 * 30));
      if (m >= 1) months = ' over ' + m + ' month' + (m > 1 ? 's' : '');
    }
    var html = '<div style="padding:16px; background:rgba(42,90,143,0.04); border:1px solid rgba(42,90,143,0.12); border-radius:var(--radius); overflow:hidden;">';
    html += '<div style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">';
    html += '<span style="font-size:18px; color:var(--accent);"><svg class="icon icon-md"><use href="#icon-warning"/></svg></span>';
    html += '<div style="font-size: var(--fs-body); font-weight:600; color:var(--accent);">Some things here are unusual.</div>';
    html += '</div>';
    html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">';
    html += esc(name) + ' has ' + ts.n + ' exchanges' + months + '. ';
    html += 'This person may be perfectly honest, but some patterns do not match what you would typically see. It is worth understanding what you are looking at before you proceed.';
    html += '</div>';

    // Cooperation bar
    html += exCoopBar(ts.g, ts.r);

    html += '</div>';

    // Detail links
    html += '<div style="padding:0 4px;">';
    html += exDetailLink('&#9679;', 'Learn what caught our attention', 'unusual-attention', true);
    html += exDetailLink('&#9679;', 'What this means for you if you choose to transact', 'unusual-means');
    html += exDetailLink('&#9679;', 'Questions to consider asking this person', 'unusual-questions');
    html += exDetailLink('&#9679;', 'Learn how gaming the system works \u2014 and what it costs', 'unusual-gaming');
    if (dev.webgl || dev.platform) {
      html += exDetailLink('&#9679;', 'View device details', 'device-signals');
    }
    html += '</div>';
    return html;
  }

  // --- State: Non-human ---
  function exRenderNonhuman(ts, name, dev, cl) {
    var html = '<div style="padding:16px; background:rgba(204,68,68,0.04); border:1px solid rgba(204,68,68,0.15); border-radius:var(--radius); overflow:hidden;">';
    html += '<div style="display:flex; align-items:flex-start; gap:10px; margin-bottom:8px;">';
    html += '<span style="font-size:18px; color:var(--red); flex-shrink:0; margin-top:2px;"><svg class="icon icon-md"><use href="#icon-x"/></svg></span>';
    html += '<div style="font-size: var(--fs-body); font-weight:600; color:var(--red); line-height:1.4;">This person is using a device that does not behave like a normal phone.</div>';
    html += '</div>';
    html += '<div style="font-size: var(--fs-label); color:var(--text-dim); line-height:1.6;">';
    html += 'The person you are dealing with may be real, but the device they are holding is not behaving the way any normal person\u2019s phone would. Multiple signals point to a simulated or automated device.';
    html += '</div>';
    html += '</div>';

    // Detail links
    html += '<div style="padding:0 4px;">';
    html += exDetailLink('&#9679;', 'Learn what makes this non-human', 'nonhuman-what', true);
    html += exDetailLink('&#9679;', 'What this means for you if you choose to transact', 'nonhuman-means');
    html += exDetailLink('&#9679;', 'Questions to consider asking this person', 'nonhuman-questions');
    html += exDetailLink('&#9679;', 'How fabricated chains extract from communities', 'nonhuman-extract');
    html += exDetailLink('&#9679;', 'View device details', 'device-signals');
    html += '</div>';
    return html;
  }

  function exContinueFromTexture() {
    if (sessionRole === 'proposer') {
      // Screen 6, the three beats (ruled Oct 1). The old form setup that
      // lived here was removed in v2.66.2 (see git history).
      showExStep('form');
      document.getElementById('exchange-header').textContent = 'New exchange';
      exBeatsOpen();
    } else if (sessionProposal) {
      showExStep('rv');
      exRenderRV('review');
    } else {
      // Receiver, nothing yet: stay on the chain read (no wait screen).
      exBackToTexture();
      startSessionPoll();
    }
  }

  function exBackToTexture() {
    if (exOffActive && !sessionPartner) { exOffCancel(); return; } // v2.146.0: no chain read before the beats on the scan path
    showExStep('texture');
    exRenderChainRead();
  }
  // Once a proposal is waiting, the receiver's chain read is the floor
  // (ruled Oct 2, twelfth session): Review proposal or Cancel exchange,
  // no X, no way back to Verify.
  // The bottom of the chain read (ruled Oct 2, tenth session). The
  // receiver stays here while waiting: a pulsing line where the button
  // will be, then "<name> sent a proposal." and Review proposal. Only
  // this slot changes, so the screen never moves under the person and
  // an open reading sheet is left alone. The separate receiver-wait
  // screen is gone. The proposer keeps Continue until the merged
  // proposer chain read lands.
  function exCRActionHTML() {
    if (sessionRole === 'proposer') return exCRProposerHTML();
    var named = exPartnerName() !== 'The other person';
    var n = esc(exPartnerName());
    if (typeof sessionProposal !== 'undefined' && sessionProposal) {
      return '<div class="exs-m" style="text-align:center; margin-bottom:12px;">' + (named ? n : 'They') + ' sent a proposal.</div>' +
        '<button class="btn btn-primary" id="ex-cr-continue" style="width:100%;" onclick="App.exReviewConfirm()">Review proposal</button>';
    }
    return '<div class="exs-wait" id="ex-cr-wait" style="padding:15px 0;"><i></i>Waiting for ' + (named ? n + '\u2019s' : 'their') + ' proposal</div>';
  }
  // ===== The pair on the proposal (ruled Nov 30 by Michael, mockup Q9pgaHbrVimHTvss2R3q2V; from the Oct 22
  // demo, where an exchange ran backwards). Every proposal screen (the chain read's choice, the lists, the
  // picked item, the form, Wait, and the confirmer's Review) carries the two faces: you on the left, the other
  // person on the right, on both phones. Only the line between them changes side: the undulating wave of the
  // close (Michael, Nov 30: keep the undulating line), travelling toward the one who is paid, with the number
  // above it once it is known. Under each name its role, Provides in blue and Receives in amber (rule 16).
  // Under the faces one plain sentence, "You are paying Paul 400." / "Paul is paying you 400." (the word is
  // "paid", ruled Oct 29). Display only: nothing here is sent anywhere.
  var _exPairSeq = 0, _exPairRaf = 0;
  function exPairFace(cx, name, photo, isYou, role) {
    var fill = isYou ? 'var(--accent-light)' : 'var(--bg-input)';
    var col = isYou ? 'var(--accent)' : 'var(--text-dim)';
    var rc = role === 'provider' ? 'var(--accent)' : 'var(--amber)';
    var g = '<g>';
    if (role) g += '<circle cx="' + cx + '" cy="70" r="40" fill="none" stroke="' + rc + '" stroke-width="2"/>';
    g += '<circle cx="' + cx + '" cy="70" r="34" fill="' + fill + '"/>';
    if (photo) {
      var cid = 'exs-pc' + (++_exPairSeq);
      g += '<clipPath id="' + cid + '"><circle cx="' + cx + '" cy="70" r="34"/></clipPath>'
        + '<image href="' + esc(photo) + '" x="' + (cx - 34) + '" y="36" width="68" height="68" preserveAspectRatio="xMidYMid slice" clip-path="url(#' + cid + ')"/>';
    } else {
      g += '<text x="' + cx + '" y="79" text-anchor="middle" font-size="24" font-weight="600" fill="' + col + '">' + esc(exInitial(name)) + '</text>';
    }
    // A face has about 100 px of room for its name: a long name shows its first word, then is cut.
    var nm = isYou ? 'You' : String(name || '');
    if (nm.length > 12) { nm = nm.trim().split(/\s+/)[0]; if (nm.length > 12) nm = nm.slice(0, 11) + '\u2026'; }
    g += '<text x="' + cx + '" y="130" text-anchor="middle" font-size="15" font-weight="600" fill="var(--text)">' + esc(nm) + '</text>';
    if (role) g += '<text x="' + cx + '" y="150" text-anchor="middle" font-size="13" fill="' + rc + '">' + (role === 'provider' ? 'Provides' : 'Receives') + '</text>';
    return g + '</g>';
  }
  // The close's wave (exPlayCompletion), at full height, mirrored when it runs to the left.
  function exPairWaveD(toRight, t) {
    var d = '';
    for (var x = 96; x <= 206; x += 2) {
      var env = Math.sin(Math.PI * (x - 96) / 110);
      var y = 70 + env * 9 * Math.sin((x - 96) / 9 - t * 7);
      d += (x === 96 ? 'M' : 'L') + (toRight ? x : 304 - x) + ' ' + y.toFixed(1) + ' ';
    }
    return d;
  }
  function exPairFmt(v) { return (v === '' || v === null || v === undefined || isNaN(Number(v))) ? '' : Number(v).toLocaleString(); }
  function exPairSVG(dir, other, value) {
    var myName = (state.declarations && state.declarations.name) || 'You';
    var meRole = dir === 'provided' ? 'provider' : dir === 'received' ? 'receiver' : null;
    var otherRole = dir === 'provided' ? 'receiver' : dir === 'received' ? 'provider' : null;
    var ht = dir ? 160 : 140;
    var h = '<svg class="exs-pair" width="304" height="' + ht + '" viewBox="0 0 304 ' + ht + '" role="img" aria-label="' + esc(exPairLine(dir, other, value) || 'You and ' + other) + '">';
    h += exPairFace(52, myName, exMyPhoto(), true, meRole);
    h += exPairFace(252, other, exOtherPhoto(exRVTs()), false, otherRole);
    if (dir) {
      var toRight = dir === 'received'; // toward the one who is paid: right when you pay, left when you are paid
      h += '<path class="exs-pairwave" data-r="' + (toRight ? 1 : 0) + '" d="' + exPairWaveD(toRight, 0) + '" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round"/>';
      h += '<path d="' + (toRight ? 'M202 61 L212 70 L202 79' : 'M102 61 L92 70 L102 79') + '" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>';
      h += '<text class="exs-pair-val" x="152" y="44" text-anchor="middle" font-size="26" font-weight="600" fill="var(--text)">' + exPairFmt(value) + '</text>';
    }
    return h + '</svg>';
  }
  function exPairLine(dir, other, value) {
    if (!dir) return '';
    var named = other && other !== 'The other person';
    var s = dir === 'received' ? 'You are paying ' + (named ? other : 'the other person') : (named ? other : 'The other person') + ' is paying you';
    var v = exPairFmt(value);
    return s + (v ? ' ' + v : '') + '.';
  }
  // o: { dir, other, value, pick (true on the chain read: the two rows that choose), sw (onclick of Switch, or none) }
  function exPairBlock(o) {
    var h = exPairSVG(o.dir, o.other, o.value);
    if (!o.dir) {
      if (!o.pick) return h;
      var n = o.other && o.other !== 'The other person' ? esc(o.other) : '';
      h += '<div style="margin-top:6px">';
      h += '<button class="exs-row" style="text-align:left;" onclick="App.exCRPick(\'received\')"><div class="exs-rowmain"><div class="exs-body">You are paying ' + (n || 'the other person') + '</div></div><span class="exs-dir-arrow" aria-hidden="true">&rarr;</span></button>';
      h += '<button class="exs-row" style="text-align:left;" onclick="App.exCRPick(\'provided\')"><div class="exs-rowmain"><div class="exs-body">' + (n || 'The other person') + ' is paying you</div></div><span class="exs-dir-arrow" aria-hidden="true">&larr;</span></button>';
      return h + '</div>';
    }
    h += '<div class="exs-pair-line">' + esc(exPairLine(o.dir, o.other, o.value)) + '</div>';
    if (o.sw) h += '<div style="text-align:center; margin-top:8px;"><button class="exs-switch" onclick="' + o.sw + '">Switch</button></div>';
    setTimeout(exPairKick, 0);
    return h;
  }
  function exPairRule() { return '<div style="border-top:1px solid var(--border); margin:16px 0;"></div>'; }
  function exPayLabel() { return _exBeat.dir === 'provided' ? 'Paid to you' : 'You pay'; }
  // The form's number, typed: the pair and its sentence follow it.
  function exPairLive(host, dir, other, value) {
    if (!host) return;
    var t = host.querySelector('.exs-pair-val'); if (t) t.textContent = exPairFmt(value);
    var l = host.querySelector('.exs-pair-line'); if (l) l.textContent = exPairLine(dir, other, value);
  }
  // One clock for every wave on screen; it stops when none is showing (a hidden step, a closed sheet).
  function exPairKick() {
    if (_exPairRaf) return;
    try { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (_) {}
    var t0 = performance.now();
    function frame(now) {
      var ws = document.querySelectorAll('path.exs-pairwave'), live = 0, t = (now - t0) / 1000;
      for (var i = 0; i < ws.length; i++) {
        if (!ws[i].getClientRects().length) continue;
        live++; ws[i].setAttribute('d', exPairWaveD(ws[i].getAttribute('data-r') === '1', t));
      }
      _exPairRaf = live ? requestAnimationFrame(frame) : 0;
    }
    _exPairRaf = requestAnimationFrame(frame);
  }
  // The proposer's decision happens on the chain read (ruled Oct 2,
  // tenth session): below a thin line, Who is providing? with the two
  // boxes, which collapses after choosing into one sentence with a
  // small Switch; then the three rows. No Continue. This replaces the
  // separate who and doors screens.
  function exCRProposerHTML() {
    var other = exPartnerName(), d = _exBeat.dir;
    // v2.162.0: the pair replaces the two boxes and the caption (see The pair, above).
    var h = '<div style="border-top:1px solid var(--border); margin:4px 0 16px;"></div>';
    h += exPairBlock({ dir: d, other: other, value: '', pick: true, sw: d ? 'App.exCRSwitch()' : '' });
    if (!d) return h;
    h += '<div style="height:10px"></div>';
    var svcN = d === 'provided' ? exServices().length + pkList().length : 0;
    var pastN = exOwnActs(d).length;
    var door = function(t, sub, fn) {
      var live = !!fn;
      return '<button class="exs-row' + (live ? '' : ' off') + '" style="text-align:left;"' + (live ? ' onclick="' + fn + '"' : ' tabindex="-1"') + '><div class="exs-rowmain"><div class="exs-body">' + t + '</div><div class="exs-cap">' + sub + '</div></div>' + (live ? '<svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg>' : '') + '</button>';
    };
    if (d === 'provided') h += door('Services you offer', svcN ? svcN + ' listed' : 'None yet', svcN ? "App.exCRDoor('services')" : null);
    h += door('Past exchanges', pastN ? pastN + ' on your chain' : 'None yet', pastN ? "App.exCRDoor('past')" : null);
    h += door('Something new', 'Describe it', 'App.exCRNew()');
    return h;
  }
  function exCRPick(dir) { _exBeat.dir = dir; setDirection(dir); exCRActionRefresh(); }
  function exCRSwitch() { exCRPick(_exBeat.dir === 'provided' ? 'received' : 'provided'); }
  function exCRDoor(kind) { _exBeat.q = ''; showExStep('form'); exRenderBeat(2, kind); }
  function exCRNew() { showExStep('form'); exBeatNew(); }
  function exCRActionRefresh() {
    var slot = document.getElementById('ex-cr-action');
    if (slot) slot.innerHTML = exCRActionHTML();
    // v2.162.0: once the direction is chosen the three rows sit under the pair; bring them into view (no animation, rule 4a).
    if (slot && _exBeat.dir && sessionRole === 'proposer') { try { var r = slot.getBoundingClientRect(); if (r.bottom > window.innerHeight) slot.scrollIntoView({ block: 'end' }); } catch (_) {} }
  }
  function exChainReadIsFloor() {
    return typeof sessionProposal !== 'undefined' && !!sessionProposal;
  }
  function exChainReadXRefresh() {
    var tx = document.getElementById('ex-step-texture');
    var xb = document.getElementById('exchange-close');
    if (tx && xb && tx.classList.contains('active') && exChainReadIsFloor()) xb.style.visibility = 'hidden';
  }

  // ===== Screens 7 to 9: review, wait, the flowing number, completion =====
  // One layout, centered (Michael, Oct 2). The statement block says in
  // words who provides and who gives what; the holder's own number sits
  // under it and is the thing that moves on confirm. The other person's
  // device and chain readings are two small icons that open the one
  // sheet. Everything the completion needs is captured at render time
  // (_exRV.p, _exRV.other, _exRV.before), because the record write
  // clears the session before the completion plays.
  var _exRV = { state: null, before: 0, p: null, other: '', ts: null, shieldOpen: false, threadOpen: false, similarOpen: false, finish: false };
  function exStandingParts(st) {
    st = Math.round(st || 0);
    if (st >= 0) return { lab: 'Currency', num: st.toLocaleString(), amb: false };
    return { lab: 'Cosmic share', num: Math.abs(st).toLocaleString(), amb: true };
  }
  // What is being proposed, from whichever side holds it.
  function exRVProposalLive() {
    if (sessionRole === 'confirmer' && sessionProposal) {
      return { breakdown: sessionProposal.breakdown || null, value: Number(sessionProposal.value) || 0, task: sessionProposal.description || '', category: sessionProposal.category || '', duration: sessionProposal.duration || 0, myDirection: sessionProposal.direction === 'provided' ? 'received' : 'provided' };
    }
    var pp = state.pendingProposal && state.pendingProposal.details;
    if (pp) return { breakdown: state.pendingProposal.breakdown || null, value: Number(pp.value) || 0, task: pp.description || '', category: pp.category || '', duration: pp.duration || 0, myDirection: pp.energyState };
    return null;
  }
  function exRVProposal() { return _exRV.p || exRVProposalLive(); }
  function exRVTs() {
    var ts = _textureTs;
    if (!ts && sessionPartner && sessionPartner.thread_snapshot) {
      ts = sessionPartner.thread_snapshot;
      if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) { ts = null; } }
    }
    return ts || _exRV.ts || null;
  }
  function exRenderRV(st, opts) {
    opts = opts || {};
    var host = document.getElementById('ex-rv');
    if (!host) return;
    if (st) _exRV.state = st;
    st = _exRV.state;
    if (st === 'review' || st === 'wait') {
      // Capture for the completion.
      _exRV.p = exRVProposalLive() || _exRV.p;
      _exRV.other = sessionPartner ? exPartnerName() : (_exRV.other || 'The other person');
      _exRV.ts = exRVTs();
      _exRV.before = HCP.walletBalance(state.chain);
      _exRV.finish = false;
    }
    if (st === 'ended') { exFrameXRefresh(); host.innerHTML = exEndedHTML(); return; }
    var p = exRVProposal();
    if (!p) return;
    // Processing and Settled (ruled Oct 2, eleventh session) have their
    // own layout: no description header, nothing but the moment.
    exFrameXRefresh();
    if (st === 'ladder') { host.innerHTML = exLadderHTML(p); ldrPaint(); return; }
    if (st === 'notconfirmed') { host.innerHTML = exNotConfirmedHTML(p); return; }
    if (st === 'saycode') { host.innerHTML = exSayCodeHTML(p); return; }
    if (st === 'flow') { host.innerHTML = exSettleFlowHTML(p); return; }
    if (st === 'done') { host.innerHTML = exSettleDoneHTML(); return; }
    // Review and Wait (Oct 2 rulings 5 and 7, built v2.69.0): the picked
    // item's layout, left-aligned. Review has Confirm, This doesn't look
    // right, and Cancel exchange; Wait has only the pulsing line.
    if (st === 'review' || st === 'wait') {
      exFrameHeader();
      var o = _exRV.other || exPartnerName();
      var iProvide = p.myDirection === 'provided';
      // v2.162.0: the pair carries the direction and the number on both phones; the confirmer's Review is
      // where a backwards proposal is caught the second time.
      var cap = st === 'wait' ? 'Sent to ' + esc(o) : esc(o) + ' sent a proposal';
      var kd = exKindDur(p.category, p.duration ? formatDuration(p.duration) : '');
      var h = exPairBlock({ dir: p.myDirection, other: o, value: Number(p.value) || 0 }) + exPairRule();
      h += '<div class="exs-cap">' + cap + '</div>';
      h += '<div class="exs-t" style="margin-top:2px">' + esc(p.task) + '</div>';
      if (kd) h += '<div class="exs-lab" style="margin-top:4px">' + esc(kd) + '</div>';
      if (p.breakdown) h += exBreakdownHTML(p.breakdown, p.value);
      h += '<div style="height:28px"></div>';
      if (st === 'review') {
        h += '<button class="btn btn-primary" id="btn-session-accept" style="width:100%;" onclick="App.sessionConfirm()">Confirm</button>';
        h += '<button class="exs-quiet" onclick="App.exRVDecline()">This doesn\'t look right</button>';
        h += exCancelHTML();
      } else {
        h += '<div class="exs-wait"><i></i><span>Waiting for ' + esc(o) + ' to confirm</span></div>';
        h += '<div class="exs-grow"></div>';
      }
      host.innerHTML = h;
      return;
    }
    var other = _exRV.other || exPartnerName();
    var ts = exRVTs();
    var sh = exShieldRead(ts);
    var meta = exMetaLine(p.category, p.duration);
    var standing = (typeof opts.standing === 'number') ? opts.standing : HCP.walletBalance(state.chain);
    var sp = exStandingParts(standing);
    var html = '';
    var head = st === 'review' ? esc(other) + ' proposes' : st === 'wait' ? 'Your proposal' : st === 'declined' ? esc(other) + ' did not confirm' : st === 'done' ? 'Exchange complete' : 'Recording';
    html += '<div class="exs-m" style="margin:0; text-align:center">' + head + '</div>';
    html += '<div style="height:6px"></div>';
    html += '<div class="exs-h" style="font-size:22px; text-align:center">' + esc(p.task) + '</div>';
    if (meta) html += '<div class="exs-f" style="margin-top:4px; text-align:center">' + esc(meta) + '</div>';
    html += '<div style="height:18px"></div>';
    if (st === 'flow' || st === 'done') {
      // Completion (Michael, Oct 2): the other person's circle, the
      // arrow carrying the amount from them to you (or from you to
      // them), your number winding, then the check and the sentence.
      var down = p.myDirection === 'provided';
      var av = function(ch, lift) { return '<div class="exs-av" style="width:56px; height:56px; font-size:22px;' + (lift ? ' background:var(--accent); color:#fff; border-color:var(--accent);' : '') + '">' + esc(exInitial(ch)) + '</div>'; };
      html += '<div class="exs-flow' + (st === 'done' ? ' done' : '') + '">';
      html += '<div class="exs-person">' + av(other, false) + '<div class="exs-n">' + esc(other) + '</div></div>';
      html += '<div class="exs-arrowrow"><svg class="exs-varrow' + (down ? '' : ' up') + '" width="24" height="62" viewBox="0 0 24 62"><path class="shaft" d="' + (down ? 'M12 4v50' : 'M12 58V8') + '"/><polygon class="head" points="' + (down ? '5,48 12,58 19,48' : '5,14 12,4 19,14') + '"/></svg><div class="exs-ride">' + p.value.toLocaleString() + '</div></div>';
      html += '<div class="exs-person">' + av(state.declarations.name || 'You', true) + '<div class="exs-own"><div class="lab" id="ex-rv-lab">Your ' + sp.lab.toLowerCase() + '</div><div class="num big' + (sp.amb ? ' amb' : '') + '" id="ex-rv-num">' + sp.num + '</div><div class="exs-f" id="ex-rv-from">' + (st === 'done' && _exRV.fromLine ? esc(_exRV.fromLine) : '&nbsp;') + '</div></div></div>';
      html += '</div>';
    } else {
      html += exSayHTML(p.myDirection, other, p.value, 'ex-rv-say');
      html += '<div style="height:18px"></div>';
      // the holder's own number, the thing that moves
      html += '<div class="exs-own"><div class="lab" id="ex-rv-lab">Your ' + sp.lab.toLowerCase() + '</div><div class="num' + (sp.amb ? ' amb' : '') + '" id="ex-rv-num">' + sp.num + '</div></div>';
      if (st === 'review') {
        // The receiver reads the proposal and the chain together. The
        // provider already read the chain before the beats, so the wait
        // screen carries no icons (Michael, Oct 2).
        html += '<div style="height:16px"></div>';
        html += '<div class="exs-icons" style="gap:28px"><button class="exs-icon" onclick="App.exRVToggle(\'shield\')">' + exShieldSVG(sh.color, 26) + '<div class="exs-f">' + esc(other) + '\'s device</div></button><button class="exs-icon" onclick="App.exRVToggle(\'thread\')">' + exThreadSVG(26) + '<div class="exs-f">' + esc(other) + '\'s chain</div></button></div>';
      }
    }
    html += '<div class="exs-grow"></div>';
    if (st === 'review') {
      html += '<button class="btn btn-primary" id="btn-session-accept" style="width:100%;" onclick="App.sessionConfirm()">Confirm exchange</button>';
      html += '<button class="exs-quiet" onclick="App.exRVDecline()">This doesn\'t look right</button>';
    } else if (st === 'wait') {
      html += '<div class="exs-wait"><i></i><span>Waiting for ' + esc(other) + ' to confirm</span></div>';
      html += '<div style="height:10px"></div>';
      html += '<button class="exs-quiet" onclick="App.exRVLeaveWait()">Not now</button>';
    } else if (st === 'flow') {
      html += '<div class="exs-check" style="visibility:hidden"></div><div class="exs-m" style="margin-top:12px">&nbsp;</div><div style="height:18px"></div><div class="btn btn-primary" style="width:100%; visibility:hidden">Done</div>';
    } else if (st === 'done') {
      html += '<div class="exs-check exs-in"><svg viewBox="0 0 24 24"><path d="M5 12.5 10 17.5 19 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';
      html += '<div class="exs-m exs-in" style="text-align:center; margin-top:12px; font-size: var(--fs-label)">' + esc(opts.sentence || _exRV.sentence || '') + '</div>';
      html += '<div style="height:18px"></div>';
      html += '<button class="btn btn-primary exs-in" style="width:100%;" onclick="App.exRVDone()">Done</button>';
    } else if (st === 'declined') {
      html += '<div class="exs-m" style="text-align:center">Nothing was recorded. You can talk it over and try again.</div>';
      html += '<div style="height:10px"></div>';
      html += '<button class="btn btn-primary" style="width:100%;" onclick="App.exRVRetry()">Change the proposal</button>';
      html += '<button class="exs-quiet" onclick="App.closeExchange()">Not now</button>';
    }
    if (_exRV.shieldOpen) html += exShieldSheetHTML(ts, "App.exRVToggle('shield')");
    if (_exRV.threadOpen) html += exRVThreadPanel(ts, other, p);
    if (_exRV.similarOpen) html += exRVSimilarPanel(p);
    host.innerHTML = html;
  }
  // The chain sheet here carries the six lines plus "See similar
  // exchanges", which reads the holder's OWN history for this kind of
  // work. Own history only, never a going rate (Sept 18 rail).
  function exRVThreadPanel(ts, other, p) {
    var shared = _exChainReadState.shared || 0;
    var btn = '<div class="exs-grow"></div><button class="btn btn-secondary" style="width:100%" onclick="App.exRVToggle(\'similar\')">See similar exchanges</button>';
    return exThreadPanelHTML(ts, other, shared, btn, "App.exRVToggle('thread')");
  }
  function exRVSimilarPanel(p) {
    var cat = (p.category || '').trim().toLowerCase();
    var mine = state.chain.filter(function(r) { return HCP.isAct(r) && (r.category || '').trim().toLowerCase() === cat && cat; });
    var h = '<div class="exs-f" style="margin:0 0 12px">Your own history only. This is reading, not a going rate.</div>';
    if (!cat) h += '<div class="exs-m">No kind of work is named on this proposal, so there is nothing to match.</div>';
    else if (!mine.length) h += '<div class="exs-m">Nothing on your chain yet for this kind of work.</div>';
    else {
      mine.slice(-12).reverse().forEach(function(r) {
        h += '<div class="exs-item" style="cursor:default"><div><div class="t">' + esc(r.description || '') + (r.counterpartyName ? ', ' + esc(r.counterpartyName) : '') + '</div></div><div class="v">' + Number(r.value).toLocaleString() + '</div></div>';
      });
      var vals = mine.map(function(r) { return r.value; });
      h += '<div class="exs-m" style="margin-top:12px">You have agreed to ' + Math.min.apply(null, vals).toLocaleString() + ' to ' + Math.max.apply(null, vals).toLocaleString() + ' for ' + esc(p.category) + ' across ' + mine.length + ' ' + (mine.length === 1 ? 'exchange' : 'exchanges') + '.</div>';
    }
    return exSheetHTML('Your ' + esc(p.category || 'similar') + ' exchanges', h, "App.exRVToggle('similar')");
  }
  function exRVToggle(which) {
    if (which === 'shield') { _exRV.shieldOpen = !_exRV.shieldOpen; _exRV.threadOpen = false; _exRV.similarOpen = false; }
    else if (which === 'thread') { _exRV.threadOpen = !_exRV.threadOpen; _exRV.shieldOpen = false; _exRV.similarOpen = false; }
    else { _exRV.similarOpen = !_exRV.similarOpen; _exRV.threadOpen = false; _exRV.shieldOpen = false; }
    exRenderRV();
  }
  // Backing out to Home during the wait leaves the pending row as today
  // (the session stays alive in the background). Not closeExchange.
  function exRVLeaveWait() {
    closeModal('exchange');
    refreshHome();
    try { if (typeof switchTab === 'function' && activeTab !== 'home') switchTab('home'); } catch(_) {}
  }
  // "This doesn't look right" creates no record. The confirmer goes back
  // to the quiet wait and keeps listening, because the server accepts a
  // re-proposal on the same session; the proposer sees the decline and
  // can change the proposal or leave.
  function exRVDecline() {
    var back = function() {
      sessionProposal = null;
      _exRV.shieldOpen = false; _exRV.threadOpen = false; _exRV.similarOpen = false;
      exBackToTexture();
      try { sessionSetState('awaiting_proposal'); } catch(_) {}
      startSessionPoll();
    };
    sessionReject().then(back).catch(back);
  }
  function exRVRetry() {
    // A decline is a record of nothing. Reopen the beats with the
    // declined proposal as the starting point so it can be changed.
    var pp = state.pendingProposal && state.pendingProposal.details;
    window._fabPrefill = pp ? { description: pp.description || '', value: pp.value || '', category: pp.category || '', duration: pp.duration || 0, energyState: pp.energyState || 'provided' } : null;
    _sessionWritten = false;
    showExStep('form');
    exBeatsOpen();
  }
  // Done on the completion screen. closeExchange runs the invite
  // pipeline hooks the write owed (see _exRV.finish in closeExchange).
  function exRVDone() { closeExchange(); }
  function exRVIsShowing() {
    var step = document.getElementById('ex-step-rv');
    var ov = document.getElementById('exchange-overlay');
    return !!(step && step.classList.contains('active') && ov && ov.classList.contains('active'));
  }
  // After the record is written: the holder's own number moves by the
  // agreed amount over about two seconds, then the check and one
  // sentence stay until Done is tapped. Returns false if the layout is
  // not on screen, so the caller finishes without the animation.
  // Processing, then Settled (ruled Oct 2, eleventh session; see
  // registry Component 2, surface rulings items 8 and 9). Horizontal on
  // both phones: the receiver on the left, the provider on the right. A
  // wave runs from receiver to provider carrying the amount, which
  // counts down to 0 as it crosses (the transaction clearing; value
  // transfers from consumer to producer, a wave carries energy without
  // carrying the water). Both circles show only what this exchange
  // added: Currency +N under the provider (blue), Cosmic share +N under
  // the receiver (amber), on both phones (vocabulary ruled Oct 2:
  // currency is the running total of production, cosmic share of
  // consumption). Then the Settled screen until Done. The record is
  // already written when this plays (writeSessionRecord calls it).
  function exSettleCircle(cx, name, photo, isYou, idp) {
    var fill = isYou ? 'var(--accent-light)' : 'var(--bg-input)';
    var col = isYou ? 'var(--accent)' : 'var(--text-dim)';
    var g = '<g id="' + idp + '" opacity="0">';
    if (photo) {
      g += '<clipPath id="' + idp + '-c"><circle cx="' + cx + '" cy="70" r="34"/></clipPath>'
        + '<circle cx="' + cx + '" cy="70" r="34" fill="' + fill + '"/>'
        + '<image href="' + esc(photo) + '" x="' + (cx - 34) + '" y="36" width="68" height="68" preserveAspectRatio="xMidYMid slice" clip-path="url(#' + idp + '-c)"/>';
    } else {
      g += '<circle cx="' + cx + '" cy="70" r="34" fill="' + fill + '"/>'
        + '<text x="' + cx + '" y="79" text-anchor="middle" font-size="24" font-weight="600" fill="' + col + '">' + esc(exInitial(name)) + '</text>';
    }
    g += '<text x="' + cx + '" y="126" text-anchor="middle" font-size="13" fill="var(--text-dim)">' + esc(isYou ? 'You' : name) + '</text></g>';
    return g;
  }
  // v2.155.1: the faces on the wave and the ladder read photos the way Account does. Mine: the current
  // photo, else the one anchored in my chain's first record (an added device may hold only that). Theirs:
  // their current photo from the sealed snapshot, else their anchored one.
  function exMyPhoto() {
    var ph = (state.declarations && state.declarations.photo) || '';
    if (!ph) { var g = state.chain.find(function(r) { return r.type === HCP.RECORD_TYPE_GENESIS && r.photoData; }); if (g) ph = g.photoData; }
    return ph;
  }
  function exOtherPhoto(ts) { return (ts && (ts._photo || ts._genesisPhoto)) || ''; }
  function exSettleFlowHTML(p) {
    var other = _exRV.other || exPartnerName();
    var ts = exRVTs();
    var otherPhoto = exOtherPhoto(ts);
    var myPhoto = exMyPhoto();
    var myName = (state.declarations && state.declarations.name) || 'You';
    var iProvide = p.myDirection === 'provided';
    var left = iProvide ? exSettleCircle(52, other, otherPhoto, false, 'exs-gl') : exSettleCircle(52, myName, myPhoto, true, 'exs-gl');
    var right = iProvide ? exSettleCircle(252, myName, myPhoto, true, 'exs-gr') : exSettleCircle(252, other, otherPhoto, false, 'exs-gr');
    var h = '<div class="exs-settle">';
    h += '<div style="height:40px"></div>';
    h += '<div class="exs-h" id="exs-st" style="text-align:center">Processing transaction</div>';
    h += '<svg width="304" height="176" viewBox="0 0 304 176" style="margin:36px auto 0; display:block; max-width:100%">';
    h += '<circle id="exs-ring" cx="252" cy="70" r="34" fill="none" stroke="var(--accent)" stroke-width="3" opacity="0"/>';
    h += left + right;
    h += '<path id="exs-wave" d="" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" opacity="0"/>';
    h += '<path id="exs-head" d="M202 61 L212 70 L202 79" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" opacity="0"/>';
    h += '<text id="exs-amt" x="152" y="40" text-anchor="middle" font-size="16" font-weight="600" fill="var(--text)" opacity="0">' + p.value.toLocaleString() + '</text>';
    h += '<g id="exs-tots" opacity="0">'
      + '<text x="52" y="152" text-anchor="middle" font-size="12" fill="var(--text-dim)">Cosmic share</text>'
      + '<text id="exs-nl" x="52" y="172" text-anchor="middle" font-size="18" font-weight="600" fill="var(--amber)">+0</text>'
      + '<text x="252" y="152" text-anchor="middle" font-size="12" fill="var(--text-dim)">Currency</text>'
      + '<text id="exs-nr" x="252" y="172" text-anchor="middle" font-size="18" font-weight="600" fill="var(--accent)">+0</text></g>';
    h += '</svg>';
    var l1 = iProvide ? esc(other) + ' confirmed ' + p.value.toLocaleString() + ' for your work' : 'You confirmed ' + p.value.toLocaleString() + ' for ' + esc(other) + '\'s work';
    h += '<div class="exs-grow"></div>';
    h += '<div id="exs-l1" class="exs-fade" style="text-align:center; font-size: var(--fs-body)">' + l1 + '</div>';
    h += '<div id="exs-l2" class="exs-fade exs-f" style="text-align:center; margin-top:4px">Recorded on both chains</div>';
    h += '<div style="height:24px"></div>';
    h += '</div>';
    return h;
  }
  function exSettleDoneHTML() {
    var h = '<div class="exs-settle" style="align-items:center; text-align:center">';
    h += '<div class="exs-grow"></div>';
    h += '<div class="exs-settle-check"><span class="ring"></span><svg viewBox="0 0 24 24" width="56" height="56"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';
    h += '<div class="exs-settle-t1">Transaction</div>';
    h += '<div class="exs-settle-t2">Settled</div>';
    h += '<div class="exs-settle-t3">Final on both chains. Nothing is pending.</div>';
    h += '<div class="exs-grow" style="flex:1.2"></div>';
    h += '<div class="exs-settle-btns"><button class="btn btn-primary" style="width:100%;" onclick="App.exRVDone()">Done</button>'
      + '<button class="exs-quiet" onclick="App.exRVWallet()">See your wallet</button></div>';
    h += '</div>';
    return h;
  }
  function exRVWallet() { closeExchange(); setTimeout(function() { try { openWallet(); } catch(_) {} }, 340); }
  // ===== The ladder (v2.155.0; Michael, Oct 16; mockup NrRTZNFurvvFmhViAF3UdS) =====
  // Four lines, the same words on both phones. Each turns green only when it is true on this phone:
  // 1 both signatures held, 2 this phone wrote the record, 3 this phone's hop left (confirmer: hop 2,
  // proposer: hop 3), 4 this phone's record is Final (confirmer: hop 3 arrived, proposer: hop 4 arrived).
  // A line holds at least LDR_MIN_MS so a person can read it; the wave plays only after line 4.
  // Stall: "Transaction not confirmed", no hop detail (Michael: the person does not need the hops).
  var LDR_MIN_MS = 600, LDR_SLOW_MS = 4000, _ldr = null;
  function ldrStart(role) {
    if (_ldr && _ldr.timer) clearInterval(_ldr.timer);
    _ldr = { role: role, real: [true, true, role === 'confirmer', false], shown: 0, sub: '', stalled: false, last: Date.now() - (LDR_MIN_MS - 250), completing: false, timer: null, painted: [] };
    exRenderRV('ladder');
    _ldr.timer = setInterval(ldrStep, 100);
  }
  function ldrStep() {
    if (!_ldr || _ldr.stalled) return;
    var now = Date.now();
    if (_ldr.shown < 4 && _ldr.real[_ldr.shown] && now - _ldr.last >= LDR_MIN_MS) { _ldr.shown++; _ldr.last = now; _ldr.sub = ''; ldrPaint(); }
    if (_ldr.shown === 4 && !_ldr.completing && now - _ldr.last >= 500) {
      _ldr.completing = true; clearInterval(_ldr.timer); _ldr.timer = null;
      try { exPlayCompletion(); } catch (e) { console.log('[ladder] completion failed:', e.message); }
    }
  }
  function ldrDone(n) { if (!_ldr) return; for (var i = 0; i < n && i < 4; i++) _ldr.real[i] = true; }
  function ldrSub(t) { if (!_ldr || _ldr.stalled || _ldr.completing) return; _ldr.sub = t; ldrPaint(); }
  // v2.158.0 (Michael, Oct 17): when the servers run out, the last hop goes by voice. Both phones hold the
  // record, so both compute the same two-digit code; the screen asks whether the other phone shows it.
  // Yes finalises this phone's record (knowledge, not a signature; inside the person's own conduct).
  async function ldrStall(ctx) {
    if (!_ldr || _ldr.completing) return;
    _ldr.stalled = true; if (_ldr.timer) { clearInterval(_ldr.timer); _ldr.timer = null; }
    _ldr.ctx = ctx || null; _ldr.code = null;
    if (ctx && ctx.record && ctx.nonce && ctx.actHash) { try { _ldr.code = await HCP.closeCode(ctx.actHash, ctx.nonce); } catch (_) {} }
    if (exRVIsShowing()) exRenderRV(_ldr.code ? 'saycode' : 'notconfirmed');
  }
  function exSayCodeHTML(p) {
    var o = String(_exRV.other || exPartnerName()).trim().split(/\s+/)[0] || 'them';
    var h = '<div class="exs-settle" style="align-items:center; text-align:center">';
    h += '<div style="height:28px"></div>';
    h += '<div class="exs-h">Check with ' + esc(o) + '</div>';
    h += ldrFacesSVG(p, true);
    h += '<div class="exs-body" style="color:var(--text-dim); margin-top:22px">The connection dropped on the last step. Both phones should show the same code.</div>';
    h += '<div class="exs-code" style="margin-top:18px; font-size:44px; letter-spacing:0.12em">' + esc(_ldr.code) + '</div>';
    h += '<div class="exs-body" style="margin-top:14px">Does ' + esc(o) + '\u2019s phone show ' + esc(_ldr.code) + '?</div>';
    h += '<div class="exs-grow"></div>';
    h += '<div class="exs-settle-btns" style="animation:none; flex-direction:column; gap:10px"><button class="btn btn-primary" style="width:100%;" onclick="App.exSayCodeYes()">Yes, it matches</button>'
       + '<button class="btn" style="width:100%;" onclick="App.exSayCodeNo()">No, or I can\u2019t ask</button></div>';
    h += '</div>';
    return h;
  }
  function exSayCodeYes() {
    var ctx = _ldr && _ldr.ctx; if (!ctx || !ctx.record) return;
    try { HCP.setClose(ctx.record, HCP.CLOSE_FINAL, ctx.role === 'proposer' ? 4 : 3); ctx.record.closeVoice = true; } catch (e) { toast('Could not finish: ' + e.message); return; }
    save(); console.log('[close] final by voice (code ' + _ldr.code + ')'); closeRefresh();
    _ldr.stalled = false; _ldr.real = [true, true, true, true]; _ldr.shown = 3; _ldr.last = Date.now() - LDR_MIN_MS; _ldr.sub = '';
    exRenderRV('ladder'); _ldr.timer = setInterval(ldrStep, 100);
  }
  function exSayCodeNo() { if (exRVIsShowing()) exRenderRV('notconfirmed'); }
  function ldrLines() {
    var o = String(_exRV.other || exPartnerName()).trim().split(/\s+/)[0] || 'them'; // first name keeps each line on one row
    return ['Both of you signed', 'Saved on your phone', 'Sent to ' + o, 'Saved on ' + o + '\u2019s phone'];
  }
  function ldrLineHTML(text, st, sub) {
    var ic = st === 'done' ? '<span class="ok"><svg viewBox="0 0 24 24" width="17" height="17"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'
      : st === 'wait' ? '<span class="dot"></span>' : '<span class="hollow"></span>';
    return '<li class="' + (st === 'done' ? '' : st === 'wait' ? 'open' : 'todo') + '"><span class="ldr-ic">' + ic + '</span><div><div class="exs-body">' + esc(text) + '</div>'
      + (sub ? '<div class="exs-cap">' + esc(sub) + '</div>' : '') + '</div></li>';
  }
  function ldrPaint() {
    if (!_ldr) return;
    var ul = document.getElementById('ldr-card'); if (!ul) return;
    // Only a line whose state or caption changed is redrawn, so a check pops once and then stays put.
    var L = ldrLines();
    if (!ul.children.length) { var h0 = ''; for (var k = 0; k < 4; k++) h0 += '<li></li>'; ul.innerHTML = h0; _ldr.painted = []; }
    for (var i = 0; i < 4; i++) {
      var st = i < _ldr.shown ? 'done' : i === _ldr.shown ? 'wait' : 'todo', sub = i === _ldr.shown ? _ldr.sub : '';
      var key = st + '|' + sub;
      if (_ldr.painted[i] !== key) { _ldr.painted[i] = key; ul.children[i].outerHTML = ldrLineHTML(L[i], st, sub); }
    }
    var me = document.getElementById('ldr-ring-me'), them = document.getElementById('ldr-ring-them');
    function ring(el, ok) { if (!el) return; el.setAttribute('class', 'ldr-ring' + (ok ? ' ok' : '')); el.setAttribute('stroke', ok ? 'var(--green)' : 'var(--accent)'); el.setAttribute('stroke-width', ok ? '3' : '2'); if (ok) el.removeAttribute('stroke-dasharray'); else el.setAttribute('stroke-dasharray', '4 5'); }
    ring(me, _ldr.shown >= 2); ring(them, _ldr.shown >= 4);
  }
  // The faces as on the Processing wave (receiver left, provider right), already shown, each in a waiting ring.
  function ldrFacesSVG(p, stall) {
    var other = _exRV.other || exPartnerName();
    var ts = exRVTs();
    var otherPhoto = exOtherPhoto(ts);
    var myPhoto = exMyPhoto();
    var myName = (state.declarations && state.declarations.name) || 'You';
    var iProvide = p.myDirection === 'provided';
    var meX = iProvide ? 252 : 52, themX = iProvide ? 52 : 252;
    var left = iProvide ? exSettleCircle(52, other, otherPhoto, false, 'exs-gl') : exSettleCircle(52, myName, myPhoto, true, 'exs-gl');
    var right = iProvide ? exSettleCircle(252, myName, myPhoto, true, 'exs-gr') : exSettleCircle(252, other, otherPhoto, false, 'exs-gr');
    left = left.replace('opacity="0"', 'opacity="1"'); right = right.replace('opacity="0"', 'opacity="1"');
    var h = '<svg width="304" height="' + (stall ? 136 : 176) + '" viewBox="0 0 304 ' + (stall ? 136 : 176) + '" style="margin:8px auto 0; display:block; max-width:100%">';
    if (stall) {
      h += left + right;
      h += '<circle cx="52" cy="70" r="40" fill="none" stroke="var(--border)" stroke-width="2" stroke-dasharray="4 5"/><circle cx="252" cy="70" r="40" fill="none" stroke="var(--border)" stroke-width="2" stroke-dasharray="4 5"/>';
      h += '<path d="M96 70 L206 70" fill="none" stroke="var(--border)" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 8"/>';
      h += '<text x="152" y="40" text-anchor="middle" font-size="16" font-weight="600" fill="var(--text-faint)">' + (Number(p.value) || 0).toLocaleString() + '</text></svg>';
      return h;
    }
    h += '<circle id="exs-ring" cx="252" cy="70" r="34" fill="none" stroke="var(--accent)" stroke-width="3" opacity="0"/>';
    h += left + right;
    h += '<g id="ldr-rings"><circle id="ldr-ring-me" class="ldr-ring" cx="' + meX + '" cy="70" r="40" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 5"/>'
      + '<circle id="ldr-ring-them" class="ldr-ring" cx="' + themX + '" cy="70" r="40" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 5"/></g>';
    h += '<path id="ldr-dots" class="ldr-flow" d="M96 70 L206 70" fill="none" stroke="var(--text-faint)" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 8"/>';
    h += '<path id="exs-wave" d="" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" opacity="0"/>';
    h += '<path id="exs-head" d="M202 61 L212 70 L202 79" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" opacity="0"/>';
    h += '<text id="exs-amt" x="152" y="40" text-anchor="middle" font-size="16" font-weight="600" fill="var(--text)" opacity="1">' + (Number(p.value) || 0).toLocaleString() + '</text>';
    h += '<g id="exs-tots" opacity="1">'
      + '<text x="52" y="152" text-anchor="middle" font-size="12" fill="var(--text-dim)">Cosmic share</text>'
      + '<text id="exs-nl" x="52" y="172" text-anchor="middle" font-size="18" font-weight="600" fill="var(--amber)">+0</text>'
      + '<text x="252" y="152" text-anchor="middle" font-size="12" fill="var(--text-dim)">Currency</text>'
      + '<text id="exs-nr" x="252" y="172" text-anchor="middle" font-size="18" font-weight="600" fill="var(--accent)">+0</text></g>';
    return h + '</svg>';
  }
  function exLadderHTML(p) {
    var h = '<div class="exs-settle" style="align-items:center">';
    h += '<div style="height:28px"></div>';
    h += '<div class="exs-h" id="exs-st" style="text-align:center">Saving on both phones</div>';
    h += ldrFacesSVG(p, false);
    h += '<ul class="ldr-card" id="ldr-card"></ul>';
    h += '<div class="exs-grow"></div>';
    h += '<div class="exs-cap" id="ldr-keep" style="text-align:center">Keep HEP open until this finishes.</div>';
    h += '<div style="height:20px"></div></div>';
    return h;
  }
  function exNotConfirmedHTML(p) {
    var h = '<div class="exs-settle" style="align-items:center; text-align:center">';
    h += '<div style="height:28px"></div>';
    h += '<div class="exs-h">Transaction not confirmed</div>';
    h += ldrFacesSVG(p, true);
    h += '<div class="exs-body" style="color:var(--text-dim); margin-top:22px">The connection dropped before both phones confirmed it.</div>';
    h += '<div class="exs-grow"></div>';
    h += '<div class="exs-settle-btns" style="animation:none"><button class="btn btn-primary" style="width:100%;" onclick="App.exRVDone()">Done</button></div>';
    h += '</div>';
    return h;
  }
  function exPlayCompletion() {
    if (!exRVIsShowing()) return false;
    var p = _exRV.p || exRVProposalLive();
    if (!p) return false;
    _exRV.finish = true;
    _exRV.shieldOpen = false; _exRV.threadOpen = false; _exRV.similarOpen = false;
    // v2.155.0: from the ladder the faces are already on screen; the wave runs in place above the
    // finished lines (the pop-in is skipped by starting the clock where the wave begins).
    var fromLadder = _exRV.state === 'ladder' && !!document.getElementById('exs-wave');
    if (fromLadder) {
      var rg = document.getElementById('ldr-rings'); if (rg) { rg.style.transition = 'opacity .6s'; rg.style.opacity = '0'; }
      var dl = document.getElementById('ldr-dots'); if (dl) dl.style.display = 'none';
      var st0 = document.getElementById('exs-st'); if (st0) st0.textContent = 'Completing transaction';
      var kp = document.getElementById('ldr-keep'); if (kp) kp.style.visibility = 'hidden';
    } else exRenderRV('flow');
    var reduce = false; try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch(_) {}
    var $ = function(id) { return document.getElementById(id); };
    var V = Number(p.value) || 0;
    var pop = function(id, t, start, cx) {
      var el = $(id); if (!el) return;
      var k = Math.max(0, Math.min(1, (t - start) / 0.35));
      var sc = k < 1 ? 0.6 + 0.55 * k - 0.15 * Math.max(0, (k - 0.7) / 0.3) : 1;
      el.setAttribute('opacity', k);
      el.setAttribute('transform', 'translate(' + cx + ' 70) scale(' + sc + ') translate(' + (-cx) + ' -70)');
    };
    var wavePath = function(t, a) {
      var d = '';
      for (var x = 96; x <= 206; x += 2) {
        var env = Math.sin(Math.PI * (x - 96) / 110);
        var y = 70 + a * env * 9 * Math.sin((x - 96) / 9 - t * 7);
        d += (x === 96 ? 'M' : 'L') + x + ' ' + y.toFixed(1) + ' ';
      }
      return d;
    };
    var finish = function() {
      var st = $('exs-st'); if (st) st.textContent = 'Transaction recorded and confirmed';
      ['exs-l1', 'exs-l2'].forEach(function(id) { var el = $(id); if (el) el.classList.add('in'); });
      setTimeout(function() { if (exRVIsShowing()) exRenderRV('done'); }, reduce ? 1500 : 1600);
    };
    if (reduce) {
      ['exs-gl', 'exs-gr', 'exs-tots'].forEach(function(id) { var el = $(id); if (el) el.setAttribute('opacity', 1); });
      if ($('exs-nl')) $('exs-nl').textContent = '+' + V.toLocaleString();
      if ($('exs-nr')) $('exs-nr').textContent = '+' + V.toLocaleString();
      finish();
      return true;
    }
    var t0 = performance.now() - (fromLadder ? 1800 : 0), ended = false;
    function frame(now) {
      if (!$('exs-wave')) return; // layout replaced (Done tapped or sheet closed)
      var t = (now - t0) / 1000;
      pop('exs-gl', t, 0.6, 52); pop('exs-gr', t, 1.2, 252);
      var a = t < 1.8 ? 0 : t < 2.2 ? (t - 1.8) / 0.4 : t < 5.2 ? 1 : t < 5.6 ? 1 - (t - 5.2) / 0.4 : 0;
      $('exs-wave').setAttribute('opacity', a > 0 ? 1 : 0);
      $('exs-head').setAttribute('opacity', a);
      $('exs-wave').setAttribute('d', wavePath(t, a));
      var k = Math.max(0, Math.min(1, (t - 2.2) / 3));
      var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      var amt = $('exs-amt');
      if (t > 1.8) amt.setAttribute('opacity', t < 5.4 ? 1 : Math.max(0, 1 - (t - 5.4) / 0.4));
      amt.textContent = Math.round(V * (1 - e)).toLocaleString();
      amt.setAttribute('x', (fromLadder ? 152 + 52 * e : 100 + 104 * e).toFixed(1)); // from the ladder the number starts centred
      if (t > 2.0) {
        $('exs-tots').setAttribute('opacity', 1);
        var added = '+' + Math.round(V * e).toLocaleString();
        $('exs-nl').textContent = added; $('exs-nr').textContent = added;
      }
      if (t > 5.2 && t < 6.2) { var r = t - 5.2; $('exs-ring').setAttribute('opacity', Math.max(0, 1 - r)); $('exs-ring').setAttribute('r', 34 + r * 14); }
      if (t > 5.8 && !ended) { ended = true; finish(); }
      if (t < 6.4) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return true;
  }

  // ===== Screen 6: the proposal, three beats (ruled Oct 1) =====
  var _exBeat = { dir: null, task: '', kind: '', dur: '', value: '', list: null, view: 'who', from: 'doors', q: '' };
  function exPartnerName() {
    var ts = sessionPartner ? sessionPartner.thread_snapshot : null;
    if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) { ts = null; } }
    return (ts && ts._name) || 'The other person';
  }
  function exBeatsReset() {
    _exBeat = { dir: null, task: '', kind: '', dur: '', value: '', list: null, view: 'who', from: 'doors', q: '' };
  }
  function exBeatsOpen() {
    exBeatsReset();
    ['ex-category','ex-duration','ex-hours','ex-minutes','ex-city','ex-state'].forEach(function(id) { var el = document.getElementById(id); if (el) el.value = ''; });
    // "Use previous" from the FAB lands on beat 3 with the fields live.
    if (window._fabPrefill) {
      var pf = window._fabPrefill; window._fabPrefill = null;
      _exBeat.dir = pf.energyState === 'received' ? 'received' : 'provided';
      _exBeat.task = pf.description || '';
      _exBeat.kind = pf.category || '';
      _exBeat.dur = pf.duration ? formatDuration(pf.duration) : '';
      _exBeat.value = pf.value || '';
      _exBeat.from = 'doors';
      setDirection(_exBeat.dir);
      exRenderBeat(3);
      return;
    }
    exRenderBeat(1);
  }
  function exMetaLine(category, durationMins) {
    var parts = [];
    if (category) parts.push(category);
    if (durationMins) parts.push(formatDuration(durationMins));
    return parts.join(', ');
  }
  function exInitial(name) { return (name || '?').trim().charAt(0).toUpperCase() || '?'; }
  function exBoxHTML(name, sel, tap) {
    return '<button class="exs-box' + (sel ? ' sel' : '') + '"' + (tap ? ' onclick="' + tap + '"' : ' style="cursor:default"') + '><div class="exs-av">' + esc(exInitial(name)) + '</div><div class="exs-n">' + esc(name) + '</div></button>';
  }
  // The arrow points toward the provider. You are always on the left.
  function exArrowHTML(dir) {
    if (!dir) return '<div class="exs-arr">?</div>';
    var r = dir === 'provided';
    var path = r ? 'M42 12 H14' : 'M2 12 H30';
    var head = r ? '14,6 2,12 14,18' : '30,6 42,12 30,18';
    return '<div class="exs-arr"><svg viewBox="0 0 44 24"><path class="shaft" d="' + path + '"/><polygon class="head" points="' + head + '"/></svg></div>';
  }
  function exOwnActs(dir) {
    var map = {};
    state.chain.forEach(function(r) {
      if (!HCP.isAct(r)) return;
      if (dir && r.energyState !== dir) return;
      var key = (r.description || '').trim().toLowerCase();
      if (!key) return;
      if (!map[key] || r.timestamp > map[key].timestamp) map[key] = r;
    });
    return Object.values(map).sort(function(a, b) { return (b.timestamp > a.timestamp) ? 1 : -1; });
  }
  function exServices() {
    if (!state.declarations) return [];
    if (!Array.isArray(state.declarations.services)) state.declarations.services = [];
    return state.declarations.services;
  }
  // "X provides. Y gives N currency." The direction in words.
  function exSayHTML(dir, other, value, id) {
    var provider = dir === 'provided' ? 'You' : esc(other);
    var receiver = dir === 'provided' ? esc(other) : 'You';
    var v = Number(value) || 0;
    return '<div class="exs-say" id="' + (id || '') + '">'
      + '<div class="who">' + provider + '</div><div class="does">' + (provider === 'You' ? 'provide' : 'provides') + '</div>'
      + '<div style="height:12px"></div>'
      + '<div class="who">' + receiver + '</div><div class="does">' + (receiver === 'You' ? 'give' : 'gives') + '</div>'
      + '<div class="amt"><span data-say-amt>' + v.toLocaleString() + '</span><small>currency</small></div>'
      + '</div>';
  }
  // ===== Batch 1 (Oct 2 surface rulings, built v2.69.0) =====
  // Views inside the proposal sheet: who -> doors -> list -> item -> form.
  // X goes back one step (DESIGN 2a). Cancel exchange sits bottom left
  // on every flow sheet (DESIGN 2b). The HEP mark beside every number is
  // a stand-in (two circles) until the glyph is drawn.
  function exMarkSVG(px) {
    px = px || 14;
    // v2.79.0: references the one HEP mark symbol in index.html's sprite (#icon-hep-mark).
    return '<svg class="exs-mark" width="' + px + '" height="' + px + '" role="img" aria-label="HEP"><use href="#icon-hep-mark"/></svg>';
  }
  function exCancelHTML() {
    return '<div class="exs-grow"></div><div class="exs-cancelrow"><button class="exs-cancel" onclick="App.exCancelExchange()">Cancel exchange</button></div>';
  }
  function exCancelExchange() {
    // If there is a live partner and nothing is recorded, the canceller
    // sees the same end screen as the other person (ruled Oct 2,
    // twelfth session: both sides match), worded "You cancelled". The
    // notify to the witness still fires from closeExchange on Done.
    closeExchange();
  }
  // The end screen for the person who ends it (their own cancel or a
  // disconnect of their own). Mirrors exShowEnded but keeps the session
  // alive until Done; the witness is told at once.
  function exShowEndedLocal(reason) {
    if (_exEndedBy) return;
    exNotifyCancel();   // tell the other phone now, before the flag blocks it
    _exEndedByMe = true;
    _exEndedBy = reason;
    stopSessionPoll();
    exPresenceStop();
    try { stopSnapshotPoll(); } catch(_) {}
    state.pendingProposal = null;
    localStorage.removeItem('hcp_dev_pending_proposal');
    exEnsureOverlay();
    showExStep('rv');
    exRenderRV('ended');
  }
  function exEnsureOverlay() {
    var ov = document.getElementById('exchange-overlay');
    if (ov && !ov.classList.contains('active')) { exFlowActive = true; showModal('exchange'); }
  }
  function exFrameHeader() {
    var h = document.getElementById('exchange-header'); if (h) h.textContent = '';
  }
  function exBeatBottom() { return exCancelHTML(); }
  function exDirCaption(other) {
    return _exBeat.dir === 'provided' ? 'You are providing to ' + esc(other) : esc(other) + ' is providing';
  }
  function exGiverLabel(other) {
    return _exBeat.dir === 'provided' ? esc(other) + ' gives' : 'You give';
  }
  // A service entry or a past act, read the same way.
  function exItemParts(kind, it) {
    if (kind === 'services' && it._pkg) return { task: it.description || '', kind: 'Package, ' + it._pkg.lines.length + (it._pkg.lines.length === 1 ? ' part' : ' parts'), dur: '', value: it.value, ts: null };
    if (kind === 'services') {
      var sm = (it.category !== undefined || it.dur !== undefined) ? { category: it.category || '', duration: it.dur || '' } : exSplitMeta(it.meta || '');
      if (it.price === 'time' || it.price === 'unit') sm.category = sm.category || ('per ' + (it.unit || 'unit')); // v2.117.0: piece 2 asks the quantity
      return { task: it.description || '', kind: sm.category, dur: sm.duration, value: it.value, ts: null };
    }
    return { task: it.description || '', kind: it.category || '', dur: it.duration ? formatDuration(it.duration) : '', value: it.value, ts: it.timestamp || null };
  }
  function exKindDur(kind, dur) { var a = []; if (kind) a.push(kind); if (dur) a.push(dur); return a.join(', '); }
  function exFmtDate(ts) {
    try { var d = new Date(ts); if (isNaN(d)) return ''; return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); } catch(e) { return ''; }
  }
  // v2.121.0: what a receipt signature covers: a fixed label, the exchange's act hash, and the lines
  // in canonical form. Same string on both phones, so either can check it.
  function receiptMessage(actHash, bd) { return 'hep-receipt-v1|' + actHash + '|' + HCP.canonicalizeJSON(JSON.parse(JSON.stringify(bd || null))); } // round-trip drops undefined keys, as the relay does
  function receiptCheck(actHash, rc) {
    if (!rc || !rc.sig || !rc.signerKey) return Promise.resolve(false);
    try { return HCP.verifyActSig(receiptMessage(actHash, rc.breakdown), rc.sig, rc.signerKey).catch(function() { return false; }); }
    catch (e) { return Promise.resolve(false); }
  }
  function exBreakdownHTML(bd, value) {
    if (!bd || !Array.isArray(bd.lines) || !bd.lines.length) return '';
    var h = '<div style="margin-top:12px">', sum = 0;
    bd.lines.forEach(function(l) { var t = pkLineTotal(l); sum += t; var cap = pkLineCap(l); h += '<div class="exs-row mc-vrow st-row" style="padding:8px 2px"><div class="exs-rowmain"><div class="exs-body" style="font-size: var(--fs-label)">' + esc(l.desc || '') + '</div>' + (cap ? '<div class="exs-cap">' + cap + '</div>' : '') + '</div><div class="exs-rowval" style="font-weight:400;font-size: var(--fs-label)">' + mcFmt(t) + exMarkSVG(12) + '</div></div>'; });
    h += '</div>';
    if (Math.round(sum) !== Math.round(Number(value) || 0)) h += '<p class="exs-cap" style="margin:6px 0 0">The parts add up to ' + mcFmt(sum) + '. The total proposed is ' + mcFmt(Number(value) || 0) + '.</p>';
    return h;
  }
  function exRenderBeat(n, listKind) {
    var host = document.getElementById('ex-beats');
    if (!host) return;
    exFrameHeader();
    var other = exPartnerName();
    var html = '';
    if (n === 1) {
      _exBeat.view = 'who';
      html += '<div class="exs-h" style="text-align:center">Who is providing?</div><div class="exs-m" style="text-align:center">The other person is receiving.</div>';
      html += '<div style="height:40px"></div>';
      var d = _exBeat.dir;
      html += '<div class="exs-boxes">'
        + exBoxHTML('You', d === 'provided', "App.exBeatPick('provided')").replace('class="exs-box', 'class="exs-box' + (d && d !== 'provided' ? ' mute' : ''))
        + exBoxHTML(other, d === 'received', "App.exBeatPick('received')").replace('class="exs-box', 'class="exs-box' + (d && d !== 'received' ? ' mute' : ''))
        + '</div>';
      html += '<div class="exs-f" style="text-align:center; margin-top:12px;">' + (d ? (d === 'provided' ? 'You are providing.' : esc(other) + ' is providing.') : 'Tap the one who is providing.') + '</div>';
      html += '<div style="height:32px"></div>';
      html += '<button class="btn btn-primary" style="width:100%;' + (d ? '' : ' opacity:.45') + '"' + (d ? '' : ' disabled') + ' onclick="App.exRenderBeat(2)">Continue</button>';
      html += exCancelHTML();
    } else if (n === 2 && !listKind) {
      _exBeat.view = 'doors';
      var svcN = _exBeat.dir === 'provided' ? exServices().length + pkList().length : 0;
      var pastN = exOwnActs(_exBeat.dir).length;
      var door = function(t, sub, fn) {
        var live = !!fn;
        return '<button class="exs-row' + (live ? '' : ' off') + '"' + (live ? ' onclick="' + fn + '"' : ' tabindex="-1"') + '><div class="exs-rowmain"><div class="exs-body">' + t + '</div><div class="exs-cap">' + sub + '</div></div>' + (live ? '<svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg>' : '') + '</button>';
      };
      html += exPairBlock({ dir: _exBeat.dir, other: other, value: '' }) + exPairRule() + '<div class="exs-t">What was provided?</div>';
      html += '<div style="height:14px"></div>';
      if (_exBeat.dir === 'provided') html += door('Services you offer', svcN ? svcN + ' listed' : 'None yet', svcN ? "App.exBeatDoor('services')" : null);
      html += door('Past exchanges', pastN ? pastN + ' on your chain' : 'None yet', pastN ? "App.exBeatDoor('past')" : null);
      html += door('Something new', 'Describe it', 'App.exBeatNew()');
      html += exCancelHTML();
    } else if (n === 2 && listKind) {
      _exBeat.view = 'list'; _exBeat.listKind = listKind;
      var items = listKind === 'services' ? pkList().map(function(pk) { return { _pkg: pk, description: pk.name, value: pkTotal(pk) }; }).concat(exServices()) : exOwnActs(_exBeat.dir); // v2.120.0: packages first
      _exBeat.list = items;
      html += exPairBlock({ dir: _exBeat.dir, other: other, value: '' }) + exPairRule() + '<div class="exs-t">' + (listKind === 'services' ? 'Services you offer' : 'Past exchanges') + '</div>';
      html += '<div style="height:12px"></div>';
      if (items.length >= 8) html += '<div class="exs-fl" style="margin-bottom:10px"><input class="exs-box-in" id="ex-list-q" placeholder="Search" value="' + esc(_exBeat.q || '') + '" oninput="App.exListFilter(this.value)"></div>';
      html += '<div id="ex-list-rows">' + exListRowsHTML(listKind, items, _exBeat.q || '') + '</div>';
      html += exCancelHTML();
    } else if (n === 'qty') {
      _exBeat.view = 'qty';
      var qi = _exBeat.qtyItem, qw = exQtyWords(qi);
      html += exPairBlock({ dir: _exBeat.dir, other: other, value: '' }) + exPairRule();
      html += '<div class="exs-t" style="margin-top:2px">' + esc(qi.description || '') + '</div>';
      html += '<div class="exs-lab" style="margin-top:4px">' + mcFmt(Number(qi.value) || 0) + ' per ' + esc(qi.price === 'time' ? (qi.unit || 'hour') : (qi.unit || 'unit')) + '</div>';
      html += '<div style="height:20px"></div>';
      html += '<div class="exs-fl"><label for="ex-qty">How many ' + esc(qw) + '</label><input class="exs-box-in" type="number" inputmode="decimal" step="any" min="0" id="ex-qty" value="' + esc(String(_exBeat.qty || '')) + '" oninput="App.exQtyInput(this.value)"></div>';
      html += '<div class="exs-lab">' + exPayLabel() + '</div>';
      html += '<div class="exs-disp" id="ex-qty-tot">0' + exMarkSVG(16) + '</div>';
      html += '<div style="height:24px"></div>';
      html += '<button class="btn btn-primary" style="width:100%;" onclick="App.exQtyDone()">Continue</button>';
      html += exCancelHTML();
    } else if (n === 'item') {
      _exBeat.view = 'item';
      var dateLine = (_exBeat.picked && _exBeat.picked.kindOf === 'past' && _exBeat.picked.ts) ? exFmtDate(_exBeat.picked.ts) : '';
      html += exPairBlock({ dir: _exBeat.dir, other: other, value: Number(_exBeat.value) || 0 }) + exPairRule();
      html += '<div class="exs-t" style="margin-top:2px">' + esc(_exBeat.task) + '</div>';
      var kd = exKindDur(_exBeat.kind, _exBeat.dur);
      if (kd) html += '<div class="exs-lab" style="margin-top:4px">' + esc(kd) + '</div>';
      if (dateLine) html += '<div class="exs-cap" style="margin-top:2px">Last done ' + esc(dateLine) + '</div>';
      if (_exBeat.breakdown) html += exBreakdownHTML(_exBeat.breakdown, _exBeat.value);
      html += '<input type="hidden" id="ex-desc" value="' + esc(_exBeat.task) + '"><input type="hidden" id="ex-value" value="' + esc(String(Number(_exBeat.value) || 0)) + '">';
      html += '<div style="height:28px"></div>';
      html += '<button class="btn btn-primary" id="ex-beat-send" style="width:100%;" onclick="App.exBeatSend()">' + (exOffActive ? 'Make the code' : 'Send proposal') + '</button>';
      html += '<button class="exs-quiet" onclick="App.exBeatEdit()">Edit</button>';
      html += exCancelHTML();
    } else {
      _exBeat.view = 'form';
      // Option A (ruled): no live sentence; left-aligned; caption with a
      // small Switch; kind and duration as two boxes.
      html += exPairBlock({ dir: _exBeat.dir, other: other, value: _exBeat.value, sw: 'App.exBeatSwitch()' }) + exPairRule();
      html += '<div class="exs-t">What was provided?</div>';
      html += '<div style="height:14px"></div>';
      html += '<div class="exs-fl"><label for="ex-desc">Description</label><input class="exs-box-in" id="ex-desc" value="' + esc(_exBeat.task) + '" oninput="App.exBeatField(\'task\', this.value)"></div>';
      html += '<div class="exs-fl2"><div class="exs-fl"><label for="ex-kind">Kind of work</label><input class="exs-box-in" id="ex-kind" value="' + esc(_exBeat.kind) + '" oninput="App.exBeatField(\'kind\', this.value)"></div>'
        + '<div class="exs-fl"><label for="ex-dur">How long</label><input class="exs-box-in" id="ex-dur" placeholder="2 hours" value="' + esc(_exBeat.dur) + '" oninput="App.exBeatField(\'dur\', this.value)"></div></div>';
      html += '<div class="exs-fl"><label for="ex-value">' + exPayLabel() + '</label><div class="exs-bigrow"><input class="exs-box-in big" type="number" id="ex-value" inputmode="decimal" step="any" min="0" placeholder="0" value="' + esc(String(_exBeat.value)) + '" style="width:calc(' + Math.max(2, String(_exBeat.value).length + 1) + 'ch + 26px)" oninput="App.exBeatField(\'value\', this.value); this.style.width = \'calc(\' + Math.max(2, this.value.length + 1) + \'ch + 26px)\';">' + exMarkSVG(18) + '</div></div>';
      // Reserved: "From your declaration" (chevron, opens a picker). Built
      // switched off until the attached-declarations walk and the
      // Component 1 fingerprint spec.
      var EX_DECL_ROW = false;
      if (EX_DECL_ROW) html += '<button class="exs-row"><div class="exs-rowmain"><div class="exs-body">From your declaration</div></div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
      html += '<div style="min-height:40px"><button class="exs-save" id="ex-beat-save" style="display:' + (exBeatChanged() ? 'inline-flex' : 'none') + '" onclick="App.exBeatSaveService()" aria-label="Save change to your service"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>Save change to your service</button></div>';
      html += '<div style="height:8px"></div>';
      html += '<button class="btn btn-primary" id="ex-beat-send" style="width:100%;" onclick="App.exBeatSend()">' + (exOffActive ? 'Make the code' : 'Send proposal') + '</button>';
      html += exCancelHTML();
    }
    host.innerHTML = html;
    if (_exBeat.view === 'form' && !_exBeat.task) { var dd = document.getElementById('ex-desc'); if (dd) setTimeout(function() { dd.focus(); }, 50); }
  }
  function exListRowsHTML(listKind, items, q) {
    q = (q || '').trim().toLowerCase();
    var h = '';
    var shown = 0;
    items.forEach(function(it, i) {
      if (q && (it.description || '').toLowerCase().indexOf(q) < 0) return;
      if (shown >= 60) return; shown++;
      var p = exItemParts(listKind, it);
      var kd = exKindDur(p.kind, p.dur);
      h += '<button class="exs-row" onclick="App.exBeatPickItem(\'' + listKind + '\',' + i + ')"><div class="exs-rowmain"><div class="exs-body">' + esc(p.task) + '</div>' + (kd ? '<div class="exs-cap">' + esc(kd) + '</div>' : '') + '</div><div class="exs-rowval">' + (Number(p.value) || 0).toLocaleString() + exMarkSVG(12) + '</div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
    });
    if (!shown) h += '<div class="exs-cap" style="padding:8px 2px">Nothing matches.</div>';
    return h;
  }
  function exListFilter(q) {
    _exBeat.q = q;
    var el = document.getElementById('ex-list-rows');
    if (el) el.innerHTML = exListRowsHTML(_exBeat.listKind, _exBeat.list || [], q);
  }
  // X: back one step, everything entered kept (DESIGN 2a).
  function exBeatBack() {
    var v = _exBeat.view;
    if (v === 'qty') { exRenderBeat(2, 'services'); return; }
    if (v === 'form') { if (_exBeat.from === 'item' && _exBeat.picked) exRenderBeat('item'); else exBackToTexture(); }
    else if (v === 'item') exRenderBeat(2, _exBeat.listKind || (_exBeat.picked && _exBeat.picked.kindOf === 'past' ? 'past' : 'services'));
    else if (v === 'list') { _exBeat.q = ''; exBackToTexture(); }
    else exBackToTexture();
  }
  // The header X routes here: back one step, never ending the exchange
  // except on the first screens (Start, Join, Verify), where there is
  // no step behind. Ending is Cancel exchange (exCancelExchange).
  function exX() {
    var form = document.getElementById('ex-step-form');
    if (form && form.classList.contains('active')) { exBeatBack(); return; }
    var rv = document.getElementById('ex-step-rv');
    if (rv && rv.classList.contains('active')) {
      // Wait: no exit once the witness reports presence (DESIGN.md 2c);
      // against an older witness, the interim leave-to-Home stays.
      if (_exRV.state === 'wait') { if (!_exPresenceLive) exRVLeaveWait(); return; }
      // Review: back to the chain read with the proposal still waiting.
      if (_exRV.state === 'review') { exBackToTexture(); return; }
      if (_exRV.state === 'flow' || _exRV.state === 'done' || _exRV.state === 'ended') return;
    }
    // Chain read: back to Verify (ruled). Receiver wait: back to the chain read.
    var tx = document.getElementById('ex-step-texture');
    if (tx && tx.classList.contains('active')) { if (exChainReadIsFloor()) return; showExStep('verify'); return; }
    var rw = document.getElementById('ex-step-receiver-wait');
    if (rw && rw.classList.contains('active')) { exBackToTexture(); return; }
    closeExchange();
  }
  function exBeatPick(dir) {
    _exBeat.dir = dir;
    setDirection(dir);
    exRenderBeat(1);
  }
  function exBeatDoor(kind) { _exBeat.q = ''; exRenderBeat(2, kind); }
  function exBeatNew() { _exBeat.breakdown = null; _exBeat.qtyItem = null; _exBeat.task = ''; _exBeat.kind = ''; _exBeat.dur = ''; _exBeat.value = ''; _exBeat.picked = null; _exBeat.from = 'doors'; exRenderBeat(3); }
  function exBeatPickItem(kind, i) {
    var it = _exBeat.list && _exBeat.list[i]; if (!it) return;
    var p = exItemParts(kind, it);
    _exBeat.breakdown = null; _exBeat.qtyItem = null;
    // v2.120.0 (Michael, Oct 6): a package carries its lines; a by-time or by-unit item asks how many first.
    if (kind === 'services' && it._pkg) {
      _exBeat.breakdown = { name: it._pkg.name, lines: JSON.parse(JSON.stringify(it._pkg.lines || [])), total: pkTotal(it._pkg) };
      _exBeat.task = it._pkg.name; _exBeat.kind = ''; _exBeat.dur = ''; _exBeat.value = _exBeat.breakdown.total;
      _exBeat.picked = { kind: kind, kindOf: 'package', ts: null, description: _exBeat.task, category: '', dur: '', value: _exBeat.value };
      exRenderBeat('item'); return;
    }
    if (kind === 'services' && (it.price === 'time' || it.price === 'unit')) { _exBeat.qtyItem = it; _exBeat.qty = ''; exRenderBeat('qty'); return; }
    _exBeat.task = p.task; _exBeat.kind = p.kind; _exBeat.dur = p.dur; _exBeat.value = p.value || '';
    _exBeat.picked = { kind: kind, kindOf: kind === 'past' ? 'past' : 'services', ts: p.ts, description: p.task, category: p.kind, dur: p.dur, value: _exBeat.value };
    exRenderBeat('item');
  }
  function exBeatEdit() { _exBeat.from = 'item'; exRenderBeat(3); }
  function exQtyWords(it) { return it.price === 'time' ? (it.unit === 'day' ? 'days' : 'hours') : (it.unit || 'units'); }
  function exQtyInput(v) {
    _exBeat.qty = v; var it = _exBeat.qtyItem; if (!it) return;
    var t = document.getElementById('ex-qty-tot'); if (t) t.innerHTML = mcFmt((parseFloat(v) || 0) * (Number(it.value) || 0)) + exMarkSVG(16);
  }
  function exQtyDone() {
    var it = _exBeat.qtyItem; if (!it) return;
    var q = parseFloat(_exBeat.qty) || 0; if (q <= 0) { toast('Enter how many'); return; }
    var w = exQtyWords(it), name = it.description || '';
    _exBeat.task = it.price === 'time' ? name : name + ', ' + q + ' ' + w;
    _exBeat.kind = (it.group || '').trim();
    _exBeat.dur = it.price === 'time' ? q + ' ' + (it.unit === 'day' ? (q === 1 ? 'day' : 'days') : (q === 1 ? 'hour' : 'hours')) : '';
    _exBeat.value = Math.round(q * (Number(it.value) || 0) * 100) / 100;
    _exBeat.picked = { kind: 'services', kindOf: 'services', ts: null, description: _exBeat.task, category: _exBeat.kind, dur: _exBeat.dur, value: _exBeat.value };
    exRenderBeat('item');
  }
  function exBeatSwitch() {
    _exBeat.dir = _exBeat.dir === 'provided' ? 'received' : 'provided';
    setDirection(_exBeat.dir);
    exRenderBeat(3);
  }
  function exBeatChanged() {
    var pk = _exBeat.picked;
    if (!pk || pk.kindOf !== 'services' || _exBeat.dir !== 'provided') return false;
    return (_exBeat.task || '').trim() !== (pk.description || '').trim() || (_exBeat.kind || '').trim() !== (pk.category || '').trim() || (_exBeat.dur || '').trim() !== (pk.dur || '').trim() || String(_exBeat.value || '') !== String(pk.value || '');
  }
  function exBeatField(k, v) {
    _exBeat[k] = v;
    if (k === 'value') exPairLive(document.getElementById('ex-beats'), _exBeat.dir, exPartnerName(), v);
    var sv = document.getElementById('ex-beat-save'); if (sv) sv.style.display = exBeatChanged() ? 'inline-flex' : 'none';
  }
  // Legacy one-line meta (services saved before v2.69.0), split at the
  // first comma.
  function exSplitMeta(meta) {
    meta = (meta || '').trim();
    if (!meta) return { category: '', duration: '' };
    var i = meta.indexOf(',');
    if (i >= 0) return { category: meta.slice(0, i).trim(), duration: meta.slice(i + 1).trim() };
    return (exParseDuration(meta) > 0 && /\d/.test(meta)) ? { category: '', duration: meta } : { category: meta, duration: '' };
  }
  function exBeatSend() {
    if (!_exBeat.dir) { toast('Tap who is providing'); exBackToTexture(); return; }
    var c = document.getElementById('ex-category'); if (c) c.value = (_exBeat.kind || '').trim();
    var du = document.getElementById('ex-duration'); if (du) du.value = (_exBeat.dur || '').trim();
    var ve = document.getElementById('ex-value'); if (ve && String(ve.value).trim() === '') ve.value = '0';
    setDirection(_exBeat.dir);
    var btn = document.getElementById('ex-beat-send'); if (btn) { btn.disabled = true; btn.textContent = exOffActive ? 'Making the code' : 'Sending'; }
    generateProposal().catch(function(e) { toast('Could not send: ' + e.message); }).finally(function() { if (btn) { btn.disabled = false; btn.textContent = exOffActive ? 'Make the code' : 'Send proposal'; } });
  }
  function exBeatSaveService() {
    if (!_exBeat.task) { toast('Describe the service first'); return; }
    var list = exServices();
    var key = (_exBeat.picked && _exBeat.picked.description ? _exBeat.picked.description : _exBeat.task).trim().toLowerCase();
    var existing = list.find(function(x) { return (x.description || '').trim().toLowerCase() === key; });
    var kind = (_exBeat.kind || '').trim(), dur = (_exBeat.dur || '').trim();
    var entry = { description: _exBeat.task.trim(), category: kind, dur: dur, meta: exKindDur(kind, dur), value: parseFloat(_exBeat.value) || 0 };
    if (existing) Object.assign(existing, entry); else list.push(entry);
    save();
    _exBeat.picked = { kind: 'services', kindOf: 'services', description: entry.description, category: kind, dur: dur, value: entry.value };
    var sv = document.getElementById('ex-beat-save'); if (sv) sv.style.display = 'none';
    toast(existing ? 'Service updated' : 'Saved to services you offer');
  }

  // === REUSABLE ACTS IN FORM STEP (legacy, no longer called from the relay flow) ===
  function exRenderReusableActs() {
    var target = document.getElementById('ex-prefill-bar');
    if (!target) return;
    if (!state.chain.length) return;

    // Group acts by description
    var actMap = {};
    state.chain.forEach(function(r) {
      var key = (r.description || '').trim().toLowerCase();
      if (!key) return;
      if (!actMap[key]) {
        actMap[key] = { description: r.description, category: r.category, value: r.value, energyState: r.energyState, duration: r.duration, count: 0, lastUsed: r.timestamp };
      }
      actMap[key].count++;
      if (r.timestamp > actMap[key].lastUsed) {
        actMap[key].value = r.value;
        actMap[key].energyState = r.energyState;
        actMap[key].category = r.category;
        actMap[key].duration = r.duration;
        actMap[key].lastUsed = r.timestamp;
      }
    });

    var acts = Object.values(actMap).sort(function(a, b) { return b.count - a.count; });
    if (!acts.length) return;

    // Build reusable acts section before the form
    var container = document.createElement('div');
    container.id = 'ex-reusable-acts';
    container.style.cssText = 'margin-bottom:16px;';
    var hdr = document.createElement('div');
    hdr.style.cssText = 'font-size: var(--fs-label); color:var(--text-dim); margin-bottom:8px;';
    hdr.textContent = 'Repeat a previous act';
    container.appendChild(hdr);

    acts.slice(0, 6).forEach(function(act) {
      var card = document.createElement('div');
      card.className = 'coop-act';
      var dir = act.energyState === 'provided' ? '\u2191' : '\u2193';
      // See Bite 2 note in pending-items render. Same pattern.
      var dirColor = act.energyState === 'provided' ? 'rgba(43,140,62,0.15)' : 'rgba(42,90,143,0.15)';
      var dirTextColor = act.energyState === 'provided' ? 'var(--green)' : 'var(--blue)';
      var meta = [];
      if (act.category) meta.push(esc(act.category));
      if (act.count > 1) meta.push(act.count + ' times');
      card.innerHTML =
        '<div class="coop-act-icon" style="background:' + dirColor + '; color:' + dirTextColor + ';">' + dir + '</div>' +
        '<div class="coop-act-info">' +
          '<div class="coop-act-desc">' + esc(act.description) + '</div>' +
          (meta.length ? '<div class="coop-act-meta">' + meta.join(' \u00b7 ') + '</div>' : '') +
        '</div>' +
        '<div class="coop-act-val">' + act.value + '</div>';
      card.addEventListener('click', function() {
        setDirection(act.energyState);
        document.getElementById('ex-desc').value = act.description || '';
        document.getElementById('ex-value').value = act.value || '';
        document.getElementById('ex-category').value = act.category || '';
        if (act.category) {
          exRenderCategoryPills(act.category);
          exRenderPricingContext(act.category);
        }
        if (act.duration) {
          var durEl = document.getElementById('ex-duration');
          if (durEl) {
            var dh = Math.floor(act.duration / 60);
            var dm = act.duration % 60;
            var dt = '';
            if (dh) dt += dh + ' hour' + (dh > 1 ? 's' : '');
            if (dm) dt += (dt ? ' ' : '') + dm + ' min';
            durEl.value = dt;
          }
        }
        showPrefillBar(act.description || 'Previous act');
        // Remove the reusable acts section
        var el = document.getElementById('ex-reusable-acts');
        if (el) el.remove();
      });
      container.appendChild(card);
    });

    // Insert before the direction toggle
    var formStep = document.getElementById('ex-step-form');
    var dirToggle = document.getElementById('dir-toggle');
    if (formStep && dirToggle) {
      formStep.insertBefore(container, dirToggle);
    }
  }

  function exSelectRole(role) {
    // Legacy -- kept for backward compatibility
    if (role === 'provider') {
      sessionRole = 'proposer';
      showExStep('form');
      exBeatsOpen();
      return;
      document.getElementById('exchange-header').textContent = 'Set up the exchange';
      document.getElementById('ex-desc').value = '';
      document.getElementById('ex-value').value = '';
      document.getElementById('ex-category').value = '';
      var durEl = document.getElementById('ex-duration');
      if (durEl) durEl.value = '';
      document.getElementById('ex-hours').value = '';
      document.getElementById('ex-minutes').value = '';
      document.getElementById('ex-city').value = '';
      document.getElementById('ex-state').value = '';
      exRenderCategoryPills('');
    } else {
      sessionRole = 'confirmer';
      exBackToTexture();
      startSessionPoll();
    }
  }

  function exViewProposal() {
    exShowProposalReady();
  }

  function exRenderReceiverWait() {
    // The other phone while the proposer writes (ruled Oct 1): one
    // quiet line and Not now. The counterparty context tiles that used
    // to render here are off the face of the screen; the chain read
    // (screen 4) carries that reading now.
    var proposalEl = document.getElementById('ex-rw-proposal');
    if (proposalEl) { proposalEl.style.display = 'none'; proposalEl.innerHTML = ''; }
    var spinnerEl = document.getElementById('ex-rw-spinner');
    if (spinnerEl) spinnerEl.style.display = 'flex';
    var ts = sessionPartner ? sessionPartner.thread_snapshot : null;
    if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) {} }
    var name = (ts && ts._name) || 'The other person';
    var spinLabel = document.getElementById('ex-rw-spinner-label');
    if (spinLabel) spinLabel.textContent = name + ' is writing the proposal';
    var tilesEl = document.getElementById('ex-rw-tiles');
    if (tilesEl) { tilesEl.innerHTML = ''; tilesEl.style.display = 'none'; }
  }

  function exRenderReceiverWait_legacy() {
    // Reset proposal area
    var proposalEl = document.getElementById('ex-rw-proposal');
    if (proposalEl) { proposalEl.style.display = 'none'; proposalEl.innerHTML = ''; }
    var spinnerEl = document.getElementById('ex-rw-spinner');
    if (spinnerEl) spinnerEl.style.display = 'block';
    var cancelEl = document.getElementById('ex-rw-cancel');
    if (cancelEl) { cancelEl.textContent = 'Cancel exchange'; cancelEl.onclick = function() { App.closeExchange(); }; }

    var ts = sessionPartner ? sessionPartner.thread_snapshot : null;
    if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch(e) {} }
    var name = (ts && ts._name) || 'the other person';

    // Update spinner label
    var spinLabel = document.getElementById('ex-rw-spinner-label');
    if (spinLabel) spinLabel.textContent = 'Waiting for ' + name + '\'s proposal';

    var tilesEl = document.getElementById('ex-rw-tiles');
    if (!tilesEl) return;

    // Counterparty context block — chain shape card + POH verdict card.
    // Replaces the legacy "Their Pricing" + "Chain Health" tiles that
    // lived here before v2.53.0. Renders while the user waits for the
    // proposer to submit their proposal. When the proposal arrives,
    // exShowProposalReady renders into ex-rw-proposal below but does
    // NOT re-render this block — it stays visible above the proposal
    // card so the user has the full "about them" context throughout.
    var html = '';
    if (ts) {
      try { html += renderCounterpartyContextBlock(ts); } catch(cpe) {
        console.log('[ex-flow] Counterparty context render failed on wait:', cpe.message);
      }
    }
    tilesEl.innerHTML = html;
  }

  function exShowProposalReady() {
    if (!sessionProposal) return;

    var p = sessionProposal;
    var proposedValue = p.value;
    var serviceDesc = (p.description || '').trim();
    var serviceKey = serviceDesc.toLowerCase();
    var serviceCat = (p.category || '').trim();

    // Get partner info
    var providerSnap = null;
    if (sessionPartner && sessionPartner.thread_snapshot) {
      providerSnap = typeof sessionPartner.thread_snapshot === 'string' ? JSON.parse(sessionPartner.thread_snapshot) : sessionPartner.thread_snapshot;
    }
    var providerName = (providerSnap && providerSnap._name) || 'Partner';
    var provSvc = null;
    if (providerSnap && providerSnap._services && providerSnap._services[serviceKey]) {
      provSvc = providerSnap._services[serviceKey];
    }

    // Hide spinner
    var spinnerEl = document.getElementById('ex-rw-spinner');
    if (spinnerEl) spinnerEl.style.display = 'none';

    // Pulse the Decide step in the indicator (was the Exchange step
    // pre-v2.61.23). Swap the step number for a small document icon
    // so the visual reads as "a proposal has arrived" rather than
    // just "step 3 wants attention". The gentle opacity pulse comes
    // from the CSS .ex4-step.notify rule. If step 3 is already active
    // (the user has already advanced to Decide / receiver-wait), skip
    // the notify -- they don't need to be alerted to where they
    // already are. exShowProposalReady gets called twice in the
    // proposal-arrived-before-Read-confirm scenario: once from the
    // poll while the user is still on Read, then again after
    // exContinueFromTexture restarts the poll on receiver-wait.
    var indicator = document.getElementById('ex4-indicator');
    if (indicator) {
      var step3 = indicator.querySelector('[data-step="3"]');
      if (step3 && !step3.classList.contains('active')) {
        step3.classList.add('notify');
        var num3 = step3.querySelector('.ex4-num');
        if (num3) {
          num3.innerHTML = '<svg width="12" height="14" viewBox="0 0 12 14" fill="none" stroke="#fff" stroke-width="1" stroke-linecap="round"><rect x="1.5" y="1" width="9" height="12" rx="1"/><line x1="3.5" y1="4.5" x2="8.5" y2="4.5"/><line x1="3.5" y1="7" x2="8.5" y2="7"/><line x1="3.5" y1="9.5" x2="6.5" y2="9.5"/></svg>';
        }
      }
    }

    // If the confirmer is still on the post-SAS Review screen (Read,
    // step 2) when the proposal arrives, transform that screen's
    // "Confirm" button into "Review proposal" so it carries the
    // arrival signal where the user's eye already is. The handler
    // (exReviewConfirm) is unchanged -- it advances to receiver-wait,
    // which by this point has the proposal card already rendered
    // below. Gate on the verify hs-step actually being the active
    // (visible) one so the second call from the post-navigation poll
    // doesn't touch a button the user can no longer see.
    var verifyStep = document.getElementById('ex-step-verify');
    var reviewContainer = document.getElementById('ex-review-container');
    if (verifyStep && verifyStep.classList.contains('active') && reviewContainer) {
      var reviewBtn = reviewContainer.querySelector('button[onclick*="exReviewConfirm"]');
      if (reviewBtn) reviewBtn.textContent = 'Review proposal';
    }
    exCRActionRefresh();
    exChainReadXRefresh();

    // Screen 7 (ruled Oct 1): if the confirmer is already past the
    // chain read, show the review now; if they are still on it, the
    // relabelled Continue brings them here through exContinueFromTexture.
    var rwStep = document.getElementById('ex-step-receiver-wait');
    var rvStep = document.getElementById('ex-step-rv');
    if ((rwStep && rwStep.classList.contains('active')) || (rvStep && rvStep.classList.contains('active'))) {
      showExStep('rv');
      exRenderRV('review');
    }
    return;

    // Build proposal card
    var html = '';

    // Counterparty context block — chain shape + POH verdict. While the
    // user was waiting for the proposal, this block lived in ex-rw-tiles
    // above the spinner. Now that the proposal has arrived, re-render it
    // at the TOP of the proposal region so the full decision surface
    // reads in natural order: context \u2192 proposal \u2192 pricing \u2192 buttons.
    // We also hide ex-rw-tiles below to prevent the wait-screen copy
    // from ending up positioned below the Confirm button (the DOM order
    // in index.html places tiles after proposal).
    var rwTiles = document.getElementById('ex-rw-tiles');
    if (rwTiles) rwTiles.style.display = 'none';
    try {
      if (providerSnap) {
        html += renderCounterpartyContextBlock(providerSnap);
      }
    } catch(cpe) {
      console.log('[ex-flow] Counterparty context render failed on proposal:', cpe.message);
    }

    html += '<div style="font-size: var(--fs-body); color:var(--text-dim); margin-bottom:12px;"><strong style="color:var(--text);">' + esc(providerName) + '</strong> is proposing this exchange</div>';

    html += '<div style="background:var(--bg-raised,#fff); border:1px solid var(--border); border-radius:10px; box-shadow:0 1px 3px rgba(0,0,0,0.06); padding:16px; margin-bottom:12px;">';

    // Direction badges
    html += '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">';
    if (p.direction === 'provided') {
      html += '<span style="font-size: var(--fs-caption); font-weight:600; padding:4px 10px; border-radius:12px; background:rgba(43,140,62,0.08); color:var(--green);">They provided</span>';
      html += '<span style="font-size: var(--fs-caption); color:var(--text-faint);">You received</span>';
    } else {
      html += '<span style="font-size: var(--fs-caption); font-weight:600; padding:4px 10px; border-radius:12px; background:rgba(42,90,143,0.08); color:var(--accent);">They received</span>';
      html += '<span style="font-size: var(--fs-caption); color:var(--text-faint);">You provided</span>';
    }
    html += '</div>';

    // Description
    html += '<div style="margin-bottom:12px;">';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:2px;">What was done</div>';
    html += '<div style="font-size: var(--fs-body); font-weight:500; color:var(--text);">' + esc(serviceDesc) + '</div>';
    html += '</div>';

    // Category + Duration
    html += '<div style="display:flex; gap:16px; margin-bottom:12px;">';
    if (serviceCat) {
      html += '<div><div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:2px;">Category</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text);">' + esc(serviceCat) + '</div></div>';
    }
    if (p.duration) {
      var dH = Math.floor(p.duration / 60);
      var dM = p.duration % 60;
      var dStr = '';
      if (dH) dStr += dH + ' hour' + (dH > 1 ? 's' : '');
      if (dM) dStr += (dStr ? ' ' : '') + dM + ' min';
      html += '<div><div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:2px;">Duration</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text);">' + esc(dStr) + '</div></div>';
    }
    html += '</div>';

    // Value
    html += '<div style="border-top:1px solid var(--border); padding-top:12px;">';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:4px;">Proposed value</div>';
    html += '<div style="font-size:28px; font-weight:700; color:var(--accent); font-family:var(--font-mono,monospace);">' + Number(proposedValue).toLocaleString() + '</div>';
    html += '</div>';

    // Pricing context for this specific category
    if (provSvc && provSvc.n > 0 && provSvc.low != null) {
      html += '<div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">';
      html += '<div style="font-size:11px; font-weight:600; color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">';
      html += esc(providerName) + '\'s ' + (serviceCat ? esc(serviceCat.toLowerCase()) : 'service') + ' range</div>';
      html += exRenderRangeBar(provSvc.low, provSvc.high, provSvc.avg, proposedValue);
      var diff = proposedValue - provSvc.avg;
      var pctDiff = provSvc.avg > 0 ? Math.abs(Math.round((diff / provSvc.avg) * 100)) : 0;
      if (pctDiff <= 10) {
        html += '<div style="font-size:11px; color:var(--text-faint);">This value is near their average</div>';
      } else if (proposedValue > provSvc.high) {
        html += '<div style="font-size:11px; color:var(--warning,#e67e22);">This value is above their usual range</div>';
      } else if (proposedValue < provSvc.low) {
        html += '<div style="font-size:11px; color:var(--accent);">This value is below their usual range</div>';
      }
      html += '</div>';
    }

    html += '</div>'; // end card

    // Pricing context time-scatter chart — category-locked, shows my +
    // their + shared history over time with today's proposed value
    // pinned. Complements the service-description range bar above,
    // which matches exact service description; this chart matches the
    // category broadly and adds temporal + relational dimensions.
    //
    // The counterparty context block (chain shape + POH verdict) is
    // NOT re-rendered here. It lives in ex-rw-tiles above the proposal
    // area, populated by exRenderReceiverWait when the wait screen
    // first mounted, and stays visible throughout. Rendering it again
    // here caused duplicate-card stacking below the Confirm button.
    try {
      if (providerSnap && sessionPartner) {
        html += renderPricingContextChart(
          providerSnap,
          p,
          sessionPartner.fingerprint
        );
      }
    } catch(pce) {
      console.log('[ex-flow] Pricing chart render failed:', pce.message);
    }

    // Confirm / reject
    html += '<button class="btn btn-primary" id="btn-session-accept" style="width:100%; margin-bottom:8px;" onclick="App.sessionConfirm()">Confirm exchange</button>';
    html += '<button class="btn btn-secondary" style="width:100%; margin-bottom:8px;" onclick="App.sessionReject()">This doesn\'t look right</button>';

    // Show it
    var proposalEl = document.getElementById('ex-rw-proposal');
    if (proposalEl) {
      proposalEl.innerHTML = html;
      proposalEl.style.display = 'block';
    }

    // Auto-expand the pricing tile for the relevant category
    if (serviceCat) {
      var pricingDetail = document.getElementById('ex-rw-pricing-detail');
      if (pricingDetail) pricingDetail.style.display = 'block';
    }

    // Update cancel button
    var cancelEl = document.getElementById('ex-rw-cancel');
    if (cancelEl) cancelEl.style.display = 'none';
  }

  function exRenderServiceCategory(catName, items, totalCount) {
    var catId = 'svc-cat-' + catName.replace(/[^a-zA-Z0-9]/g, '_');
    var html = '<div style="margin-bottom:2px;">';
    html += '<div style="display:flex; align-items:center; gap:10px; padding:12px 0; border-bottom:1px solid var(--border); cursor:pointer;" onclick="App.toggleServiceCat(\'' + catId + '\')">';
    html += '<span class="coop-chevron" id="' + catId + '-chev" style="font-size: var(--fs-caption); color:var(--text-faint); transition:transform 0.2s;"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>';
    html += '<span style="flex:1; font-size: var(--fs-label); font-weight:500; color:var(--text);">' + esc(catName) + '</span>';
    html += '<span style="font-size: var(--fs-caption); color:var(--text-faint);">' + items.length + ' service' + (items.length > 1 ? 's' : '') + ' \u00b7 ' + totalCount + 'x</span>';
    html += '</div>';

    // Collapsible service list
    html += '<div id="' + catId + '" style="display:none; padding-left:22px;">';
    items.sort(function(a, b) { return b.n - a.n; }).forEach(function(s) {
      html += '<div style="padding:10px 0; border-bottom:1px solid var(--border);">';
      html += '<div style="font-size: var(--fs-label); color:var(--text); margin-bottom:4px;">' + esc(s.desc) + '</div>';
      html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); line-height:1.5;">';
      if (s.n === 1) {
        html += 'Offered once \u00b7 ' + s.avg + ' units';
      } else {
        html += s.n + ' times \u00b7 ' + s.people + ' people \u00b7 ';
        if (s.low === s.high) {
          html += s.avg + ' units';
        } else {
          html += s.low + '\u2013' + s.high + ' (avg ' + s.avg + ')';
        }
      }
      html += '</div>';
      // Mini price range bar
      if (s.n > 1 && s.low !== s.high) {
        html += '<div style="margin-top:6px; height:4px; background:var(--bg-input); border-radius:2px; overflow:hidden; position:relative;">';
        html += '<div style="position:absolute; left:0; right:0; height:100%; background:var(--accent); opacity:0.3; border-radius:2px;"></div>';
        var avgPct = Math.round(((s.avg - s.low) / (s.high - s.low)) * 100);
        html += '<div style="position:absolute; left:' + Math.max(0, avgPct - 2) + '%; width:4%; min-width:4px; height:100%; background:var(--accent); border-radius:2px;"></div>';
        html += '</div>';
      }
      html += '</div>';
    });
    html += '</div>';
    html += '</div>';
    return html;
  }

  function toggleServiceCat(catId) {
    var el = document.getElementById(catId);
    var chev = document.getElementById(catId + '-chev');
    if (!el) return;
    var open = el.style.display !== 'none';
    el.style.display = open ? 'none' : 'block';
    if (chev) chev.style.transform = open ? '' : 'rotate(90deg)';
  }

  function exRenderProposalReview() {
    if (!sessionProposal) return;

    var p = sessionProposal;
    var myDirection = p.direction === 'provided' ? 'received' : 'provided';
    var proposedValue = p.value;
    var serviceDesc = (p.description || '').trim();
    var serviceKey = serviceDesc.toLowerCase();
    var serviceCat = (p.category || '').trim();

    document.getElementById('exchange-header').textContent = 'Review proposal';

    var stepTitle = document.getElementById('ex-receiver-wait-title');
    if (stepTitle) stepTitle.textContent = 'Review their proposal';

    var container = document.getElementById('ex-receiver-wait-content');
    var waitStatus = container.parentElement.querySelector('.pair-status');
    if (waitStatus) waitStatus.style.display = 'none';

    // Get provider's service history from their snapshot
    var providerSnap = null;
    if (sessionPartner && sessionPartner.thread_snapshot) {
      providerSnap = typeof sessionPartner.thread_snapshot === 'string' ? JSON.parse(sessionPartner.thread_snapshot) : sessionPartner.thread_snapshot;
    }
    var providerName = (providerSnap && providerSnap._name) || 'Provider';
    var provSvc = null;
    if (providerSnap && providerSnap._services && providerSnap._services[serviceKey]) {
      provSvc = providerSnap._services[serviceKey];
    }

    var html = '';
    html += '<div style="font-size: var(--fs-body); color:var(--text-dim); margin-bottom:16px;"><strong style="color:var(--text);">' + esc(providerName) + '</strong> is proposing this exchange</div>';

    // Proposal card
    html += '<div style="background:var(--bg-raised,#fff); border:1px solid var(--border); border-radius:10px; box-shadow:0 1px 3px rgba(0,0,0,0.06); padding:16px; margin-bottom:16px;">';

    // Direction badges
    html += '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">';
    if (p.direction === 'provided') {
      html += '<span style="font-size: var(--fs-caption); font-weight:600; padding:4px 10px; border-radius:12px; background:rgba(43,140,62,0.08); color:var(--green);">They provided</span>';
      html += '<span style="font-size: var(--fs-caption); color:var(--text-faint);">You received</span>';
    } else {
      html += '<span style="font-size: var(--fs-caption); font-weight:600; padding:4px 10px; border-radius:12px; background:rgba(42,90,143,0.08); color:var(--accent);">They received</span>';
      html += '<span style="font-size: var(--fs-caption); color:var(--text-faint);">You provided</span>';
    }
    html += '</div>';

    // Description
    html += '<div style="margin-bottom:12px;">';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:2px;">What was done</div>';
    html += '<div style="font-size: var(--fs-body); font-weight:500; color:var(--text);">' + esc(serviceDesc) + '</div>';
    html += '</div>';

    // Category + Duration row
    html += '<div style="display:flex; gap:16px; margin-bottom:12px;">';
    if (serviceCat) {
      html += '<div><div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:2px;">Category</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text);">' + esc(serviceCat) + '</div></div>';
    }
    if (p.duration) {
      var dHrs = Math.floor(p.duration / 60);
      var dMin = p.duration % 60;
      var durStr = '';
      if (dHrs) durStr += dHrs + ' hour' + (dHrs > 1 ? 's' : '');
      if (dMin) durStr += (durStr ? ' ' : '') + dMin + ' min';
      html += '<div><div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:2px;">Duration</div>';
      html += '<div style="font-size: var(--fs-label); color:var(--text);">' + esc(durStr) + '</div></div>';
    }
    html += '</div>';

    // Proposed value
    html += '<div style="border-top:1px solid var(--border); padding-top:12px;">';
    html += '<div style="font-size: var(--fs-caption); color:var(--text-faint); margin-bottom:4px;">Proposed value</div>';
    html += '<div style="font-size:28px; font-weight:700; color:var(--accent); font-family:var(--font-mono,monospace);">' + Number(proposedValue).toLocaleString() + '</div>';
    html += '</div>';

    // Pricing context
    if (provSvc && provSvc.n > 0 && provSvc.low != null) {
      html += '<div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">';
      html += '<div style="font-size:11px; font-weight:600; color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">';
      html += esc(providerName) + '\'s ' + (serviceCat ? esc(serviceCat.toLowerCase()) : 'service') + ' range</div>';
      html += exRenderRangeBar(provSvc.low, provSvc.high, provSvc.avg, proposedValue);
      // Context note
      var diff = proposedValue - provSvc.avg;
      var pctDiff = provSvc.avg > 0 ? Math.abs(Math.round((diff / provSvc.avg) * 100)) : 0;
      if (pctDiff <= 10) {
        html += '<div style="font-size:11px; color:var(--text-faint);">This value is near their average for this category</div>';
      } else if (proposedValue > provSvc.high) {
        html += '<div style="font-size:11px; color:var(--warning,#e67e22);">This value is above their usual range</div>';
      } else if (proposedValue < provSvc.low) {
        html += '<div style="font-size:11px; color:var(--accent);">This value is below their usual range</div>';
      }
      html += '</div>';
    }

    html += '</div>'; // end proposal card

    // Counterparty context block — chain shape + POH verdict, rendered
    // again on the proposal review surface so the decision has the full
    // context present at the moment of choosing. First shown after SAS
    // verification (exConfirmSAS), shown again here for continuity.
    try {
      if (providerSnap) {
        html += renderCounterpartyContextBlock(providerSnap);
      }
    } catch(cpe) {
      console.log('[ex-flow] Counterparty context render failed on proposal:', cpe.message);
    }

    // Pricing context time-scatter chart — category-locked, shows my +
    // their + shared history over time with today's proposed value
    // pinned. Complements (does not replace) the existing service-
    // description range bar above, which is service-granular rather
    // than category-level. Both live together for now.
    try {
      if (providerSnap && sessionPartner) {
        html += renderPricingContextChart(
          providerSnap,
          p,
          sessionPartner.fingerprint
        );
      }
    } catch(pce) {
      console.log('[ex-flow] Pricing context render failed:', pce.message);
    }

    // Confirm / discuss
    html += '<button class="btn btn-primary" id="btn-session-accept" style="width:100%; margin-top:16px; margin-bottom:8px;" onclick="App.sessionConfirm()">Confirm exchange</button>';
    html += '<button class="btn btn-secondary" style="width:100%;" onclick="App.sessionReject()">This doesn\'t look right</button>';

    container.innerHTML = html;
  }

  function exRenderRangeBar(low, high, avg, proposed) {
    if (low == null || high == null) return '';
    var range = high - low || 1;
    var padded = range * 0.4;
    var min = Math.max(0, low - padded);
    var max = high + padded;
    var span = max - min || 1;
    var lowPct = ((low - min) / span) * 100;
    var highPct = ((high - min) / span) * 100;
    var avgPct = ((avg - min) / span) * 100;
    var proposedPct = proposed != null ? Math.min(100, Math.max(0, ((proposed - min) / span) * 100)) : null;
    var proposedColor = proposed > high ? 'var(--red)' : proposed < low ? 'var(--blue)' : 'var(--green)';
    var h = '<div style="margin-bottom:14px;">';
    h += '<div style="position:relative; height:8px; background:var(--bg-input); border-radius:4px;">';
    h += '<div style="position:absolute; left:' + lowPct + '%; width:' + Math.max(1, highPct - lowPct) + '%; top:0; bottom:0; background:rgba(42,90,143,0.2); border-radius:4px;"></div>';
    h += '<div style="position:absolute; left:' + avgPct + '%; top:-4px; width:2px; height:16px; background:var(--accent); border-radius:1px; opacity:0.5;"></div>';
    if (proposedPct != null) {
      h += '<div style="position:absolute; left:calc(' + proposedPct + '% - 1px); top:-6px; width:3px; height:20px; background:' + proposedColor + '; border-radius:2px;"></div>';
    }
    h += '</div>';
    h += '<div style="display:flex; justify-content:space-between; margin-top:4px;">';
    h += '<span style="font-size:10px; font-family:var(--font-mono); color:var(--text-faint);">' + low + '</span>';
    h += '<span style="font-size:10px; font-family:var(--font-mono); color:var(--accent);">avg ' + avg + '</span>';
    h += '<span style="font-size:10px; font-family:var(--font-mono); color:var(--text-faint);">' + high + '</span>';
    h += '</div></div>';
    return h;
  }

  function exTimeAgo(ts) {
    var diff = Date.now() - new Date(ts).getTime();
    var mins = Math.floor(diff / 60000);
    if (mins < 60) return mins + 'm ago';
    var hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + 'h ago';
    var days = Math.floor(hrs / 24);
    if (days < 7) return days + 'd ago';
    var weeks = Math.floor(days / 7);
    if (weeks < 5) return weeks + 'w ago';
    var months = Math.floor(days / 30);
    return months + 'mo ago';
  }

  // === TAB NAVIGATION ===
  // The Standing tab was removed in v2.58.0 — its content moved into the
  // wallet modal (top-right icon), freeing the primary nav slot for Share.
  // Default here must match the tab marked active in index.html's tab bar.
  var activeTab = 'home';

  function switchTab(tab) {
    activeTab = tab;
    // Close FAB menu when switching tabs
    if (fabOpen) toggleFab();
    document.querySelectorAll('.tab-bar-item').forEach(function(el) {
      el.classList.toggle('active', el.getAttribute('data-tab') === tab);
    });
    document.querySelectorAll('.tab-content').forEach(function(el) {
      el.classList.toggle('active', el.id === 'tab-' + tab);
    });
    if (tab === 'home') renderHomeTab();
    else if (tab === 'share') renderShareTab();
    else if (tab === 'history') renderHistoryTab();
    else if (tab === 'learn') renderLearnTab();
    else if (tab === 'settings') { activeTab = 'home'; switchTab('home'); openWallet(); stOpen(); }
  }

  // --- Home tab (default landing surface, v2.59.0) ---
  // Restores a proper landing after the Standing tab was retired and its
  // detail surfaces moved into the wallet modal. The Home tab is
  // intentionally thin: a totals card (provided / received / acts /
  // participation ratio) and the user's recent exchanges with the same
  // filter pills that the full History tab uses. Tapping a row expands
  // it inline, same pattern as History. Anything deeper — identity
  // panel, POH verdict, categories — lives behind the wallet icon at
  // the top of the device.
  // ===== Texture: the pair (own phone only) =====
  var _pairPanelOpen = false;
  function exPairSentence(p, r) {
    var fmt = function(n) { return Math.round(n).toLocaleString(); };
    if (!p && !r) return 'You have not exchanged yet.';
    if (!r) return 'You have produced ' + fmt(p) + ' and not received yet.';
    if (!p) return 'You have received ' + fmt(r) + ' and not produced yet.';
    if (p === r) return 'You have produced as much as you have received.';
    var best = null;
    for (var b = 1; b <= 9; b++) {
      var a = Math.round(p / r * b);
      if (a < 1 || a > 9) continue;
      var err = Math.abs(p / r - a / b);
      if (!best || err < best.err - 1e-9) best = { a: a, b: b, err: err };
    }
    if (best) return 'For every ' + best.b + ' you have received, you have produced ' + best.a + '.';
    return p > r ? 'You have produced many times what you have received.' : 'You have received many times what you have produced.';
  }
  function exRenderPairTexture(totalP, totalR) {
    var mx = Math.max(totalP, totalR, 1);
    var fmt = function(n) { return Math.round(n).toLocaleString(); };
    var bar = function(label, v, color) {
      var pct = Math.max(v > 0 ? 1 : 0, Math.round(v / mx * 100));
      return '<div style="margin-bottom:12px;">'
        + '<div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:5px;"><span style="font-size:var(--fs-sm); color:var(--text-dim);">' + label + '</span><span style="font-family:var(--font-mono); font-size: var(--fs-body); font-weight:600; color:var(--text);">' + fmt(v) + '</span></div>'
        + '<div style="height:14px; border-radius:4px; background:var(--bg-input); overflow:hidden;"><div style="height:100%; width:' + pct + '%; background:' + color + '; border-radius:4px;"></div></div>'
        + '</div>';
    };
    var h = '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:18px; margin-bottom:16px; box-shadow:var(--shadow);">';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); margin-bottom:14px;">What you have produced and received</div>';
    h += bar('Produced', totalP, 'var(--accent)');
    h += bar('Received', totalR, 'var(--amber)');
    h += '<div style="font-size:var(--fs-md); color:var(--text); margin-top:14px; line-height:1.5;">' + esc(exPairSentence(totalP, totalR)) + '</div>';
    if (!totalP && !totalR) h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); margin-top:6px;">Tap Start below to begin one.</div>';
    h += '<button style="background:none; border:none; padding:10px 0 0; color:var(--accent); font-size:var(--fs-sm); cursor:pointer; font-family:inherit;" onclick="App.togglePairPanel()">How this is drawn' + (_pairPanelOpen ? ' \u2212' : ' +') + '</button>';
    if (_pairPanelOpen) {
      h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.6; margin-top:8px; border-top:1px solid var(--border); padding-top:10px;">';
      h += '<p style="margin:0 0 8px;">Everything you have ever done for someone else, and everything anyone has ever done for you, is on your chain. This picture adds each side up.</p>';
      h += '<p style="margin:0 0 8px;">Every unit here was written in one exchange, on two chains at once: produced on one, received on the other, both signed by both people. A unit cannot exist on your chain without its match on someone else\'s. That is the only way it can happen, and it is why, across everyone, produced and received are always equal.</p>';
      h += '<p style="margin:0 0 8px;">Both totals only ever grow. Nothing on your chain is ever taken back, paid off or written down. Your wave shows the difference between the two over time; this shows the two things it is the difference of.</p>';
      h += '<p style="margin:0 0 8px;"><b style="color:var(--text);">Produced</b> adds up the credit on every exchange where you did the work. <b style="color:var(--text);">Received</b> adds up the credit on every exchange where someone did the work for you. The two bars share one scale: the larger total fills the width, the other is drawn against it. The sentence says the same thing in the smallest whole numbers that fit.</p>';
      h += '<p style="margin:0 0 8px;"><b style="color:var(--text);">Where this comes from.</b> The two-column ledger (economic model, double-entry bookkeeping, Pacioli 1494): every entry is written twice, once on each side, and the books are right only when the two sides add up to the same total. Here that rule is kept and moved out of the book: the two sides of each entry sit on two different chains, so the balance is across everyone, never inside one chain. What is removed is the netting of your own two totals into a debt: nothing is owed, nothing falls due, nothing carries interest. The sentence uses a ratio in lowest terms (mathematical model): a description, not a rate.</p>';
      h += '<p style="margin:0;">Nobody else sees this. The totals and the bars stay on your phone.</p>';
      h += '</div>';
    }
    h += '</div>';
    return h;
  }
  function togglePairPanel() { _pairPanelOpen = !_pairPanelOpen; renderHomeTab(); }

  // ===== Texture: the wave (own phone only; cycle 7, ruled Oct 1) =====
  // Standing over time as one line against the zero line, blue above
  // (currency), amber below (cosmic share). Actual / Typical (per-kind MAD
  // modified z-score, 3.5, flagged exchanges replaced by the median of
  // their kind; the chain is never altered), Each / Week / Month / Year
  // blocks drawn at each block's closing value, the how-often strip
  // beneath, one line saying what is shown, and the method panel.
  var _wave = { mode: 'a', iv: null, panel: false };
  function waveMedian(a) { var s = a.slice().sort(function(x, y) { return x - y; }), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }
  function waveData() {
    var ex = state.chain.filter(function(r) { return HCP.isAct(r) && HCP.isFinal(r) && r.timestamp && (r.energyState === 'provided' || r.energyState === 'received'); })
      .map(function(r) { return { t: new Date(r.timestamp).getTime(), v: r.energyState === 'provided' ? +r.value : -r.value }; })
      .filter(function(q) { return !isNaN(q.t); })
      .sort(function(a, b) { return a.t - b.t; });
    if (!ex.length) return null;
    var t0 = ex[0].t, now = Date.now();
    var span = Math.max(1, (now - t0) / 86400000);
    var raw = ex.map(function(q) { return [(q.t - t0) / 86400000, q.v]; });
    // Typical: per kind, modified z-score with MAD, threshold 3.5, min 20 per kind
    var typ = raw.map(function(q) { return [q[0], q[1]]; }), nfl = 0, eligible = false;
    [raw.map(function(q, i) { return q[1] > 0 ? i : -1; }).filter(function(i) { return i >= 0; }),
     raw.map(function(q, i) { return q[1] <= 0 ? i : -1; }).filter(function(i) { return i >= 0; })].forEach(function(g) {
      if (g.length < 20) return;
      eligible = true;
      var v = g.map(function(i) { return raw[i][1]; }), m = waveMedian(v), mad = waveMedian(v.map(function(x) { return Math.abs(x - m); })) || 1;
      g.forEach(function(i) { if (0.6745 * Math.abs(raw[i][1] - m) / mad > 3.5) { typ[i][1] = m; nfl++; } });
    });
    return { raw: raw, typ: typ, nfl: nfl, eligible: eligible, span: span, n: raw.length };
  }
  function exRenderWaveTexture() {
    var d = waveData();
    var h = '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:18px; margin-bottom:16px; box-shadow:var(--shadow);">';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); margin-bottom:4px;">How you exchange over time</div>';
    if (!d) {
      h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); padding:14px 0 4px;">Your wave starts with your first exchange.</div></div>';
      return h;
    }
    var mode = (_wave.mode === 't' && d.eligible) ? 't' : 'a';
    var ivs = [['each', 'Each'], ['7', 'Week'], ['30.44', 'Month'], ['365.25', 'Year']];
    var iv = _wave.iv || (d.n < 60 || d.span < 60 ? 'each' : '30.44');
    var D = mode === 't' ? d.typ : d.raw, SPAN = d.span;
    var pts = [[0, 0]], s = 0;
    if (iv === 'each') { D.forEach(function(q) { s += q[1]; pts.push([q[0], s]); }); }
    else { var P = +iv, nb = Math.ceil(SPAN / P), j = 0; for (var b = 1; b <= nb; b++) { var end = Math.min(b * P, SPAN); while (j < D.length && D[j][0] < end) { s += D[j][1]; j++; } pts.push([end, s]); } }
    var X0 = 14, X1 = 306, Z = 85, W = 320, HT = 170;
    var mx = Math.max.apply(null, [1].concat(pts.map(function(q) { return Math.abs(q[1]); }))), sc = 60 / mx;
    var X = function(t) { return (X0 + (X1 - X0) * t / SPAN).toFixed(1); }, Y = function(v) { return (Z - v * sc).toFixed(1); };
    var line = [];
    if (iv === 'each') { pts.forEach(function(q, i) { if (i) line.push(X(q[0]) + ',' + Y(pts[i - 1][1])); line.push(X(q[0]) + ',' + Y(q[1])); }); }
    else { line.push(X(0) + ',' + Y(0)); for (var i = 1; i < pts.length; i++) { line.push(X(pts[i - 1][0]) + ',' + Y(pts[i][1])); line.push(X(pts[i][0]) + ',' + Y(pts[i][1])); } }
    var L = line.join(' '), Pg = X0 + ',' + Z + ' ' + L + ' ' + X(pts[pts.length - 1][0]) + ',' + Z;
    var last = pts[pts.length - 1], lx = +X(last[0]), ly = +Y(last[1]);
    var endWord = last[1] > 0 ? 'currency' : (last[1] < 0 ? 'cosmic share' : 'even');
    var svg = '<svg viewBox="0 0 ' + W + ' ' + HT + '" style="width:100%; display:block;">';
    svg += '<defs><clipPath id="wave-cu"><rect width="' + W + '" height="' + Z + '"/></clipPath><clipPath id="wave-cd"><rect y="' + Z + '" width="' + W + '" height="' + (HT - Z) + '"/></clipPath></defs>';
    svg += '<polygon points="' + Pg + '" fill="var(--accent)" fill-opacity=".14" clip-path="url(#wave-cu)"/>';
    svg += '<polygon points="' + Pg + '" fill="var(--amber)" fill-opacity=".22" clip-path="url(#wave-cd)"/>';
    svg += '<line x1="' + X0 + '" y1="' + Z + '" x2="' + X1 + '" y2="' + Z + '" stroke="var(--text-faint)" stroke-width=".8"/>';
    svg += '<polyline points="' + L + '" fill="none" stroke="var(--text)" stroke-width="1.6" stroke-linejoin="round"/>';
    svg += '<circle cx="' + lx + '" cy="' + ly + '" r="2.6" fill="var(--text)"/>';
    var tx = lx + 7 > 262 ? lx - 7 : lx + 7, anchor = lx + 7 > 262 ? 'end' : 'start';
    svg += '<text x="' + tx + '" y="' + (ly + 1) + '" text-anchor="' + anchor + '" font-size="12.5" font-weight="600" fill="var(--text)">' + Math.abs(Math.round(last[1])).toLocaleString() + '</text>';
    svg += '<text x="' + tx + '" y="' + (ly + 13) + '" text-anchor="' + anchor + '" font-size="10" fill="var(--text-faint)">' + endWord + '</text>';
    svg += '<text x="' + X0 + '" y="168" font-size="11" fill="var(--text-faint)">first exchange</text><text x="' + X1 + '" y="168" text-anchor="end" font-size="11" fill="var(--text-faint)">today</text>';
    svg += '</svg>';
    // the how-often strip: counts provided above the hairline, received below
    var P2 = iv === 'each' ? SPAN / 104 : +iv, nb2 = Math.ceil(SPAN / P2), up = [], dn = [];
    for (var k = 0; k < nb2; k++) { up.push(0); dn.push(0); }
    D.forEach(function(q) { var kk = Math.min(nb2 - 1, Math.floor(q[0] / P2)); if (q[1] > 0) up[kk]++; else dn[kk]++; });
    var mc = Math.max.apply(null, [1].concat(up, dn)), bw = (X1 - X0) / nb2, gp = Math.min(1.2, bw * 0.25);
    var strip = '<svg viewBox="0 0 ' + W + ' 42" style="width:100%; display:block;"><line x1="' + X0 + '" y1="20.5" x2="' + X1 + '" y2="20.5" stroke="var(--border)"/>';
    for (var k2 = 0; k2 < nb2; k2++) {
      var x = X0 + k2 * bw + gp / 2, ww = Math.max(0.4, bw - gp);
      if (up[k2]) strip += '<rect x="' + x.toFixed(1) + '" y="' + (20 - up[k2] / mc * 17).toFixed(1) + '" width="' + ww.toFixed(1) + '" height="' + (up[k2] / mc * 17).toFixed(1) + '" fill="var(--text-dim)"/>';
      if (dn[k2]) strip += '<rect x="' + x.toFixed(1) + '" y="21" width="' + ww.toFixed(1) + '" height="' + (dn[k2] / mc * 17).toFixed(1) + '" fill="var(--text-dim)" fill-opacity=".55"/>';
    }
    strip += '</svg>';
    var pu = D.filter(function(q) { return q[1] > 0; }).length;
    var notes = { each: 'Every exchange, one by one, ', '7': 'Each step is where you stood at the end of a week, ', '30.44': 'Each step is where you stood at the end of a month, ', '365.25': 'Each step is where you stood at the end of a year, ' };
    var note = notes[iv] + (mode === 't' ? 'with the few exchanges far bigger than your usual evened out.' : 'counting every exchange as it happened.');
    var seg = function(items, cur, fn) {
      return '<div style="display:inline-flex; border:1px solid var(--border); border-radius:8px; overflow:hidden;">' + items.map(function(it) {
        var on = it[0] === cur, dis = it[2];
        return '<button ' + (dis ? 'disabled ' : '') + 'style="border:none; padding:6px 10px; font-size: var(--fs-caption); font-family:inherit; cursor:pointer; background:' + (on ? 'var(--accent)' : 'var(--bg-raised)') + '; color:' + (on ? '#fff' : (dis ? 'var(--text-faint)' : 'var(--text-dim)')) + ';" onclick="' + fn + '(\'' + it[0] + '\')">' + it[1] + '</button>';
      }).join('') + '</div>';
    };
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); margin-bottom:10px;">Provided above, received below</div>';
    h += '<div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-bottom:10px;">' + seg([['a', 'Actual'], ['t', 'Typical', !d.eligible]], mode, 'App.waveMode') + seg(ivs, iv, 'App.waveInterval') + '</div>';
    h += svg;
    h += '<div style="height:4px"></div>' + strip;
    h += '<div style="font-size:var(--fs-sm); color:var(--text); margin-top:8px;">Provided ' + pu + ' times, received ' + (D.length - pu) + ' times.</div>';
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); margin-top:4px; line-height:1.5;">' + esc(note) + (!d.eligible ? ' Typical opens once you have twenty exchanges of each kind.' : '') + '</div>';
    if (mode === 't') {
      h += '<button style="background:none; border:none; padding:10px 0 0; color:var(--accent); font-size:var(--fs-sm); cursor:pointer; font-family:inherit;" onclick="App.toggleWavePanel()">How Typical is worked out' + (_wave.panel ? ' \u2212' : ' +') + '</button>';
      if (_wave.panel) {
        h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.6; margin-top:8px; border-top:1px solid var(--border); padding-top:10px;">';
        h += '<p style="margin:0 0 8px; color:var(--text);">Most exchanges in a life are ordinary. Now and then a few are extraordinary: a windfall, a big job, a medical bill, a loss. Those few can take over the whole picture.</p>';
        h += '<p style="margin:0 0 10px; color:var(--text);">Typical evens out those few, the very good and the very hard alike, so you can see your everyday pattern. Nothing on your chain changes.</p>';
        h += '<p style="margin:0 0 8px;"><b style="color:var(--text);">' + d.nfl + ' of your ' + d.n + ' exchanges evened out.</b></p>';
        h += '<p style="margin:0 0 6px;">1. Exchanges are sorted into two kinds: what you provided and what you received.</p>';
        h += '<p style="margin:0 0 6px;">2. For each kind, the app finds the middle-sized exchange (the median) and how far exchanges of that kind usually sit from it.</p>';
        h += '<p style="margin:0 0 6px;">3. Any exchange more than 3.5 times that usual distance away is counted as a middle-sized exchange of its kind instead.</p>';
        h += '<p style="margin:0 0 10px;">4. Every other exchange stays exactly as it was. The line and the blocks are redrawn from these.</p>';
        h += '<p style="margin:0;">Method: modified z-score with median absolute deviation, threshold 3.5 (Iglewicz and Hoaglin, 1993), applied separately to provided and received exchanges. Flagged exchanges are replaced with the median of their kind. The chain itself is never altered; Typical is a view of it. Nobody else sees this.</p>';
        h += '</div>';
      }
    }
    h += '</div>';
    return h;
  }
  function waveMode(m) { _wave.mode = m; renderHomeTab(); }
  function waveInterval(iv) { _wave.iv = iv; renderHomeTab(); }
  function toggleWavePanel() { _wave.panel = !_wave.panel; renderHomeTab(); }

  // v2.91.0: the Home hero is the photo and the standing number only (Michael, Oct 3: no word, no sentence;
  // the number is the standing). Colour still follows the side (rule 16). "See your full standing" opens Account.
  function homeHeroHTML(cur, cos, n) {
    var name = state.declarations.name || 'Anonymous', photo = mcPhoto();
    var st = cur - cos, side = st > 0 ? 'mc-blue' : (st < 0 ? 'mc-amber' : '');
    var h = '<div class="home-hero">';
    h += '<div class="mc-photo">' + (photo ? '<img src="' + photo + '" alt="">' : esc(name.charAt(0).toUpperCase())) + '</div>';
    h += '<div class="exs-cap" style="margin-top:28px">Your standing</div>';
    h += '<div class="mc-display ' + side + '">' + Math.abs(st).toLocaleString() + ' ' + exMarkSVG(20) + '</div>';
    if (n) h += '<p class="mc-link home-hero-link"><a href="#" onclick="App.openStanding();return false">See your full standing</a></p>';
    return h + '</div>';
  }
  function openLearnFromAccount() { lrRenderHome(); mcOpen('learn'); }

  function renderHomeTab() {
    var el = document.getElementById('tab-home-content');
    if (!el) return;

    var ex = state.chain.filter(function(r) { return HCP.isAct(r) && HCP.isFinal(r); }); // Waiting counts for nothing (Oct 16)
    var totalP = 0, totalR = 0, actsP = 0, actsR = 0;
    ex.forEach(function(r) {
      if (r.energyState === 'provided') { totalP += r.value; actsP++; }
      else if (r.energyState === 'received') { totalR += r.value; actsR++; }
    });
    var totalActs = actsP + actsR;
    var ratioStr;
    if (actsR > 0) ratioStr = (Math.round(actsP / actsR * 10) / 10) + ' : 1';
    else if (actsP > 0) ratioStr = actsP + ' : 0';
    else ratioStr = '\u2014';
    var pPct = totalActs > 0 ? Math.round((actsP / totalActs) * 100) : 0;
    var rPct = totalActs > 0 ? (100 - pPct) : 0;

    var html = '';

    // The pair (texture cycle 1, ruled Oct 1; built v2.67.0): the two
    // raw totals as two bars on one scale, each total beside its bar,
    // one sentence in lowest terms, and a "How this is drawn" panel.
    // Own phone only; never in the snapshot. Replaces the act-count
    // card and the participation ratio bar (v2.61.18 and earlier).
    // v2.90.0 (clean Home, ruled Oct 3): photo, standing, one sentence. The pair bars and the wave
    // now live only in Account (My chain); the recent list lives in History. In flight stays below.
    html += homeHeroHTML(totalP, totalR, totalActs);

    // === IN FLIGHT ===
    // Holds anything still in motion -- before it settles into the
    // Recent list. Two kinds of entries can appear here:
    //
    //   (a) Pending proposal -- the proposer just submitted; the
    //       confirmer has not confirmed yet, so no chain record
    //       exists. state.pendingProposal holds the data.
    //
    //   (b) Pending witness attestation -- a chain record exists
    //       (so the cooperative act is on the chain), but the
    //       witness round-trip has not completed. submitWitness
    //       sets r.witnessAttestation on success, which calls
    //       refreshHome and the row drops to Recent.
    //
    // Both render in the same accent-bordered card so the just-
    // recorded entry shows up where the user is already looking.
    // After witness attests (typically <1s), the row transitions
    // out of In flight and into Recent, where it briefly fades in
    // to mark the settle moment. After ~8s nothing animates --
    // re-renders from tab switches stay quiet.
    var pp = state.pendingProposal;
    var hasPP = pp && pp.details && pp._partnerName != null;
    // Hold just-recorded records in the In flight zone for a brief
    // window even after witness has attested. The witness round-trip
    // is typically <1s, much faster than a person can perceive the
    // 'pending witness' state, so without a hold the row appears to
    // skip In flight entirely. With the hold, the user sees a clear
    // transition: the row appears in In flight as 'Pending witness',
    // changes to 'Witness attested' green-check the moment attestation
    // arrives, then drops to Recent at the end of the hold window.
    var IN_FLIGHT_HOLD_MS = 4000;
    // Chain records use ISO-string timestamps (now() in hep-core.js
    // returns new Date().toISOString()), so subtracting them from a
    // numeric Date.now() returns NaN and breaks every comparison
    // silently. Coerce here so all the age math is well-defined.
    function recordAgeMs(r) {
      if (!r || r.timestamp == null) return Infinity;
      var ts = typeof r.timestamp === 'number' ? r.timestamp : new Date(r.timestamp).getTime();
      if (!isFinite(ts)) return Infinity;
      return Date.now() - ts;
    }
    var pendingRecords = ex.filter(function(r) {
      if (r.type === HCP.RECORD_TYPE_REPAIR) return false; // v2.111.2: a copy from another device is never in flight
      if (!r.witnessAttestation) return true;
      return recordAgeMs(r) < IN_FLIGHT_HOLD_MS;
    });
    var settledRecords = ex.filter(function(r) {
      if (!r.witnessAttestation) return false;
      return recordAgeMs(r) >= IN_FLIGHT_HOLD_MS;
    });
    var hasInFlight = hasPP || pendingRecords.length > 0;

    // v2.131.0 (Michael, Oct 6: "a vestige of an older system"): In flight leaves Home. A sent proposal is
    // covered by the Wait screen (rule 2c); the witness is optional (offline-first), so an unwitnessed record
    // is not pending, and its witness status reads on the record's detail. Code kept, never drawn.
    if (false && hasInFlight) {
      html += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:10px;">In flight</div>';
      html += '<div class="in-flight-card" style="background:var(--bg-raised); border:1px solid var(--accent-dim); border-radius:var(--radius); padding:0 14px; box-shadow:var(--shadow); margin-bottom:16px;">';

      var ifRows = [];

      // (a) Pending proposal
      if (hasPP) {
        var ppDesc = pp.details.description || pp.details.category || 'Exchange';
        var ppIsProv = pp.details.energyState === 'provided';
        var ppValColor = ppIsProv ? 'var(--green)' : 'var(--blue)';
        var ppValSign = ppIsProv ? '+' : '\u2212';
        var ppBgColor = ppIsProv ? 'var(--green-light)' : 'var(--blue-light)';
        var ppArrow = ppIsProv
          ? '<svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="' + ppValColor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="6" x2="2" y2="6"/><polyline points="6 2 2 6 6 10"/></svg>'
          : '<svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="' + ppValColor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="6" x2="12" y2="6"/><polyline points="8 2 12 6 8 10"/></svg>';
        var ppPerson = '<svg width="14" height="14" viewBox="0 0 24 24" fill="' + ppValColor + '" stroke="none"><circle cx="12" cy="7" r="4"/><path d="M12 13c-5 0-8 2.5-8 5v1h16v-1c0-2.5-3-5-8-5z"/></svg>';
        var ppName = pp._partnerName ? esc(pp._partnerName) : '';
        var ppStatus = ppName
          ? 'Pending ' + ppName + '\u2019s confirmation'
          : 'Pending their confirmation';
        var ppFresh = pp._submittedAt && (Date.now() - pp._submittedAt) < 8000;
        var ppFreshClass = ppFresh ? ' fresh' : '';
        var ppRow = '';
        ppRow += '<div class="in-flight-row' + ppFreshClass + '" style="display:flex; align-items:center; gap:12px; padding:14px 0;">';
        ppRow += '<div style="width:42px; height:32px; border-radius:8px; background:' + ppBgColor + '; display:flex; align-items:center; justify-content:center; gap:2px; flex-shrink:0;">' + ppArrow + ppPerson + '</div>';
        ppRow += '<div style="flex:1; min-width:0;">';
        ppRow += '<div style="font-size:var(--fs-md); font-weight:500; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(ppDesc) + '<span class="pending-pill" style="display:inline-block; font-size:10px; font-weight:500; padding:1px 8px; border-radius:999px; background:var(--accent-light); color:var(--accent); margin-left:6px; letter-spacing:0.4px; text-transform:uppercase; vertical-align:middle;">Pending</span></div>';
        ppRow += '<div style="font-size:var(--fs-sm); color:var(--accent);">' + ppStatus + '</div>';
        ppRow += '</div>';
        ppRow += '<div style="font-size:var(--fs-md); font-weight:600; color:' + ppValColor + '; white-space:nowrap;">' + ppValSign + Number(pp.details.value).toLocaleString() + '</div>';
        ppRow += '</div>';
        ifRows.push(ppRow);
      }

      // (b) Pending records (in chain, awaiting witness OR recently
      // attested but still in the hold window). Show newest first to
      // match the rest of the UI.
      pendingRecords.slice().reverse().forEach(function(r) {
        var rDesc = r.description || r.category || 'Exchange';
        var rName = state.settings.hideNames ? '' : (r.counterpartyName || '');
        var rIsProv = r.energyState === 'provided';
        var rValColor = rIsProv ? 'var(--green)' : 'var(--blue)';
        var rValSign = rIsProv ? '+' : '\u2212';
        var rBgColor = rIsProv ? 'var(--green-light)' : 'var(--blue-light)';
        var rArrow = rIsProv
          ? '<svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="' + rValColor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="6" x2="2" y2="6"/><polyline points="6 2 2 6 6 10"/></svg>'
          : '<svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="' + rValColor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="6" x2="12" y2="6"/><polyline points="8 2 12 6 8 10"/></svg>';
        var rPerson = '<svg width="14" height="14" viewBox="0 0 24 24" fill="' + rValColor + '" stroke="none"><circle cx="12" cy="7" r="4"/><path d="M12 13c-5 0-8 2.5-8 5v1h16v-1c0-2.5-3-5-8-5z"/></svg>';
        var rFresh = recordAgeMs(r) < 8000;
        var rFreshClass = rFresh ? ' fresh' : '';
        // Three sub-states inside In flight (post-record):
        //   not attested            -> green check 'Approved' pill, accent subtitle
        //   attested + in hold      -> green check 'Recorded' pill, green subtitle
        // The transition between them happens automatically when
        // submitWitness sets r.witnessAttestation and triggers a
        // refreshHome (per v2.61.28). The 'Approved' pill in green
        // gives the user a clear celebratory marker between the
        // pre-record 'Pending' state (accent) and the final settled
        // state in Recent. Without it the row could read as 'Pending'
        // straight to 'Recorded' and the moment of confirmation got
        // lost in the transition.
        var rAttested = !!r.witnessAttestation;
        var rWaiting = !HCP.isFinal(r); // hop close: agreed, both signatures held, delivery not yet confirmed
        var rPill = rWaiting
          ? '<span class="pending-pill" style="display:inline-block; font-size:10px; font-weight:500; padding:1px 8px; border-radius:999px; background:rgba(0,0,0,0.08); color:var(--text-dim); margin-left:6px; letter-spacing:0.4px; text-transform:uppercase; vertical-align:middle;">Waiting</span>'
          : rAttested
          ? '<span class="pending-pill" style="display:inline-block; font-size:10px; font-weight:500; padding:1px 8px; border-radius:999px; background:var(--green); color:#fff; margin-left:6px; letter-spacing:0.4px; text-transform:uppercase; vertical-align:middle;">\u2713 Recorded</span>'
          : '<span class="pending-pill" style="display:inline-block; font-size:10px; font-weight:500; padding:1px 8px; border-radius:999px; background:rgba(43,140,62,0.14); color:var(--green); margin-left:6px; letter-spacing:0.4px; text-transform:uppercase; vertical-align:middle;">\u2713 Approved</span>';
        var rStatus = rAttested
          ? (rName ? esc(rName) + ' \u00b7 Witness attested' : 'Witness attested')
          : (rName ? esc(rName) + ' \u00b7 Pending witness attestation' : 'Pending witness attestation');
        var rStatusColor = rAttested ? 'var(--green)' : 'var(--accent)';
        var pendRow = '';
        pendRow += '<div class="in-flight-row' + rFreshClass + '" style="display:flex; align-items:center; gap:12px; padding:14px 0;">';
        pendRow += '<div style="width:42px; height:32px; border-radius:8px; background:' + rBgColor + '; display:flex; align-items:center; justify-content:center; gap:2px; flex-shrink:0;">' + rArrow + rPerson + '</div>';
        pendRow += '<div style="flex:1; min-width:0;">';
        pendRow += '<div style="font-size:var(--fs-md); font-weight:500; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(rDesc) + rPill + '</div>';
        pendRow += '<div style="font-size:var(--fs-sm); color:' + rStatusColor + ';">' + rStatus + '</div>';
        pendRow += '</div>';
        pendRow += '<div style="font-size:var(--fs-md); font-weight:600; color:' + rValColor + '; white-space:nowrap;">' + rValSign + r.value + '</div>';
        pendRow += '</div>';
        ifRows.push(pendRow);
      });

      // Join with separators so multi-row in-flight cards (rare but
      // possible) read like the recent list -- thin border between rows.
      html += ifRows.join('<div style="height:1px; background:var(--border);"></div>');

      html += '</div>';
    }

    // v2.111.5 (Michael, Oct 5): the version, tucked at the bottom of Home, caption size, faintest grey.
    // v2.123.4 added a dev-only type-size note here; removed in v2.124.1 once the phone showed the new scale (Michael).
    var isDev = /\/dev\//.test(location.pathname);
    html += '<div class="exs-cap" style="text-align:center; color:var(--text-faint); padding:28px 0 8px;">v' + APP_VERSION + (isDev ? ' dev' : '') + '</div>';
    el.innerHTML = html;
    // v2.110.1: every Home redraw brings the Record keeping / backup line back (switching to Home used to drop it until a reload).
    try { renderBrowserStorageBanner(); } catch (e) {}
    // v2.153.2 (Michael, Oct 16 walk): same bug as v2.110.1 for the Waiting line and the dev hop trace. Switching
    // to the Home tab rebuilt the hero without them, so they flashed on refreshHome and vanished a moment later.
    try { renderHomeWaitingLine(); } catch (e) {}
  }

  // Home-tab filter — matches the History-tab pattern but scoped to
  // the home rows only (separate data-attribute so the two filters
  // don't clobber each other).
  function homeFilter(dir) {
    document.querySelectorAll('.home-pill').forEach(function(p) {
      p.classList.toggle('active', p.getAttribute('data-home-filter') === dir);
    });
    document.querySelectorAll('.home-row').forEach(function(row) {
      if (dir === 'all') row.style.display = '';
      else row.style.display = row.getAttribute('data-dir') === dir ? '' : 'none';
    });
  }

  // --- Share tab (replaces the old Standing tab in the bottom bar) ---
  // Standing content moved into the wallet modal; the Share surface took
  // over the primary tab slot. Renders QR code, copy link, and the intro
  // link (referral flow). Same content as the legacy share modal but
  // inline in the tab instead of overlaid.
  function renderShareTab() {
    var el = document.getElementById('tab-share-content');
    if (!el) return;
    var baseUrl = appendWitnessSuggestionsToShareUrl(getAppBase());
    var refUrl = appendWitnessSuggestionsToShareUrl(getAppBase() + '?ref=' + state.fingerprint);

    // v2.130.0 (Michael, Oct 6 walk: Share was not on the design standard). A reading screen: title, plain
    // rows of text left-aligned, the code drawn in the middle, one primary action; no cards, no capitals.
    var html = '<div class="exs-sheet-head" style="position:static;margin:0;padding:6px 0 10px;background:none"><div class="exs-h">Share HEP</div></div>';
    html += '<p class="exs-body" style="margin:0 0 18px">Let someone scan this code, or send them the link. They open it and HEP is on their phone.</p>';
    html += '<div class="qr-container" style="display:flex; justify-content:center; margin:0 0 18px;"><canvas id="share-tab-qr"></canvas></div>';
    html += '<div class="exs-cap" style="margin-bottom:6px">The link</div>';
    html += '<div class="share-url" id="share-tab-url" style="margin-bottom:16px;word-break:break-all;">' + esc(baseUrl) + '</div>';
    html += '<button class="btn btn-primary" style="width:100%; margin-bottom:6px;" onclick="App.shareViaSystem()">Share the link</button>';
    html += '<button class="exs-quiet" style="width:100%;" onclick="App.copyShareLink()">Copy link</button>';
    html += '<div class="exs-cap mc-group">Introduce them with a first exchange</div>';
    html += '<p class="exs-body" style="margin:0 0 12px">This link carries who you are, so their first exchange can be with you while they learn how it works.</p>';
    html += '<button class="exs-quiet" style="width:100%;" onclick="App.copyShareLinkRef()">Copy introduction link</button>';

    el.innerHTML = html;

    // Render QR asynchronously so the tab switch doesn't block
    try {
      var canvas = document.getElementById('share-tab-qr');
      if (canvas) QR.generate(baseUrl, canvas, 240);
    } catch(e) {
      console.log('[share tab] QR render failed:', e.message);
    }
  }

  // --- Device capabilities for POH rollup ---
  // Reads live _sensor state and browser feature detection to tell the
  // registry what hardware this device has and what the user has enabled.
  function pohDeviceCapabilities() {
    var cap = {
      // Geolocation
      hasGeolocation: ('geolocation' in navigator),
      locationEnabled: !!state.settings.locationAuto,
      liveGeo: _sensor.geo || null,
      // Motion
      hasMotion: ('DeviceMotionEvent' in window) || ('DeviceOrientationEvent' in window),
      motionEnabled: !!state.settings.sensorMotion,
      liveAccel: _sensor.accel || null,
      liveGyro: _sensor.gyro || null,
      // Battery
      hasBattery: ('getBattery' in navigator) && !!_sensor.battery,
      liveBattery: _sensor.battery || null,
      // Network
      hasNetworkInfo: !!(navigator.connection || navigator.mozConnection || navigator.webkitConnection),
      liveNetwork: _sensor.network || null,
      // Ambient light
      hasAmbientLight: ('AmbientLightSensor' in window),
      liveLight: (typeof _sensor.light === 'number') ? _sensor.light : null,
      // Barometric pressure
      hasPressure: ('PressureSensor' in window) || ('Barometer' in window),
      livePressure: (typeof _sensor.pressure === 'number') ? _sensor.pressure : null,
      // WebGL / canvas
      hasWebGL: (function() { try { var c = document.createElement('canvas'); return !!(c.getContext('webgl') || c.getContext('experimental-webgl')); } catch(e) { return false; } })(),
      liveWebGL: getWebGLRenderer(),
      hasCanvas: (function() { try { return !!document.createElement('canvas').getContext('2d'); } catch(e) { return false; } })(),
      liveCanvas: null // canvas hash computed at capture time only
    };
    return cap;
  }

  // --- Proof of Human verdict card renderer ---
  // Context shape: { chain, exchange (optional) }
  // Used on Standing (aggregate) and chain viewer (per-exchange, later).
  function renderPOHVerdict(ctx) {
    var v;
    try { v = POH.rollup(ctx); } catch(e) { console.log('[POH] rollup failed:', e.message); return ''; }
    if (!v) return '';

    // Tone → accent color + icon
    var toneColor = 'var(--text-dim)';
    var toneBg = 'var(--bg-raised)';
    var toneBorder = 'var(--border)';
    var toneIcon = '&#9679;'; // filled circle
    if (v.tone === 'strong') { toneColor = 'var(--green)'; toneBg = 'rgba(43,140,62,0.06)'; toneBorder = 'rgba(43,140,62,0.25)'; toneIcon = '<svg class="icon icon-md"><use href="#icon-check"/></svg>'; }
    else if (v.tone === 'partial') { toneColor = '#B45309'; toneBg = 'rgba(180,83,9,0.06)'; toneBorder = 'rgba(180,83,9,0.25)'; toneIcon = '&#9679;'; }
    else if (v.tone === 'weak') { toneColor = 'var(--text-dim)'; toneIcon = '&#9679;'; }
    else if (v.tone === 'alarming') { toneColor = 'var(--red)'; toneBg = 'rgba(214,107,107,0.06)'; toneBorder = 'rgba(214,107,107,0.35)'; toneIcon = '<svg class="icon icon-md"><use href="#icon-warning"/></svg>'; }

    var h = '';
    h += '<div style="background:' + toneBg + '; border:1px solid ' + toneBorder + '; border-radius:var(--radius); padding:16px; margin-bottom:16px; box-shadow:var(--shadow);">';

    // Level 1 — verdict header (always visible), tappable to toggle list
    h += '<div style="cursor:pointer;" onclick="App.togglePOHSignals(this)">';
    h += '<div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">';
    h += '<div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">';
    h += '<div style="width:24px; height:24px; border-radius:50%; background:' + toneColor + '; color:#fff; display:flex; align-items:center; justify-content:center; font-size: var(--fs-caption); flex-shrink:0;">' + toneIcon + '</div>';
    h += '<div style="min-width:0; flex:1;">';
    h += '<div style="font-size:var(--fs-md); font-weight:600; color:var(--text); line-height:1.3;">' + esc(v.statement) + '</div>';

    // Main data-sources summary. When bonus signals push totalContributing
    // above totalAvailable the old "X of Y available" wording reads as
    // broken math (e.g. "14 of 12"). Separate expected from bonus.
    var mainLine;
    var presentExpected = Math.min(v.countPresentExpected || 0, v.totalAvailable);
    if (v.countBonus > 0) {
      mainLine = 'Drawing from ' + presentExpected + ' of ' + v.totalAvailable + ' expected source' + (v.totalAvailable === 1 ? '' : 's') + ' \u00b7 plus ' + v.countBonus + ' bonus';
    } else {
      mainLine = 'Drawing from ' + v.totalContributing + ' of ' + v.totalAvailable + ' available data source' + (v.totalAvailable === 1 ? '' : 's');
    }
    if (v.countAlarming > 0) mainLine += ' \u00b7 ' + v.countAlarming + ' alarming';
    else if (v.countWorthNoting > 0) mainLine += ' \u00b7 ' + v.countWorthNoting + ' worth noting';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); margin-top:2px;">' + mainLine + '</div>';
    h += '</div></div>';
    h += '<span class="poh-chev" style="font-size:22px; color:var(--accent); transition:transform 0.2s; flex-shrink:0; margin-left:4px; line-height:1;"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>';
    h += '</div></div>';

    // Per-origin breakdown strip (compact, just below header)
    h += '<div style="display:flex; gap:8px; margin-top:12px; font-size:var(--fs-xs);">';
    var bo = v.byOrigin;
    if (bo.device.expected > 0) {
      h += '<div style="flex:1; background:var(--bg-input); border-radius:var(--radius-sm); padding:8px 10px; text-align:center;">';
      h += '<div style="color:var(--text-faint); letter-spacing:0.5px; margin-bottom:2px;">' + renderOriginIcon('device') + ' Device</div>';
      h += '<div style="color:var(--text); font-weight:600;">' + bo.device.contributing + ' / ' + bo.device.expected + '</div>';
      h += '</div>';
    }
    if (bo.external.expected > 0) {
      h += '<div style="flex:1; background:var(--bg-input); border-radius:var(--radius-sm); padding:8px 10px; text-align:center;">';
      h += '<div style="color:var(--text-faint); letter-spacing:0.5px; margin-bottom:2px;">' + renderOriginIcon('external') + ' External</div>';
      h += '<div style="color:var(--text); font-weight:600;">' + bo.external.contributing + ' / ' + bo.external.expected + '</div>';
      h += '</div>';
    }
    if (bo.chain.expected > 0) {
      h += '<div style="flex:1; background:var(--bg-input); border-radius:var(--radius-sm); padding:8px 10px; text-align:center;">';
      h += '<div style="color:var(--text-faint); letter-spacing:0.5px; margin-bottom:2px;">' + renderOriginIcon('chain') + ' Chain</div>';
      h += '<div style="color:var(--text); font-weight:600;">' + bo.chain.contributing + ' / ' + bo.chain.expected + '</div>';
      h += '</div>';
    }
    h += '</div>';

    // Level 2 — full list (hidden by default)
    h += '<div class="poh-signals" style="display:none; margin-top:14px; border-top:1px solid var(--border); padding-top:6px;">';

    // Origin explainer at top of expanded section — each origin on its own line
    h += '<div style="padding:10px 0; border-bottom:1px solid var(--border); margin-bottom:6px;">';
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:8px;">How to read these</div>';
    h += '<div style="display:flex; align-items:flex-start; gap:8px; margin-bottom:6px;">';
    h += '<div style="flex-shrink:0; margin-top:1px;">' + renderOriginIcon('device') + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4;"><strong style="color:var(--text);">Device</strong> — hardware on your phone contributes to each record.</div>';
    h += '</div>';
    h += '<div style="display:flex; align-items:flex-start; gap:8px; margin-bottom:6px;">';
    h += '<div style="flex-shrink:0; margin-top:1px;">' + renderOriginIcon('external') + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4;"><strong style="color:var(--text);">External</strong> — data that reaches you from others or from the witness.</div>';
    h += '</div>';
    h += '<div style="display:flex; align-items:flex-start; gap:8px;">';
    h += '<div style="flex-shrink:0; margin-top:1px;">' + renderOriginIcon('chain') + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4;"><strong style="color:var(--text);">Chain</strong> — patterns we observe as your chain grows over time.</div>';
    h += '</div>';
    h += '</div>';

    // Sort signals: origin grouping first (device → external → chain), then
    // within each group, present signals first / absent signals last, then
    // by tier. This makes the top of the list read as "what's working" and
    // dim absent signals get stacked at the bottom of each group —
    // transparent but visually receding.
    var sorted = v.signals.slice().sort(function(a, b) {
      var originOrder = { device: 0, external: 1, chain: 2 };
      var ao = originOrder[a.origin] !== undefined ? originOrder[a.origin] : 9;
      var bo2 = originOrder[b.origin] !== undefined ? originOrder[b.origin] : 9;
      if (ao !== bo2) return ao - bo2;
      // Present first, absent last within each origin group
      var aPresent = a.presence === 'present' ? 0 : 1;
      var bPresent = b.presence === 'present' ? 0 : 1;
      if (aPresent !== bPresent) return aPresent - bPresent;
      return (b.tier || 0) - (a.tier || 0);
    });

    for (var i = 0; i < sorted.length; i++) {
      h += renderPOHSignalRow(sorted[i], i);
    }
    h += '</div>';

    h += '</div>';
    return h;
  }

  // Small icon + color for each origin type
  function renderOriginIcon(origin) {
    if (origin === 'device') return '<span style="display:inline-block; width:14px; text-align:center; color:var(--green); font-weight:600;">&#9670;</span>'; // diamond
    if (origin === 'external') return '<span style="display:inline-block; width:14px; text-align:center; color:#B45309; font-weight:600;">&#9671;</span>'; // hollow diamond
    if (origin === 'chain') return '<span style="display:inline-block; width:14px; text-align:center; color:var(--accent); font-weight:600;">&#9679;</span>'; // dot
    return '<span style="display:inline-block; width:14px;">&nbsp;</span>';
  }

  // One row in the signal list, expandable to show Level 3 details.
  function renderPOHSignalRow(s, idx) {
    // Status dot color
    var dotColor = 'var(--text-faint)';
    if (s.presence === 'absent' && s.expected) dotColor = '#B45309';
    else if (s.presence === 'absent' && !s.expected) dotColor = 'var(--text-faint)';
    else if (s.behavior === 'normal') dotColor = 'var(--green)';
    else if (s.behavior === 'worth-noting') dotColor = '#B45309';
    else if (s.behavior === 'alarming') dotColor = 'var(--red)';

    // Expected-vs-bonus badge
    var badge = '';
    if (!s.expected && s.presence === 'present') {
      badge = '<span style="font-size:10px; font-weight:600; color:var(--green); background:rgba(43,140,62,0.12); padding:2px 6px; border-radius:8px; margin-left:6px; letter-spacing:0.3px;">BONUS</span>';
    } else if (!s.expected) {
      badge = '<span style="font-size:10px; font-weight:500; color:var(--text-faint); background:var(--bg-input); padding:2px 6px; border-radius:8px; margin-left:6px; letter-spacing:0.3px;">N/A FOR DEVICE</span>';
    }

    // Inline enable affordance — show for device-origin sources that are
    // expected, hardware-available, but user hasn't enabled
    var enableCtrl = '';
    if (s.origin === 'device' && s.expected && s.raw && s.raw.hardwareAvailable && s.raw.enabled === false) {
      // Only wire toggles for signals we actually have handlers for
      if (s.id === 'locationSensor') {
        enableCtrl = '<div class="switch" onclick="event.stopPropagation(); App.toggleLocationTab()"></div>';
      } else if (s.id === 'motionSensor') {
        enableCtrl = '<div class="switch" onclick="event.stopPropagation(); App.toggleMotionTab()"></div>';
      }
    }

    // Dim opacity on absent signals so they visually recede while staying
    // readable. Present signals render at full contrast.
    var rowOpacity = s.presence === 'absent' ? '0.55' : '1';

    var h = '';
    h += '<div class="poh-signal-row" data-idx="' + idx + '" style="opacity:' + rowOpacity + ';">';
    // Row header (tap to expand Level 3)
    h += '<div style="display:flex; align-items:center; gap:10px; padding:10px 0; cursor:pointer;" onclick="App.togglePOHSignalDetail(this)">';
    h += '<div style="width:10px; height:10px; border-radius:50%; background:' + dotColor + '; flex-shrink:0;"></div>';
    h += '<div style="flex-shrink:0;">' + renderOriginIcon(s.origin) + '</div>';
    h += '<div style="flex:1; min-width:0;">';
    h += '<div style="font-size:var(--fs-md); color:var(--text); font-weight:500;">' + esc(s.humanName) + badge + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); margin-top:2px; line-height:1.4;">' + esc(s.summary) + '</div>';
    h += '</div>';
    if (enableCtrl) h += '<div style="flex-shrink:0; margin-right:4px;">' + enableCtrl + '</div>';
    h += '<span class="poh-sig-chev" style="font-size:20px; color:var(--accent); transition:transform 0.2s; flex-shrink:0; margin-left:4px; line-height:1;"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>';
    h += '</div>';

    // Level 3 — inline detail panel
    var hasCopy = s.copy && (s.copy.whatItMeans || s.copy.whyItMatters);
    var isStub = !hasCopy || s.copy.whatItMeans === 'TODO';

    h += '<div class="poh-signal-detail" style="display:none; padding:8px 0 14px 20px; border-left:2px solid var(--border); margin:0 0 8px 5px;">';

    if (isStub) {
      h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); line-height:1.5; font-style:italic;">Detailed explanation coming in a future update.</div>';
    } else {
      // What it means
      h += '<div style="margin-bottom:12px;">';
      h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">What it means</div>';
      h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.6;">' + esc(s.copy.whatItMeans) + '</div>';
      h += '</div>';

      // What we see here (pulled from raw capture)
      h += '<div style="margin-bottom:12px;">';
      h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">What we see here</div>';
      h += '<div style="font-size:var(--fs-sm); color:var(--text); line-height:1.5; background:var(--bg-input); border-radius:var(--radius-sm); padding:10px 12px;">';
      h += renderPOHSignalData(s);
      h += '</div>';
      h += '</div>';

      // Why it matters
      h += '<div style="margin-bottom:12px;">';
      h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">Why it matters</div>';
      h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.6;">' + esc(s.copy.whyItMatters) + '</div>';
      h += '</div>';

      // Visualization (placeholder — descriptive only for now)
      if (s.visualize) {
        try {
          var vSpec = s.visualize(s.raw, null);
          if (vSpec) {
            h += '<div style="margin-bottom:12px;">';
            h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">Visualization</div>';
            if (vSpec.type === 'range') {
              h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); font-style:italic; line-height:1.5;">[range chart: value ' + esc(String(vSpec.value)) + ' ' + esc(vSpec.unit || '') + ', normal range ' + esc(JSON.stringify(vSpec.normalRange)) + ']</div>';
            } else if (vSpec.type === 'breakdown') {
              h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); font-style:italic; line-height:1.5;">[breakdown chart: ' + vSpec.parts.map(function(p) { return esc(p.label) + ' ' + p.value; }).join(' · ') + ' of ' + vSpec.total + ']</div>';
            } else {
              h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); font-style:italic; line-height:1.5;">[' + esc(vSpec.type) + ' chart]</div>';
            }
            h += '</div>';
          }
        } catch(e) {}
      }

      // Full technical spec link
      h += '<div>';
      h += '<button style="background:none; border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--accent); padding:6px 12px; font-size:var(--fs-sm); font-weight:500; cursor:pointer;" onclick="App.openPOHTechnical(\'' + esc(s.id) + '\')">Full technical specification &rsaquo;</button>';
      h += '</div>';
    }

    h += '</div>';
    h += '</div>';
    return h;
  }

  // "What we see here" formatter — pulls numbers/hashes from raw signal data
  function renderPOHSignalData(s) {
    if (!s.raw) {
      if (!s.expected) return 'This data source is not expected on your device. Not applicable.';
      return 'No data captured for this source yet.';
    }
    // Device-origin: common pattern — hardware availability + enabled state + live reading
    if (s.origin === 'device') {
      var h = '';
      h += '<div><strong>Hardware available:</strong> ' + (s.raw.hardwareAvailable ? 'yes' : 'no') + '</div>';
      if (typeof s.raw.enabled === 'boolean') {
        h += '<div style="margin-top:4px;"><strong>Enabled:</strong> ' + (s.raw.enabled ? 'yes' : 'no') + '</div>';
      }
      // Per-sensor live reading formats
      if (s.id === 'locationSensor' && s.raw.liveGeo) {
        var g = s.raw.liveGeo;
        h += '<div style="margin-top:4px;"><strong>Last reading:</strong> ' + (g.lat !== undefined ? g.lat.toFixed(3) + ', ' + g.lng.toFixed(3) : '(captured)') + '</div>';
      }
      if (s.id === 'locationSensor' && typeof s.raw.contributed === 'number' && s.raw.total > 0) {
        var pct = Math.round((s.raw.contributed / s.raw.total) * 100);
        h += '<div style="margin-top:4px;"><strong>Attached to records:</strong> ' + s.raw.contributed + ' of ' + s.raw.total + ' (' + pct + '%)</div>';
      }
      if (s.id === 'motionSensor') {
        h += '<div style="margin-top:4px;"><strong>Accelerometer live:</strong> ' + (s.raw.accelLive ? 'yes' : 'no') + '</div>';
        h += '<div style="margin-top:4px;"><strong>Gyroscope live:</strong> ' + (s.raw.gyroLive ? 'yes' : 'no') + '</div>';
      }
      if (s.id === 'batterySensor' && s.raw.liveReading) {
        var pct2 = Math.round((s.raw.liveReading.level || 0) * 100);
        h += '<div style="margin-top:4px;"><strong>Current level:</strong> ' + pct2 + '%</div>';
        h += '<div style="margin-top:4px;"><strong>Charging:</strong> ' + (s.raw.liveReading.charging ? 'yes' : 'no') + '</div>';
      }
      if (s.id === 'networkSensor' && s.raw.liveReading) {
        var n = s.raw.liveReading;
        if (n.effectiveType) h += '<div style="margin-top:4px;"><strong>Effective type:</strong> ' + esc(n.effectiveType) + '</div>';
        if (n.type) h += '<div style="margin-top:4px;"><strong>Type:</strong> ' + esc(n.type) + '</div>';
        if (typeof n.downlink === 'number') h += '<div style="margin-top:4px;"><strong>Downlink:</strong> ' + n.downlink + ' Mbps</div>';
        if (typeof n.rtt === 'number') h += '<div style="margin-top:4px;"><strong>Round-trip:</strong> ' + n.rtt + ' ms</div>';
      }
      if (s.id === 'ambientLightSensor' && typeof s.raw.liveReading === 'number') {
        h += '<div style="margin-top:4px;"><strong>Current reading:</strong> ' + s.raw.liveReading + ' lux</div>';
      }
      if (s.id === 'pressureSensor' && typeof s.raw.liveReading === 'number') {
        h += '<div style="margin-top:4px;"><strong>Current pressure:</strong> ' + s.raw.liveReading + ' hPa</div>';
      }
      if (s.id === 'webglRenderer' && s.raw.liveReading) {
        h += '<div style="margin-top:4px;"><strong>Renderer:</strong> ' + esc(s.raw.liveReading) + '</div>';
      }
      return h;
    }
    // Clock agreement: aggregated skew across exchanges
    if (s.id === 'clockSkew' && typeof s.raw.meanAbsMs === 'number') {
      var meanSec = (s.raw.meanAbsMs / 1000).toFixed(2);
      var maxSec = (s.raw.maxAbsMs / 1000).toFixed(2);
      var h = '';
      h += '<div><strong>Samples measured:</strong> ' + s.raw.count + ' exchange' + (s.raw.count === 1 ? '' : 's') + '</div>';
      h += '<div style="margin-top:4px;"><strong>Mean drift:</strong> ' + meanSec + ' s</div>';
      h += '<div style="margin-top:4px;"><strong>Largest drift:</strong> ' + maxSec + ' s</div>';
      h += '<div style="margin-top:8px; color:var(--text-dim);"><strong>Normal range:</strong> mean under 3.00 s</div>';
      return h;
    }
    // Witness RTT
    if (s.id === 'witnessRTT' && typeof s.raw.meanMs === 'number') {
      var h = '';
      h += '<div><strong>Attested records:</strong> ' + s.raw.count + '</div>';
      h += '<div style="margin-top:4px;"><strong>Mean response:</strong> ' + s.raw.meanMs + ' ms</div>';
      h += '<div style="margin-top:4px;"><strong>Range:</strong> ' + s.raw.minMs + ' – ' + s.raw.maxMs + ' ms</div>';
      h += '<div style="margin-top:8px; color:var(--text-dim);"><strong>Healthy range:</strong> under 1500 ms</div>';
      return h;
    }
    // Device consistency
    if (s.id === 'sensorHashMatch' && typeof s.raw.total === 'number') {
      var pct = Math.round(s.raw.primaryRatio * 100);
      var h = '';
      h += '<div><strong>Records with fingerprint:</strong> ' + s.raw.total + '</div>';
      h += '<div style="margin-top:4px;"><strong>Distinct fingerprints:</strong> ' + s.raw.distinct + '</div>';
      h += '<div style="margin-top:4px;"><strong>Primary device share:</strong> ' + pct + '% (' + s.raw.primaryCount + ' of ' + s.raw.total + ')</div>';
      h += '<div style="margin-top:8px; color:var(--text-dim);"><strong>Normal range:</strong> 80% or higher from one primary device</div>';
      return h;
    }
    // Counterparty locations
    if (s.id === 'counterpartyGeo' && typeof s.raw.total === 'number') {
      var pct = Math.round(s.raw.ratio * 100);
      var h = '';
      h += '<div><strong>Total exchanges:</strong> ' + s.raw.total + '</div>';
      h += '<div style="margin-top:4px;"><strong>With shared location:</strong> ' + s.raw.withGeo + ' (' + pct + '%)</div>';
      return h;
    }
    // Connectivity mix
    if (s.id === 'connectivity' && typeof s.raw.total === 'number') {
      var pct = Math.round(s.raw.onlineRatio * 100);
      var h = '';
      h += '<div><strong>Records with connectivity data:</strong> ' + s.raw.total + '</div>';
      h += '<div style="margin-top:4px;"><strong>Online:</strong> ' + s.raw.online + ' (' + pct + '%)</div>';
      h += '<div style="margin-top:4px;"><strong>Offline:</strong> ' + s.raw.offline + '</div>';
      return h;
    }
    // Exchange method mix
    if (s.id === 'exchangePath' && typeof s.raw.total === 'number') {
      var ratio = Math.round(s.raw.coPresentRatio * 100);
      var h = '';
      h += '<div><strong>Total exchanges:</strong> ' + s.raw.total + '</div>';
      h += '<div style="margin-top:4px;"><strong>Live sessions:</strong> ' + s.raw.session + '</div>';
      h += '<div style="margin-top:4px;"><strong>In-person QR:</strong> ' + s.raw.qr + '</div>';
      h += '<div style="margin-top:4px;"><strong>Deferred (offline):</strong> ' + s.raw.offline + '</div>';
      h += '<div style="margin-top:8px; color:var(--text-dim);"><strong>Co-present ratio:</strong> ' + ratio + '%</div>';
      return h;
    }
    // Battery signature
    if (s.id === 'batteryDetails' && typeof s.raw.samples === 'number') {
      var h = '';
      h += '<div><strong>Samples captured:</strong> ' + s.raw.samples + '</div>';
      if (s.raw.minLevel !== null && s.raw.maxLevel !== null) {
        var minPct = Math.round(s.raw.minLevel * 100);
        var maxPct = Math.round(s.raw.maxLevel * 100);
        var rangePct = Math.round((s.raw.rangeLevel || 0) * 100);
        h += '<div style="margin-top:4px;"><strong>Level range:</strong> ' + minPct + '% – ' + maxPct + '% (' + rangePct + '% span)</div>';
      }
      h += '<div style="margin-top:4px;"><strong>Charging state seen:</strong> ' + (s.raw.chargingSeen ? 'yes' : 'no') + '</div>';
      h += '<div style="margin-top:4px;"><strong>Not-charging state seen:</strong> ' + (s.raw.notChargingSeen ? 'yes' : 'no') + '</div>';
      return h;
    }
    // Merkle root
    if (s.id === 'merkleRoot' && s.raw && (typeof s.raw.total === 'number' || typeof s.raw.legacySkipped === 'number')) {
      var pct = s.raw.total > 0 ? Math.round(s.raw.ratio * 100) : 100;
      var h = '';
      h += '<div><strong>Eligible records:</strong> ' + s.raw.total + '</div>';
      h += '<div style="margin-top:4px;"><strong>With Merkle root:</strong> ' + s.raw.withRoot + ' (' + pct + '%)</div>';
      if (s.raw.legacySkipped > 0) {
        h += '<div style="margin-top:8px; color:var(--text-dim); font-style:italic;">' + s.raw.legacySkipped + ' record' + (s.raw.legacySkipped === 1 ? '' : 's') + ' predate this feature and are not counted.</div>';
      }
      return h;
    }
    // Entropy chain
    if (s.id === 'entropyChain' && s.raw && (typeof s.raw.total === 'number' || typeof s.raw.legacySkipped === 'number')) {
      var pct = s.raw.total > 0 ? Math.round(s.raw.ratio * 100) : 100;
      var h = '';
      h += '<div><strong>Eligible records:</strong> ' + s.raw.total + '</div>';
      h += '<div style="margin-top:4px;"><strong>With entropy link:</strong> ' + s.raw.withEntropy + ' (' + pct + '%)</div>';
      if (s.raw.legacySkipped > 0) {
        h += '<div style="margin-top:8px; color:var(--text-dim); font-style:italic;">' + s.raw.legacySkipped + ' record' + (s.raw.legacySkipped === 1 ? '' : 's') + ' predate this feature and are not counted.</div>';
      }
      return h;
    }
    // Generic fallback — show whatever's in raw
    try { return '<pre style="white-space:pre-wrap; margin:0; font-size:var(--fs-sm); font-family:var(--font-mono);">' + esc(JSON.stringify(s.raw, null, 2)) + '</pre>'; }
    catch(e) { return 'Data present but not displayable.'; }
  }

  // Level 4 — modal with full technical spec
  function openPOHTechnical(signalId) {
    var sig = POH.SIGNALS[signalId];
    if (!sig) return;
    var ctx = { chain: state.chain, deviceCapabilities: pohDeviceCapabilities() };
    var v = POH.rollup(ctx);
    var s = v.signals.find(function(x) { return x.id === signalId; });

    var h = '';
    h += '<div style="padding:4px 0 16px;">';
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:4px;">Technical specification</div>';
    h += '<div style="font-size:var(--fs-lg); font-weight:600; color:var(--text); margin-bottom:4px;">' + esc(sig.humanName) + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); font-family:var(--font-mono);">signal.id: ' + esc(sig.id) + '</div>';
    h += '</div>';

    h += '<div style="background:var(--bg-input); border-radius:var(--radius-sm); padding:12px 14px; margin-bottom:12px;">';
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:8px;">Classification</div>';
    var tierName = sig.tier === 3 ? 'Critical' : sig.tier === 2 ? 'Supporting' : 'Enrichment';
    h += '<div style="font-size:var(--fs-sm); color:var(--text); line-height:1.8;">';
    h += '<div><strong>Weight tier:</strong> ' + tierName + ' (contribution ' + sig.tier + ')</div>';
    h += '<div><strong>Expected on:</strong> ' + sig.expectedOn.join(', ') + '</div>';
    h += '<div><strong>Your device class:</strong> ' + v.deviceClass + '</div>';
    h += '<div><strong>Expected for this device:</strong> ' + (s.expected ? 'yes' : 'no') + '</div>';
    h += '</div>';
    h += '</div>';

    h += '<div style="background:var(--bg-input); border-radius:var(--radius-sm); padding:12px 14px; margin-bottom:12px;">';
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:8px;">Observed on this device</div>';
    if (s.raw) {
      h += '<pre style="margin:0; font-size:var(--fs-sm); font-family:var(--font-mono); white-space:pre-wrap; color:var(--text);">' + esc(JSON.stringify(s.raw, null, 2)) + '</pre>';
    } else {
      h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); font-style:italic;">No capture data available in current context.</div>';
    }
    h += '</div>';

    h += '<div style="background:var(--bg-input); border-radius:var(--radius-sm); padding:12px 14px; margin-bottom:12px;">';
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:8px;">Interpretation result</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text); line-height:1.8;">';
    h += '<div><strong>Presence:</strong> ' + s.presence + '</div>';
    h += '<div><strong>Behavior:</strong> ' + s.behavior + '</div>';
    h += '<div><strong>Contribution to verdict:</strong> ' + s.contribution + '</div>';
    h += '<div><strong>Summary:</strong> ' + esc(s.summary) + '</div>';
    h += '</div>';
    h += '</div>';

    h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); line-height:1.6; padding:0 4px;">This is the raw technical readout for this signal as evaluated against your device and chain. The interpretation logic lives in the signal registry and is the same for everyone using this version of HEP.</div>';

    // Reuse chain modal as a generic content viewer
    showModal('chain');
    var filter = document.getElementById('chain-filter');
    if (filter) filter.style.display = 'none';
    var tabs = document.querySelector('#chain-overlay .tabs');
    if (tabs) tabs.style.display = 'none';
    var body = document.getElementById('chain-body');
    if (body) body.innerHTML = h;
  }

  // UI toggle handlers
  function togglePOHSignals(header) {
    var wrap = header.parentElement;
    var list = wrap.querySelector('.poh-signals');
    var chev = header.querySelector('.poh-chev');
    if (!list) return;
    var open = list.style.display === 'block';
    list.style.display = open ? 'none' : 'block';
    if (chev) chev.style.transform = open ? '' : 'rotate(90deg)';
  }

  function togglePOHSignalDetail(rowHeader) {
    var row = rowHeader.parentElement;
    var detail = row.querySelector('.poh-signal-detail');
    var chev = rowHeader.querySelector('.poh-sig-chev');
    if (!detail) return;
    var open = detail.style.display === 'block';
    detail.style.display = open ? 'none' : 'block';
    if (chev) chev.style.transform = open ? '' : 'rotate(90deg)';
  }

  // --- Counterparty POH verdict renderer ---
  // Renders a pre-computed verdict broadcast by a counterparty (v2.47.0+) or
  // a minimal verdict synthesized from an older thread_snapshot's integrity
  // block. Distinguished from the owner's POH card by label and by the
  // absence of sensor toggles and raw-data detail — those belong to the
  // owner of the chain. The receiver sees the counterparty's read of their
  // own chain, rendered through the receiver's local registry for copy.
  function renderCounterpartyPOH(verdict, options) {
    if (!verdict) return '';
    options = options || {};
    var v = verdict;

    var toneColor = 'var(--text-dim)';
    var toneBg = 'var(--bg-raised)';
    var toneBorder = 'var(--border)';
    var toneIcon = '&#9679;';
    if (v.tone === 'strong') { toneColor = 'var(--green)'; toneBg = 'rgba(43,140,62,0.06)'; toneBorder = 'rgba(43,140,62,0.25)'; toneIcon = '<svg class="icon icon-md"><use href="#icon-check"/></svg>'; }
    else if (v.tone === 'partial') { toneColor = '#B45309'; toneBg = 'rgba(180,83,9,0.06)'; toneBorder = 'rgba(180,83,9,0.25)'; toneIcon = '&#9679;'; }
    else if (v.tone === 'weak') { toneColor = 'var(--text-dim)'; toneIcon = '&#9679;'; }
    else if (v.tone === 'alarming') { toneColor = 'var(--red)'; toneBg = 'rgba(214,107,107,0.06)'; toneBorder = 'rgba(214,107,107,0.35)'; toneIcon = '<svg class="icon icon-md"><use href="#icon-warning"/></svg>'; }

    var h = '';
    h += '<div style="background:' + toneBg + '; border:1px solid ' + toneBorder + '; border-radius:var(--radius); padding:16px; margin-bottom:16px; box-shadow:var(--shadow);">';

    // Distinguishing label
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:8px;">';
    h += options.isLegacyDerived ? 'Their proof-of-human (older version)' : 'Their proof-of-human';
    h += '</div>';

    // Level 1 — verdict header
    h += '<div style="cursor:pointer;" onclick="App.togglePOHSignals(this)">';
    h += '<div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">';
    h += '<div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">';
    h += '<div style="width:24px; height:24px; border-radius:50%; background:' + toneColor + '; color:#fff; display:flex; align-items:center; justify-content:center; font-size: var(--fs-caption); flex-shrink:0;">' + toneIcon + '</div>';
    h += '<div style="min-width:0; flex:1;">';
    h += '<div style="font-size:var(--fs-md); font-weight:600; color:var(--text); line-height:1.3;">' + esc(v.statement) + '</div>';
    // Same bonus-aware main-line logic as the owner's POH card.
    var mainLine;
    var presentExpected = Math.min(v.countPresentExpected || 0, v.totalAvailable);
    if (v.countBonus > 0) {
      mainLine = 'Drawing from ' + presentExpected + ' of ' + v.totalAvailable + ' expected source' + (v.totalAvailable === 1 ? '' : 's') + ' \u00b7 plus ' + v.countBonus + ' bonus';
    } else {
      mainLine = 'Drawing from ' + v.totalContributing + ' of ' + v.totalAvailable + ' available data source' + (v.totalAvailable === 1 ? '' : 's');
    }
    if (v.countAlarming > 0) mainLine += ' \u00b7 ' + v.countAlarming + ' alarming';
    else if (v.countWorthNoting > 0) mainLine += ' \u00b7 ' + v.countWorthNoting + ' worth noting';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); margin-top:2px;">' + mainLine + '</div>';
    h += '</div></div>';
    h += '<span class="poh-chev" style="font-size:22px; color:var(--accent); transition:transform 0.2s; flex-shrink:0; margin-left:4px; line-height:1;"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>';
    h += '</div></div>';

    // Per-origin breakdown strip
    if (v.byOrigin) {
      var showStrip = (v.byOrigin.device && v.byOrigin.device.expected > 0) ||
                      (v.byOrigin.external && v.byOrigin.external.expected > 0) ||
                      (v.byOrigin.chain && v.byOrigin.chain.expected > 0);
      if (showStrip) {
        h += '<div style="display:flex; gap:8px; margin-top:12px; font-size:var(--fs-xs);">';
        var bo = v.byOrigin;
        if (bo.device && bo.device.expected > 0) {
          h += '<div style="flex:1; background:var(--bg-input); border-radius:var(--radius-sm); padding:8px 10px; text-align:center;">';
          h += '<div style="color:var(--text-faint); letter-spacing:0.5px; margin-bottom:2px;">' + renderOriginIcon('device') + ' Device</div>';
          h += '<div style="color:var(--text); font-weight:600;">' + bo.device.contributing + ' / ' + bo.device.expected + '</div>';
          h += '</div>';
        }
        if (bo.external && bo.external.expected > 0) {
          h += '<div style="flex:1; background:var(--bg-input); border-radius:var(--radius-sm); padding:8px 10px; text-align:center;">';
          h += '<div style="color:var(--text-faint); letter-spacing:0.5px; margin-bottom:2px;">' + renderOriginIcon('external') + ' External</div>';
          h += '<div style="color:var(--text); font-weight:600;">' + bo.external.contributing + ' / ' + bo.external.expected + '</div>';
          h += '</div>';
        }
        if (bo.chain && bo.chain.expected > 0) {
          h += '<div style="flex:1; background:var(--bg-input); border-radius:var(--radius-sm); padding:8px 10px; text-align:center;">';
          h += '<div style="color:var(--text-faint); letter-spacing:0.5px; margin-bottom:2px;">' + renderOriginIcon('chain') + ' Chain</div>';
          h += '<div style="color:var(--text); font-weight:600;">' + bo.chain.contributing + ' / ' + bo.chain.expected + '</div>';
          h += '</div>';
        }
        h += '</div>';
      }
    }

    // Level 2 — full signal list
    h += '<div class="poh-signals" style="display:none; margin-top:14px; border-top:1px solid var(--border); padding-top:6px;">';

    // Origin explainer — reads "their phone" not "your phone"
    h += '<div style="padding:10px 0; border-bottom:1px solid var(--border); margin-bottom:6px;">';
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:8px;">How to read these</div>';
    h += '<div style="display:flex; align-items:flex-start; gap:8px; margin-bottom:6px;">';
    h += '<div style="flex-shrink:0; margin-top:1px;">' + renderOriginIcon('device') + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4;"><strong style="color:var(--text);">Device</strong> \u2014 hardware on their phone contributes to each record.</div>';
    h += '</div>';
    h += '<div style="display:flex; align-items:flex-start; gap:8px; margin-bottom:6px;">';
    h += '<div style="flex-shrink:0; margin-top:1px;">' + renderOriginIcon('external') + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4;"><strong style="color:var(--text);">External</strong> \u2014 data reaching their chain from others or from a witness.</div>';
    h += '</div>';
    h += '<div style="display:flex; align-items:flex-start; gap:8px;">';
    h += '<div style="flex-shrink:0; margin-top:1px;">' + renderOriginIcon('chain') + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4;"><strong style="color:var(--text);">Chain</strong> \u2014 patterns observed across their chain over time.</div>';
    h += '</div>';
    h += '</div>';

    // Sort and render signal rows. Same present-first / absent-bottom
    // logic as the owner's POH card for visual consistency.
    var sorted = (v.signals || []).slice().sort(function(a, b) {
      var originOrder = { device: 0, external: 1, chain: 2 };
      var ao = originOrder[a.origin] !== undefined ? originOrder[a.origin] : 9;
      var bo2 = originOrder[b.origin] !== undefined ? originOrder[b.origin] : 9;
      if (ao !== bo2) return ao - bo2;
      var aPresent = a.presence === 'present' ? 0 : 1;
      var bPresent = b.presence === 'present' ? 0 : 1;
      if (aPresent !== bPresent) return aPresent - bPresent;
      return (b.tier || 0) - (a.tier || 0);
    });
    for (var i = 0; i < sorted.length; i++) {
      h += renderCounterpartyPOHSignalRow(sorted[i], i);
    }
    h += '</div>';
    h += '</div>';
    return h;
  }

  // Signal row for counterparty verdict. No enable toggles (not our device).
  // No raw-data formatter ("What we see here" — we don't have raw capture
  // data for their device). Copy is looked up from our local POH.SIGNALS by
  // id; if the signal id is unknown (counterparty on newer version) the row
  // degrades to the shipped humanName + summary only.
  function renderCounterpartyPOHSignalRow(s, idx) {
    var dotColor = 'var(--text-faint)';
    if (s.presence === 'absent' && s.expected) dotColor = '#B45309';
    else if (s.presence === 'absent' && !s.expected) dotColor = 'var(--text-faint)';
    else if (s.behavior === 'normal') dotColor = 'var(--green)';
    else if (s.behavior === 'worth-noting') dotColor = '#B45309';
    else if (s.behavior === 'alarming') dotColor = 'var(--red)';

    var badge = '';
    if (!s.expected && s.presence === 'present') {
      badge = '<span style="font-size:10px; font-weight:600; color:var(--green); background:rgba(43,140,62,0.12); padding:2px 6px; border-radius:8px; margin-left:6px; letter-spacing:0.3px;">BONUS</span>';
    } else if (!s.expected) {
      badge = '<span style="font-size:10px; font-weight:500; color:var(--text-faint); background:var(--bg-input); padding:2px 6px; border-radius:8px; margin-left:6px; letter-spacing:0.3px;">N/A FOR DEVICE</span>';
    }

    // Dim absent rows (same treatment as owner's POH card)
    var rowOpacity = s.presence === 'absent' ? '0.55' : '1';

    var h = '';
    h += '<div class="poh-signal-row" data-idx="' + idx + '" style="opacity:' + rowOpacity + ';">';
    h += '<div style="display:flex; align-items:center; gap:10px; padding:10px 0; cursor:pointer;" onclick="App.togglePOHSignalDetail(this)">';
    h += '<div style="width:10px; height:10px; border-radius:50%; background:' + dotColor + '; flex-shrink:0;"></div>';
    h += '<div style="flex-shrink:0;">' + renderOriginIcon(s.origin) + '</div>';
    h += '<div style="flex:1; min-width:0;">';
    h += '<div style="font-size:var(--fs-md); color:var(--text); font-weight:500;">' + esc(s.humanName) + badge + '</div>';
    h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); margin-top:2px; line-height:1.4;">' + esc(s.summary || '') + '</div>';
    h += '</div>';
    h += '<span class="poh-sig-chev" style="font-size:20px; color:var(--accent); transition:transform 0.2s; flex-shrink:0; margin-left:4px; line-height:1;"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>';
    h += '</div>';

    // Level 3 — lookup copy from local registry
    var localSig = (typeof POH !== 'undefined' && POH.SIGNALS) ? POH.SIGNALS[s.id] : null;
    var copy = localSig ? localSig.copy : null;
    var hasCopy = copy && copy.whatItMeans && copy.whatItMeans !== 'TODO';

    h += '<div class="poh-signal-detail" style="display:none; padding:8px 0 14px 20px; border-left:2px solid var(--border); margin:0 0 8px 5px;">';

    if (hasCopy) {
      h += '<div style="margin-bottom:12px;">';
      h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">What it means</div>';
      h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.6;">' + esc(copy.whatItMeans) + '</div>';
      h += '</div>';
    }

    // What this reads on their chain — shipped summary only
    if (s.summary) {
      h += '<div style="margin-bottom:12px;">';
      h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">What this reads on their chain</div>';
      h += '<div style="font-size:var(--fs-sm); color:var(--text); line-height:1.5; background:var(--bg-input); border-radius:var(--radius-sm); padding:10px 12px;">' + esc(s.summary) + '</div>';
      h += '</div>';
    }

    if (hasCopy && copy.whyItMatters) {
      h += '<div style="margin-bottom:12px;">';
      h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">Why it matters</div>';
      h += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.6;">' + esc(copy.whyItMatters) + '</div>';
      h += '</div>';
    }

    if (!hasCopy && !s.summary) {
      h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); line-height:1.5; font-style:italic;">No detail shared for this signal.</div>';
    }

    h += '</div>';
    h += '</div>';
    return h;
  }

  // Fallback: synthesize a minimal verdict from a pre-v2.47.0 thread_snapshot
  // that has no broadcast pohVerdict. Translates the integrity block into
  // pseudo-signal rows so the same renderer can display them. Not meant to
  // match the full registry — just the readable subset of what older
  // versions shipped. Rows use legacy-prefixed ids so they don't try to
  // look up copy from our registry; inline summary carries the meaning.
  function deriveCounterpartyVerdictFromLegacySnap(ts) {
    if (!ts || !ts.integrity) return null;
    var ig = ts.integrity;
    var signals = [];
    var countStrong = 0, countWorthNoting = 0;
    var expected = 0, contributing = 0;

    expected++;
    signals.push({
      id: 'legacyGenesisPhoto',
      humanName: 'Genesis photo anchored',
      tier: 2,
      origin: 'chain',
      expected: true,
      presence: ig.genesisPhoto ? 'present' : 'absent',
      behavior: ig.genesisPhoto ? 'normal' : 'worth-noting',
      summary: ig.genesisPhoto ? 'Chain anchored to photo at first launch' + (ig.genesisPhotoSource ? ' (' + ig.genesisPhotoSource + ')' : '') : 'No genesis photo on this chain'
    });
    if (ig.genesisPhoto) { countStrong++; contributing++; } else { countWorthNoting++; }

    if (typeof ig.sensorCoverage === 'number') {
      expected++;
      var covOk = ig.sensorCoverage >= 50;
      signals.push({
        id: 'legacySensorCoverage',
        humanName: 'Sensor coverage',
        tier: 2,
        origin: 'chain',
        expected: true,
        presence: ig.sensorCoverage > 0 ? 'present' : 'absent',
        behavior: covOk ? 'normal' : 'worth-noting',
        summary: ig.sensorCoverage + '% of records carry sensor snapshots'
      });
      if (covOk && ig.sensorCoverage > 0) { countStrong++; contributing++; } else { countWorthNoting++; }
    }

    if (typeof ig.distinctDevices === 'number') {
      expected++;
      var devOk = ig.distinctDevices >= 1 && ig.distinctDevices <= 3;
      signals.push({
        id: 'legacyDeviceConsistency',
        humanName: 'Device consistency',
        tier: 3,
        origin: 'chain',
        expected: true,
        presence: 'present',
        behavior: devOk ? 'normal' : 'worth-noting',
        summary: ig.distinctDevices + ' distinct device fingerprint' + (ig.distinctDevices === 1 ? '' : 's') + ' across chain'
      });
      if (devOk) { countStrong++; contributing++; } else { countWorthNoting++; }
    }

    if (typeof ig.distinctCounterparties === 'number' && ig.distinctCounterparties > 0) {
      expected++;
      signals.push({
        id: 'legacyCounterpartyDiversity',
        humanName: 'Counterparty diversity',
        tier: 2,
        origin: 'chain',
        expected: true,
        presence: 'present',
        behavior: 'normal',
        summary: ig.distinctCounterparties + ' distinct counterpart' + (ig.distinctCounterparties === 1 ? 'y' : 'ies') + ' in chain history'
      });
      countStrong++; contributing++;
    }

    if (typeof ig.avgPingGapDays === 'number' && ts.pings > 0) {
      expected++;
      signals.push({
        id: 'legacyPingRhythm',
        humanName: 'Ping rhythm',
        tier: 1,
        origin: 'chain',
        expected: true,
        presence: 'present',
        behavior: 'normal',
        summary: ts.pings + ' ping' + (ts.pings === 1 ? '' : 's') + ', average gap ' + ig.avgPingGapDays + ' days'
      });
      countStrong++; contributing++;
    }

    var statement, tone;
    if (countStrong >= Math.ceil(expected * 0.75)) { statement = 'Partial signals (older version) \u2014 readable'; tone = 'partial'; }
    else if (countStrong >= Math.ceil(expected / 2)) { statement = 'Partial signals (older version)'; tone = 'partial'; }
    else { statement = 'Limited signals on this chain'; tone = 'weak'; }

    return {
      deviceClass: 'unknown',
      statement: statement,
      tone: tone,
      countStrong: countStrong,
      countWorthNoting: countWorthNoting,
      countAlarming: 0,
      countExpected: expected,
      countPresentExpected: contributing,
      countBonus: 0,
      totalContributing: contributing,
      totalAvailable: expected,
      byOrigin: {
        device:   { expected: 0, contributing: 0, total: 0 },
        external: { expected: 0, contributing: 0, total: 0 },
        chain:    { expected: expected, contributing: contributing, total: expected }
      },
      signals: signals
    };
  }

  // --- Counterparty chain shape card (relational density, uplifting framing) ---
  // Shows the *shape* of a chain: its rhythm of giving and receiving, age,
  // reach, and category breadth. This is not a score. Heavy-receive is a
  // valid rhythm (student, patient, caregiver-receiver, someone rebuilding).
  // Heavy-give is a valid rhythm (service provider, structural-giver).
  // Language is neutral. The card describes what this chain looks like,
  // not whether it's "good." Every chain has its own pattern of
  // participation. Different shapes are all valid.
  function renderCounterpartyChainShape(ts) {
    if (!ts || !ts.n) return '';

    var total = ts.n;
    var gave = ts.g || 0;
    var received = ts.r || 0;
    var cats = ts.cats || {};
    var catKeys = Object.keys(cats).filter(function(k) { return k !== 'other'; });
    var catCount = catKeys.length;
    var ig = ts.integrity || {};
    var distinctCp = ig.distinctCounterparties || 0;

    // Thread age in human language
    var ageText = '';
    if (ts.t0 && ts.t1) {
      var t0 = new Date(ts.t0).getTime();
      var t1 = new Date(ts.t1).getTime();
      var days = Math.max(1, Math.round((t1 - t0) / 86400000));
      if (days < 30) ageText = days + ' day' + (days === 1 ? '' : 's');
      else if (days < 365) { var mo = Math.round(days / 30); ageText = mo + ' month' + (mo === 1 ? '' : 's'); }
      else ageText = (days / 365).toFixed(1) + ' years';
    }

    // Balance position — a continuum, not a value judgment.
    // 0 = all received, 0.5 = balanced, 1 = all provided.
    var balanceRatio = total > 0 ? gave / total : 0.5;
    var balancePct = Math.round(balanceRatio * 100);

    // Neutral shape description — language intentionally non-judgmental.
    var shapeDesc;
    if (total < 3) shapeDesc = 'Chain just starting';
    else if (balanceRatio >= 0.7) shapeDesc = 'Provides more than receives';
    else if (balanceRatio <= 0.3) shapeDesc = 'Receives more than provides';
    else shapeDesc = 'Balanced giving and receiving';

    var h = '';
    h += '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:16px; margin-bottom:16px; box-shadow:var(--shadow);">';

    // Label
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:10px;">Their chain shape</div>';

    // Summary line — the facts, composed as one readable sentence
    h += '<div style="font-size:var(--fs-md); color:var(--text); line-height:1.5; margin-bottom:14px;">';
    h += '<strong>' + total + '</strong> exchange' + (total === 1 ? '' : 's');
    if (ageText) h += ' over ' + ageText;
    if (distinctCp > 0) h += ' with <strong>' + distinctCp + '</strong> counterpart' + (distinctCp === 1 ? 'y' : 'ies');
    if (catCount > 0) h += ' across ' + catCount + ' categor' + (catCount === 1 ? 'y' : 'ies');
    h += '.</div>';

    // Balance strip — shows position on a continuum, not a rating.
    // Left end labeled with count provided; right end labeled with count received.
    // Mid-strip label summarizes the shape in neutral language.
    h += '<div style="margin-bottom:14px;">';
    h += '<div style="display:flex; justify-content:space-between; align-items:baseline; font-size:var(--fs-xs); color:var(--text-faint); margin-bottom:6px;">';
    h += '<span>Provided <strong style="color:var(--text-dim);">' + gave + '</strong></span>';
    h += '<span style="color:var(--text-dim); font-weight:500;">' + shapeDesc + '</span>';
    h += '<span>Received <strong style="color:var(--text-dim);">' + received + '</strong></span>';
    h += '</div>';
    // Horizontal balance bar — two halves in different accents, with a centerline.
    // The accent side grows with provided share; green side with received share.
    // No value judgment in color choice — both are present on every chain.
    h += '<div style="position:relative; height:10px; background:var(--bg-input); border-radius:5px; overflow:hidden;">';
    h += '<div style="position:absolute; left:0; top:0; height:100%; width:' + balancePct + '%; background:var(--accent); opacity:0.55;"></div>';
    h += '<div style="position:absolute; right:0; top:0; height:100%; width:' + (100 - balancePct) + '%; background:var(--green); opacity:0.55;"></div>';
    // Midpoint reference tick
    h += '<div style="position:absolute; left:50%; top:-2px; width:1px; height:14px; background:var(--text-faint); opacity:0.5;"></div>';
    h += '</div>';
    h += '</div>';

    // Top categories — a quick read of what this chain does
    if (catCount > 0) {
      var sortedCats = catKeys.map(function(k) { return { k: k, n: cats[k].n, avg: cats[k].avg }; })
        .sort(function(a, b) { return b.n - a.n; }).slice(0, 3);
      h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">Most active categories</div>';
      h += '<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:14px;">';
      sortedCats.forEach(function(c) {
        h += '<span style="background:var(--bg-input); padding:4px 10px; border-radius:12px; font-size:var(--fs-sm); color:var(--text-dim);">' + esc(c.k) + ' <span style="color:var(--text-faint);">\u00b7 ' + c.n + '</span></span>';
      });
      h += '</div>';
    }

    // Uplifting framing — Every chain has its own rhythm.
    // This text is load-bearing against the anti-caste principle and must
    // stay. Do not replace with language that implies balance is better
    // than heavy-receive or heavy-give. All three are participation.
    h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); line-height:1.5; font-style:italic; border-top:1px solid var(--border); padding-top:10px;">Every chain has its own rhythm. Some provide more, some receive more. Both are participation.</div>';

    h += '</div>';
    return h;
  }

  // Shared helper — renders the counterparty context cards used on both the
  // pre-proposal connected screen and the proposal review screen. This is
  // chain shape + proof-of-human verdict, preceded by a distinguishing
  // section header so the surfaces read as a coherent "about them" block.
  function renderCounterpartyContextBlock(ts) {
    if (!ts) return '';
    var h = '';

    // Section header — makes the new surfaces visibly distinct from the
    // legacy thread tabs and proposal block.
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1.5px; margin:4px 0 10px; font-weight:600;">About this counterparty</div>';

    // Chain shape card
    h += renderCounterpartyChainShape(ts);

    // Proof-of-human verdict — pohVerdict for v2.47.0+ senders, integrity-
    // derived fallback for older. Card omitted if neither is available.
    try {
      var cpVerdict = null;
      var cpVerdictLegacy = false;
      if (ts.pohVerdict) {
        cpVerdict = ts.pohVerdict;
      } else if (ts.integrity) {
        cpVerdict = deriveCounterpartyVerdictFromLegacySnap(ts);
        cpVerdictLegacy = true;
      }
      if (cpVerdict) {
        h += renderCounterpartyPOH(cpVerdict, { isLegacyDerived: cpVerdictLegacy });
      }
    } catch(e) {
      console.log('[session] Counterparty POH render failed:', e.message);
    }

    return h;
  }

  // Module state for pricing-chart filter. Held outside the render function
  // so pill clicks can re-render the chart in place without losing context.
  var _pricingFilterMode = null;
  var _pricingFilterState = null;

  // Set the active pricing-filter mode and re-render the chart in place.
  // Called from pill-button onclick handlers below.
  function setPricingFilter(mode) {
    _pricingFilterMode = mode;
    if (!_pricingFilterState) return;
    var container = document.getElementById('ex-pricing-chart');
    if (!container) return;
    var newHtml = renderPricingContextChart(
      _pricingFilterState.ts,
      _pricingFilterState.proposal,
      _pricingFilterState.partnerFp
    );
    // Replace the existing container with the freshly rendered one
    if (newHtml) {
      var wrapper = document.createElement('div');
      wrapper.innerHTML = newHtml;
      var fresh = wrapper.firstElementChild;
      if (fresh && container.parentNode) {
        container.parentNode.replaceChild(fresh, container);
      }
    }
  }

  // --- Pricing context chart (time-scatter with filter pills) ---
  // For the proposal being reviewed, plots value over time from four data
  // sources: my chain, counterparty's chain (from broadcast), our shared
  // history, and today's proposed value. A pill row at the top lets the
  // reviewer pivot the view:
  //
  //   [Category]     — filters to proposal.category (default if present)
  //   [Description]  — filters to proposal.description key (fallback default)
  //   [All]          — no filter, full chain context
  //
  // This always renders when there's any pivot available. The proposer
  // omitting category is information, not a block — the reviewer still
  // has agency to inspect pricing from their own vantage point.
  function renderPricingContextChart(ts, proposal, partnerFp) {
    if (!proposal) return '';
    var todayVal = proposal.value || 0;
    var nowMs = Date.now();

    // Build available filter modes, most specific first.
    var modes = [];
    if (proposal.category) {
      modes.push({ type: 'category', label: proposal.category, value: proposal.category });
    }
    var descRaw = (proposal.description || '').trim();
    if (descRaw) {
      var descLabel = descRaw.length > 24 ? descRaw.substring(0, 22) + '\u2026' : descRaw;
      modes.push({ type: 'description', label: descLabel, value: descRaw.toLowerCase() });
    }
    modes.push({ type: 'all', label: 'All', value: null });

    // Pick default mode: most specific available, but honor current filter
    // selection if it's still valid.
    var defaultMode = modes[0];
    var active = defaultMode;
    if (_pricingFilterMode) {
      var found = modes.find(function(m) { return m.type === _pricingFilterMode; });
      if (found) active = found;
    }

    // Stash state for the pill click handler to re-render
    _pricingFilterState = { ts: ts, proposal: proposal, partnerFp: partnerFp };

    // --- Collect data points according to active pivot ---
    // myPoints: my chain records matching the pivot
    // sharedPoints: subset of mine where counterparty fingerprint matches
    // theirPoints: their chain records matching the pivot (from broadcast)
    var myPoints = [];
    var sharedPoints = [];
    state.chain.forEach(function(rec) {
      if (!HCP.isAct(rec)) return;
      var matches = false;
      if (active.type === 'all') {
        matches = true;
      } else if (active.type === 'category') {
        matches = rec.category === active.value;
      } else if (active.type === 'description') {
        matches = (rec.description || '').trim().toLowerCase() === active.value;
      }
      if (!matches) return;
      var ms = new Date(rec.timestamp).getTime();
      if (isNaN(ms)) return;
      myPoints.push([ms, rec.value]);
      if (partnerFp && rec.counterparty === partnerFp) {
        sharedPoints.push([ms, rec.value]);
      }
    });

    // theirPoints come from different sources depending on pivot:
    // - category → ts.catsTimeline[category] (v2.47.0+ broadcast)
    // - description → ts._services[descKey].prices (ex-flow service extras)
    // - all → every catsTimeline entry across all categories
    var theirPoints = [];
    if (active.type === 'category' && ts && ts.catsTimeline && ts.catsTimeline[active.value]) {
      ts.catsTimeline[active.value].forEach(function(entry) {
        if (entry && entry.length >= 2 && typeof entry[0] === 'number' && typeof entry[1] === 'number') {
          theirPoints.push([entry[0], entry[1]]);
        }
      });
    } else if (active.type === 'description' && ts && ts._services) {
      var svc = ts._services[active.value];
      if (svc && svc.prices) {
        svc.prices.forEach(function(pr) {
          if (pr && typeof pr.v === 'number' && typeof pr.w === 'number') {
            theirPoints.push([pr.w, pr.v]);
          }
        });
      }
    } else if (active.type === 'all' && ts && ts.catsTimeline) {
      Object.keys(ts.catsTimeline).forEach(function(k) {
        ts.catsTimeline[k].forEach(function(entry) {
          if (entry && entry.length >= 2 && typeof entry[0] === 'number' && typeof entry[1] === 'number') {
            theirPoints.push([entry[0], entry[1]]);
          }
        });
      });
    }

    // Aggregate fallback from older snapshots (only meaningful for category pivot)
    var theirAvg = null, theirMin = null, theirMax = null;
    if (active.type === 'category' && ts && ts.cats && ts.cats[active.value]) {
      theirAvg = ts.cats[active.value].avg;
      if (ts.stab && ts.stab[active.value]) {
        theirMin = ts.stab[active.value][0];
        theirMax = ts.stab[active.value][1];
      }
    }

    // --- Card shell + pill bar — always rendered ---
    var h = '';
    h += '<div id="ex-pricing-chart" style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); padding:16px; margin-bottom:16px; box-shadow:var(--shadow);">';

    // Title
    h += '<div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:10px;">Pricing context</div>';

    // Pill bar — only show if more than one mode available
    if (modes.length > 1) {
      h += '<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px;">';
      modes.forEach(function(m) {
        var isActive = m.type === active.type;
        var bg = isActive ? 'var(--accent)' : 'var(--bg-input)';
        var col = isActive ? '#fff' : 'var(--text-dim)';
        h += '<button onclick="App.setPricingFilter(\'' + m.type + '\')" style="background:' + bg + '; color:' + col + '; border:none; border-radius:14px; padding:5px 12px; font-size:var(--fs-xs); font-weight:500; cursor:pointer; font-family:var(--font);">' + esc(m.label) + '</button>';
      });
      h += '</div>';
    }

    // --- If nothing to plot on the active pivot, show a gentle empty state ---
    if (myPoints.length === 0 && theirPoints.length === 0 && theirAvg === null) {
      h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); padding:8px 0; line-height:1.5;">';
      if (active.type === 'category') {
        h += 'No history yet in <strong>' + esc(active.value) + '</strong>. Today\'s proposal of <strong>' + todayVal + '</strong> would be the first data point in this category.';
      } else if (active.type === 'description') {
        h += 'No prior exchanges match this exact description. Switch to All to see broader context.';
      } else {
        h += 'No chain data to plot yet.';
      }
      h += '</div></div>';
      return h;
    }

    // --- Compute extents ---
    var allVals = [todayVal];
    myPoints.forEach(function(p) { allVals.push(p[1]); });
    theirPoints.forEach(function(p) { allVals.push(p[1]); });
    if (theirMin !== null) allVals.push(theirMin);
    if (theirMax !== null) allVals.push(theirMax);
    var minVal = Math.min.apply(null, allVals);
    var maxVal = Math.max.apply(null, allVals);
    var yPad = Math.max(1, (maxVal - minVal) * 0.1);
    var yMin = Math.max(0, minVal - yPad);
    var yMax = maxVal + yPad;
    if (yMax === yMin) yMax = yMin + 1;

    var allTimes = [nowMs];
    myPoints.forEach(function(p) { allTimes.push(p[0]); });
    theirPoints.forEach(function(p) { allTimes.push(p[0]); });
    var tMin = Math.min.apply(null, allTimes);
    var tMax = Math.max(nowMs, Math.max.apply(null, allTimes));
    var tSpan = Math.max(86400000 * 7, tMax - tMin); // minimum 7-day window so single-point charts don't collapse
    var tPad = tSpan * 0.03;
    tMin -= tPad;
    tMax += tPad;
    tSpan = tMax - tMin;

    // Chart dimensions
    var W = 360, H = 200;
    var PX = 42, PR = 14, PT = 16, PB = 28;
    var CW = W - PX - PR, CH = H - PT - PB;

    function xOf(t) { return PX + ((t - tMin) / tSpan) * CW; }
    function yOf(v) { return PT + CH - ((v - yMin) / (yMax - yMin)) * CH; }

    // --- Build SVG ---
    var s = '';
    s += '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%; height:auto; display:block; color:var(--text);" xmlns="http://www.w3.org/2000/svg">';

    // Horizontal gridlines + Y labels
    var yTicks = [yMin, (yMin + yMax) / 2, yMax];
    yTicks.forEach(function(v) {
      var yy = yOf(v);
      s += '<line x1="' + PX + '" y1="' + yy.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + yy.toFixed(1) + '" stroke="currentColor" opacity="0.1"/>';
      s += '<text x="' + (PX - 6) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end" fill="currentColor" opacity="0.5" font-size="10">' + Math.round(v) + '</text>';
    });

    function fmtDate(ms) {
      var d = new Date(ms);
      return (d.getMonth() + 1) + '/' + d.getDate();
    }
    var xTicks = [tMin, tMin + tSpan / 2, tMax];
    xTicks.forEach(function(t) {
      var xx = xOf(t);
      s += '<text x="' + xx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" fill="currentColor" opacity="0.5" font-size="10">' + fmtDate(t) + '</text>';
    });

    if (theirMin !== null && theirMax !== null && theirPoints.length === 0) {
      var bandTop = yOf(theirMax);
      var bandBottom = yOf(theirMin);
      s += '<rect x="' + PX + '" y="' + bandTop.toFixed(1) + '" width="' + CW + '" height="' + (bandBottom - bandTop).toFixed(1) + '" fill="#B45309" opacity="0.08"/>';
      if (theirAvg !== null) {
        var avgY = yOf(theirAvg);
        s += '<line x1="' + PX + '" y1="' + avgY.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + avgY.toFixed(1) + '" stroke="#B45309" opacity="0.35" stroke-dasharray="3,3"/>';
      }
    }

    theirPoints.forEach(function(p) {
      s += '<circle cx="' + xOf(p[0]).toFixed(1) + '" cy="' + yOf(p[1]).toFixed(1) + '" r="3.5" fill="#B45309" opacity="0.75"/>';
    });

    myPoints.forEach(function(p) {
      var isShared = sharedPoints.some(function(sp) { return sp[0] === p[0] && sp[1] === p[1]; });
      var cx = xOf(p[0]).toFixed(1);
      var cy = yOf(p[1]).toFixed(1);
      if (isShared) {
        s += '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="none" stroke="var(--accent)" stroke-width="2" opacity="0.9"/>';
        s += '<circle cx="' + cx + '" cy="' + cy + '" r="3" fill="var(--accent)" opacity="0.95"/>';
      } else {
        s += '<circle cx="' + cx + '" cy="' + cy + '" r="3.5" fill="var(--accent)" opacity="0.6"/>';
      }
    });

    var tx = xOf(nowMs);
    var ty = yOf(todayVal);
    s += '<line x1="' + tx.toFixed(1) + '" y1="' + PT + '" x2="' + tx.toFixed(1) + '" y2="' + (H - PB) + '" stroke="var(--accent)" stroke-width="1" opacity="0.3" stroke-dasharray="2,3"/>';
    s += '<circle cx="' + tx.toFixed(1) + '" cy="' + ty.toFixed(1) + '" r="6.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="2.5"/>';
    s += '<text x="' + tx.toFixed(1) + '" y="' + (ty - 11).toFixed(1) + '" text-anchor="middle" fill="var(--text)" font-size="11" font-weight="600">' + todayVal + '</text>';

    s += '</svg>';

    // Legend
    h += '<div style="display:flex; flex-wrap:wrap; gap:12px 14px; font-size:var(--fs-xs); color:var(--text-dim); margin-bottom:10px; line-height:1.6;">';
    if (theirPoints.length > 0 || (theirMin !== null && theirMax !== null)) {
      h += '<span><span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#B45309; opacity:0.75; margin-right:5px; vertical-align:middle;"></span>Their history</span>';
    }
    if (myPoints.length > 0) {
      h += '<span><span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--accent); opacity:0.6; margin-right:5px; vertical-align:middle;"></span>Your history</span>';
    }
    if (sharedPoints.length > 0) {
      h += '<span><span style="display:inline-block; width:10px; height:10px; border-radius:50%; border:2px solid var(--accent); background:var(--accent); margin-right:5px; vertical-align:middle;"></span>Between you two</span>';
    }
    h += '<span><span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:var(--accent); border:2px solid var(--bg-raised); box-shadow:0 0 0 1.5px var(--accent); margin-right:5px; vertical-align:middle;"></span>Today\'s proposal</span>';
    h += '</div>';

    h += s;

    // Deviation note — neutral factual comparison
    var referenceAvg = null;
    if (theirPoints.length > 0) {
      var sum = 0;
      theirPoints.forEach(function(p) { sum += p[1]; });
      referenceAvg = sum / theirPoints.length;
    } else if (theirAvg !== null) {
      referenceAvg = theirAvg;
    }

    var note = '';
    if (referenceAvg !== null && referenceAvg > 0) {
      var deviation = ((todayVal - referenceAvg) / referenceAvg) * 100;
      if (Math.abs(deviation) < 15) {
        note = 'Close to their typical';
      } else if (deviation > 0) {
        note = 'Today\'s value is ' + Math.round(deviation) + '% above their typical';
      } else {
        note = 'Today\'s value is ' + Math.round(-deviation) + '% below their typical';
      }
      if (active.type === 'category') note += ' for this category.';
      else if (active.type === 'description') note += ' for this exact service.';
      else note += '.';
    }

    if (theirPoints.length > 0) {
      var sortedTheirs = theirPoints.slice().sort(function(a, b) { return b[0] - a[0]; });
      var mostRecent = sortedTheirs[0];
      var daysAgo = Math.round((nowMs - mostRecent[0]) / 86400000);
      if (daysAgo >= 0 && daysAgo <= 7 && mostRecent[1] !== todayVal && mostRecent[1] > 0) {
        var diffPct = Math.round(((todayVal - mostRecent[1]) / mostRecent[1]) * 100);
        var whenStr = daysAgo === 0 ? 'today' : daysAgo === 1 ? 'yesterday' : daysAgo + ' days ago';
        note += (note ? ' ' : '') + 'Their last ' + whenStr + ' was ' + mostRecent[1] + ' (' + (diffPct > 0 ? '+' : '') + diffPct + '% change).';
      }
    }

    // Counts summary
    var countParts = [];
    if (myPoints.length > 0) countParts.push(myPoints.length + ' in your chain');
    if (theirPoints.length > 0) countParts.push(theirPoints.length + ' in theirs');
    if (sharedPoints.length > 0) countParts.push(sharedPoints.length + ' between you');
    if (countParts.length > 0) {
      h += '<div style="font-size:var(--fs-sm); color:var(--text-faint); margin-top:12px; line-height:1.5;">';
      h += countParts.join(' \u00b7 ') + '.';
      h += '</div>';
    }

    if (note) {
      h += '<div style="font-size:var(--fs-sm); color:var(--text); margin-top:8px; line-height:1.5;">' + esc(note) + '</div>';
    }

    h += '</div>';
    return h;
  }

  // v2.61.22: identity panel extracted from renderStandingTab so the
  // wallet modal can render it at the TOP of the body (above the stats
  // card) rather than buried halfway down the modal. Returns the full
  // HTML string for the collapsible identity card -- photo + name +
  // fingerprint as the collapsed header, expanded view shows photo-state
  // nudges (genesis/current/both/none), about, skills, and the Edit
  // profile button. Reads from state directly; no parameters.
  function renderIdentityPanelHTML() {
    var name = state.declarations.name || 'Anonymous';
    var genesisPhoto = '';
    var genesisRec = state.chain.find(function(r) { return r.type === HCP.RECORD_TYPE_GENESIS && r.photoData; });
    if (genesisRec) genesisPhoto = genesisRec.photoData;
    var currentPhoto = state.declarations.photo || '';
    var photoState = 'none';
    if (genesisPhoto && currentPhoto && genesisPhoto !== currentPhoto) photoState = 'both';
    else if (genesisPhoto) photoState = 'genesis-only';
    else if (currentPhoto) photoState = 'current-only';
    var displayPhoto = currentPhoto || genesisPhoto || '';
    var fp = state.fingerprint || '';
    var decls = [];
    if (state.declarations.skills && state.declarations.skills.length) decls = state.declarations.skills;

    var html = '';
    html += '<div style="background:var(--bg-raised); border:1px solid var(--border); border-radius:var(--radius); margin-bottom:16px; box-shadow:var(--shadow); overflow:hidden;">';
    html += '<div style="display:flex; align-items:center; gap:12px; padding:16px; cursor:pointer;" onclick="var p=this.nextElementSibling; p.style.display=p.style.display===\'block\'?\'none\':\'block\'; this.querySelector(\'.id-chev\').style.transform=p.style.display===\'block\'?\'rotate(90deg)\':\'\';">';
    if (displayPhoto) {
      html += '<div style="position:relative; flex-shrink:0;"><img src="' + displayPhoto + '" style="width:44px; height:44px; border-radius:50%; object-fit:cover; border:2px solid var(--accent);">';
      if (photoState === 'genesis-only') html += '<div style="position:absolute; bottom:-2px; right:-2px; width:16px; height:16px; border-radius:50%; background:rgba(180,83,9,0.15); border:2px solid var(--bg-raised); display:flex; align-items:center; justify-content:center; font-size:9px; color:#B45309;">!</div>';
      html += '</div>';
    } else {
      html += '<div style="position:relative; flex-shrink:0;"><div style="width:44px; height:44px; border-radius:50%; background:var(--accent-light); border:2px solid var(--border); display:flex; align-items:center; justify-content:center; font-size:20px; color:var(--accent); flex-shrink:0;">' + name.charAt(0).toUpperCase() + '</div>';
      html += '<div style="position:absolute; bottom:-2px; right:-2px; width:16px; height:16px; border-radius:50%; background:rgba(180,83,9,0.15); border:2px solid var(--bg-raised); display:flex; align-items:center; justify-content:center; font-size:9px; color:#B45309;">!</div>';
      html += '</div>';
    }
    html += '<div style="flex:1; min-width:0;">';
    html += '<div style="font-size:var(--fs-lg); font-weight:600; color:var(--text);">' + esc(name) + '</div>';
    html += '<div style="font-size:var(--fs-sm); color:var(--text-faint); font-family:var(--font-mono);">' + esc(fp) + '</div>';
    html += '</div>';
    html += '<span class="id-chev" style="font-size: var(--fs-label); color:var(--text-faint); transition:transform 0.2s;"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>';
    html += '</div>';
    // Expanded panel
    html += '<div style="display:none; padding:0 16px 16px; border-top:1px solid var(--border);">';

    // Photo state nudges
    if (photoState === 'none') {
      html += '<div style="background:rgba(180,83,9,0.08); border-radius:var(--radius-sm); padding:12px 14px; margin-top:12px; display:flex; gap:12px; align-items:flex-start;">';
      html += '<div style="width:32px; height:32px; border-radius:50%; background:rgba(180,83,9,0.12); display:flex; align-items:center; justify-content:center; flex-shrink:0; margin-top:2px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></div>';
      html += '<div style="flex:1; min-width:0;"><div style="font-size:var(--fs-sm); font-weight:600; color:var(--text); margin-bottom:4px;">Add your genesis photo</div>';
      html += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4; margin-bottom:10px;">Your first photo anchors your identity on-chain. It is how others know your chain started with a real person.</div>';
      html += '<div style="display:flex; gap:12px; align-items:center;">';
      html += '<button style="background:var(--accent); color:#fff; border:none; border-radius:var(--radius-sm); padding:8px 16px; font-size:var(--fs-sm); font-weight:600; cursor:pointer;" onclick="App.openDeclarationsEdit()">Take photo</button>';
      html += '<span style="font-size:var(--fs-sm); color:var(--accent); cursor:pointer; font-weight:500;" onclick="App.openLessonTile(\'sovereignty\')">Learn why</span>';
      html += '</div></div></div>';
    } else if (photoState === 'genesis-only') {
      html += '<div style="display:flex; justify-content:center; gap:20px; margin:12px 0 16px; padding-bottom:4px;">';
      html += '<div style="text-align:center;"><img src="' + genesisPhoto + '" style="width:56px; height:56px; border-radius:50%; object-fit:cover; border:3px solid var(--accent);"><div style="font-size:10px; font-weight:600; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px; margin-top:4px;">Genesis</div></div>';
      html += '<div style="text-align:center;"><div style="width:56px; height:56px; border-radius:50%; border:2px dashed var(--accent); background:var(--accent-light); display:flex; align-items:center; justify-content:center; cursor:pointer;" onclick="App.openDeclarationsEdit()"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></div><div style="font-size:10px; font-weight:600; color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-top:4px;">Current</div></div>';
      html += '</div>';
      html += '<div style="background:rgba(180,83,9,0.08); border-radius:var(--radius-sm); padding:12px 14px; display:flex; gap:12px; align-items:flex-start;">';
      html += '<div style="width:32px; height:32px; border-radius:50%; background:rgba(180,83,9,0.12); display:flex; align-items:center; justify-content:center; flex-shrink:0; margin-top:2px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div>';
      html += '<div style="flex:1; min-width:0;"><div style="font-size:var(--fs-sm); font-weight:600; color:var(--text); margin-bottom:4px;">Add a current photo</div>';
      html += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.4; margin-bottom:10px;">A recent photo shows continuity. It tells others the same person is still behind this chain.</div>';
      html += '<div style="display:flex; gap:12px; align-items:center;">';
      html += '<button style="background:var(--accent); color:#fff; border:none; border-radius:var(--radius-sm); padding:8px 16px; font-size:var(--fs-sm); font-weight:600; cursor:pointer;" onclick="App.openDeclarationsEdit()">Update photo</button>';
      html += '<span style="font-size:var(--fs-sm); color:var(--accent); cursor:pointer; font-weight:500;" onclick="App.openLessonTile(\'sovereignty\')">Learn why</span>';
      html += '</div></div></div>';
    } else if (photoState === 'current-only') {
      html += '<div style="display:flex; justify-content:center; gap:20px; margin:12px 0 16px; padding-bottom:4px;">';
      html += '<div style="text-align:center;"><div style="width:56px; height:56px; border-radius:50%; border:2px dashed var(--text-faint); background:var(--bg-input); display:flex; align-items:center; justify-content:center;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-faint)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></div><div style="font-size:10px; font-weight:600; color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-top:4px;">Genesis</div></div>';
      html += '<div style="text-align:center;"><img src="' + currentPhoto + '" style="width:56px; height:56px; border-radius:50%; object-fit:cover; border:3px solid var(--accent);"><div style="font-size:10px; font-weight:600; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px; margin-top:4px;">Current</div></div>';
      html += '</div>';
      html += '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.5; padding:0 4px;">No genesis photo on this chain. Genesis is permanent and cannot be added later. Your current photo is what counterparties will see.</div>';
    } else if (photoState === 'both') {
      html += '<div style="display:flex; justify-content:center; gap:24px; margin:12px 0 16px; padding:4px 0 8px;">';
      html += '<div style="text-align:center; cursor:pointer;" onclick="var g=this.querySelector(\'img\'); var c=this.parentElement.querySelector(\'[data-photo=current]\'); if(g)g.style.border=\'3px solid var(--accent)\'; if(c)c.style.border=\'3px solid transparent\';"><img data-photo="genesis" src="' + genesisPhoto + '" style="width:56px; height:56px; border-radius:50%; object-fit:cover; border:3px solid transparent;"><div style="font-size:10px; font-weight:600; color:var(--text-faint); text-transform:uppercase; letter-spacing:0.5px; margin-top:4px;">Genesis</div></div>';
      html += '<div style="text-align:center; cursor:pointer;" onclick="var c=this.querySelector(\'img\'); var g=this.parentElement.querySelector(\'[data-photo=genesis]\'); if(c)c.style.border=\'3px solid var(--accent)\'; if(g)g.style.border=\'3px solid transparent\';"><img data-photo="current" src="' + currentPhoto + '" style="width:56px; height:56px; border-radius:50%; object-fit:cover; border:3px solid var(--accent);"><div style="font-size:10px; font-weight:600; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px; margin-top:4px;">Current</div></div>';
      html += '</div>';
      html += '<div style="background:var(--green-light); border-radius:var(--radius-sm); padding:10px 14px; display:flex; gap:10px; align-items:center;">';
      html += '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--green)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
      html += '<span style="font-size:var(--fs-sm); color:var(--green); font-weight:500;">Identity signals complete</span>';
      html += '</div>';
    }

    var aboutText = (state.declarations.about || '').trim();
    if (aboutText) {
      html += '<div style="margin-top:12px; font-size:var(--fs-md); color:var(--text-dim); line-height:1.5;">' + esc(aboutText) + '</div>';
    }
    if (decls.length) {
      html += '<div style="margin-top:12px;"><div style="font-size:var(--fs-xs); color:var(--text-faint); text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">Skills</div>';
      html += '<div style="display:flex; flex-wrap:wrap; gap:6px;">';
      decls.forEach(function(s) { html += '<span style="padding:4px 10px; background:var(--accent-light); color:var(--accent); border-radius:12px; font-size:var(--fs-sm); font-weight:500;">' + esc(s) + '</span>'; });
      html += '</div></div>';
    }
    html += '<button style="width:100%; margin-top:12px; padding:10px; background:none; border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--accent); font-size:var(--fs-sm); font-weight:500;" onclick="App.openDeclarationsEdit()">Edit profile</button>';
    html += '</div></div>';
    return html;
  }

  // renderStandingTab — now writes into the wallet modal, not a tab.
  // In v2.58.0 the Standing tab was removed from the bottom nav and its
  // content moved into the wallet modal body (opened via the wallet icon
  // at the top of the device). The function name is kept for continuity
  // with callers, but it now targets 'wallet-standing-content'.
  function renderStandingTab() {
    var el = document.getElementById('wallet-standing-content');
    if (!el) return;
    var ex = state.chain.filter(HCP.isAct);
    var html = '';

    // v2.61.22: identity panel moved to the TOP of the wallet modal body
    // (rendered into #wallet-identity-panel by openWallet via
    // renderIdentityPanelHTML). This div now renders only the POH verdict
    // card and the empty-state nudge if applicable. Stats card is rendered
    // by openWallet directly into the static wallet-detail markup.

    // Proof of Human verdict card (aggregate for this chain)
    // Absorbs what used to be a separate "Strengthen your chain" nudge card —
    // device-origin rows now carry inline enable toggles when the source
    // is available but not enabled.
    html += renderPOHVerdict({ chain: state.chain, deviceCapabilities: pohDeviceCapabilities() });

    if (ex.length === 0) {
      html += '<div style="text-align:center; padding:24px 16px; color:var(--text-dim); font-size:var(--fs-md); line-height:1.6;">';
      html += 'No exchanges yet. Tap <strong>+</strong> to start your first one.';
      html += '</div>';
    }
    // Recent activity card removed in v2.61.20 -- duplicated the History tab.
    el.innerHTML = html;
  }

  // v2.122.0 (Michael, Oct 6, twenty-fifth session): one exchange list, used by the History tab and by
  // Your records > Exchange history. The old Records sheet (direction chips beside a category cloud,
  // green/blue signed numbers, cards) is retired. Rules: plain rows (11), numbers in the colour of their
  // side with the mark (8, 16), month captions (7b), no inline expander (10): a row opens a reading
  // sheet with the whole record and its receipt. Filtering is one control, "Filter", opening its own
  // sheet where each way to dial in (show, order, kind) is its own section.
  var _exF = { dir: 'all', order: 'new', kind: '' };
  var _rsStack = [];
  function rsShow(html, key) {
    var n = _rsStack.length, o = document.createElement('div');
    o.className = 'rs-ov'; o.setAttribute('data-key', key || '');
    o.style.cssText = 'position:fixed;inset:0;z-index:' + (2100 + n) + ';background:var(--bg);display:flex;justify-content:center;';
    o.innerHTML = '<div class="exs-sheet" style="position:relative;max-width:480px;width:100%;"></div>';
    o.firstChild.innerHTML = html;
    document.body.appendChild(o); _rsStack.push(o);
    return o.firstChild;
  }
  function rsClose() { var o = _rsStack.pop(); if (o && o.parentNode) o.parentNode.removeChild(o); }
  function rsBody(key) { for (var i = _rsStack.length - 1; i >= 0; i--) if (_rsStack[i].getAttribute('data-key') === key) return _rsStack[i].firstChild; return null; }
  function exActs() { return HCP.acts(state.chain).map(function(r, i) { return { r: withCopyInfo(r), i: i }; }); }
  function exKindKey(k) { return String(k || '').trim().toLowerCase(); }
  function exHasPackage(r) { var rc = r.actHash && state.declarations.receipts && state.declarations.receipts[r.actHash]; return !!(rc && rc.breakdown && rc.breakdown.name); }
  // Kinds present on the chain, merged by spelling case ("Debugging" and "DeBugging" are one kind, shown as first seen), plus Packages when any receipt names one.
  function exKinds() {
    var m = {}, order = [], pk = 0;
    exActs().forEach(function(x) { var k = exKindKey(x.r.category); if (k) { if (!m[k]) { m[k] = String(x.r.category).trim(); order.push(k); } } if (exHasPackage(x.r)) pk++; });
    var out = order.map(function(k) { return { key: k, label: m[k] }; });
    if (pk) out.push({ key: '__pk', label: 'Packages' });
    return out;
  }
  function exFiltered() {
    var L = exActs();
    if (_exF.dir !== 'all') L = L.filter(function(x) { return x.r.energyState === _exF.dir; });
    if (_exF.kind === '__pk') L = L.filter(function(x) { return exHasPackage(x.r); });
    else if (_exF.kind) L = L.filter(function(x) { return exKindKey(x.r.category) === _exF.kind; });
    L.sort(function(a, b) { var d = new Date(a.r.timestamp) - new Date(b.r.timestamp); return (d || a.i - b.i) * (_exF.order === 'new' ? -1 : 1); });
    return L;
  }
  function exFilterWords() {
    var w = [];
    if (_exF.dir === 'provided') w.push('Provided'); else if (_exF.dir === 'received') w.push('Received');
    if (_exF.kind) { var k = exKinds().filter(function(x) { return x.key === _exF.kind; })[0]; if (k) w.push(k.label); }
    w.push(_exF.order === 'new' ? 'Newest first' : 'Oldest first');
    return w.join(' \u00b7 ');
  }
  function exListHTML() {
    var all = exActs();
    if (!all.length) return '<p class="exs-body" style="margin-top:12px">Your first exchange will appear here.</p>';
    var h = '<div class="exs-caprow" style="margin:2px 0 4px"><span class="exs-cap">' + esc(exFilterWords()) + '</span><button class="mc-add" style="margin:0" onclick="App.exFilterOpen()"><svg width="18" height="18"><use href="#icon-filter"/></svg>Filter</button></div>';
    var L = exFiltered();
    if (!L.length) return h + '<p class="exs-cap" style="margin-top:16px">Nothing matches. Change the filter to see more.</p>';
    var lastMonth = '';
    L.forEach(function(x) {
      var r = x.r, d = new Date(r.timestamp);
      var month = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      if (month !== lastMonth) { h += '<div class="exs-cap mc-group"' + (lastMonth ? '' : ' style="margin-top:10px"') + '>' + esc(month) + '</div>'; lastMonth = month; }
      var desc = r.description || r.category || 'Exchange';
      var name = state.settings.hideNames ? '' : (r.counterpartyName || '');
      var ds = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), ts = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      var cap = (name ? esc(name) + ' \u00b7 ' : '') + ds + ' \u00b7 ' + ts + (r.duration ? ' \u00b7 ' + formatDuration(r.duration) : '');
      if (!HCP.isFinal(r)) cap += ' \u00b7 <span style="color:var(--text-faint)">Not final yet</span>'; // v2.151.0: hop close
      var col = r.energyState === 'provided' ? 'var(--accent)' : 'var(--amber)';
      h += '<button class="exs-row" onclick="App.exDetailOpen(' + x.i + ')"><div class="exs-rowmain"><div class="exs-body" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(desc) + '</div><div class="exs-cap">' + cap + '</div></div>';
      h += '<span class="exs-rowval" style="color:' + col + '">' + mcFmt(r.value) + exMarkSVG(14) + '</span><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
    });
    return h;
  }
  function renderHistoryTab() {
    var el = document.getElementById('tab-history-content');
    if (!el) return;
    el.innerHTML = '<div style="padding-top:4px">' + exListHTML() + '</div>';
  }
  function exListRefresh() {
    renderHistoryTab();
    var b = rsBody('exlist'); if (b) b.innerHTML = atHead('Exchange history', false, 'rsClose') + exListHTML();
  }
  function exListOpen() { rsShow(atHead('Exchange history', false, 'rsClose') + exListHTML(), 'exlist'); }
  function exFilterHTML() {
    var seg = function(id, opts, cur, k) { return '<div class="mc-seg of-seg" id="' + id + '">' + opts.map(function(o) { return '<button aria-pressed="' + (cur === o[0]) + '" onclick="App.exFilterSet(\'' + k + '\',\'' + o[0] + '\')">' + o[1] + '</button>'; }).join('') + '</div>'; };
    var h = atHead('Filter', false, 'rsClose');
    h += '<div class="exs-cap mc-group" style="margin-top:4px">Show</div>' + seg('exf-dir', [['all', 'Everything'], ['provided', 'Provided'], ['received', 'Received']], _exF.dir, 'dir');
    h += '<div class="exs-cap mc-group">Order</div>' + seg('exf-order', [['new', 'Newest first'], ['old', 'Oldest first']], _exF.order, 'order');
    var kinds = exKinds();
    if (kinds.length) {
      var row = function(label, key) { var sel = _exF.kind === key; return '<button class="exs-row' + (sel ? ' of-pickrow-on' : '') + '" onclick="App.exFilterSet(\'kind\',\'' + key + '\')"><div class="exs-rowmain"><div class="exs-body">' + esc(label) + '</div></div>' + (sel ? '<svg width="18" height="18" style="color:var(--accent)"><use href="#icon-check"/></svg>' : '') + '</button>'; };
      h += '<div class="exs-cap mc-group">Kind</div>' + row('Everything', '');
      kinds.forEach(function(k) { h += row(k.label, k.key); });
    }
    return h;
  }
  function exFilterOpen() { rsShow(exFilterHTML(), 'exfilter'); }
  function exFilterSet(k, v) {
    _exF[k] = v;
    var b = rsBody('exfilter'); if (b) b.innerHTML = exFilterHTML();
    exListRefresh();
  }
  function exDetailOpen(i) {
    var acts = exActs(), x = acts[i]; if (!x) return;
    var r = x.r, d = new Date(r.timestamp), isProv = r.energyState === 'provided';
    var col = isProv ? 'var(--accent)' : 'var(--amber)';
    var name = state.settings.hideNames ? '' : (r.counterpartyName || '');
    var when = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    var field = function(label, val, mono) { return '<div class="exs-row st-row"><div class="exs-rowmain"><div class="exs-cap">' + label + '</div><div class="exs-body"' + (mono ? ' style="font-family:var(--mono);font-size:var(--fs-label)"' : '') + '>' + val + '</div></div></div>'; };
    var h = atHead(r.description || r.category || 'Exchange', false, 'rsClose');
    h += '<div class="exs-disp" style="color:' + col + ';margin-top:4px">' + mcFmt(r.value) + exMarkSVG(22) + '</div>';
    h += '<p class="exs-cap" style="margin:4px 0 8px">' + (isProv ? 'You provided' : 'You received') + ' \u00b7 ' + esc(when) + '</p>';
    if (name) h += field('With', esc(name));
    if (r.category) h += field('Kind', esc(r.category));
    if (r.duration) h += field('Duration', formatDuration(r.duration));
    h += '<div class="exs-cap mc-group">The record</div>';
    var chk = '<svg class="icon icon-md" style="vertical-align:-3px"><use href="#icon-check"/></svg> ';
    // v2.151.0: the close state reads with the other checks. Waiting means both signed and this phone wrote
    // the record, but it never received the receipt saying theirs holds it; both phones must be together
    // to finish (the receipt cannot travel later: the session key does not outlive the app).
    var closeLine = HCP.isFinal(r) ? '' : '<div style="color:var(--text-dim)">Not final yet. You both signed it, but this phone never heard that theirs has it. Finish it with them when you\u2019re together.</div>';
    h += field('Checks', closeLine + (r.witnessAttestation ? '<div style="color:var(--green)">' + chk + 'Witness attested</div>' : '<div style="color:var(--text-faint)">No witness on this one. A witness is optional.</div>') + (r.counterpartySig ? '<div style="color:var(--green)">' + chk + 'Countersigned by both</div>' : '') + (!r.witnessAttestation && !r.counterpartySig ? '<span style="color:var(--text-dim)">Recorded on this phone only</span>' : ''));
    h += field('Sequence', '#' + r.seq);
    if (r.counterparty) h += field('Their fingerprint', esc(String(r.counterparty).substring(0, 16)), true);
    if (r.type === HCP.RECORD_TYPE_REPAIR) h += '<p class="exs-cap" style="margin:8px 0 0">Copied from your other device.</p>';
    var rcp = r.actHash && state.declarations.receipts && state.declarations.receipts[r.actHash];
    if (rcp && rcp.breakdown) {
      h += '<div class="exs-cap mc-group">Receipt' + (rcp.breakdown.name ? ': ' + esc(rcp.breakdown.name) : '') + '</div>';
      h += exBreakdownHTML(rcp.breakdown, r.value);
      h += '<div class="exs-cap hist-rc" data-ah="' + esc(r.actHash) + '" style="margin-top:8px">' + receiptStatusHTML(rcp, r) + '</div>';
      h += '<p class="exs-cap" style="margin:2px 0 0">Kept on this phone only. Not part of the record.</p>';
    }
    var sh = rsShow(h, 'exdetail');
    if (rcp && rcp.sig) {
      var node = sh.querySelector('.hist-rc');
      receiptCheck(r.actHash, rcp).then(function(ok) { var st = ok ? 'ok' : 'changed'; if (rcp.checked !== st) { rcp.checked = st; save(); } if (node) node.innerHTML = receiptStatusHTML(rcp, r); });
    }
  }
  function receiptStatusHTML(rc, r) {
    if (!rc.sig) return '<span style="color:var(--text-faint);">Kept without a signature.</span>';
    if (rc.checked === 'changed') return '<span style="color:var(--red);">This copy has been changed since it was signed.</span>';
    if (rc.checked !== 'ok') return '<span style="color:var(--text-faint);">Checking the signature\u2026</span>';
    var mine = rc.signedBy && rc.signedBy === state.fingerprint;
    var who = mine ? 'you' : ((r && r.counterpartyName && !state.settings.hideNames) ? esc(r.counterpartyName) : 'the other person');
    return '<span style="color:var(--green);"><svg class="icon icon-md"><use href="#icon-check"/></svg> Signed by ' + who + '. Unchanged since.</span>';
  }

  function histFilter(dir) { exFilterSet('dir', dir); }

  function renderLearnTab() {
    var el = document.getElementById('tab-learn-content');
    if (!el) return;

    // Gate on lessons load. If not yet loaded, render placeholder and re-render
    // once data lands. Clears any prior rendered marker so the retry redraws.
    if (!lessonsReady) {
      el.removeAttribute('data-rendered');
      el.innerHTML = '<div style="padding:40px 20px; text-align:center; color:var(--text-faint);">Loading\u2026</div>';
      loadLessons().then(function() { renderLearnTab(); });
      return;
    }

    if (el.getAttribute('data-rendered')) return;
    el.setAttribute('data-rendered', '1');
    var done = _getLessonCompleted();

    var html = '<div style="padding-top:4px;">';
    html += '<div style="margin-bottom:16px;"><div style="font-size:var(--fs-xl); font-weight:500; color:var(--text);">Learn</div>';
    html += '<div style="font-size:var(--fs-sm); color:var(--text-faint);">Understanding builds trust</div></div>';

    LESSON_GROUPS.forEach(function(group, gi) {
      var lessonKeys = group.lessons || [];
      var totalLessons = lessonKeys.length;
      var doneLessons = lessonKeys.filter(function(k) { return done[k]; }).length;
      var allDone = totalLessons > 0 && doneLessons === totalLessons;
      var groupId = 'learn-group-' + gi;

      html += '<div class="ltab-card">';
      // Topic header
      html += '<button class="ltab-header" onclick="var el=document.getElementById(\'' + groupId + '\'); var chev=this.querySelector(\'.ltab-chev\'); if(el.style.display===\'block\'){el.style.display=\'none\'; chev.classList.remove(\'open\');}else{el.style.display=\'block\'; chev.classList.add(\'open\');}">';
      html += '<div style="flex:1; min-width:0;"><div class="ltab-title">' + esc(group.title) + '</div>';
      html += '<div class="ltab-sub">' + (allDone ? 'Completed' : doneLessons + ' of ' + totalLessons + ' lessons') + '</div></div>';
      if (allDone) {
        html += '<div class="ltab-done"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--green)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>';
      } else {
        html += '<span class="ltab-chev"><svg class="icon icon-md"><use href="#icon-chevron-down"/></svg></span>';
      }
      html += '</button>';

      // Progress bar (partial completion)
      if (doneLessons > 0 && !allDone) {
        html += '<div class="ltab-progress"><div class="ltab-progress-fill" style="width:' + (doneLessons / totalLessons * 100) + '%"></div></div>';
      }

      // Lessons list (hidden by default)
      html += '<div class="ltab-lessons" id="' + groupId + '" style="display:none;">';
      lessonKeys.forEach(function(lessonKey, li) {
        var topic = LEARN_TOPICS[lessonKey];
        if (!topic) return; // skip if topic missing from data
        var isDone = done[lessonKey];
        var stepCount = topic.slides ? topic.slides.length : 0;
        html += '<button class="ltab-lesson" onclick="App.openLessonTile(\'' + lessonKey + '\')">';
        if (isDone) {
          html += '<div class="ltab-num done"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--green)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>';
        } else {
          html += '<div class="ltab-num pending">' + (li + 1) + '</div>';
        }
        html += '<div style="flex:1; min-width:0;"><div class="ltab-lesson-title" style="' + (isDone ? 'color:var(--text-dim);' : '') + '">' + esc(topic.title) + '</div>';
        html += '<div class="ltab-lesson-steps">' + stepCount + ' steps</div></div>';
        html += '<span style="font-size: var(--fs-label); color:var(--text-faint);"><svg class="icon icon-md"><use href="#icon-chevron-right"/></svg></span>';
        html += '</button>';
      });
      html += '</div>';

      html += '</div>';
    });

    html += '</div>';
    el.innerHTML = html;
  }

  // === OPERATOR SURFACE HANDLERS (user-pluggable witness list) ===
  // Visibility of the "Your witness server" tile is gated by an
  // opt-in toggle so most users never see the cryptographic-string-
  // typing UI. State is stored in localStorage. If the user has
  // already added at least one server, the surface is auto-shown so
  // they can manage what they added.
  const OPERATOR_SURFACE_KEY = 'hep_show_operator_surface';

  function getShowOperatorSurface() {
    if (getUserWitnesses().length > 0) return true;
    try {
      return localStorage.getItem(OPERATOR_SURFACE_KEY) === '1';
    } catch(e) { return false; }
  }

  function setShowOperatorSurface(on) {
    try {
      if (on) localStorage.setItem(OPERATOR_SURFACE_KEY, '1');
      else localStorage.removeItem(OPERATOR_SURFACE_KEY);
    } catch(e) {}
  }

  function toggleOperatorSurface() {
    var current = getShowOperatorSurface();
    if (current && getUserWitnesses().length > 0) {
      toast('Remove your added servers first');
      return;
    }
    setShowOperatorSurface(!current);
    renderSettingsTab();
  }

  function openAddWitnessModal() {
    var body = document.getElementById('add-witness-body');
    if (!body) return;
    body.innerHTML = ''
      + '<div style="padding:0 4px;">'
      + '<div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.6; margin-bottom:18px;">Enter the public URL and Ed25519 public key of a witness server you run. The app will fetch the server\'s /status and confirm the key matches before adding.</div>'
      + '<div style="margin-bottom:14px;">'
      +   '<label style="display:block; font-size:var(--fs-sm); color:var(--text-dim); margin-bottom:6px;">Server URL</label>'
      +   '<input type="url" id="add-witness-url" placeholder="https://witness.example.org" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%; padding:12px 14px; background:var(--bg-input); border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--text); font-size:16px; font-family:var(--mono); box-sizing:border-box;">'
      + '</div>'
      + '<div style="margin-bottom:14px;">'
      +   '<label style="display:block; font-size:var(--fs-sm); color:var(--text-dim); margin-bottom:6px;">Server public key</label>'
      +   '<input type="text" id="add-witness-pubkey" placeholder="64-character hex string" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%; padding:12px 14px; background:var(--bg-input); border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--text); font-size: var(--fs-label); font-family:var(--mono); box-sizing:border-box;">'
      + '</div>'
      + '<div id="add-witness-status" style="min-height:20px; font-size:var(--fs-sm); margin-bottom:14px; line-height:1.5;"></div>'
      + '<button id="add-witness-submit" onclick="App.verifyAndAddWitness()" style="width:100%; padding:14px; background:var(--accent); border:none; border-radius:var(--radius); color:var(--bg); font-size:var(--fs-md); font-weight:500; cursor:pointer;">Verify and add</button>'
      + '</div>';
    showModal('add-witness');
  }

  async function verifyAndAddWitness() {
    var urlInput = document.getElementById('add-witness-url');
    var pubkeyInput = document.getElementById('add-witness-pubkey');
    var statusEl = document.getElementById('add-witness-status');
    var submitBtn = document.getElementById('add-witness-submit');
    if (!urlInput || !pubkeyInput || !statusEl || !submitBtn) return;

    var url = urlInput.value.trim().replace(/\/+$/, '');
    var pubkey = pubkeyInput.value.trim().toLowerCase();

    statusEl.textContent = '';
    statusEl.style.color = '';

    if (!url) { statusEl.textContent = 'Enter a server URL'; statusEl.style.color = 'var(--red)'; return; }
    if (!/^https?:\/\//i.test(url)) { statusEl.textContent = 'URL must start with http:// or https://'; statusEl.style.color = 'var(--red)'; return; }
    if (!pubkey) { statusEl.textContent = 'Enter the server public key'; statusEl.style.color = 'var(--red)'; return; }
    if (!/^[0-9a-f]{64}$/i.test(pubkey)) { statusEl.textContent = 'Public key must be 64 hex characters'; statusEl.style.color = 'var(--red)'; return; }

    statusEl.textContent = 'Verifying\u2026';
    statusEl.style.color = 'var(--text-dim)';
    submitBtn.disabled = true;
    submitBtn.style.opacity = '0.6';

    try {
      var resp = await serverFetch(url + '/status', { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) {
        statusEl.textContent = 'Server responded with HTTP ' + resp.status;
        statusEl.style.color = 'var(--red)';
        return;
      }
      var data = await resp.json();
      if (!data || typeof data.server_pubkey !== 'string') {
        statusEl.textContent = 'Server response missing server_pubkey';
        statusEl.style.color = 'var(--red)';
        return;
      }
      var serverPubkey = data.server_pubkey.trim().toLowerCase();
      if (serverPubkey !== pubkey) {
        statusEl.textContent = 'Key does not match. Server reported: ' + serverPubkey.substring(0,16) + '\u2026';
        statusEl.style.color = 'var(--red)';
        return;
      }

      addUserWitness(url, pubkey);
      statusEl.textContent = 'Verified. Server added.';
      statusEl.style.color = 'var(--green)';
      setTimeout(function() {
        closeModal('add-witness');
        renderSettingsTab();
      }, 700);
    } catch(e) {
      var msg = (e && e.message) ? e.message : 'unknown error';
      if (e && e.name === 'TimeoutError') msg = 'Request timed out after 8 seconds';
      statusEl.textContent = 'Could not reach server: ' + msg;
      statusEl.style.color = 'var(--red)';
    } finally {
      submitBtn.disabled = false;
      submitBtn.style.opacity = '1';
    }
  }

  function confirmRemoveWitness(pubkey) {
    if (!confirm('Remove this server from your trust set? You can add it again later.')) return;
    removeUserWitness(pubkey);
    renderSettingsTab();
  }

  // v2.114.0 (Michael, Oct 6): Settings left the bottom bar and is a sheet inside Account,
  // in the exs style (captioned groups, plain rows; DESIGN.md rules 7b, 11, 14, 15, 15a).
  // Back up and Restore live in Record keeping; the version shows on Home.
  function stSwitchRow(word, cap, on, id, onclick) {
    return '<div class="exs-row st-row"><div class="exs-rowmain"><div class="exs-body">' + word + '</div><div class="exs-cap">' + cap + '</div></div>' +
      '<div class="switch' + (on ? ' on' : '') + '" id="' + id + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" style="cursor:pointer" onclick="' + onclick + '"></div></div>';
  }
  function stRow(word, cap, onclick, cls) {
    return '<button class="exs-row' + (cls ? ' ' + cls : '') + '" onclick="' + onclick + '"><div class="exs-rowmain"><div class="exs-body">' + word + '</div>' + (cap ? '<div class="exs-cap">' + cap + '</div>' : '') + '</div><svg class="exs-chev" width="18" height="18"><use href="#icon-chevron-right"/></svg></button>';
  }
  function renderSettingsTab() {
    try { var secEl = document.getElementById('mc-sheet-security'); if (secEl && !secEl.hidden) secRender(); } catch (e) {} // v2.115.0: the device switches live in Security
    var el = document.getElementById('st-body');
    if (!el) return;
    var h = '';
    // Privacy
    h += '<div class="exs-cap" style="margin-top:4px">Privacy</div>';
    h += stSwitchRow('Privacy mode', 'Hide counterparty names in your own lists', state.settings.hideNames, 'switch-hide-names-tab', 'App.togglePrivacy()');
    h += '<p class="exs-cap" style="margin:8px 0 0">You decide who knows what about your past. Past counterparty names are never sent to others. Privacy mode also hides them on this phone, for when someone could see your screen and that could put a person at risk.</p>';
    // Network
    h += '<div class="exs-cap mc-group">Network</div>';
    h += '<div class="exs-row st-row"><div class="exs-rowmain"><div class="exs-body">Witness server</div><div class="exs-cap" id="settings-witness-status">Checking\u2026</div></div><button class="exs-quiet" style="width:auto;flex:none;font-size: var(--fs-label);padding:6px 0 6px 10px" onclick="App.checkWitnessStatus()">Check again</button></div>';
    var showOp = getShowOperatorSurface(), uw = getUserWitnesses();
    h += stSwitchRow('I run a witness server', 'Register a server you operate', showOp, 'switch-operator-surface', 'App.toggleOperatorSurface()');
    if (showOp) {
      h += '<p class="exs-cap" style="margin:8px 0 6px">Add the address and public key of a witness server you run. The app checks the key against the live server before adding it. Servers you add count as trusted alongside the default ones.</p>';
      for (var i = 0; i < uw.length; i++) {
        var w = uw[i], host = '', added = '';
        try { host = new URL(w.url).host; } catch (e) { host = w.url; }
        try { var d = new Date(w.addedAt); if (!isNaN(d)) added = ', added ' + d.toLocaleDateString(); } catch (e) {}
        h += '<div class="exs-row st-row"><div class="exs-rowmain"><div class="exs-body" style="word-break:break-all">' + esc(host) + '</div><div class="exs-cap"><span style="font-family:var(--mono)">key ' + esc((w.pubkey || '').substring(0, 16)) + '\u2026</span>' + esc(added) + '</div></div>' +
          '<button class="exs-quiet" style="width:auto;flex:none;font-size: var(--fs-caption);padding:6px 0 6px 10px;color:var(--text-faint)" onclick="App.confirmRemoveWitness(\'' + esc(w.pubkey) + '\')">Remove</button></div>';
      }
      h += stRow(uw.length ? 'Add another server' : 'Add a server', '', 'App.openAddWitnessModal()');
    }
    // This app
    if (/\/dev\//.test(location.pathname)) {
      h += '<div class="exs-cap mc-group">Testing (dev only)</div>';
      h += stSwitchRow('Slow the close', 'Holds each receipt (hop 3 when this phone proposes, hop 4 when it confirms) for 5 seconds, so a connection can be cut on purpose.', state.settings.testDelayReceipt, 'switch-test-delay-receipt', 'App.toggleTestDelayReceipt()');
    }
    h += '<div class="exs-cap mc-group">This app</div>';
    h += stRow('Install to home screen', 'Open HEP like any other app', 'App.installFromSettings()');
    h += stRow('Check for updates', 'You are on version ' + APP_VERSION, 'App.forceUpdate()');
    // v2.152.0 (Michael, Oct 16 walk): a test aid, dev only. A real close finishes in a few seconds, too fast
    // to flip airplane mode on the other phone by hand. With this on, the proposer waits ten seconds before
    // sending its receipt (hop 3), so the person can cut the confirmer off and walk the Waiting state and
    // the resume for real. Delays one send; changes nothing about what is sent.
    if (/\/dev\//.test(location.pathname)) {
    }
    // Delete, last and alone (rule 8a: red tonally, no filled block)
    h += '<div class="exs-cap mc-group">Delete</div>';
    h += stRow('Delete chain', 'Permanently deletes your chain and keys from this device. Back up first.', 'App.deleteChain()', 'st-danger');
    el.innerHTML = h;
    checkWitnessStatus();
  }

  async function checkWitnessStatus() {
    var el = document.getElementById('settings-witness-status');
    if (!el) return;
    var url = getWitnessUrl();
    if (!url) {
      el.textContent = 'Not configured';
      el.style.color = 'var(--text-dim)';
      return;
    }
    el.textContent = 'Checking\u2026';
    el.style.color = 'var(--text-faint)';
    try {
      var resp = await serverFetch(url + '/status', { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) throw new Error();
      var ncar = carriersCount();
      el.textContent = 'Connected' + (ncar ? '. ' + ncar + ' more saved for connecting' : '');
      el.style.color = 'var(--green)';
    } catch(e) {
      var ncar2 = carriersCount();
      el.textContent = 'Not connected' + (ncar2 ? '. ' + ncar2 + ' more saved for connecting' : '');
      el.style.color = 'var(--red)';
    }
  }

  function shareApp() {
    var url = appendWitnessSuggestionsToShareUrl(getAppBase());
    if (navigator.share) {
      navigator.share({ title: 'Human Exchange Protocol', text: 'Record cooperative acts between people.', url: url }).catch(function() {});
    } else {
      try { navigator.clipboard.writeText(url); toast('Link copied'); } catch(e) { toast('Share not available'); }
    }
  }

  var fabOpen = false;
  function toggleFab() {
    // Legacy — no-op now, kept for any remaining references
  }

  function fabAction(action) {
    // Legacy — redirect to new functions
    if (action === 'provide') fabNew();
    else if (action === 'join') exJoinExchange();
  }

  function fabNew() {
    var url = getWitnessUrl();
    if (!url) { openCooperate(); return; }

    exFlowActive = true;
    cleanupSession();
    showModal('exchange');
    document.getElementById('exchange-header').textContent = 'New exchange';
    showExStep('connect');

    // Screen 1 of the relay flow (ruled Sept 30 / Oct 1): three doors,
    // one line under each, Not now at the bottom. Start and Join are
    // about who shows the code; who provides is chosen later, on the
    // proposer's phone (beat 1). Invite is the pipeline for someone
    // not in the room.
    var html = '<div class="exs-h">Who are you exchanging with?</div>';
    html += '<div style="height:18px"></div>';
    html += '<button class="exs-door p" onclick="App.exStartProviding()">Start</button>';
    html += '<div class="exs-door-sub">You show a code, they enter it.</div>';
    html += '<button class="exs-door" onclick="App.exJoinExchange()">Join</button>';
    html += '<div class="exs-door-sub">They show a code, you enter it.</div>';
    html += '<button class="exs-door" onclick="App.closeModal(\'exchange\'); App.openInvite()">Invite</button>';
    html += '<div class="exs-door-sub">Send a link to someone who is not here.</div>';
    html += '<div class="exs-grow"></div>';
    html += '<button class="exs-quiet" onclick="App.closeExchange()">Not now</button>';
    document.getElementById('ex-connect-content').innerHTML = html;
  }

  function fabUse() {
    var ex = state.chain.filter(HCP.isAct).slice().reverse();
    if (ex.length === 0) {
      toast('No previous exchanges to reuse');
      fabNew();
      return;
    }

    // Build picker modal
    showModal('use-picker');
    var modal = document.getElementById('use-picker-body');
    if (!modal) return;

    var html = '<div style="font-size:var(--fs-sm); color:var(--text-faint); margin-bottom:12px;">Tap an exchange to use it as a template</div>';
    // Deduplicate by description
    var seen = {};
    var unique = [];
    ex.forEach(function(r) {
      var key = (r.description || '') + '|' + (r.category || '') + '|' + r.value;
      if (!seen[key] && unique.length < 15) {
        seen[key] = true;
        unique.push(r);
      }
    });

    unique.forEach(function(r, i) {
      var desc = r.description || r.category || 'Exchange';
      var isProv = r.energyState === 'provided';
      var valColor = isProv ? 'var(--green)' : 'var(--accent)';
      var dirLabel = isProv ? 'Provided' : 'Received';
      var cat = r.category || '';
      html += '<button style="width:100%; display:flex; align-items:center; gap:12px; padding:14px 0; border:none; background:none; cursor:pointer; text-align:left; font-family:var(--font);' + (i < unique.length - 1 ? ' border-bottom:1px solid var(--border);' : '') + '" onclick="App.fabUseSelect(' + i + ')">';
      html += '<div style="flex:1; min-width:0;">';
      html += '<div style="font-size:var(--fs-md); font-weight:500; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(desc) + '</div>';
      html += '<div style="font-size:var(--fs-sm); color:var(--text-faint);">' + (cat ? esc(cat) + ' · ' : '') + dirLabel + '</div>';
      html += '</div>';
      html += '<div style="font-size:var(--fs-md); font-weight:600; color:' + valColor + ';">' + r.value + '</div>';
      html += '</button>';
    });
    modal.innerHTML = html;

    // Store the unique list for selection
    window._fabUseList = unique;
  }

  function fabUseSelect(idx) {
    var list = window._fabUseList;
    if (!list || !list[idx]) return;
    var act = list[idx];
    closeModal('use-picker');
    // Store prefill data — will be applied when form step renders
    window._fabPrefill = {
      description: act.description || '',
      value: act.value || '',
      category: act.category || '',
      duration: act.duration || 0,
      energyState: act.energyState || 'provided',
      city: act.city || '',
      state_field: act.state_field || ''
    };
    // Start exchange flow
    exInitiatorRole = act.energyState === 'provided' ? 'provider' : 'receiver';
    exBeginStart();
  }

  return {
    init, setupStep, completeSetup: completeSetupWrapped, goToInstallOrPin,
    switchTab, histFilter, rsClose, exDoorsOpen, exOffStart, exOffRetry, exOffConfirm, exOffFinish, exOffClose, exOffCancel, exOffResume, exListOpen, exFilterOpen, exFilterSet, exDetailOpen, shareApp, toggleFab, fabAction, fabNew, fabUse, fabUseSelect,
    capturePhoto, uploadPhoto, handlePhotoFile, submitDeclarations, skipDeclarations, rangeUpdate, submitRange, skipRange, rangeNav, toggleValTag,
    setupToggleLocation, setupToggleMotion, submitSensors,
    addSkill, removeSkill, addEdu, removeEdu, dcDrag, toggleSkillPicker,
    showFullQR, closeFullQR,
    openCooperate, coopNewAct, coopReuseAct,
    startCooperateFlow, toggleCoopStart, exStartProviding, exStartReceiving, exJoinExchange, exSwitchToJoin, exCodeInput, exConnect, exConfirmSAS, exRejectSAS, exReviewConfirm, exContinueFromTexture, exBackToTexture, exToggleShieldPop, exToggleThreadPanel, exTogglePhotoSheet, exRenderBeat, exBeatPick, exBeatDoor, exBeatNew, exBeatPickItem, exBeatField, exBeatSend, exBeatSaveService, exBeatEdit, exBeatSwitch, exListFilter, exCRPick, exCRSwitch, exCRDoor, exCRNew, exX, exCancelExchange, exInviteQR, exSendInvite, exRVToggle, exRVLeaveWait, exRVDecline, exRVRetry, exRVDone, exSayCodeYes, exSayCodeNo, exOffShowCode, exOffCodeYes, exScanOpen, exScanClose, exRVWallet, togglePairPanel, waveMode, waveInterval, toggleWavePanel, exSelectRole, exViewProposal,
    openExchange, closeExchange, setDirection, generateProposal, copyProposal, shareProposal,
    selectTransport, switchTransport, initiatorConfirmScan, initiatorConfirmSent, initiatorReadyScan, initiatorGoBack,
    pairCodeInput, submitPairCode,
    pkOpen, pkCreate, pkCheck, setupChoose, attachNewStart, atNewName, atNewCodeScreen, atNewContinue, atClose, atCodeInput, atPwToggle, attachOldStart, atOldCreatePw, atOldEnter, atOldConnect, atOldAdd, syncChoose, syncPick, syncBack, syncCodeInput, syncConnect, syncMatch, syncNext,
    coopReceiveProposal, sessionCodeInput, sessionConnect, sessionConfirm, sessionReject, sendSessionProposal, sessionThreadTab,
    setProposalPath, scanConfirmation, parseExConfirmation, parseExConfirmationMsg,
    finishExchange, settleViaMessage, shareSettlement, copySettlement,
    shareChain, shareChainFromViewer, showIncomingChainView, incomingChainTab, wordCloudDetail, viewProposalChain, copyChainShare, shareChainShareText,
    openConfirm, closeConfirm, parseCfProposal, confirmAndSign, cancelConfirm, openCamera,
    cfGoStep, setCfRecvCat, setCfProvCat, cfUpdSlider, cfEditValue, cfCommitEdit,
    setCfReturnPath, cfConfirmTheyScanned, waitForSettlement, parseSettlement,
    copyReturn, shareReturn,
    showTextureDetail, closeTextureDetail, toggleServiceCat,
    openChainViewer, chainTab, chainDirFilter, openMyTexture, openMyPricing,
    openMyTextureFromWallet, openMyPricingFromWallet, openChainViewerFromWallet, showMyPhotos,
    openWallet, mcOpen, mcClose, mcWaveMode, mcWaveIv, mcPeopleIv, openRecentActs, filterRecentActs,
    openPending, deletePendingItem, deleteAllPending, resumePending, clearPrefill,
    togglePasteMode, inviteViaText, inviteViaQR,
    openShare, copyShareLink, copyShareLinkRef, shareViaSystem, openInvite, closeInvitePipe, invitePipeConnect, createInvitePipe, roomStartExchange, roomBackToQueue, inviteStartFresh,
    openLearn, learnOpen, learnBack, learnPrev, learnNext, calUpdate,
    openLessonTile, lessonClose, lessonNext, lessonPrev,
    openDeclarationsEdit, closeDeclarationsEdit, openLearnFromAccount, openStanding, stOpen, acPreview, acPList, secOpen, ofOpen, ofEdit, ofPrice, ofTimeUnit, ofUnitField, ofSave, ofRemove, ofPick, ofPickSet, ofPickDecl, exQtyInput, exQtyDone, pkEdit, pkFromList, pkAddItem, pkLine, pkLineTot, pkLineSave, pkLineRemove, pkSave, pkRemove, secSignals, sigAll, sigOne, sigTech, lrOpenModule, lrOpenLesson, lrNext, lrBack, lrContinue, dcOpenCV, dcCloseCV, dcOpenPreview, dcOpenPList, dcCloseSheet, editCapturePhoto, editUploadPhoto, handleEditPhotoFile, saveDeclarationsEdit,
    openDeclareRange, declareRangeUpdate, submitDeclareRange, dismissRangePrompt,
    togglePrivacy, toggleMotionTab, toggleLocationTab, toggleTestDelayReceipt,
    togglePOHSignals, togglePOHSignalDetail, openPOHTechnical,
    setPricingFilter, homeFilter,
    checkWitnessStatus,
    toggleOperatorSurface, openAddWitnessModal, verifyAndAddWitness, confirmRemoveWitness,
    exportBackup: bkOpenHome, recOpen, recOpenHome, recSyncHome, recBackupInline, bkSavedSheet, recClose, recDev, recBkOpen, bkOpenHome, recBackup, faqOpen, importBackup: importBackupAction, handleImportFile, openBackupInfo, closeBackupInfo, closeImportSheet, importChooseFile, importBackUpFirst,
    changePIN, installFromSettings, forceUpdate, dismissUpdateBanner, deleteChain, closeModal,
    installApp, dismissInstall, skipInstallFirst,
  };
})();

// Viewport height fix for mobile browsers
function setVH() {
  const vh = window.innerHeight * 0.01;
  document.documentElement.style.setProperty('--vh', vh + 'px');
}
setVH();
window.addEventListener('resize', setVH);
window.addEventListener('orientationchange', () => setTimeout(setVH, 100));

document.addEventListener('DOMContentLoaded', App.init);
