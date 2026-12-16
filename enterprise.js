window.__ktvEnterpriseReady = true;

let rooms = safeJson('ktv_rooms_v8', null);
let activeRoomKey = safeStorage.get('ktv_active_room_v8', 'vip1');
let songDb = safeJson('ktv_song_db_v8', []);
let members = safeJson('ktv_members_v8', []);
let salesLog = safeJson('ktv_sales_v8', []);
let activeMemberId = safeStorage.get('ktv_active_member_v8', '');
let shopDuitNowImg = safeStorage.get('ktv_shop_dn_qr', '');
let fairQueueMode = safeStorage.get('ktv_fair_q', '0') === '1';

// v9.0 SHOP BRANDING, PA SYSTEM, EQ, AUTO-BGM & SLEEP
let shopName = safeStorage.get('ktv_shop_name', 'CHROMEKTV VIP');
let shopWifi = safeStorage.get('ktv_shop_wifi', 'VIP_KTV / Pass: 12345678');
let shopPromo = safeStorage.get('ktv_shop_promo', '🎉 Happy Hour! Kombo Snek & Minuman hanya RM15!');
let bgmVol = Number(safeStorage.get('ktv_bgm_vol', '40'));
let autoBgmEnabled = safeStorage.get('ktv_auto_bgm', '0') === '1';
let eqPreset = safeStorage.get('ktv_eq_preset', 'normal');
let paActive = false, paRestoreTm = null, sleepEndMs = 0;

// STUDIO MIC DSP & RECORDING
let micDry = null, echoDelay = null, echoFb = null, echoWet = null, revNode = null, revWet = null;
let mediaRec = null, recChunks = [], recTimerIv = null, recSecs = 0, recDest = null;
let swReg = null;

function ensureDefaultRooms() {
  if (Array.isArray(rooms) && rooms.length) return;
  rooms = [
    { key:'vip1', peerId: roomId, name:'Bilik VIP 01', welcome:'Imbas QR untuk minta lagu!', status:'IDLE', start:0, end:0, booked:0, ext:0, rate:35, addons:[], queue:[], log:[], memberId:'' },
    { key:'vip2', peerId:'ktv-vip02-' + Math.random().toString(36).slice(2,6), name:'Bilik VIP 02', welcome:'Selamat Datang ke VIP 02!', status:'IDLE', start:0, end:0, booked:0, ext:0, rate:35, addons:[], queue:[], log:[], memberId:'' },
    { key:'dlx1', peerId:'ktv-dlx01-' + Math.random().toString(36).slice(2,6), name:'Bilik Deluxe 01', welcome:'Jom nyanyi sepuas hati!', status:'IDLE', start:0, end:0, booked:0, ext:0, rate:25, addons:[], queue:[], log:[], memberId:'' },
    { key:'fam1', peerId:'ktv-fam01-' + Math.random().toString(36).slice(2,6), name:'Bilik Family', welcome:'Karaoke Keluarga Ceria!', status:'IDLE', start:0, end:0, booked:0, ext:0, rate:40, addons:[], queue:[], log:[], memberId:'' }
  ];
  safeStorage.set('ktv_rooms_v8', JSON.stringify(rooms));
}

function initEnterpriseModule() {
  ensureDefaultRooms();
  loadRoomIntoLiveState(activeRoomKey, false);
  renderRoomSelector(); renderMultiRoomGrid(); renderMembers(); renderAdminDashboard(); renderRecommendations();
  document.getElementById('db-count').textContent = songDb.length;
  document.getElementById('btn-fair-queue')?.classList.toggle('btn-active', fairQueueMode);
  if (document.getElementById('inp-shop-name')) document.getElementById('inp-shop-name').value = shopName;
  if (document.getElementById('inp-shop-wifi')) document.getElementById('inp-shop-wifi').value = shopWifi;
  if (document.getElementById('inp-shop-promo')) document.getElementById('inp-shop-promo').value = shopPromo;
  if (document.getElementById('vol-bgm')) document.getElementById('vol-bgm').value = String(bgmVol);
  if (document.getElementById('lbl-bgm-vol')) document.getElementById('lbl-bgm-vol').textContent = bgmVol + '%';
  updateAutoBgmBtn(); setEqPreset(eqPreset, true);
  updateNetworkStatus();
  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);
  initServiceWorker();
  setInterval(() => { saveCurrentRoomSnapshot(); safeStorage.set('ktv_autobackup_v8', buildBackupString()); }, 90000);
}

