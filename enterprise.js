window.__ktvEnterpriseReady = true;

let rooms = safeJson('ktv_rooms_v10', null);
let activeRoomKey = safeStorage.get('ktv_active_room_v10', 'vip1');
let songDb = safeJson('ktv_song_db_v10', []);
let members = safeJson('ktv_members_v10', []);
let salesLog = safeJson('ktv_sales_v10', []);
let activeMemberId = safeStorage.get('ktv_active_member_v10', '');
let shopDuitNowImg = safeStorage.get('ktv_shop_dn_qr', '');
let fairQueueMode = safeStorage.get('ktv_fair_q', '0') === '1';

let shopName = safeStorage.get('ktv_shop_name', 'CHROMEKTV VIP');
let shopWifi = safeStorage.get('ktv_shop_wifi', 'VIP_KTV / Pass: 12345678');
let shopPromo = safeStorage.get('ktv_shop_promo', '🎉 Happy Hour! Kombo Snek & Minuman hanya RM15!');
let bgmVol = Number(safeStorage.get('ktv_bgm_vol', '40'));
let autoBgmEnabled = safeStorage.get('ktv_auto_bgm', '0') === '1';
let eqPreset = safeStorage.get('ktv_eq_preset', 'normal');
let bassDb = 0, trebleDb = 0;
let paActive = false, paRestoreTm = null;

// ADMIN ACCOUNT SYSTEM
let admins = safeJson('ktv_admins_v101', null);
let superRegCode = safeStorage.get('ktv_super_code_v101', 'CHROME-SUPER-2026');
let loginLogs = safeJson('ktv_login_logs_v101', []);
let currentAdmin = safeJson('ktv_auth_session_v101', null);
if (!currentAdmin) { try { const ss = sessionStorage.getItem('ktv_auth_ss'); if (ss) currentAdmin = JSON.parse(ss); } catch {} }
let autoLogoutMins = Number(safeStorage.get('ktv_autologout_m', '30'));
let lastAdminActivityMs = Date.now(), pending2faCode = '', pending2faAdmin = null;

// MIC 1, MIC 2, CALIBRATION, NOISE REDUCTION, VOCAL ENHANCE & RECORDING
let mic2Stream = null, mic2Gain = null, mic2Vol = 80;
let micDelayNode = null, micDelayMs = 0, micHpFilter = null, micVocalFilter = null, micComp = null;
let noiseRedEnabled = true, vocalEnhEnabled = false;
let micDry = null, echoDelay = null, echoFb = null, echoWet = null, revNode = null, revWet = null;
let mediaRec = null, recChunks = [], recTimerIv = null, recSecs = 0, recDest = null;
let swReg = null;

function ensureDefaultAdmins() {
  if (Array.isArray(admins) && admins.length) return;
  admins = [{ user: 'admin', name: 'Super Admin', pass: '1234', role: 'Super Admin', twoFa: false }];
  safeStorage.set('ktv_admins_v101', JSON.stringify(admins));
}

function ensureDefaultRooms() {
  if (Array.isArray(rooms) && rooms.length) return;
  rooms = [
    { key:'vip1', peerId: roomId, name:'Bilik VIP 01', welcome:'Sentuhan Karaoke Premium • Bilik VIP 01', status:'IDLE', start:0, end:0, booked:60, ext:0, rate:35, addons:[], queue:[], log:[], memberId:'' },
    { key:'vip2', peerId:'ktv-vip02-' + Math.random().toString(36).slice(2,6), name:'Bilik VIP 02', welcome:'Selamat Datang ke VIP 02!', status:'IDLE', start:0, end:0, booked:60, ext:0, rate:35, addons:[], queue:[], log:[], memberId:'' },
    { key:'dlx1', peerId:'ktv-dlx01-' + Math.random().toString(36).slice(2,6), name:'Bilik Deluxe 01', welcome:'Jom nyanyi sepuas hati!', status:'IDLE', start:0, end:0, booked:60, ext:0, rate:25, addons:[], queue:[], log:[], memberId:'' },
    { key:'fam1', peerId:'ktv-fam01-' + Math.random().toString(36).slice(2,6), name:'Bilik Family', welcome:'Karaoke Keluarga Ceria!', status:'IDLE', start:0, end:0, booked:60, ext:0, rate:40, addons:[], queue:[], log:[], memberId:'' }
  ];
  safeStorage.set('ktv_rooms_v10', JSON.stringify(rooms));
}

function initEnterpriseModule() {
  ensureDefaultAdmins();
  ensureDefaultRooms();
  loadRoomIntoLiveState(activeRoomKey, false);
  renderRoomSelector(); renderMultiRoomGrid(); renderMembers(); renderAdminDashboard(); renderRecommendations();
  updateAuthUI(); renderLoginActivityLogs(); renderSystemHealth();
  if (typeof initMajlisModule === 'function') initMajlisModule();
  if (typeof initV102Module === 'function') initV102Module();
  if (document.getElementById('db-count')) document.getElementById('db-count').textContent = songDb.length;
  document.getElementById('btn-fair-queue')?.classList.toggle('btn-active', fairQueueMode);
  if (document.getElementById('sel-auto-logout')) document.getElementById('sel-auto-logout').value = String(autoLogoutMins);
  if (document.getElementById('inp-shop-name')) document.getElementById('inp-shop-name').value = shopName;
  if (document.getElementById('inp-shop-wifi')) document.getElementById('inp-shop-wifi').value = shopWifi;
  if (document.getElementById('inp-shop-promo')) document.getElementById('inp-shop-promo').value = shopPromo;
  updateAutoBgmBtn(); setEqPreset(eqPreset, true);
  updateNetworkStatus(); checkLowInternet(); populateMicDevices();
  try {
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
      populateMicDevices();
      if (typeof populateAudioOutputs === 'function') populateAudioOutputs();
      showToast('🔌 Peranti audio/mikrofon dikemas kini!');
    });
  } catch {}
  window.addEventListener('online', () => { updateNetworkStatus(); checkLowInternet(); renderSystemHealth(); });
  window.addEventListener('offline', () => { updateNetworkStatus(); renderSystemHealth(); });
  ['click','keydown'].forEach(ev => document.addEventListener(ev, () => lastAdminActivityMs = Date.now()));
  initServiceWorker();
  setInterval(() => {
    saveCurrentRoomSnapshot(); renderSystemHealth();
    safeStorage.set('ktv_autobackup_v10', buildBackupString());
    if (currentAdmin && autoLogoutMins > 0 && (Date.now() - lastAdminActivityMs) >= autoLogoutMins * 60000) logoutAdmin(true);
  }, 30000);
}

function updateNetworkStatus() {
  const on = navigator.onLine;
  const p = document.getElementById('net-status-pill'), op = document.getElementById('open-net-pill');
  if (p) { p.textContent = on ? '🟢 Online' : '🟠 Offline'; p.className = on ? 'status-pill online' : 'status-pill extend'; }
  if (op) { op.textContent = on ? '🟢 Online' : '🟠 Offline'; op.className = on ? 'top-chip ok' : 'top-chip'; }
}