function updateNetworkStatus() {
  const p = document.getElementById('net-status-pill'); if (!p) return;
  p.textContent = navigator.onLine ? '🟢 Online' : '🟠 Offline';
  p.className = navigator.onLine ? 'status-pill online' : 'status-pill extend';
}

// ==================== PA SYSTEM, DING-DONG, TTS & SHOP BRANDING ====================
async function togglePaTalkover() {
  paActive = !paActive;
  const b1 = document.getElementById('btn-pa-ptt'), b2 = document.getElementById('btn-pa-ptt2');
  b1?.classList.toggle('btn-active', paActive); b2?.classList.toggle('btn-active', paActive);
  if (paActive) {
    if (!micStream) await toggleMicStudio();
    fadeVolume(musicVol, Math.max(10, Math.round(musicVol * 0.15)), 180);
    const tgt = document.getElementById('pa-target')?.value === 'all' ? sendToAllTvs : sendToTv;
    tgt({ type: 'PA_BANNER', show: true, text: `📢 PA PENGUMUMAN LANGSUNG (${shopName})` });
    showToast('📢 PA Mic Talkover Aktif — Bercakap sekarang!');
  } else {
    fadeVolume(Math.max(10, Math.round(musicVol * 0.15)), musicVol, 220);
    sendToAllTvs({ type: 'PA_BANNER', show: false });
    showToast('📢 PA Talkover ditutup.');
  }
}

function playDingDong(volPct = 90) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), now = ctx.currentTime, v = Math.max(0.1, volPct / 100);
    [[659.25, 0], [523.25, 0.35]].forEach(([f, offset]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f, now + offset);
      g.gain.setValueAtTime(0.28 * v, now + offset); g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.85);
      o.connect(g); g.connect(ctx.destination); o.start(now + offset); o.stop(now + offset + 0.9);
    });
  } catch {}
}

function speakPaText(txt) {
  try {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(txt);
    const vs = window.speechSynthesis.getVoices();
    const pref = vs.find(v => /ms|id/i.test(v.lang)) || vs.find(v => /en/i.test(v.lang));
    if (pref) u.voice = pref;
    u.lang = pref?.lang || 'ms-MY'; u.rate = 0.96; u.pitch = 1.02;
    window.speechSynthesis.speak(u);
  } catch {}
}

function sendPaAnnouncement() {
  const inp = document.getElementById('pa-msg-input'), txt = inp?.value.trim();
  if (!txt) return showToast('Taip mesej pengumuman PA dahulu!');
  quickPaPreset(txt); inp.value = '';
}

function quickPaPreset(txt) {
  const allMode = document.getElementById('pa-target')?.value === 'all';
  const sender = allMode ? sendToAllTvs : sendToTv;
  fadeVolume(musicVol, Math.max(10, Math.round(musicVol * 0.18)), 200);
  if (!isTvConnected) playDingDong(sfxVol);
  sender({ type: 'PA_ANNOUNCE', text: txt, vol: sfxVol });
  setTimeout(() => speakPaText(txt), 550);
  showToast(`🔔 PA: "${txt}"`);
  clearTimeout(paRestoreTm);
  paRestoreTm = setTimeout(() => {
    fadeVolume(Math.max(10, Math.round(musicVol * 0.18)), musicVol, 300);
    sender({ type: 'PA_BANNER', show: false });
  }, 6500);
}

function saveShopBranding() {
  shopName = document.getElementById('inp-shop-name')?.value.trim() || 'CHROMEKTV VIP';
  shopWifi = document.getElementById('inp-shop-wifi')?.value.trim() || 'VIP_KTV';
  shopPromo = document.getElementById('inp-shop-promo')?.value.trim() || 'Selamat Berkaraoke!';
  safeStorage.set('ktv_shop_name', shopName); safeStorage.set('ktv_shop_wifi', shopWifi); safeStorage.set('ktv_shop_promo', shopPromo);
  syncTvStandbyData(); syncTvTicker(); showToast('✅ Info & Promosi Kedai disimpan!');
}

function setBgmVolume(v) {
  bgmVol = Number(v); safeStorage.set('ktv_bgm_vol', String(bgmVol));
  const lbl = document.getElementById('lbl-bgm-vol'); if (lbl) lbl.textContent = bgmVol + '%';
  if (currentSong?.isBgm) setMusicVolume(bgmVol);
}

function toggleAutoBgm() {
  autoBgmEnabled = !autoBgmEnabled; safeStorage.set('ktv_auto_bgm', autoBgmEnabled ? '1' : '0');
  updateAutoBgmBtn();
  if (autoBgmEnabled && !currentSong && !queue.length) tryStartAutoBgm();
  showToast(autoBgmEnabled ? '📻 Auto-BGM Aktif (Muzik latar bila giliran kosong)' : '📻 Auto-BGM Dimatikan');
}
function updateAutoBgmBtn() {
  const b = document.getElementById('btn-auto-bgm'); if (!b) return;
  b.textContent = `📻 Auto-BGM: ${autoBgmEnabled ? 'ON' : 'OFF'}`;
  b.classList.toggle('btn-active', autoBgmEnabled);
}
function tryStartAutoBgm() {
  if (!autoBgmEnabled || currentSong || queue.length) return false;
  const pool = [...favorites, ...songDb].filter(s => s.videoId || s.blobUrl);
  if (!pool.length) return false;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  startSong({ ...pick, isBgm: true, singer: 'BGM Lounge' });
  return true;
}

function setSleepTimer(mins) {
  const m = Number(mins); sleepEndMs = m > 0 ? Date.now() + m * 60000 : 0;
  const pill = document.getElementById('sleep-pill');
  if (pill) pill.textContent = m > 0 ? `🌙 Henti dalam ${m}m` : '';
  showToast(m > 0 ? `🌙 Sleep Timer: ${m} minit` : '🌙 Sleep Timer dimatikan');
}

// ==================== EQUALIZER PRESETS ====================
function setEqPreset(preset, silent = false) {
  eqPreset = preset; safeStorage.set('ktv_eq_preset', preset);
  ['normal','bass','vocal','club'].forEach(p => document.getElementById(`eq-${p}`)?.classList.toggle('btn-active', p === preset));
  applyEqGains(preset);
  if (isTvConnected) sendToTv({ type: 'SET_EQ', preset });
  if (!silent) { sendOsdToTv(`🎛️ EQ: ${preset.toUpperCase()}`); showToast(`🎛️ EQ: ${preset.toUpperCase()}`); }
}
function applyEqGains(preset) {
  if (!window.eqFilters) return;
  const map = { normal:[0,0,0], bass:[8,-1,2], vocal:[-3,6,3], club:[6,2,6] }[preset] || [0,0,0];
  window.eqFilters.low.gain.value = map[0];
  window.eqFilters.mid.gain.value = map[1];
  window.eqFilters.high.gain.value = map[2];
}