function checkLowInternet() {
  const b = document.getElementById('low-net-banner'); if (!b) return;
  try {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const isSlow = navigator.onLine && conn && (['slow-2g','2g'].includes(conn.effectiveType) || (conn.downlink > 0 && conn.downlink < 1.2));
    b.style.display = isSlow ? 'flex' : 'none';
    if (isSlow && typeof recordNotification === 'function') recordNotification('⚠️ Sambungan internet perlahan dikesan.');
  } catch {}
}

// ==================== ADMIN ACCOUNT SYSTEM ====================
function openAuthModal(mode = 'login') {
  switchAuthMode(mode);
  document.getElementById('auth-2fa-box').style.display = 'none'; pending2faAdmin = null;
  document.getElementById('auth-modal').classList.add('open');
}
function switchAuthMode(mode) {
  ['login','signup','forgot'].forEach(m => {
    document.getElementById(`auth-pane-${m}`).style.display = m === mode ? 'flex' : 'none';
    document.getElementById(`atab-${m}`).classList.toggle('btn-active', m === mode);
  });
  document.getElementById('auth-title').textContent = mode === 'login' ? '🔐 Log Masuk Akaun Admin' : (mode === 'signup' ? '📝 Daftar Akaun Admin' : '🔄 Tetapkan Semula Kata Laluan');
}
function logAuthEvent(user, role, action) {
  loginLogs.unshift({ time: new Date().toLocaleString('ms-MY'), user, role, action });
  if (loginLogs.length > 60) loginLogs.pop();
  safeStorage.set('ktv_login_logs_v101', JSON.stringify(loginLogs));
  renderLoginActivityLogs();
}
function submitAdminLogin() {
  if (pending2faAdmin) {
    const code = document.getElementById('auth-2fa-input').value.trim();
    if (code !== pending2faCode) return showToast('❌ Kod 2FA tidak sah!');
    completeAdminSignIn(pending2faAdmin); pending2faAdmin = null; return;
  }
  const u = document.getElementById('auth-user').value.trim(), p = document.getElementById('auth-pass').value;
  const acc = admins.find(a => a.user.toLowerCase() === u.toLowerCase() && a.pass === p);
  if (!acc) { logAuthEvent(u || '?', '-', 'GAGAL LOG MASUK'); return showToast('❌ Username atau kata laluan salah! (Lalai: admin / 1234)'); }
  if (acc.twoFa) {
    pending2faAdmin = acc; pending2faCode = String(Math.floor(100000 + Math.random() * 900000));
    document.getElementById('auth-2fa-demo').textContent = pending2faCode;
    document.getElementById('auth-2fa-input').value = '';
    document.getElementById('auth-2fa-box').style.display = 'block';
    showToast('🛡️ Masukkan kod 6-digit 2FA untuk meneruskan.'); return;
  }
  completeAdminSignIn(acc);
}
function completeAdminSignIn(acc) {
  currentAdmin = { user: acc.user, name: acc.name, role: acc.role, twoFa: !!acc.twoFa };
  lastAdminActivityMs = Date.now();
  const rem = document.getElementById('auth-remember')?.checked;
  if (rem) safeStorage.set('ktv_auth_session_v101', JSON.stringify(currentAdmin));
  else { safeStorage.set('ktv_auth_session_v101', ''); try { sessionStorage.setItem('ktv_auth_ss', JSON.stringify(currentAdmin)); } catch {} }
  logAuthEvent(acc.user, acc.role, 'LOG MASUK BERJAYA');
  document.getElementById('auth-modal').classList.remove('open');
  updateAuthUI(); showToast(`👋 Selamat datang, ${acc.name} (${acc.role})!`);
}
function submitAdminSignup() {
  const u = document.getElementById('reg-user').value.trim(), nm = document.getElementById('reg-name').value.trim();
  const p = document.getElementById('reg-pass').value, role = document.getElementById('reg-role').value;
  const code = document.getElementById('reg-code').value.trim();
  if (!u || !nm || !p) return showToast('Lengkapkan semua maklumat!');
  if (code !== superRegCode) return showToast('❌ Kod Pendaftaran Super Admin salah!');
  if (admins.some(a => a.user.toLowerCase() === u.toLowerCase())) return showToast('⚠️ Username sudah wujud!');
  const acc = { user: u, name: nm, pass: p, role, twoFa: false };
  admins.push(acc); safeStorage.set('ktv_admins_v101', JSON.stringify(admins));
  logAuthEvent(u, role, 'PENDAFTARAN AKAUN'); completeAdminSignIn(acc);
}
function submitForgotPassword() {
  const u = document.getElementById('fp-user').value.trim(), code = document.getElementById('fp-code').value.trim(), np = document.getElementById('fp-newpass').value;
  if (code !== superRegCode) return showToast('❌ Kod Super Admin salah!');
  const acc = admins.find(a => a.user.toLowerCase() === u.toLowerCase());
  if (!acc) return showToast('❌ Akaun tidak ditemui!');
  if (!np || np.length < 4) return showToast('Kata laluan minimum 4 aksara!');
  acc.pass = np; safeStorage.set('ktv_admins_v101', JSON.stringify(admins));
  logAuthEvent(acc.user, acc.role, 'RESET KATA LALUAN'); switchAuthMode('login'); showToast('✅ Kata laluan berjaya ditukar!');
}
function logoutAdmin(isIdle = false) {
  if (currentAdmin) logAuthEvent(currentAdmin.user, currentAdmin.role, isIdle ? 'AUTO-LOGOUT (IDLE)' : 'LOG KELUAR');
  currentAdmin = null; safeStorage.set('ktv_auth_session_v101', ''); try { sessionStorage.removeItem('ktv_auth_ss'); } catch {}
  updateAuthUI(); showToast(isIdle ? '⏱️ Sesi Admin tamat automatik.' : '🚪 Anda telah log keluar.');
}
function toggleCurrentAdmin2FA() {
  if (!currentAdmin) return openAuthModal('login');
  const acc = admins.find(a => a.user === currentAdmin.user); if (!acc) return;
  acc.twoFa = !acc.twoFa; currentAdmin.twoFa = acc.twoFa;
  safeStorage.set('ktv_admins_v101', JSON.stringify(admins));
  if (safeStorage.get('ktv_auth_session_v101','')) safeStorage.set('ktv_auth_session_v101', JSON.stringify(currentAdmin));
  updateAuthUI(); showToast(`🛡️ 2FA kini ${acc.twoFa ? 'AKTIF' : 'OFF'}`);
}
function changeSuperAdminCode() {
  if (!currentAdmin || currentAdmin.role !== 'Super Admin') return showToast('⛔ Hanya Super Admin boleh tukar kod!');
  const nc = prompt('Masukkan Kod Super Admin baharu:', superRegCode);
  if (nc && nc.trim().length >= 6) { superRegCode = nc.trim(); safeStorage.set('ktv_super_code_v101', superRegCode); showToast('🗝️ Kod Super Admin dikemaskini!'); }
}
function setAutoLogoutMins(m) { autoLogoutMins = Number(m); safeStorage.set('ktv_autologout_m', String(m)); showToast(m > 0 ? `⏱️ Auto-Logout: ${m}m` : '⏱️ Auto-Logout dimatikan'); }
function requireRole(minRole, fn) {
  if (!currentAdmin) { showToast(`🔐 Sila log masuk (${minRole}) dahulu!`); openAuthModal('login'); return; }
  if (currentAdmin.role !== 'Super Admin' && currentAdmin.role !== minRole) return showToast(`⛔ Akses disekat! Perlukan peranan ${minRole}.`);
  fn();
}
function updateAuthUI() {
  const op = document.getElementById('open-admin-pill'), hb = document.getElementById('btn-admin-user');
  const card = document.getElementById('acc-profile-card'), b2 = document.getElementById('btn-toggle-2fa');
  if (currentAdmin) {
    if (op) { op.textContent = `👤 ${currentAdmin.name} (${currentAdmin.role})`; op.className = 'top-chip ok'; }
    if (hb) { hb.textContent = `👤 ${currentAdmin.name}`; hb.classList.add('btn-active'); }
    if (card) card.innerHTML = `Log masuk: <strong>${escapeHtml(currentAdmin.name)}</strong> (@${escapeHtml(currentAdmin.user)}) • <span class="status-pill online">${currentAdmin.role}</span>`;
    if (b2) { b2.textContent = `🛡️ 2FA: ${currentAdmin.twoFa ? 'ON' : 'OFF'}`; b2.classList.toggle('btn-active', !!currentAdmin.twoFa); }
  } else {
    if (op) { op.textContent = '👤 Belum Log Masuk'; op.className = 'top-chip'; }
    if (hb) { hb.textContent = '👤 Admin'; hb.classList.remove('btn-active'); }
    if (card) card.textContent = 'Belum log masuk. (Lalai: admin / 1234)';
    if (b2) { b2.textContent = '🛡️ 2FA: OFF'; b2.classList.remove('btn-active'); }
  }
}
function renderLoginActivityLogs() {
  const el = document.getElementById('login-activity-list'); if (!el) return;
  if (!loginLogs.length) { el.innerHTML = '<div class="empty-msg">Belum ada aktiviti log masuk.</div>'; return; }
  el.innerHTML = loginLogs.map(l => `<div class="local-row"><div class="local-row-title"><strong>${escapeHtml(l.user)}</strong> (${escapeHtml(l.role)}) — ${escapeHtml(l.action)}</div><span style="font-size:0.68rem;color:var(--muted);">${l.time}</span></div>`).join('');
}