// ==================== MULTI-ROOM MANAGEMENT ====================
function saveCurrentRoomSnapshot() {
  if (!Array.isArray(rooms)) return;
  const r = rooms.find(x => x.key === activeRoomKey); if (!r) return;
  r.name = eventName; r.welcome = eventWelcome; r.status = roomStatus;
  r.start = sessionStartMs; r.end = sessionEnd; r.booked = bookedMins; r.ext = extendedMins;
  r.rate = hourlyRate; r.addons = addons; r.queue = queue.filter(s => s.source !== 'local');
  r.log = playedLog; r.memberId = activeMemberId; r.peerId = roomId;
  safeStorage.set('ktv_rooms_v8', JSON.stringify(rooms));
  renderMultiRoomGrid();
}
function loadRoomIntoLiveState(key, savePrev = true) {
  if (savePrev) saveCurrentRoomSnapshot();
  const r = rooms.find(x => x.key === key) || rooms[0]; if (!r) return;
  activeRoomKey = r.key; safeStorage.set('ktv_active_room_v8', activeRoomKey);
  roomId = r.peerId; safeStorage.set('ktv_room_id', roomId);
  eventName = r.name; eventWelcome = r.welcome; roomStatus = r.status;
  sessionStartMs = r.start || 0; sessionEnd = r.end || 0; bookedMins = r.booked || 0; extendedMins = r.ext || 0;
  hourlyRate = r.rate || 30; addons = r.addons || []; queue = r.queue || []; playedLog = r.log || [];
  activeMemberId = r.memberId || ''; safeStorage.set('ktv_active_member_v8', activeMemberId);

  document.getElementById('hdr-event-name').textContent = eventName;
  document.getElementById('inp-event-name').value = eventName;
  document.getElementById('inp-event-welcome').value = eventWelcome;
  document.getElementById('inp-hourly-rate').value = String(hourlyRate);
  updateRoomStatusUI(); updateActiveMemberBadge(); renderQueue(); renderPlayedLog(); renderAddons(); renderBillingSummary(); renderRoomSelector(); renderMultiRoomGrid();
}
function switchActiveRoom(key) {
  if (key === activeRoomKey) return;
  loadRoomIntoLiveState(key, true);
  if (IS_HTTP && typeof rebindHostPeer === 'function') rebindHostPeer();
  if (isTvConnected) { syncTvStandbyData(); syncTvTicker(); }
  showToast(`🏢 Bertukar ke ${eventName}`);
}
function createNewRoom() {
  const nm = prompt('Masukkan nama bilik baharu (cth: VIP 03):'); if (!nm || !nm.trim()) return;
  const key = 'rm' + Date.now().toString(36);
  rooms.push({ key, peerId: 'ktv-' + key, name: nm.trim(), welcome: 'Selamat berkaraoke!', status:'IDLE', start:0, end:0, booked:0, ext:0, rate:30, addons:[], queue:[], log:[], memberId:'' });
  safeStorage.set('ktv_rooms_v8', JSON.stringify(rooms));
  renderRoomSelector(); renderMultiRoomGrid(); showToast(`🏢 "${nm.trim()}" ditambah!`);
}
function renderRoomSelector() {
  const sel = document.getElementById('sel-active-room'); if (!sel) return;
  sel.innerHTML = rooms.map(r => `<option value="${r.key}" ${r.key===activeRoomKey?'selected':''}>🏢 ${escapeHtml(r.name)}</option>`).join('');
}
function renderMultiRoomGrid() {
  const g = document.getElementById('multiroom-grid'); if (!g) return;
  g.innerHTML = rooms.map(r => {
    const mins = (r.booked||0) + (r.ext||0), est = ((mins/60)*(r.rate||30)) + (r.addons||[]).reduce((a,b)=>a+b.price,0);
    return `<div class="room-card ${r.key===activeRoomKey?'active':''}">
      <div style="display:flex;justify-content:space-between;align-items:center;"><strong>${escapeHtml(r.name)}</strong><span class="status-pill ${r.status==='ACTIVE'?'online':r.status==='EXTEND'?'extend':r.status==='ENDED'?'warn':''}">${r.status}</span></div>
      <div style="font-size:0.74rem;color:var(--muted);">Giliran: ${(r.queue||[]).length} • Bil: <strong>RM ${est.toFixed(2)}</strong></div>
      <button class="btn-sm ${r.key===activeRoomKey?'btn-cyan':'btn-primary'}" onclick="switchActiveRoom('${r.key}')">${r.key===activeRoomKey?'✓ Aktif':'Buka Bilik'}</button>
    </div>`;
  }).join('');
}

// ==================== SONG DATABASE & RECOMMENDATIONS ====================
function addSongsToDatabase(items) {
  let changed = false;
  (items || []).forEach(it => {
    if (!songDb.some(x => (x.videoId && x.videoId === it.videoId) || x.title.toLowerCase() === it.title.toLowerCase())) {
      songDb.unshift({ source: it.source || 'youtube', videoId: it.videoId || '', title: it.title, channel: it.channel || '', thumb: it.thumb || '', durSec: it.durSec || 240, genre: searchFilter || 'asal' });
      changed = true;
    }
  });
  if (songDb.length > 1500) songDb = songDb.slice(0, 1500);
  if (changed) { safeStorage.set('ktv_song_db_v8', JSON.stringify(songDb)); const el = document.getElementById('db-count'); if (el) el.textContent = songDb.length; renderRecommendations(); }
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
      else {
        String(r.result).split(/\r?\n/).slice(1).forEach(line => {
          const cols = line.split(',').map(c => c.trim());
          if (cols[0] && cols[3]) { const vid = extractVideoId(cols[3]); if (vid) imported.push({ source:'youtube', videoId:vid, title:cols[0], channel:cols[1]||'Katalog', genre:cols[2]||'karaoke', durSec:240, thumb:`https://i.ytimg.com/vi/${vid}/mqdefault.jpg` }); }
        });
      }
      addSongsToDatabase(imported); showToast(`📚 ${imported.length} lagu diproses ke Katalog!`);
    } catch { showToast('❌ Format CSV/JSON katalog tidak sah!'); }
  }; r.readAsText(file);
}
function renderRecommendations() {
  const el = document.getElementById('rec-list'); if (!el) return;
  const pool = [...favorites, ...songDb].filter((v, i, a) => v.videoId && a.findIndex(x => x.videoId === v.videoId) === i);
  if (!pool.length) { el.innerHTML = '<span style="font-size:0.76rem;color:var(--muted);">Cari lagu sekali untuk cadangan automatik.</span>'; return; }
  const picks = pool.sort(() => 0.5 - Math.random()).slice(0, 5); el.innerHTML = '';
  picks.forEach(s => {
    const b = document.createElement('button'); b.className = 'btn-sm';
    b.textContent = `✨ ${s.title.slice(0, 24)}${s.title.length > 24 ? '…' : ''}`;
    b.onclick = () => addToQueue({ ...s, singer: document.getElementById('host-singer').value.trim() }, false);
    el.appendChild(b);
  });
}