// ==================== SYSTEM HEALTH MONITOR ====================
function renderSystemHealth() {
  const g = document.getElementById('health-grid'); if (!g) return;
  const storageKb = Math.round(JSON.stringify(localStorage || {}).length / 1024);
  g.innerHTML = `
    <div class="kpi-card"><div class="kpi-val" style="font-size:0.9rem;">${navigator.onLine ? '🟢 Online' : '🟠 Offline'}</div><div class="kpi-lbl">Internet</div></div>
    <div class="kpi-card"><div class="kpi-val" style="font-size:0.9rem;">${getApiKey() ? '🟢 Ready' : '🟡 Tiada Key'}</div><div class="kpi-lbl">YouTube API</div></div>
    <div class="kpi-card"><div class="kpi-val" style="font-size:0.9rem;">${isTvConnected ? '🟢 Aktif' : '⚪ Standby'}</div><div class="kpi-lbl">Google TV</div></div>
    <div class="kpi-card"><div class="kpi-val" style="font-size:0.9rem;">${micStream ? '🟢 Aktif' : '⚪ Off'}</div><div class="kpi-lbl">Studio Mic</div></div>
    <div class="kpi-card"><div class="kpi-val" style="font-size:0.9rem;">${swReg ? '🟢 Aktif' : '⚪ Web'}</div><div class="kpi-lbl">Offline Cache</div></div>
    <div class="kpi-card"><div class="kpi-val" style="font-size:0.9rem;">${storageKb} KB</div><div class="kpi-lbl">Storan</div></div>`;
}

// ==================== PA SYSTEM & BRANDING ====================
async function togglePaTalkover() {
  paActive = !paActive;
  const b1 = document.getElementById('btn-pa-ptt'), b2 = document.getElementById('btn-pa-ptt2');
  b1?.classList.toggle('btn-active', paActive); b2?.classList.toggle('btn-active', paActive);
  if (paActive) {
    if (!micStream) await toggleMicStudio();
    fadeVolume(musicVol, Math.max(10, Math.round(musicVol * 0.15)), 180);
    sendToAllTvs({ type: 'PA_BANNER', show: true, text: `📢 PA PENGUMUMAN LANGSUNG (${shopName})` });
    showToast('📢 PA Mic Talkover Aktif!');
  } else {
    fadeVolume(Math.max(10, Math.round(musicVol * 0.15)), musicVol, 220);
    sendToAllTvs({ type: 'PA_BANNER', show: false }); showToast('📢 PA ditutup.');
  }
}
function playDingDong(volPct = 90) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), now = ctx.currentTime, v = Math.max(0.1, volPct / 100);
    [[659.25, 0], [523.25, 0.35]].forEach(([f, offset]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f, now + offset);
      g.gain.setValueAtTime(0.28 * v, now + offset); g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.85);
      o.connect(g); g.connect(ctx.destination); o.start(now + offset); o.stop(now + offset + 0.9);
    });
  } catch {}
}
function speakPaText(txt) {
  try {
    if (!('speechSynthesis' in window)) return; window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(txt), vs = window.speechSynthesis.getVoices();
    const pref = vs.find(v => /ms|id/i.test(v.lang)) || vs.find(v => /en/i.test(v.lang));
    if (pref) u.voice = pref; u.lang = pref?.lang || 'ms-MY'; u.rate = 0.96; window.speechSynthesis.speak(u);
  } catch {}
}
function sendPaAnnouncement() { const inp = document.getElementById('pa-msg-input'), txt = inp?.value.trim(); if (!txt) return showToast('Taip mesej pengumuman!'); quickPaPreset(txt); inp.value = ''; }
function quickPaPreset(txt) {
  fadeVolume(musicVol, Math.max(10, Math.round(musicVol * 0.18)), 200);
  if (!isTvConnected) playDingDong(sfxVol);
  sendToAllTvs({ type: 'PA_ANNOUNCE', text: txt, vol: sfxVol }); setTimeout(() => speakPaText(txt), 550);
  showToast(`🔔 PA: "${txt}"`); clearTimeout(paRestoreTm);
  paRestoreTm = setTimeout(() => { fadeVolume(Math.max(10, Math.round(musicVol * 0.18)), musicVol, 300); sendToAllTvs({ type: 'PA_BANNER', show: false }); }, 6500);
}
function saveShopBranding() {
  shopName = document.getElementById('inp-shop-name')?.value.trim() || 'CHROMEKTV VIP';
  shopWifi = document.getElementById('inp-shop-wifi')?.value.trim() || 'VIP_KTV';
  shopPromo = document.getElementById('inp-shop-promo')?.value.trim() || 'Selamat Berkaraoke!';
  safeStorage.set('ktv_shop_name', shopName); safeStorage.set('ktv_shop_wifi', shopWifi); safeStorage.set('ktv_shop_promo', shopPromo);
  syncTvStandbyData(); syncTvTicker(); showToast('✅ Info Kedai disimpan!');
}
function toggleAutoBgm() {
  autoBgmEnabled = !autoBgmEnabled; safeStorage.set('ktv_auto_bgm', autoBgmEnabled ? '1' : '0'); updateAutoBgmBtn();
  if (autoBgmEnabled && !currentSong && !queue.length) tryStartAutoBgm();
  showToast(autoBgmEnabled ? '📻 Auto-BGM Aktif' : '📻 Auto-BGM Dimatikan');
}
function updateAutoBgmBtn() { const b = document.getElementById('btn-auto-bgm'); if (!b) return; b.textContent = `📻 Auto-BGM: ${autoBgmEnabled?'ON':'OFF'}`; b.classList.toggle('btn-active', autoBgmEnabled); }
function tryStartAutoBgm() {
  if (!autoBgmEnabled || currentSong || queue.length) return false;
  const pool = [...favorites, ...songDb].filter(s => s.videoId || s.blobUrl); if (!pool.length) return false;
  startSong({ ...pool[Math.floor(Math.random() * pool.length)], isBgm: true, singer: 'BGM Lounge' }); return true;
}

// ==================== EQ & BASS/TREBLE ====================
function setEqPreset(preset, silent = false) {
  eqPreset = preset; safeStorage.set('ktv_eq_preset', preset);
  ['normal','bass','vocal','club'].forEach(p => document.getElementById(`eq-${p}`)?.classList.toggle('btn-active', p === preset));
  const map = { normal:[0,0,0], bass:[8,-1,2], vocal:[-3,6,3], club:[6,2,6] }[preset] || [0,0,0];
  bassDb = map[0]; trebleDb = map[2];
  if (document.getElementById('rng-bass')) document.getElementById('rng-bass').value = String(bassDb);
  if (document.getElementById('rng-treble')) document.getElementById('rng-treble').value = String(trebleDb);
  if (document.getElementById('lbl-bass')) document.getElementById('lbl-bass').textContent = bassDb + 'dB';
  if (document.getElementById('lbl-treble')) document.getElementById('lbl-treble').textContent = trebleDb + 'dB';
  applyEqGains(preset); if (isTvConnected) sendToTv({ type: 'SET_EQ', preset });
  if (!silent) { sendOsdToTv(`🎛️ EQ: ${preset.toUpperCase()}`); showToast(`🎛️ EQ: ${preset.toUpperCase()}`); }
}
function applyEqGains(preset) {
  if (!window.eqFilters) return;
  const map = { normal:[0,0,0], bass:[8,-1,2], vocal:[-3,6,3], club:[6,2,6] }[preset] || [0,0,0];
  window.eqFilters.low.gain.value = map[0]; window.eqFilters.mid.gain.value = map[1]; window.eqFilters.high.gain.value = map[2];
}
function updateBassTreble() {
  bassDb = Number(document.getElementById('rng-bass')?.value || 0); trebleDb = Number(document.getElementById('rng-treble')?.value || 0);
  if (document.getElementById('lbl-bass')) document.getElementById('lbl-bass').textContent = (bassDb>0?'+':'') + bassDb + 'dB';
  if (document.getElementById('lbl-treble')) document.getElementById('lbl-treble').textContent = (trebleDb>0?'+':'') + trebleDb + 'dB';
  if (window.eqFilters) { window.eqFilters.low.gain.value = bassDb; window.eqFilters.high.gain.value = trebleDb; }
  if (isTvConnected) sendToTv({ type: 'SET_BASS_TREBLE', bass: bassDb, treble: trebleDb });
}

// ==================== MULTI-ROOM MANAGEMENT ====================
function saveCurrentRoomSnapshot() {
  if (!Array.isArray(rooms)) return; const r = rooms.find(x => x.key === activeRoomKey); if (!r) return;
  r.name = eventName; r.welcome = eventWelcome; r.status = roomStatus;
  r.start = sessionStartMs; r.end = sessionEnd; r.booked = bookedMins; r.ext = extendedMins;
  r.rate = hourlyRate; r.addons = addons; r.queue = queue.filter(s => s.source !== 'local');
  r.log = playedLog; r.memberId = activeMemberId; r.peerId = roomId;
  safeStorage.set('ktv_rooms_v10', JSON.stringify(rooms)); renderMultiRoomGrid();
}
function loadRoomIntoLiveState(key, savePrev = true) {
  if (savePrev) saveCurrentRoomSnapshot();
  const r = rooms.find(x => x.key === key) || rooms[0]; if (!r) return;
  activeRoomKey = r.key; safeStorage.set('ktv_active_room_v10', activeRoomKey);
  roomId = r.peerId; safeStorage.set('ktv_room_id', roomId);
  eventName = r.name; eventWelcome = r.welcome; roomStatus = r.status;
  sessionStartMs = r.start || 0; sessionEnd = r.end || 0; bookedMins = r.booked ?? 60; extendedMins = r.ext || 0;
  hourlyRate = r.rate || 35; addons = r.addons || []; queue = r.queue || []; playedLog = r.log || [];
  activeMemberId = r.memberId || ''; safeStorage.set('ktv_active_member_v10', activeMemberId);

  if (document.getElementById('hdr-event-name')) document.getElementById('hdr-event-name').textContent = eventName;
  if (document.getElementById('open-room-pill')) document.getElementById('open-room-pill').textContent = `🖥️ ${eventName}`;
  if (document.getElementById('inp-event-name')) document.getElementById('inp-event-name').value = eventName;
  if (document.getElementById('inp-event-welcome')) document.getElementById('inp-event-welcome').value = eventWelcome;
  if (document.getElementById('inp-hourly-rate')) document.getElementById('inp-hourly-rate').value = String(hourlyRate);
  updateRoomStatusUI(); updateActiveMemberBadge(); renderQueue(); renderPlayedLog(); renderAddons(); renderBillingSummary(); renderRoomSelector(); renderMultiRoomGrid();
}
function switchActiveRoom(key) {
  if (key === activeRoomKey) return; loadRoomIntoLiveState(key, true);
  if (IS_HTTP && typeof rebindHostPeer === 'function') rebindHostPeer();
  if (isTvConnected) { syncTvStandbyData(); syncTvTicker(); }
  showToast(`🏢 Bertukar ke ${eventName}`);
}
function createNewRoom() {
  const nm = prompt('Masukkan nama bilik baharu (cth: VIP 03):'); if (!nm || !nm.trim()) return;
  const key = 'rm' + Date.now().toString(36);
  rooms.push({ key, peerId: 'ktv-' + key, name: nm.trim(), welcome: 'Selamat berkaraoke!', status:'IDLE', start:0, end:0, booked:60, ext:0, rate:35, addons:[], queue:[], log:[], memberId:'' });
  safeStorage.set('ktv_rooms_v10', JSON.stringify(rooms)); renderRoomSelector(); renderMultiRoomGrid(); showToast(`🏢 "${nm.trim()}" ditambah!`);
}
function renderRoomSelector() { const sel = document.getElementById('sel-active-room'); if (sel) sel.innerHTML = rooms.map(r => `<option value="${r.key}" ${r.key===activeRoomKey?'selected':''}>🏢 ${escapeHtml(r.name)}</option>`).join(''); }
function renderMultiRoomGrid() {
  const g = document.getElementById('multiroom-grid'); if (!g) return;
  g.innerHTML = rooms.map(r => {
    const mins = (r.booked||0) + (r.ext||0), est = ((mins/60)*(r.rate||30)) + (r.addons||[]).reduce((a,b)=>a+b.price,0);
    return `<div class="room-card ${r.key===activeRoomKey?'active':''}"><div style="display:flex;justify-content:space-between;align-items:center;"><strong>${escapeHtml(r.name)}</strong><span class="status-pill ${r.status==='ACTIVE'?'online':r.status==='EXTEND'?'extend':r.status==='ENDED'?'warn':''}">${r.status}</span></div><div style="font-size:0.74rem;color:var(--muted);">Giliran: ${(r.queue||[]).length} • Bil: <strong>RM ${est.toFixed(2)}</strong></div><button class="btn-sm ${r.key===activeRoomKey?'btn-cyan':'btn-primary'}" onclick="switchActiveRoom('${r.key}')">${r.key===activeRoomKey?'✓ Aktif':'Buka Bilik'}</button></div>`;
  }).join('');
}