function toggleFairQueue() {
  fairQueueMode = !fairQueueMode; safeStorage.set('ktv_fair_q', fairQueueMode ? '1' : '0');
  document.getElementById('btn-fair-queue')?.classList.toggle('active-circ', fairQueueMode);
  if (fairQueueMode) { applyFairQueueOrder(); saveAndRenderQueue(); syncTvTicker(); }
  showToast(fairQueueMode ? '⚖️ Smart Fair Queue Aktif!' : '⚖️ Giliran biasa.');
}
function applyFairQueueOrder() {
  if (!fairQueueMode || queue.length < 3) return;
  const vips = queue.filter(s => s.isVip), norm = queue.filter(s => !s.isVip), buckets = {};
  norm.forEach(s => { const k = (s.singer || 'Tetamu').toLowerCase(); (buckets[k] = buckets[k] || []).push(s); });
  const out = [], keys = Object.keys(buckets);
  while (keys.some(k => buckets[k].length)) { keys.forEach(k => { if (buckets[k].length) out.push(buckets[k].shift()); }); }
  queue = [...vips, ...out];
}

// ==================== MEMBERSHIP, DUITNOW QR & ADMIN ====================
function registerMember() {
  const ph = document.getElementById('mem-phone').value.trim(), nm = document.getElementById('mem-name').value.trim();
  if (!ph || !nm) return showToast('Isi No. Telefon dan Nama!');
  if (members.some(m => m.phone === ph)) return showToast('⚠️ No. Telefon sudah berdaftar!');
  const m = { id: 'M' + Date.now().toString(36).toUpperCase(), phone: ph, name: nm, points: 50, spent: 0, visits: 0, history: [] };
  members.unshift(m); safeStorage.set('ktv_members_v8', JSON.stringify(members));
  document.getElementById('mem-phone').value = ''; document.getElementById('mem-name').value = '';
  renderMembers(); selectActiveMember(m.id); showToast(`🪪 Ahli "${nm}" didaftar (+50 mata)!`);
}
function getMemberTier(spent) { return spent >= 500 ? '💎 Platinum' : spent >= 200 ? '🥇 Gold' : '🥈 Silver'; }
function selectActiveMember(id) {
  activeMemberId = id; safeStorage.set('ktv_active_member_v8', id);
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
  r.onload = () => { shopDuitNowImg = r.result; safeStorage.set('ktv_shop_dn_qr', shopDuitNowImg); openDuitNowModal(); showToast('✅ DuitNow QR kedai disimpan!'); };
  r.readAsDataURL(file);
}
function confirmDuitNowPayment() {
  const b = computeBill(), finalAmt = Math.max(0, b.grandTotal - dnDiscount), m = members.find(x => x.id === activeMemberId);
  const rec = { id: 'INV' + Date.now().toString().slice(-6), date: new Date().toLocaleString('ms-MY'), day: new Date().toISOString().slice(0,10), room: eventName, member: m ? m.name : 'Tetamu', mins: b.totalMins, songs: playedLog.length, amount: finalAmt, discount: dnDiscount };
  salesLog.unshift(rec); if (salesLog.length > 200) salesLog.pop();
  safeStorage.set('ktv_sales_v8', JSON.stringify(salesLog));
  if (m) {
    if (dnDiscount > 0) m.points = Math.max(0, m.points - 100);
    m.points += Math.floor(finalAmt * 10); m.spent += finalAmt; m.visits += 1;
    m.history = m.history || []; m.history.unshift({ date: rec.date, room: eventName, amount: finalAmt, mins: b.totalMins });
    if (m.history.length > 20) m.history.pop();
    safeStorage.set('ktv_members_v8', JSON.stringify(members)); renderMembers(); updateActiveMemberBadge();
  }
  document.getElementById('duitnow-modal').classList.remove('open');
  renderAdminDashboard(); showToast(`✅ Bayaran RM ${finalAmt.toFixed(2)} disahkan!`);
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
function clearAdminSales() { salesLog = []; safeStorage.set('ktv_sales_v8', '[]'); renderAdminDashboard(); showToast('🗑️ Rekod jualan dipadam.'); }

// ==================== MIC DSP & RECORDING ====================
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
    if (micCtx) { try { micCtx.close(); } catch {} micCtx = null; }
    b1?.classList.remove('btn-active'); b2?.classList.remove('btn-active'); showToast('🎙️ Mic dimatikan.'); return;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    micCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = micCtx.createMediaStreamSource(micStream);
    micGain = micCtx.createGain(); micGain.gain.value = micVol / 100;
    micDry = micCtx.createGain(); micDry.gain.value = 1;
    echoDelay = micCtx.createDelay(1.0); echoDelay.delayTime.value = 0.26;
    echoFb = micCtx.createGain(); echoFb.gain.value = 0.35; echoWet = micCtx.createGain();
    revNode = micCtx.createConvolver(); revNode.buffer = buildImpulseResponse(micCtx); revWet = micCtx.createGain();
    recDest = micCtx.createMediaStreamDestination();
    src.connect(micDry); micDry.connect(micGain);
    src.connect(echoDelay); echoDelay.connect(echoFb); echoFb.connect(echoDelay); echoDelay.connect(echoWet); echoWet.connect(micGain);
    src.connect(revNode); revNode.connect(revWet); revWet.connect(micGain);
    micGain.connect(micCtx.destination); micGain.connect(recDest);
    updateMicDsp(); b1?.classList.add('btn-active'); b2?.classList.add('btn-active'); showToast('🎙️ Studio Mic (Echo & Reverb) Aktif!');
  } catch { showToast('❌ Izin mikrofon ditolak atau tiada mic.'); }
}
function updateMicDsp() {
  const eVal = Number(document.getElementById('rng-echo')?.value || 0), rVal = Number(document.getElementById('rng-reverb')?.value || 0);
  if (document.getElementById('lbl-echo')) document.getElementById('lbl-echo').textContent = eVal + '%';
  if (document.getElementById('lbl-reverb')) document.getElementById('lbl-reverb').textContent = rVal + '%';
  if (echoWet) echoWet.gain.value = eVal / 100; if (revWet) revWet.gain.value = rVal / 100;
}
async function toggleVoiceRecording() {
  const btn = document.getElementById('btn-rec-start'), pill = document.getElementById('rec-timer-pill');
  if (mediaRec && mediaRec.state === 'recording') { mediaRec.stop(); clearInterval(recTimerIv); btn.textContent = '⏺️ Rekod Suara'; btn.classList.remove('btn-active'); return; }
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
function buildBackupString() { saveCurrentRoomSnapshot(); return JSON.stringify({ v:'9.0', date:new Date().toISOString(), rooms, songDb, members, salesLog, favorites, leaderboard }, null, 2); }
function exportFullBackup() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buildBackupString()], { type: 'application/json' })); a.download = `ChromeKTV_Backup_${new Date().toISOString().slice(0,10)}.json`; a.click(); }
function restoreFullBackup(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (Array.isArray(d.rooms)) { rooms = d.rooms; safeStorage.set('ktv_rooms_v8', JSON.stringify(rooms)); }
      if (Array.isArray(d.songDb)) { songDb = d.songDb; safeStorage.set('ktv_song_db_v8', JSON.stringify(songDb)); }
      if (Array.isArray(d.members)) { members = d.members; safeStorage.set('ktv_members_v8', JSON.stringify(members)); }
      if (Array.isArray(d.salesLog)) { salesLog = d.salesLog; safeStorage.set('ktv_sales_v8', JSON.stringify(salesLog)); }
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
    swReg = reg; if (st) st.textContent = 'Status Offline/SW: Aktif (v9.0)';
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) { if (st) st.innerHTML = '🆕 Kemas kini tersedia!'; showToast('🆕 Kemas kini tersedia — Muat semula halaman!'); } });
    });
  }).catch(() => {});
}
function checkAppUpdate() { if (swReg) swReg.update().then(() => showToast('🔄 Semakan kemas kini selesai!')).catch(() => {}); else location.reload(); }