// ==================== SONG DB, RECOMMENDATIONS & FAIR QUEUE ====================
function addSongsToDatabase(items) {
  let changed = false;
  (items || []).forEach(it => {
    if (!songDb.some(x => (x.videoId && x.videoId === it.videoId) || x.title.toLowerCase() === it.title.toLowerCase())) {
      songDb.unshift({ source: it.source || 'youtube', videoId: it.videoId || '', title: it.title, channel: it.channel || '', thumb: it.thumb || '', durSec: it.durSec || 240, genre: searchFilter || 'asal', lang: document.getElementById('sel-search-lang')?.value || '' });
      changed = true;
    }
  });
  if (songDb.length > 1500) songDb = songDb.slice(0, 1500);
  if (changed) {
    safeStorage.set('ktv_song_db_v10', JSON.stringify(songDb));
    const el = document.getElementById('db-count'); if (el) el.textContent = songDb.length;
    renderRecommendations();
    if (typeof updateLibraryStats === 'function') updateLibraryStats();
  }
}
function searchSongDatabase() {
  const q = document.getElementById('search-input').value.trim().toLowerCase();
  const hits = songDb.filter(s => !q || s.title.toLowerCase().includes(q) || (s.channel||'').toLowerCase().includes(q) || (s.genre||'').toLowerCase().includes(q)).slice(0, 24);
  document.getElementById('search-status').textContent = `📚 Ditemui ${hits.length} lagu dalam Katalog tempatan.`;
  renderSearchCards(hits);
}
function importCatalogFile(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => {
    try {
      let imported = [];
      if (file.name.endsWith('.json')) { const d = JSON.parse(r.result); imported = Array.isArray(d) ? d : (d.songs || d.favorites || d.queue || []); }
      else String(r.result).split(/\r?\n/).slice(1).forEach(line => { const cols = line.split(',').map(c => c.trim()); if (cols[0] && cols[3]) { const vid = extractVideoId(cols[3]); if (vid) imported.push({ source:'youtube', videoId:vid, title:cols[0], channel:cols[1]||'Katalog', genre:cols[2]||'karaoke', durSec:240, thumb:`https://i.ytimg.com/vi/${vid}/mqdefault.jpg` }); } });
      addSongsToDatabase(imported); showToast(`📚 ${imported.length} lagu diproses!`);
    } catch { showToast('❌ Format katalog tidak sah!'); }
  }; r.readAsText(file);
}
function renderRecommendations() {
  const el = document.getElementById('rec-list'); if (!el) return;
  const pool = [...favorites, ...songDb].filter((v, i, a) => v.videoId && a.findIndex(x => x.videoId === v.videoId) === i);
  if (!pool.length) { el.innerHTML = '<span style="font-size:0.75rem;color:var(--muted);">Klik genre atau cari lagu untuk cadangan automatik.</span>'; return; }
  const picks = pool.sort(() => 0.5 - Math.random()).slice(0, 5); el.innerHTML = '';
  picks.forEach(s => {
    const b = document.createElement('button'); b.className = 'btn-sm';
    b.textContent = `✨ ${s.title.slice(0, 22)}${s.title.length > 22 ? '…' : ''}`;
    b.onclick = () => addToQueue({ ...s, singer: document.getElementById('host-singer').value.trim(), dedicate: document.getElementById('host-dedicate')?.value.trim() || '' }, false);
    el.appendChild(b);
  });
}
function toggleFairQueue() {
  fairQueueMode = !fairQueueMode; safeStorage.set('ktv_fair_q', fairQueueMode ? '1' : '0');
  document.getElementById('btn-fair-queue')?.classList.toggle('btn-active', fairQueueMode);
  if (fairQueueMode) { applyFairQueueOrder(); saveAndRenderQueue(); syncTvTicker(); }
  showToast(fairQueueMode ? '⚖️ Smart Fair Queue Aktif!' : '⚖️ Giliran biasa.');
}
function applyFairQueueOrder() {
  if (!fairQueueMode || queue.length < 3) return;
  const vips = queue.filter(s => s.isVip), norm = queue.filter(s => !s.isVip), buckets = {};
  norm.forEach(s => { const k = (s.singer || 'Tetamu').toLowerCase(); (buckets[k] = buckets[k] || []).push(s); });
  const out = [], keys = Object.keys(buckets);
  while (keys.some(k => buckets[k].length)) keys.forEach(k => { if (buckets[k].length) out.push(buckets[k].shift()); });
  queue = [...vips, ...out];
}

// ==================== MEMBERSHIP, DUITNOW AUTO-UNLOCK & ADMIN ====================
function registerMember() {
  const ph = document.getElementById('mem-phone').value.trim(), nm = document.getElementById('mem-name').value.trim();
  if (!ph || !nm) return showToast('Isi No. Telefon dan Nama!');
  if (members.some(m => m.phone === ph)) return showToast('⚠️ No. Telefon sudah berdaftar!');
  const m = { id: 'M' + Date.now().toString(36).toUpperCase(), phone: ph, name: nm, points: 50, spent: 0, visits: 0, history: [] };
  members.unshift(m); safeStorage.set('ktv_members_v10', JSON.stringify(members));
  document.getElementById('mem-phone').value = ''; document.getElementById('mem-name').value = '';
  renderMembers(); selectActiveMember(m.id); showToast(`🪪 Ahli "${nm}" didaftar (+50 mata)!`);
}
function getMemberTier(spent) { return spent >= 500 ? '💎 Platinum' : spent >= 200 ? '🥇 Gold' : '🥈 Silver'; }
function selectActiveMember(id) {
  activeMemberId = id; safeStorage.set('ktv_active_member_v10', id);
  const m = members.find(x => x.id === id);
  if (m) { document.getElementById('host-singer').value = m.name; showToast(`🪪 Ahli: ${m.name} (${m.points} pts)`); }
  updateActiveMemberBadge(); saveCurrentRoomSnapshot();
}
function updateActiveMemberBadge() {
  const b = document.getElementById('active-member-badge'); if (!b) return;
  const m = members.find(x => x.id === activeMemberId);
  if (m) { b.textContent = `🪪 ${m.name} (${m.points} pts)`; b.className = 'status-pill online'; }
  else { b.textContent = 'Tetamu Biasa'; b.className = 'status-pill'; }
}
function renderMembers() {
  const el = document.getElementById('members-list'); if (!el) return;
  const q = (document.getElementById('mem-search')?.value || '').trim().toLowerCase();
  const list = members.filter(m => !q || m.name.toLowerCase().includes(q) || m.phone.includes(q));
  if (!list.length) { el.innerHTML = '<div class="empty-msg">Tiada ahli ditemui.</div>'; return; }
  el.innerHTML = list.slice(0, 25).map(m => {
    const lv = m.history?.[0] ? `${m.history[0].date} (${m.history[0].room})` : 'Tiada rekod';
    return `<div class="local-row"><div class="local-row-title">${getMemberTier(m.spent)} <strong>${escapeHtml(m.name)}</strong> (${escapeHtml(m.phone)})<div style="font-size:0.69rem;color:var(--muted);">Mata: ${m.points} • Belanja: RM ${m.spent.toFixed(2)} • Akhir: ${escapeHtml(lv)}</div></div><button class="btn-sm ${m.id===activeMemberId?'btn-active':'btn-primary'}" onclick="selectActiveMember('${m.id}')">${m.id===activeMemberId?'✓ Aktif':'Pilih'}</button></div>`;
  }).join('');
}

let dnDiscount = 0;
function openDuitNowModal() {
  const b = computeBill(); dnDiscount = 0;
  document.getElementById('dn-room-info').textContent = `${eventName} • ${b.totalMins}m • ${playedLog.length} lagu`;
  const m = members.find(x => x.id === activeMemberId), redBox = document.getElementById('dn-member-redeem');
  if (m && m.points >= 100 && b.grandTotal >= 5) {
    redBox.style.display = 'block';
    redBox.innerHTML = `<label style="display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;"><input type="checkbox" id="chk-dn-redeem" onchange="updateDuitNowFinal()" /> Tebus 100 Mata (${escapeHtml(m.name)}) = <strong>Diskaun RM 5.00</strong></label>`;
  } else redBox.style.display = 'none';
  updateDuitNowFinal();
  const wrap = document.getElementById('dn-qr-wrap'); wrap.innerHTML = '';
  if (shopDuitNowImg) wrap.innerHTML = `<img src="${shopDuitNowImg}" alt="DuitNow QR" />`;
  else if (typeof QRCode !== 'undefined') new QRCode(wrap, { text: `DUITNOW-DEMO|${shopName}|${eventName}|RM:${b.grandTotal.toFixed(2)}`, width: 190, height: 190 });
  document.getElementById('duitnow-modal').classList.add('open');
}
function updateDuitNowFinal() {
  const b = computeBill(), chk = document.getElementById('chk-dn-redeem'); dnDiscount = (chk && chk.checked) ? 5 : 0;
  document.getElementById('dn-amount').textContent = `RM ${Math.max(0, b.grandTotal - dnDiscount).toFixed(2)}`;
}
function uploadShopDuitNowQr(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => { shopDuitNowImg = r.result; safeStorage.set('ktv_shop_dn_qr', shopDuitNowImg); openDuitNowModal(); showToast('✅ DuitNow QR disimpan!'); };
  r.readAsDataURL(file);
}
function confirmDuitNowPayment() {
  const b = computeBill(), finalAmt = Math.max(0, b.grandTotal - dnDiscount), m = members.find(x => x.id === activeMemberId);
  const rec = { id: 'INV' + Date.now().toString().slice(-6), date: new Date().toLocaleString('ms-MY'), day: new Date().toISOString().slice(0,10), room: eventName, member: m ? m.name : 'Tetamu', mins: b.totalMins, songs: playedLog.length, amount: finalAmt, discount: dnDiscount };
  salesLog.unshift(rec); if (salesLog.length > 200) salesLog.pop();
  safeStorage.set('ktv_sales_v10', JSON.stringify(salesLog));
  if (m) {
    if (dnDiscount > 0) m.points = Math.max(0, m.points - 100);
    m.points += Math.floor(finalAmt * 10); m.spent += finalAmt; m.visits += 1;
    m.history = m.history || []; m.history.unshift({ date: rec.date, room: eventName, amount: finalAmt, mins: b.totalMins });
    if (m.history.length > 20) m.history.pop();
    safeStorage.set('ktv_members_v10', JSON.stringify(members)); renderMembers(); updateActiveMemberBadge();
  }
  document.getElementById('duitnow-modal').classList.remove('open');
  if (roomStatus === 'IDLE' || roomStatus === 'ENDED') {
    const mins = bookedMins > 0 ? bookedMins : 60;
    sessionStartMs = Date.now(); bookedMins = mins; sessionEnd = sessionStartMs + mins * 60000;
    timeUpHandled = false; graceHandled = false; warn10Done = false; warn5Done = false;
    safeStorage.set('ktv_session_start', String(sessionStartMs)); safeStorage.set('ktv_session_end', String(sessionEnd)); safeStorage.set('ktv_booked_mins', String(bookedMins));
    setRoomStatus('ACTIVE'); sendToTv({ type: 'CLEAR_TIME_UP' }); sendToTv({ type: 'UNLOCK_LOBBY' });
  }
  renderAdminDashboard(); showToast(`✅ Bayaran RM ${finalAmt.toFixed(2)} disahkan — Bilik Dibuka!`);
}

function renderAdminDashboard() {
  const kpi = document.getElementById('admin-kpi-grid'), list = document.getElementById('sales-log-list');
  if (!kpi || !list) return;
  const today = new Date().toISOString().slice(0,10);
  const todaySum = salesLog.filter(s => s.day === today).reduce((a,b) => a + b.amount, 0);
  const totalSum = salesLog.reduce((a,b) => a + b.amount, 0);
  const activeRooms = rooms.filter(r => r.status === 'ACTIVE' || r.status === 'EXTEND').length;
  kpi.innerHTML = `<div class="kpi-card"><div class="kpi-val">RM ${todaySum.toFixed(2)}</div><div class="kpi-lbl">Hari Ini</div></div><div class="kpi-card"><div class="kpi-val">RM ${totalSum.toFixed(2)}</div><div class="kpi-lbl">Jumlah Jualan</div></div><div class="kpi-card"><div class="kpi-val">${activeRooms}/${rooms.length}</div><div class="kpi-lbl">Bilik Aktif</div></div><div class="kpi-card"><div class="kpi-val">${members.length}</div><div class="kpi-lbl">Ahli</div></div>`;
  if (!salesLog.length) { list.innerHTML = '<div class="empty-msg">Belum ada transaksi.</div>'; return; }
  list.innerHTML = salesLog.slice(0, 30).map(s => `<div class="local-row"><div class="local-row-title">${s.id} • ${escapeHtml(s.room)} (${escapeHtml(s.member)})<div style="font-size:0.68rem;color:var(--muted);">${s.date} • ${s.mins}m • ${s.songs} lagu</div></div><span class="status-pill online">RM ${s.amount.toFixed(2)}</span></div>`).join('');
}
function clearAdminSales() { salesLog = []; safeStorage.set('ktv_sales_v10', '[]'); renderAdminDashboard(); showToast('🗑️ Rekod jualan dipadam.'); }

// ==================== MIC 1 & 2, DELAY CALIBRATION, NOISE REDUCTION & RECORDING ====================
async function populateMicDevices() {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devs = await navigator.mediaDevices.enumerateDevices(), mics = devs.filter(d => d.kind === 'audioinput');
    const s1 = document.getElementById('sel-mic1-dev'), s2 = document.getElementById('sel-mic2-dev');
    if (s1 && mics.length) s1.innerHTML = mics.map((m, i) => `<option value="${m.deviceId}">${escapeHtml(m.label || 'Mic '+(i+1))}</option>`).join('');
    if (s2) s2.innerHTML = `<option value="none">Mic 2: Virtual/Tiada</option>` + mics.map((m, i) => `<option value="${m.deviceId}">${escapeHtml(m.label || 'Mic '+(i+1))}</option>`).join('');
  } catch {}
}

function buildImpulseResponse(ctx, secs = 1.4) {
  const len = ctx.sampleRate * secs, buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
  return buf;
}

async function toggleMicStudio() {
  const b1 = document.getElementById('btn-mic'), b2 = document.getElementById('btn-mic-studio');
  if (micStream) {
    if (mediaRec && mediaRec.state === 'recording') toggleVoiceRecording();
    micStream.getTracks().forEach(t => t.stop()); micStream = null;
    if (mic2Stream) { mic2Stream.getTracks().forEach(t => t.stop()); mic2Stream = null; }
    if (micCtx) { try { micCtx.close(); } catch {} micCtx = null; }
    b1?.classList.remove('btn-active'); b2?.classList.remove('btn-active'); renderSystemHealth(); showToast('🎙️ Mic 1 & 2 dimatikan.'); return;
  }
  try {
    const dev1 = document.getElementById('sel-mic1-dev')?.value;
    const c1 = (dev1 && dev1 !== 'default') ? { deviceId: { exact: dev1 }, echoCancellation: true, noiseSuppression: noiseRedEnabled, autoGainControl: noiseRedEnabled } : { echoCancellation: true, noiseSuppression: noiseRedEnabled, autoGainControl: noiseRedEnabled };
    micStream = await navigator.mediaDevices.getUserMedia({ audio: c1 });
    micCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = micCtx.createMediaStreamSource(micStream);

    micHpFilter = micCtx.createBiquadFilter(); micHpFilter.type = 'highpass'; micHpFilter.frequency.value = noiseRedEnabled ? 95 : 20;
    micVocalFilter = micCtx.createBiquadFilter(); micVocalFilter.type = 'peaking'; micVocalFilter.frequency.value = 2600; micVocalFilter.Q.value = 1.1; micVocalFilter.gain.value = vocalEnhEnabled ? 4.5 : 0;
    micComp = micCtx.createDynamicsCompressor();
    micDelayNode = micCtx.createDelay(0.5); micDelayNode.delayTime.value = micDelayMs / 1000;
    micGain = micCtx.createGain(); micGain.gain.value = micVol / 100;
    micDry = micCtx.createGain(); micDry.gain.value = 1;
    echoDelay = micCtx.createDelay(1.0); echoDelay.delayTime.value = 0.26;
    echoFb = micCtx.createGain(); echoFb.gain.value = 0.35; echoWet = micCtx.createGain();
    revNode = micCtx.createConvolver(); revNode.buffer = buildImpulseResponse(micCtx); revWet = micCtx.createGain();
    recDest = micCtx.createMediaStreamDestination();

    src.connect(micHpFilter); micHpFilter.connect(micVocalFilter); micVocalFilter.connect(micComp); micComp.connect(micDelayNode);
    const dev2 = document.getElementById('sel-mic2-dev')?.value;
    if (dev2 && dev2 !== 'none' && dev2 !== dev1) {
      try {
        mic2Stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: dev2 }, echoCancellation: true, noiseSuppression: noiseRedEnabled } });
        const src2 = micCtx.createMediaStreamSource(mic2Stream);
        mic2Gain = micCtx.createGain(); mic2Gain.gain.value = mic2Vol / 100;
        src2.connect(mic2Gain); mic2Gain.connect(micHpFilter);
      } catch {}
    }

    micDelayNode.connect(micDry); micDry.connect(micGain);
    micDelayNode.connect(echoDelay); echoDelay.connect(echoFb); echoFb.connect(echoDelay); echoDelay.connect(echoWet); echoWet.connect(micGain);
    micDelayNode.connect(revNode); revNode.connect(revWet); revWet.connect(micGain);
    micGain.connect(micCtx.destination); micGain.connect(recDest);
    updateMicDsp(); populateMicDevices();
    if (typeof populateAudioOutputs === 'function') populateAudioOutputs();
    const lat = Math.round(((micCtx.baseLatency || 0.01) + (micCtx.outputLatency || 0.01)) * 1000);
    if (document.getElementById('audio-latency-pill')) document.getElementById('audio-latency-pill').textContent = `Latency: ~${lat}ms`;
    renderSystemHealth();
    b1?.classList.add('btn-active'); b2?.classList.add('btn-active'); showToast(`🎙️ Studio Mic Aktif! (~${lat}ms)`);
  } catch { showToast('❌ Izin mikrofon ditolak atau tiada mic.'); }
}

function setMic2Volume(v) { mic2Vol = Number(v); if (mic2Gain) mic2Gain.gain.value = mic2Vol / 100; }
function updateMicCalibration() {
  micDelayMs = Number(document.getElementById('rng-mic-delay')?.value || 0);
  if (document.getElementById('lbl-mic-delay')) document.getElementById('lbl-mic-delay').textContent = micDelayMs + 'ms';
  if (micDelayNode) micDelayNode.delayTime.value = micDelayMs / 1000;
}
function toggleNoiseReduction() {
  noiseRedEnabled = !noiseRedEnabled;
  const b = document.getElementById('btn-noise-red');
  if (b) { b.textContent = `🛡️ Noise Reduction: ${noiseRedEnabled?'ON':'OFF'}`; b.classList.toggle('btn-active', noiseRedEnabled); }
  if (micHpFilter) micHpFilter.frequency.value = noiseRedEnabled ? 95 : 20;
  showToast(`🛡️ Noise Reduction: ${noiseRedEnabled?'ON':'OFF'}`);
}
function toggleVocalEnhance() {
  vocalEnhEnabled = !vocalEnhEnabled;
  const b = document.getElementById('btn-vocal-enh');
  if (b) { b.textContent = `✨ Vocal Enhance: ${vocalEnhEnabled?'ON':'OFF'}`; b.classList.toggle('btn-active', vocalEnhEnabled); }
  if (micVocalFilter) micVocalFilter.gain.value = vocalEnhEnabled ? 4.5 : 0;
  showToast(`✨ Vocal Enhancement: ${vocalEnhEnabled?'ON':'OFF'}`);
}
function applyEchoPreset(p) {
  const cfg = { off:{v:0,d:0.2}, room:{v:18,d:0.14}, ktv:{v:32,d:0.26}, concert:{v:55,d:0.38} }[p]; if (!cfg) return;
  if (document.getElementById('rng-echo')) document.getElementById('rng-echo').value = String(cfg.v);
  if (echoDelay) echoDelay.delayTime.value = cfg.d;
  updateMicDsp(); showToast(`🔁 Echo Preset: ${p.toUpperCase()}`);
}
function applyReverbPreset(p) {
  const val = { off:0, studio:22, hall:38, arena:65 }[p]; if (val === undefined) return;
  if (document.getElementById('rng-reverb')) document.getElementById('rng-reverb').value = String(val);
  updateMicDsp(); showToast(`🏛️ Reverb Preset: ${p.toUpperCase()}`);
}
function updateMicDsp() {
  const eVal = Number(document.getElementById('rng-echo')?.value || 0), rVal = Number(document.getElementById('rng-reverb')?.value || 0);
  if (document.getElementById('lbl-echo')) document.getElementById('lbl-echo').textContent = eVal + '%';
  if (document.getElementById('lbl-reverb')) document.getElementById('lbl-reverb').textContent = rVal + '%';
  if (echoWet) echoWet.gain.value = eVal / 100; if (revWet) revWet.gain.value = rVal / 100;
}

async function toggleVoiceRecording() {
  const btn = document.getElementById('btn-rec-start'), pill = document.getElementById('rec-timer-pill');
  if (mediaRec && mediaRec.state === 'recording') { mediaRec.stop(); clearInterval(recTimerIv); btn.textContent = '⏺️ Rekod'; btn.classList.remove('btn-active'); return; }
  if (!micStream) await toggleMicStudio();
  if (!recDest) return showToast('❌ Mic belum sedia.');
  recChunks = []; recSecs = 0; pill.textContent = '00:00';
  mediaRec = new MediaRecorder(recDest.stream);
  mediaRec.ondataavailable = e => { if (e.data.size > 0) recChunks.push(e.data); };
  mediaRec.onstop = () => {
    const blob = new Blob(recChunks, { type: 'audio/webm' }), url = URL.createObjectURL(blob);
    const row = document.createElement('div'); row.className = 'local-row';
    row.innerHTML = `<div class="local-row-title">🎙️ ${escapeHtml(currentSong?currentSong.title:'Vokal')} (${fmtTime(recSecs)})</div><audio controls src="${url}" style="height:28px;max-width:165px;"></audio><a class="btn-cyan btn-sm" href="${url}" download="Rakaman_KTV_${Date.now()}.webm" style="text-decoration:none;">⬇</a>`;
    document.getElementById('recordings-list').prepend(row); showToast('✅ Rakaman suara siap!');
  };
  mediaRec.start(); btn.textContent = '⏹️ Henti'; btn.classList.add('btn-active');
  recTimerIv = setInterval(() => { recSecs++; pill.textContent = fmtTime(recSecs); }, 1000);
}

// ==================== BACKUP & SERVICE WORKER ====================
function buildBackupString() { saveCurrentRoomSnapshot(); return JSON.stringify({ v:'10.2', date:new Date().toISOString(), rooms, songDb, members, salesLog, favorites, leaderboard }, null, 2); }
function exportFullBackup() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buildBackupString()], { type: 'application/json' })); a.download = `ChromeKTV_Backup_${new Date().toISOString().slice(0,10)}.json`; a.click(); }
function restoreFullBackup(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (Array.isArray(d.rooms)) { rooms = d.rooms; safeStorage.set('ktv_rooms_v10', JSON.stringify(rooms)); }
      if (Array.isArray(d.songDb)) { songDb = d.songDb; safeStorage.set('ktv_song_db_v10', JSON.stringify(songDb)); }
      if (Array.isArray(d.members)) { members = d.members; safeStorage.set('ktv_members_v10', JSON.stringify(members)); }
      if (Array.isArray(d.salesLog)) { salesLog = d.salesLog; safeStorage.set('ktv_sales_v10', JSON.stringify(salesLog)); }
      if (Array.isArray(d.favorites)) { favorites = d.favorites; safeStorage.set('ktv_favorites', JSON.stringify(favorites)); }
      if (d.leaderboard) { leaderboard = d.leaderboard; safeStorage.set('ktv_leaderboard', JSON.stringify(leaderboard)); }
      loadRoomIntoLiveState(rooms[0].key, false); renderMembers(); renderAdminDashboard(); renderFavorites(); renderLeaderboard(); showToast('♻️ Sistem dipulihkan!');
    } catch { showToast('❌ Fail backup tidak sah!'); }
  }; r.readAsText(file);
}
function initServiceWorker() {
  const st = document.getElementById('sw-update-status');
  if (!('serviceWorker' in navigator) || !IS_HTTP) { if (st) st.textContent = 'SW: Perlukan HTTPS'; return; }
  navigator.serviceWorker.register('./sw.js').then(reg => {
    swReg = reg; if (st) st.textContent = 'Status Offline/SW: Aktif (v10.2)'; renderSystemHealth();
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) { if (st) st.innerHTML = '🆕 Kemas kini tersedia!'; showToast('🆕 Kemas kini tersedia — Muat semula halaman!'); } });
    });
  }).catch(() => {});
}
function checkAppUpdate() { if (swReg) swReg.update().then(() => showToast('🔄 Semakan kemas kini selesai!')).catch(() => {}); else location.reload(); }