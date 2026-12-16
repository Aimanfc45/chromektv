window.__ktvBooted = true;
const DEFAULT_YT_API_KEY = 'AIzaSyDUznSE7aFbggU6kXuFLA1rW3rhIYsz6XQ';

const safeStorage = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
function safeJson(k, fb) { try { const r = safeStorage.get(k, ''); return r ? JSON.parse(r) : fb; } catch { return fb; } }
let channel = { postMessage: () => {}, onmessage: null };
try { if ('BroadcastChannel' in window && location.protocol.startsWith('http')) channel = new BroadcastChannel('chromektv_pro_v72'); } catch {}

const params = new URLSearchParams(location.search);
const IS_TV_MODE = params.get('mode') === 'tv';
const TV_WIRELESS_ROOM = params.get('room');
const REMOTE_ROOM_ID = params.get('remote');
const IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';

try {
  const iconUri = document.getElementById('app-favicon').href;
  const manifest = {
    name: 'ChromeKTV PRO v7.2', short_name: 'ChromeKTV', start_url: location.pathname || '/', display: 'standalone',
    background_color: '#05070e', theme_color: '#05070e',
    icons: [{ src: iconUri, sizes: '192x192', type: 'image/svg+xml' }, { src: iconUri, sizes: '512x512', type: 'image/svg+xml' }]
  };
  document.getElementById('pwa-manifest').href = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
} catch {}

let ytReady = false, localPlayer = null, tvPlayer = null, tvWindow = null, isTvConnected = false;
let isMuted = false, isPaused = false, isSeeking = false, enableScore = true, autoDim = true, dynAccent = true, duetMode = false;
let musicVol = 100, sfxVol = 85, micVol = 80, duckTimer = null, playbackRate = 1, pitchSemi = 0;
let ytQuality = safeStorage.get('ktv_yt_quality', 'hd720');
let searchFilter = 'karaoke', currentAudioMode = 'stereo', audioRouter = null, analyserNode = null;
let micStream = null, micCtx = null, micGain = null;
let loopA = null, loopB = null, activeTab = 'yt', dragIdx = null, visRunning = false;
let introOffsetSec = Number(safeStorage.get('ktv_intro_sec', '0'));
let outroCutSec = Number(safeStorage.get('ktv_outro_sec', '0'));
let bufferCountdownSec = Number(safeStorage.get('ktv_buf_sec', '5'));
let outroTriggered = false, preloadedSongKey = '';

let currentSong = null;
let queue = safeJson('ktv_queue', []), favorites = safeJson('ktv_favorites', []), leaderboard = safeJson('ktv_leaderboard', {});
let playedLog = safeJson('ktv_played_log', []);
let customApiKey = safeStorage.get('ktv_yt_api_key', ''), hostPin = safeStorage.get('ktv_host_pin', '1234');
let searchCache = safeJson('ktv_search_cache', {}), localLibrary = [];

let eventName = safeStorage.get('ktv_event_name', 'Bilik VIP 01 • Majlis Karaoke');
let eventWelcome = safeStorage.get('ktv_event_welcome', 'Imbas Kod QR untuk meminta lagu kegemaran anda!');
let roomStatus = safeStorage.get('ktv_room_status', 'IDLE');
let sessionStartMs = Number(safeStorage.get('ktv_session_start', '0'));
let sessionEnd = Number(safeStorage.get('ktv_session_end', '0'));
let bookedMins = Number(safeStorage.get('ktv_booked_mins', '0'));
let extendedMins = Number(safeStorage.get('ktv_extended_mins', '0'));
let hourlyRate = Number(safeStorage.get('ktv_hourly_rate', '30'));
let addons = safeJson('ktv_addons', []);
let maxSongsPerGuest = Number(safeStorage.get('ktv_guest_limit', '2'));
let tickerMode = safeStorage.get('ktv_ticker_mode', 'both');
let tickerVisible = safeStorage.get('ktv_ticker_vis', '1') !== '0';
let customTickerNote = '';
let warn10Done = false, warn5Done = false, timeUpHandled = false;
let currentTheme = safeStorage.get('ktv_theme', 'neon');

let roomId = safeStorage.get('ktv_room_id', '') || ('ktv-' + Math.random().toString(36).slice(2, 8));
safeStorage.set('ktv_room_id', roomId);
let hostPeer = null, remoteConns = [], tvConns = [], tvWirelessPeer = null, tvWirelessConn = null;
let guestPeer = null, guestConn = null, lastRemQueue = [];
let pinEntry = '', pinCallback = null, pinHardLock = false, autoNextTimer = null, autoNextRemain = 0, lastTvProgress = { cur: 0, dur: 0 };

function getApiKey() { return (customApiKey && customApiKey.trim()) || DEFAULT_YT_API_KEY; }
function setSfxVolume(val) { sfxVol = Number(val); }
function setIntroOffset(val) { introOffsetSec = Number(val); safeStorage.set('ktv_intro_sec', val); }
function setOutroCut(val) { outroCutSec = Number(val); safeStorage.set('ktv_outro_sec', val); }
function setGuestSongLimit(val) { maxSongsPerGuest = Number(val); safeStorage.set('ktv_guest_limit', val); showToast(maxSongsPerGuest ? `📱 Had tetamu: ${maxSongsPerGuest} lagu.` : '📱 Had tetamu: Tanpa Had.'); }
function onRemoteSingerInput(val) { safeStorage.set('ktv_rem_singer', val); renderRemoteQueue(lastRemQueue); }

function setYtQuality(q) {
  ytQuality = q; safeStorage.set('ktv_yt_quality', q);
  if (isTvConnected) sendToTv({ type: 'SET_QUALITY', quality: q });
  else if (localPlayer?.setPlaybackQuality) try { localPlayer.setPlaybackQuality(q); } catch {}
  showToast(`⚡ Kualiti video: ${q === 'hd720' ? '720p HD' : '480p'}`);
}

function sendToTv(payload) {
  channel.postMessage(payload);
  tvConns.forEach(c => { if (c.open) c.send(payload); });
}

function runOpeningChecks() {
  setTimeout(() => document.getElementById('chk-audio').classList.add('ready'), 250);
  setTimeout(() => { const p = document.getElementById('chk-api'); p.textContent = getApiKey() ? '🔍 API Ready ✓' : '🔍 Offline ✓'; p.classList.add('ready'); }, 600);
  setTimeout(() => document.getElementById('chk-sync').classList.add('ready'), 950);
}
window.dismissOpening = function(chime = false) {
  const sp = document.getElementById('opening-splash'); if (!sp || sp.classList.contains('hide')) return;
  if (chime) playChime([440, 554.37, 659.25, 880], 0.08);
  sp.classList.add('hide'); setTimeout(() => sp.style.display = 'none', 500);
};
function replayOpening() { document.getElementById('settings-modal').classList.remove('open'); const sp = document.getElementById('opening-splash'); sp.style.display = 'flex'; sp.classList.remove('hide'); setTimeout(() => dismissOpening(false), 2200); }

function bootApp() {
  applyTheme(currentTheme);
  if (!IS_HTTP) { document.getElementById('protocol-alert').style.display = 'block'; document.getElementById('proto-name').textContent = location.protocol; }
  if (REMOTE_ROOM_ID) {
    document.getElementById('opening-splash').style.display = 'none';
    document.getElementById('remote-view').style.display = 'block';
    waitForPeer(() => initGuestRemote(REMOTE_ROOM_ID));
  } else {
    runOpeningChecks(); setTimeout(() => dismissOpening(false), 2300);
    if (IS_TV_MODE) {
      document.body.classList.add('tv-mode'); document.getElementById('tv-view').style.display = 'block'; setupTvMode();
      if (TV_WIRELESS_ROOM && IS_HTTP) waitForPeer(() => initWirelessTvClient(TV_WIRELESS_ROOM));
    } else {
      document.getElementById('controller-view').style.display = 'block'; initHostUI();
      if (IS_HTTP) waitForPeer(initHostPeer);
    }
    if (window.YT && window.YT.Player && !ytReady) onYouTubeIframeAPIReady();
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootApp); else bootApp();
function waitForPeer(cb, t = 0) { if (typeof Peer !== 'undefined') return cb(); if (t < 30) setTimeout(() => waitForPeer(cb, t + 1), 500); }

function initHostUI() {
  document.getElementById('hdr-event-name').textContent = eventName;
  document.getElementById('inp-event-name').value = eventName;
  document.getElementById('inp-event-welcome').value = eventWelcome;
  document.getElementById('inp-hourly-rate').value = String(hourlyRate);
  document.getElementById('inp-guest-limit').value = String(maxSongsPerGuest);
  document.getElementById('inp-buffer-sec').value = String(bufferCountdownSec);
  document.getElementById('sel-ticker-mode').value = tickerMode;
  document.getElementById('sel-yt-quality').value = ytQuality;
  updateTickerControlsUI(); updateRoomStatusUI(); renderQueue(); renderFavorites(); renderLeaderboard(); renderPlayedLog(); renderAddons(); renderBillingSummary();
  setupSeekbar(); startHostClockTimer();
  document.addEventListener('keydown', handleHostShortcuts);
  try { new IntersectionObserver(ents => updateMiniPlayerVisibility(!ents[0].isIntersecting), { threshold: 0.1 }).observe(document.getElementById('player-stage')); } catch {}
}

function handleHostShortcuts(e) {
  if (['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName) || document.getElementById('pin-modal').classList.contains('open')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlayPause(); }
  else if (e.key.toLowerCase() === 'n') playNextInQueue(true);
  else if (e.key.toLowerCase() === 'm') toggleMute();
  else if (e.key.toLowerCase() === 't') toggleTvTicker();
  else if (e.key.toLowerCase() === 'f') toggleStageMode();
  else if (e.code === 'ArrowUp') { e.preventDefault(); const v = Math.min(100, musicVol + 5); document.getElementById('vol-music').value = v; setMusicVolume(v); showToast(`🔊 Volume: ${v}%`); }
  else if (e.code === 'ArrowDown') { e.preventDefault(); const v = Math.max(0, musicVol - 5); document.getElementById('vol-music').value = v; setMusicVolume(v); showToast(`🔉 Volume: ${v}%`); }
  else if (['1','2','3','4'].includes(e.key)) triggerSfx({'1':'applause','2':'cheer','3':'drum','4':'airhorn'}[e.key]);
}

// SINGLE YOUTUBE PLAYER INSTANCE (NO IFRAME RELOAD)
window.onYouTubeIframeAPIReady = function() {
  if (REMOTE_ROOM_ID || ytReady) return; ytReady = true;
  const pVars = { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1 };
  if (IS_HTTP) pVars.origin = location.origin;
  const patchRef = p => { try { const ifr = p.getIframe(); if (ifr) ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin'); } catch {} };

  if (IS_TV_MODE) {
    tvPlayer = new YT.Player('tv-player', { height: '100%', width: '100%', playerVars: pVars, events: {
      onReady: e => { patchRef(e.target); sendTvEventToHost({ type: 'TV_READY' }); },
      onStateChange: e => {
        if (e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING) {
          if (e.target.setPlaybackQuality) try { e.target.setPlaybackQuality(ytQuality); } catch {}
        }
        if (e.data === YT.PlayerState.ENDED) sendTvEventToHost({ type: 'TV_NATURAL_END' });
      },
      onError: e => sendTvEventToHost({ type: 'VIDEO_ERROR', code: e.data })
    }});
  } else {
    localPlayer = new YT.Player('local-player', { height: '100%', width: '100%', playerVars: pVars, events: {
      onReady: e => patchRef(e.target),
      onStateChange: e => {
        if (e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING) {
          if (e.target.setPlaybackQuality) try { e.target.setPlaybackQuality(ytQuality); } catch {}
        }
        if (!isTvConnected && e.data === YT.PlayerState.ENDED) handleLocalNaturalEnd();
      },
      onError: e => { if (!isTvConnected) handleVideoError(e.data); }
    }});
  }
};

// PIN & SECURITY
function openHostAction(fn) {
  pinHardLock = false; document.getElementById('pin-modal-title').textContent = '🔒 Pengesahan PIN Hos';
  document.getElementById('pin-modal-desc').textContent = 'Masukkan PIN Hos untuk akses tetapan/tindakan ini.';
  document.getElementById('pin-cancel-btn').style.display = 'inline-flex'; pinCallback = fn; pinClear();
  document.getElementById('pin-modal').classList.add('open');
}
function lockHostScreen() {
  pinHardLock = true; document.getElementById('pin-modal-title').textContent = '🔐 Skrin Hos Dikunci';
  document.getElementById('pin-modal-desc').textContent = 'Masukkan PIN Hos untuk membuka semula papan kawalan.';
  document.getElementById('pin-cancel-btn').style.display = 'none'; pinCallback = () => showToast('🔓 Papan kawalan dibuka!');
  pinClear(); document.getElementById('pin-modal').classList.add('open');
}
function pinKey(d) { if (pinEntry.length < 6) { pinEntry += d; updatePinDots(); } }
function pinClear() { pinEntry = ''; updatePinDots(); }
function updatePinDots() { document.getElementById('pin-dots').textContent = pinEntry ? '•'.repeat(pinEntry.length) : '----'; }
function pinSubmit() { if (pinEntry === hostPin) { const cb = pinCallback; closePinModal(); if (cb) cb(); } else { pinClear(); showToast('❌ PIN Hos tidak sah!'); } }
function closePinModal() { if (!pinHardLock || pinEntry === hostPin) document.getElementById('pin-modal').classList.remove('open'); }

// TICKER MODES & SMART CONTENT
function setTickerMode(mode) { tickerMode = mode; safeStorage.set('ktv_ticker_mode', mode); document.getElementById('sel-ticker-mode').value = mode; updateTickerControlsUI(); syncTvTicker(); }
function toggleTvTicker() {
  tickerVisible = !tickerVisible; safeStorage.set('ktv_ticker_vis', tickerVisible ? '1' : '0');
  updateTickerControlsUI(); sendToTv({ type: 'SET_TICKER_VIS', visible: tickerVisible });
  showToast(tickerVisible ? '👁️ Ticker TV Dipaparkan' : '🙈 Ticker TV Disembunyikan');
}
function updateTickerControlsUI() {
  ['both','upcoming','billing'].forEach(m => document.getElementById(`tkm-${m}`)?.classList.toggle('btn-active', m === tickerMode));
  const btn = document.getElementById('btn-ticker-vis');
  if (btn) { btn.classList.toggle('btn-active', tickerVisible); btn.textContent = tickerVisible ? '👁️ Ticker' : '🙈 Ticker'; }
}

function buildSmartTickerText() {
  let upStr = '';
  if (queue.length > 0) {
    const nxt = `⏭ SETERUSNYA: ${queue[0].title} (🎤 ${queue[0].singer2 ? queue[0].singer+' & '+queue[0].singer2 : (queue[0].singer || 'Penyanyi')})`;
    const more = queue.slice(1, 3).map((s, i) => `${i + 2}. ${s.title} (${s.singer || 'Penyanyi'})`).join('  |  ');
    upStr = more ? `${nxt}   •   GILIRAN BERIKUTNYA: ${more}` : nxt;
  } else {
    upStr = `🎤 GILIRAN KOSONG — Imbas Kod QR di skrin atau maklumkan hos untuk meminta lagu kegemaran anda!`;
  }
  const b = computeBill();
  const endStr = sessionEnd ? new Date(sessionEnd).toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' }) : 'Tanpa Had';
  const billStr = `🧾 BIL SEMASA: RM ${b.grandTotal.toFixed(2)} (Sesi RM${b.baseCharge.toFixed(2)} + Tambah ${extendedMins}m RM${b.extCharge.toFixed(2)} + Add-on RM${b.addonCharge.toFixed(2)})  •  ⏰ TAMAT: ${endStr}`;
  const noteStr = customTickerNote ? `  ✦  📢 ${customTickerNote}` : '';
  if (tickerMode === 'upcoming') return `${upStr}${noteStr}`;
  if (tickerMode === 'billing') return `${billStr}${noteStr}`;
  return `${upStr}   ✦   ${billStr}${noteStr}`;
}
function syncTvTicker() { sendToTv({ type: 'TICKER_UPDATE', text: buildSmartTickerText(), mode: tickerMode, visible: tickerVisible }); }

// ROOM STATUS, SESSION TIMER & BILLING
function setRoomStatus(st) { roomStatus = st; safeStorage.set('ktv_room_status', st); updateRoomStatusUI(); syncTvStandbyData(); syncTvTicker(); broadcastStateToRemotes(); }
function updateRoomStatusUI() {
  const pill = document.getElementById('room-status-pill'); if (!pill) return;
  const cfg = { IDLE:{txt:'⚪ Idle / Standby',cls:'status-pill'}, ACTIVE:{txt:'🟢 Active Session',cls:'status-pill online'}, EXTEND:{txt:'🟡 Extend Time',cls:'status-pill extend'}, ENDED:{txt:'🔴 Session Ended',cls:'status-pill warn'} }[roomStatus] || {txt:'⚪ Idle',cls:'status-pill'};
  pill.textContent = cfg.txt; pill.className = cfg.cls;
}

function startOrUpdateSession() {
  eventName = document.getElementById('inp-event-name').value.trim() || 'Bilik VIP 01';
  eventWelcome = document.getElementById('inp-event-welcome').value.trim() || 'Imbas Kod QR untuk meminta lagu!';
  safeStorage.set('ktv_event_name', eventName); safeStorage.set('ktv_event_welcome', eventWelcome);
  document.getElementById('hdr-event-name').textContent = eventName;
  const mins = Number(document.getElementById('inp-timer-mins').value);
  sessionStartMs = Date.now(); bookedMins = mins; extendedMins = 0; warn10Done = false; warn5Done = false; timeUpHandled = false;
  sessionEnd = mins > 0 ? Date.now() + mins * 60000 : 0;
  safeStorage.set('ktv_session_start', String(sessionStartMs)); safeStorage.set('ktv_session_end', String(sessionEnd));
  safeStorage.set('ktv_booked_mins', String(bookedMins)); safeStorage.set('ktv_extended_mins', '0');
  setRoomStatus('ACTIVE'); sendToTv({ type: 'CLEAR_TIME_UP' }); renderBillingSummary(); showToast(`▶ Sesi "${eventName}" dimulakan!`);
}

function extendSession(mins) {
  const base = (sessionEnd && sessionEnd > Date.now()) ? sessionEnd : Date.now();
  sessionEnd = base + mins * 60000; if (!sessionStartMs) sessionStartMs = Date.now();
  extendedMins += mins; warn10Done = false; warn5Done = false; timeUpHandled = false;
  safeStorage.set('ktv_session_start', String(sessionStartMs)); safeStorage.set('ktv_session_end', String(sessionEnd)); safeStorage.set('ktv_extended_mins', String(extendedMins));
  setRoomStatus('EXTEND'); sendToTv({ type: 'CLEAR_TIME_UP' }); renderBillingSummary(); showToast(`⏱️ Masa ditambah +${mins} minit!`);
}

function resetFullSession() {
  queue = []; leaderboard = {}; playedLog = []; addons = []; currentSong = null; customTickerNote = '';
  sessionStartMs = 0; sessionEnd = 0; bookedMins = 0; extendedMins = 0; warn10Done = false; warn5Done = false; timeUpHandled = false;
  ['ktv_queue','ktv_leaderboard','ktv_played_log','ktv_addons'].forEach(k => safeStorage.set(k, k === 'ktv_leaderboard' ? '{}' : '[]'));
  ['ktv_session_start','ktv_session_end','ktv_booked_mins','ktv_extended_mins'].forEach(k => safeStorage.set(k, '0'));
  setRoomStatus('IDLE'); renderQueue(); renderLeaderboard(); renderPlayedLog(); renderAddons(); renderBillingSummary();
  playNextInQueue(); sendToTv({ type: 'CLEAR_TIME_UP' }); showToast('🔄 Sesi bilik baharu ditetapkan semula!');
}

function triggerTimeUpMode() {
  if (timeUpHandled) return; timeUpHandled = true;
  setRoomStatus('ENDED'); playChime([523, 440, 349], 0.14);
  showToast('⏰ Masa Sesi Bilik Tamat! Audio dipudarkan.');
  fadeVolume(musicVol, 0, 1100, () => {
    if (isTvConnected) { sendToTv({ type: 'CMD', action: 'pause' }); sendToTv({ type: 'TIME_UP', eventName }); }
    else execCmdOnElement('pause', 'local');
  });
}

function startHostClockTimer() {
  setInterval(() => {
    if (isTvConnected && !tvConns.length && tvWindow?.closed) setTvDisconnected();
    const pill = document.getElementById('session-timer-pill'), b = computeBill();
    let timerText = '⏱️ Tanpa Had', warnLevel = '';
    if (!sessionEnd) { pill.textContent = timerText; pill.className = 'status-pill'; }
    else {
      const rem = Math.max(0, Math.floor((sessionEnd - Date.now()) / 1000));
      const h = Math.floor(rem/3600), m = Math.floor((rem%3600)/60), s = rem%60;
      const endStr = new Date(sessionEnd).toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' });
      timerText = `⏱️ ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')} (Tamat ${endStr})`;
      pill.textContent = `⏱️ ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
      if (rem === 0) { timerText = '⏰ Masa Tamat!'; pill.textContent = timerText; pill.className = 'status-pill warn'; warnLevel = 'warn5'; if (roomStatus !== 'ENDED') triggerTimeUpMode(); }
      else if (rem <= 300) { pill.className = 'status-pill warn'; warnLevel = 'warn5'; if (!warn5Done) { warn5Done = true; playChime([659, 523], 0.12); showToast('⏰ Amaran: Baki masa bilik tinggal 5 minit terakhir!'); } }
      else if (rem <= 600) { pill.className = 'status-pill warn10'; warnLevel = 'warn10'; if (!warn10Done) { warn10Done = true; playChime([587], 0.1); showToast('⚠️ Makluman: Baki masa bilik tinggal 10 minit.'); } }
      else pill.className = 'status-pill online';
    }
    const livePillText = `${timerText}  •  🧾 RM ${b.grandTotal.toFixed(2)}`;
    if (isTvConnected) sendToTv({ type: 'TIMER_TICK', timerText, livePillText, roomStatus, warnLevel, eventName });
    remoteConns.forEach(c => { if (c.open) c.send({ type: 'TIMER_TICK', timerText }); });
    if (sessionStartMs && !sessionEnd) renderBillingSummary();
  }, 1000);
}

// BILLING CALCULATOR & EXPORT
function updateBillingConfig() { hourlyRate = Math.max(0, Number(document.getElementById('inp-hourly-rate').value) || 0); safeStorage.set('ktv_hourly_rate', String(hourlyRate)); renderBillingSummary(); syncTvTicker(); }
function addAddonItem(name, price) { addons.push({ name, price: Number(price) }); safeStorage.set('ktv_addons', JSON.stringify(addons)); renderAddons(); renderBillingSummary(); syncTvTicker(); showToast(`🧾 + ${name} (RM ${Number(price).toFixed(2)})`); }
function addCustomAddon() { const n = document.getElementById('inp-addon-name'), p = document.getElementById('inp-addon-price'); if (!n.value.trim() || !p.value) return showToast('Isi nama item dan harga!'); addAddonItem(n.value.trim(), Number(p.value)); n.value = ''; p.value = ''; }
function removeAddonItem(i) { addons.splice(i, 1); safeStorage.set('ktv_addons', JSON.stringify(addons)); renderAddons(); renderBillingSummary(); syncTvTicker(); }
function renderAddons() {
  const el = document.getElementById('addons-list'); if (!el) return;
  if (!addons.length) { el.innerHTML = '<div style="font-size:0.78rem;color:var(--muted);">Tiada caj tambahan (add-on).</div>'; return; }
  el.innerHTML = addons.map((a, i) => `<div class="local-row"><div class="local-row-title">${escapeHtml(a.name)}</div><div style="display:flex;gap:6px;align-items:center;"><span class="status-pill online">RM ${a.price.toFixed(2)}</span><button class="btn-danger btn-sm" onclick="removeAddonItem(${i})">✕</button></div></div>`).join('');
}
function computeBill() {
  let baseMins = bookedMins; if (!sessionEnd && sessionStartMs) baseMins = Math.max(1, Math.round((Date.now() - sessionStartMs) / 60000));
  const baseCharge = (baseMins / 60) * hourlyRate, extCharge = (extendedMins / 60) * hourlyRate, addonCharge = addons.reduce((s, a) => s + a.price, 0);
  return { totalMins: baseMins + extendedMins, baseCharge, extCharge, addonCharge, grandTotal: baseCharge + extCharge + addonCharge };
}
function renderBillingSummary() {
  const el = document.getElementById('billing-summary'); if (!el) return; const b = computeBill();
  el.innerHTML = `<div>Kadar Bilik: <strong>RM ${hourlyRate.toFixed(2)}/jam</strong> (${b.totalMins} minit)</div><div>Sesi Asal: <strong>RM ${b.baseCharge.toFixed(2)}</strong> &nbsp;|&nbsp; Tambahan (+${extendedMins}m): <strong>RM ${b.extCharge.toFixed(2)}</strong> &nbsp;|&nbsp; Add-on: <strong>RM ${b.addonCharge.toFixed(2)}</strong></div><div class="billing-total">JUMLAH BIL BILIK: RM ${b.grandTotal.toFixed(2)}</div>`;
}
function exportSessionReport(fmt) {
  const b = computeBill(), dt = new Date().toLocaleString('ms-MY');
  const payload = { date: dt, eventName, roomStatus, durationMins: b.totalMins, hourlyRate, baseCharge: b.baseCharge, extCharge: b.extCharge, addons, grandTotal: b.grandTotal, songsPlayed: playedLog };
  let blob, ext = fmt;
  if (fmt === 'json') blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  else {
    const lines = [`=== RINGKASAN SESI CHROMEKTV PRO ===`, `Tarikh/Masa : ${dt}`, `Nama Bilik  : ${eventName}`, `Status      : ${roomStatus}`, `Tempoh      : ${b.totalMins} minit`, `Jumlah Lagu : ${playedLog.length} lagu`, `------------------------------------`, `Sesi Asal   : RM ${b.baseCharge.toFixed(2)}`, `Tambah Masa : RM ${b.extCharge.toFixed(2)} (+${extendedMins}m)`, `Add-on      : RM ${b.addonCharge.toFixed(2)}`, ...addons.map(a => `  - ${a.name}: RM ${a.price.toFixed(2)}`), `JUMLAH BIL  : RM ${b.grandTotal.toFixed(2)}`, `------------------------------------`, `SENARAI LAGU SELESAI:`, ...(playedLog.length ? playedLog.map((l, i) => `${i+1}. [${l.time}] ${l.title} (${l.singer || 'Penyanyi'})`) : ['(Tiada lagu direkodkan)'])].join('\n');
    blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Ringkasan_KTV_${new Date().toISOString().slice(0,10)}.${ext}`; a.click(); showToast(`📄 Ringkasan sesi (.${ext}) dieksport!`);
}

// PEERJS (GUEST QR + WIRELESS GOOGLE TV)
function getRemoteUrl() { return `${location.origin}${location.pathname}?remote=${encodeURIComponent(roomId)}`; }
function getTvWirelessUrl() { return `${location.origin}${location.pathname}?mode=tv&room=${encodeURIComponent(roomId)}`; }

function initHostPeer() {
  if (typeof Peer === 'undefined') return; hostPeer = new Peer(roomId);
  hostPeer.on('error', err => { if (err.type === 'unavailable-id') { roomId = 'ktv-' + Math.random().toString(36).slice(2, 8); safeStorage.set('ktv_room_id', roomId); initHostPeer(); } });
  hostPeer.on('connection', conn => {
    conn.isTvClient = false; remoteConns.push(conn); updateGuestCount();
    conn.on('open', () => conn.send({ type: 'STATE', currentSong: slimSong(currentSong), queue: queue.map(slimSong), eventName, theme: currentTheme }));
    conn.on('data', msg => {
      if (msg.type === 'HELLO_TV') { conn.isTvClient = true; remoteConns = remoteConns.filter(c => c !== conn); updateGuestCount(); tvConns.push(conn); setTvConnected(); return; }
      if (conn.isTvClient) { handleTvIncomingMsg(msg); return; }
      handleGuestMessage(conn, msg);
    });
    conn.on('close', () => {
      if (conn.isTvClient) { tvConns = tvConns.filter(c => c !== conn); if (!tvConns.length && (!tvWindow || tvWindow.closed)) setTvDisconnected(); }
      else { remoteConns = remoteConns.filter(c => c !== conn); updateGuestCount(); }
    });
  });
}
function initWirelessTvClient(targetRoom) {
  if (typeof Peer === 'undefined') return; tvWirelessPeer = new Peer();
  tvWirelessPeer.on('open', () => {
    tvWirelessConn = tvWirelessPeer.connect(targetRoom);
    tvWirelessConn.on('open', () => { tvWirelessConn.send({ type: 'HELLO_TV' }); if (ytReady) tvWirelessConn.send({ type: 'TV_READY' }); });
    tvWirelessConn.on('data', msg => handleHostMsgOnTv(msg));
  });
}
function sendTvEventToHost(msg) { channel.postMessage(msg); if (tvWirelessConn?.open) tvWirelessConn.send(msg); }

function slimSong(s) { return s ? { videoId: s.videoId || '', title: s.title, singer: s.singer || '', singer2: s.singer2 || '' } : null; }
function updateGuestCount() { const p = document.getElementById('remote-count-pill'); p.textContent = `📱 ${remoteConns.length}`; p.classList.toggle('online', remoteConns.length > 0); }
function broadcastStateToRemotes() { const payload = { type: 'STATE', currentSong: slimSong(currentSong), queue: queue.map(slimSong), eventName, theme: currentTheme }; remoteConns.forEach(c => { if (c.open) c.send(payload); }); }

async function handleGuestMessage(conn, msg) {
  if (msg.type === 'ADD_SONG' && msg.song) {
    const guestName = (msg.song.singer || 'Tetamu').trim();
    if (isDuplicateSong(msg.song)) { if (conn.open) conn.send({ type: 'GUEST_ALERT', text: '⚠️ Lagu ini sudah berada dalam senarai giliran!' }); return; }
    if (maxSongsPerGuest > 0) {
      const activeCount = queue.filter(s => (s.singer || '').trim().toLowerCase() === guestName.toLowerCase()).length;
      if (activeCount >= maxSongsPerGuest) { if (conn.open) conn.send({ type: 'GUEST_ALERT', text: `⚠️ Had maksimum ${maxSongsPerGuest} lagu aktif bagi "${guestName}" telah dicapai!` }); return; }
    }
    addToQueue({ ...msg.song, singer: guestName, isVip: false, durSec: msg.song.durSec || 240 }, false, true);
    showGuestRequestToast(guestName, msg.song.title);
    if (conn.open) conn.send({ type: 'GUEST_ALERT', text: `✅ "${msg.song.title}" dimasukkan ke giliran!` });
  }
  if (msg.type === 'GUEST_GREETING' && msg.text) {
    const clean = String(msg.text).slice(0, 70), who = msg.singer ? String(msg.singer).slice(0, 20) : 'Tetamu';
    customTickerNote = `${who}: "${clean}"`; syncTvTicker(); showGuestRequestToast(who, `Ucapan: "${clean}"`);
  }
  if (msg.type === 'SEARCH') { const res = await fetchYouTubeApi(msg.query, 'karaoke'); if (conn.open) conn.send({ type: 'SEARCH_RESULTS', items: res.items, error: res.error }); }
}

function showGuestRequestToast(who, title) {
  const gt = document.getElementById('guest-toast');
  gt.innerHTML = `📱 <strong>Permintaan Tetamu!</strong><br><span style="color:var(--dyn-accent);">${escapeHtml(who)}</span>: ${escapeHtml(title)}`;
  gt.style.display = 'block'; playChime([660, 880], 0.06); clearTimeout(gt._tm); gt._tm = setTimeout(() => gt.style.display = 'none', 4500);
}
function openQrModal() {
  if (!IS_HTTP) return showToast('⚠️ QR Remote perlukan https:// atau localhost.');
  const url = getRemoteUrl(), box = document.getElementById('qr-container'); box.innerHTML = '';
  if (typeof QRCode !== 'undefined') new QRCode(box, { text: url, width: 200, height: 200 });
  document.getElementById('qr-link-text').textContent = url; document.getElementById('qr-modal').classList.add('open');
}
function copyRemoteLink() { navigator.clipboard?.writeText(getRemoteUrl()); showToast('📋 Link Mod Tetamu disalin!'); }
function openTvConnectModal() {
  if (!IS_HTTP) return showToast('⚠️ Sambungan TV perlukan https:// atau localhost.');
  const url = getTvWirelessUrl(), box = document.getElementById('tv-link-qr'); box.innerHTML = '';
  if (typeof QRCode !== 'undefined') new QRCode(box, { text: url, width: 170, height: 170 });
  document.getElementById('tv-wireless-url').textContent = url; document.getElementById('tv-connect-modal').classList.add('open');
}
function copyTvWirelessLink() { navigator.clipboard?.writeText(getTvWirelessUrl()); showToast('📋 Link Google TV disalin!'); }

function initGuestRemote(targetId) {
  document.getElementById('rem-singer').value = safeStorage.get('ktv_rem_singer', '');
  const pill = document.getElementById('rem-conn-pill'); if (typeof Peer === 'undefined') { pill.textContent = '❌ Ralat PeerJS'; return; }
  guestPeer = new Peer();
  guestPeer.on('open', () => {
    guestConn = guestPeer.connect(targetId);
    guestConn.on('open', () => { pill.textContent = '🟢 Disambung'; pill.classList.add('online'); });
    guestConn.on('data', msg => {
      if (msg.type === 'STATE') {
        if (msg.theme) applyTheme(msg.theme);
        if (msg.eventName) document.getElementById('rem-event-sub').textContent = msg.eventName;
        document.getElementById('rem-now-playing').textContent = msg.currentSong ? `🎵 ${msg.currentSong.title}${msg.currentSong.singer ? ' ('+msg.currentSong.singer+')' : ''}` : 'Tiada lagu dimainkan';
        lastRemQueue = msg.queue || []; renderRemoteQueue(lastRemQueue);
      }
      if (msg.type === 'TIMER_TICK') document.getElementById('rem-room-timer').textContent = msg.timerText;
      if (msg.type === 'SEARCH_RESULTS') renderRemoteResults(msg.items || [], msg.error);
      if (msg.type === 'GUEST_ALERT') showToast(msg.text);
    });
    guestConn.on('close', () => { pill.textContent = '🔴 Terputus'; pill.classList.remove('online'); });
  });
  guestPeer.on('error', () => { pill.textContent = '🔴 Gagal Sambung'; pill.classList.remove('online'); });
}
function remSend(p) { if (!guestConn?.open) return showToast('❌ Belum bersambung ke bilik!'); guestConn.send(p); }
function remAddUrl() {
  const inp = document.getElementById('rem-url'), vid = extractVideoId(inp.value); if (!vid) return showToast('❌ Pautan YouTube tidak sah!');
  remSend({ type: 'ADD_SONG', song: { source: 'youtube', videoId: vid, title: `Lagu YouTube (${vid})`, channel: 'Tetamu', singer: document.getElementById('rem-singer').value.trim() || 'Tetamu', durSec: 240 } });
  inp.value = '';
}
function remSearch() { const q = document.getElementById('rem-search-q').value.trim(); if (!q) return; document.getElementById('rem-search-status').textContent = `Mencari "${q}"...`; remSend({ type: 'SEARCH', query: q }); }
function remSendCheer() { const inp = document.getElementById('rem-marquee'); if (!inp.value.trim()) return; remSend({ type: 'GUEST_GREETING', text: inp.value.trim(), singer: document.getElementById('rem-singer').value.trim() || 'Tetamu' }); inp.value = ''; showToast('💬 Ucapan dihantar!'); }
function renderRemoteResults(items, error) {
  const st = document.getElementById('rem-search-status'), box = document.getElementById('rem-results'); box.innerHTML = '';
  if (error) { st.textContent = `⚠️ ${error}`; return; } st.textContent = `Dijumpai ${items.length} lagu:`;
  items.forEach(item => {
    const row = document.createElement('div'); row.className = 'local-row';
    row.innerHTML = `<div class="local-row-title">${escapeHtml(item.title)} (${fmtTime(item.durSec||240)})</div><button class="btn-primary btn-sm">+ Q</button>`;
    row.querySelector('button').onclick = () => remSend({ type: 'ADD_SONG', song: { ...item, singer: document.getElementById('rem-singer').value.trim() || 'Tetamu' } });
    box.appendChild(row);
  });
}
function renderRemoteQueue(q) {
  document.getElementById('rem-q-count').textContent = q.length;
  const me = (document.getElementById('rem-singer').value || '').trim().toLowerCase(), myIdx = me ? q.findIndex(s => (s.singer || '').toLowerCase() === me) : -1;
  document.getElementById('rem-my-pos').textContent = myIdx >= 0 ? `📍 Kedudukan giliran anda: #${myIdx + 1}` : '';
  const el = document.getElementById('rem-queue'); if (!q.length) { el.innerHTML = '<div class="empty-msg">Senarai kosong.</div>'; return; }
  el.innerHTML = q.map((s, i) => `<div class="local-row" style="${me && (s.singer||'').toLowerCase()===me ? 'border-color:var(--cyan);background:rgba(34,211,238,0.1);' : ''}"><div class="local-row-title">${i+1}. ${escapeHtml(s.title)} ${s.singer ? '('+escapeHtml(s.singer)+')' : ''}</div></div>`).join('');
}

// AUDIO ENGINE & CPU-FRIENDLY VISUALIZER
function initAudioRouter(videoEl) {
  if (audioRouter) return audioRouter;
  const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaElementSource(videoEl);
  const sp = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2);
  const gLL = ctx.createGain(), gLR = ctx.createGain(), gRL = ctx.createGain(), gRR = ctx.createGain();
  analyserNode = ctx.createAnalyser(); analyserNode.fftSize = 64;
  src.connect(sp); sp.connect(gLL,0); gLL.connect(mg,0,0); sp.connect(gLR,0); gLR.connect(mg,0,1);
  sp.connect(gRL,1); gRL.connect(mg,0,0); sp.connect(gRR,1); gRR.connect(mg,0,1);
  mg.connect(analyserNode); analyserNode.connect(ctx.destination);
  audioRouter = { ctx, gLL, gLR, gRL, gRR }; applyAudioMatrix(currentAudioMode); return audioRouter;
}
function applyAudioMatrix(mode) {
  currentAudioMode = mode; if (!audioRouter) return; const { gLL, gLR, gRL, gRR } = audioRouter;
  if (mode === 'stereo') { gLL.gain.value=1; gRR.gain.value=1; gLR.gain.value=0; gRL.gain.value=0; }
  else if (mode === 'left') { gLL.gain.value=1; gLR.gain.value=1; gRL.gain.value=0; gRR.gain.value=0; }
  else if (mode === 'right') { gLL.gain.value=0; gLR.gain.value=0; gRL.gain.value=1; gRR.gain.value=1; }
  else if (mode === 'cut') { gLL.gain.value=1; gLR.gain.value=1; gRL.gain.value=-1; gRR.gain.value=-1; }
}
const vocalModes = ['stereo','left','right','cut'], vocalLabels = { stereo:'🎙️ Stereo', left:'🎙️ Kiri', right:'🎙️ Kanan', cut:'🎙️ Vocal Cut' };
function cycleVocalMode() {
  const next = vocalModes[(vocalModes.indexOf(currentAudioMode) + 1) % vocalModes.length];
  currentAudioMode = next; document.getElementById('btn-vocal-cycle').textContent = vocalLabels[next];
  if (currentSong?.source === 'youtube' && next !== 'stereo') showToast('ℹ️ Penapis Vokal berkesan pada Fail Tempatan.');
  if (isTvConnected) sendToTv({ type: 'SET_AUDIO_MODE', mode: next }); else applyAudioMatrix(next);
}

async function toggleMicMonitor() {
  const btn = document.getElementById('btn-mic');
  if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; if (micCtx) { try { micCtx.close(); } catch {} micCtx = null; } btn.classList.remove('btn-active'); showToast('🎙️ Mic dimatikan.'); return; }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    micCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = micCtx.createMediaStreamSource(micStream); micGain = micCtx.createGain(); micGain.gain.value = micVol / 100;
    src.connect(micGain); micGain.connect(micCtx.destination); btn.classList.add('btn-active'); showToast('🎙️ Monitor Mic Aktif.');
  } catch { showToast('❌ Izin mikrofon ditolak atau tiada mic.'); }
}
function setMicVolume(v) { micVol = Number(v); if (micGain) micGain.gain.value = micVol / 100; }

function fadeVolume(from, to, ms = 320, cb = null) {
  let step = 0, steps = 6, cur = from, diff = (to - from) / steps;
  const iv = setInterval(() => {
    step++; cur += diff; const v = Math.round(Math.max(0, Math.min(100, cur)));
    applyActualVolume(v); if (isTvConnected) sendToTv({ type: 'SET_VOL', val: v });
    if (step >= steps) { clearInterval(iv); if (cb) cb(); }
  }, Math.max(25, Math.floor(ms / steps)));
}
function setMusicVolume(val) { musicVol = Number(val); applyActualVolume(musicVol); if (isTvConnected) sendToTv({ type: 'SET_VOL', val: musicVol }); }
function applyActualVolume(val) { if (localPlayer?.setVolume) try { localPlayer.setVolume(val); } catch {} document.getElementById('local-video').volume = val / 100; }

function changeKey(delta) {
  pitchSemi = Math.max(-4, Math.min(4, pitchSemi + delta)); updateHudKeyTempo();
  if (isTvConnected) sendToTv({ type: 'SET_PITCH', semi: pitchSemi, rate: playbackRate }); else applyPitchTempoOnElement(pitchSemi, playbackRate, 'local');
  if (currentSong?.source === 'youtube' && delta !== 0) showToast(`🎹 Key: ${pitchSemi>0?'+':''}${pitchSemi} (Tukar nada automatik pada Fail Tempatan)`);
}
function changeTempo(delta) {
  playbackRate = Math.max(0.8, Math.min(1.2, Math.round((playbackRate + delta) * 100) / 100)); updateHudKeyTempo();
  if (isTvConnected) sendToTv({ type: 'SET_PITCH', semi: pitchSemi, rate: playbackRate }); else applyPitchTempoOnElement(pitchSemi, playbackRate, 'local');
}
function resetPitchTempo() { pitchSemi = 0; playbackRate = 1; updateHudKeyTempo(); if (isTvConnected) sendToTv({ type: 'SET_PITCH', semi: 0, rate: 1 }); else applyPitchTempoOnElement(0, 1, 'local'); showToast('↺ Key & Tempo asal.'); }
function updateHudKeyTempo() { document.getElementById('hud-key-tempo').textContent = `Key: ${pitchSemi>0?'+':''}${pitchSemi} | ${playbackRate.toFixed(2).replace(/\.00$/,'')}x`; }
function applyPitchTempoOnElement(semi, rate, prefix) {
  const vid = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer;
  if (vid.style.display === 'block') { vid.preservesPitch = (semi === 0); vid.playbackRate = rate * Math.pow(2, semi / 12); }
  else if (ytObj?.setPlaybackRate) try { ytObj.setPlaybackRate(rate); } catch {}
}

function wakeVisualizer() {
  if (visRunning || isTvConnected || !currentSong || isPaused) return;
  visRunning = true;
  const cv = document.getElementById('vis-canvas'), ctx = cv.getContext('2d'), bars = 24, dataArr = new Uint8Array(32); let phase = 0;
  function draw() {
    if (isTvConnected || !currentSong || isPaused) { visRunning = false; ctx.clearRect(0, 0, cv.width, cv.height); return; }
    setTimeout(() => requestAnimationFrame(draw), 75);
    if (cv.width !== cv.clientWidth) cv.width = cv.clientWidth;
    const w = cv.width, h = cv.height; ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--dyn-accent').trim() || '#22d3ee';
    phase += 0.25;
    if (analyserNode && currentSong?.source === 'local') analyserNode.getByteFrequencyData(dataArr);
    const bw = Math.max(3, (w / bars) - 3);
    for (let i = 0; i < bars; i++) {
      const amp = (analyserNode && currentSong?.source === 'local') ? Math.max(0.1, dataArr[i % 24] / 255) : (0.25 + 0.65 * Math.abs(Math.sin(phase + i * 0.45)));
      const bh = Math.max(3, amp * h); ctx.fillRect(i * (bw + 3), h - bh, bw, bh);
    }
  }
  draw();
}

function triggerSfx(type) {
  const duckVol = Math.max(12, Math.round(musicVol * 0.25));
  if (isTvConnected) { sendToTv({ type: 'SET_VOL', val: duckVol }); sendToTv({ type: 'PLAY_SFX', sfx: type, vol: sfxVol }); }
  else { applyActualVolume(duckVol); playSynthSfx(type, sfxVol); }
  clearTimeout(duckTimer);
  duckTimer = setTimeout(() => { if (isTvConnected) sendToTv({ type: 'SET_VOL', val: musicVol }); else applyActualVolume(musicVol); }, 1600);
}
function playSynthSfx(type, volPct = 85) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), now = ctx.currentTime, v = Math.max(0.05, volPct / 100);
    if (type === 'applause' || type === 'cheer') {
      const dur = type === 'cheer' ? 1.8 : 1.5, buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() > 0.7 ? 1 : 0.35);
      const src = ctx.createBufferSource(); src.buffer = buf; const flt = ctx.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = type === 'cheer' ? 1400 : 1000;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.01, now); g.gain.linearRampToValueAtTime(0.45 * v, now + 0.2); g.gain.exponentialRampToValueAtTime(0.01, now + dur);
      src.connect(flt); flt.connect(g); g.connect(ctx.destination); src.start(now);
      if (type === 'cheer') [523.25, 659.25, 783.99].forEach(f => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(f, now); og.gain.setValueAtTime(0.08 * v, now); og.gain.exponentialRampToValueAtTime(0.001, now + 1.2); o.connect(og); og.connect(ctx.destination); o.start(now); o.stop(now + 1.25); });
    } else if (type === 'drum') {
      for (let i = 0; i < 12; i++) { const t = now + i * 0.08, o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.06); g.gain.setValueAtTime(0.25 * v, t); g.gain.exponentialRampToValueAtTime(0.01, t + 0.07); o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.08); }
    } else if (type === 'airhorn') {
      [349.2, 440, 523.3].forEach(f => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, now); g.gain.setValueAtTime(0.14 * v, now); g.gain.setValueAtTime(0.14 * v, now + 0.45); g.gain.exponentialRampToValueAtTime(0.001, now + 0.85); o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.9); });
    }
  } catch {}
}
function playChime(notes, vol) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    notes.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(vol, ctx.currentTime + i*0.09); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i*0.09 + 0.5); o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + i*0.09); o.stop(ctx.currentTime + i*0.09 + 0.55); });
  } catch {}
}

function startWithCountIn() {
  if (!currentSong) return showToast('Pilih lagu dahulu!'); sendPlayerCmd('pause');
  const ov = document.getElementById('countin-overlay'), num = document.getElementById('countin-num'); ov.style.display = 'flex'; let c = 3; num.textContent = c; playChime([880], 0.12);
  const iv = setInterval(() => {
    c--;
    if (c > 0) { num.textContent = c; playChime([880], 0.12); }
    else if (c === 0) { num.textContent = 'MULA! 🎤'; playChime([1174], 0.16); }
    else { clearInterval(iv); ov.style.display = 'none'; sendPlayerCmd('play'); }
  }, 850);
}
function setLoopPoint(pt) {
  if (!currentSong) return; const cur = (isTvConnected ? lastTvProgress.cur : getProgressOnElement('local').cur) || 0;
  if (pt === 'A') { loopA = cur; document.getElementById('btn-loop-a').classList.add('btn-active'); showToast(`🔁 Titik A (${fmtTime(cur)})`); }
  else { if (loopA === null || cur <= loopA + 1) return showToast('Tetapkan titik A dahulu!'); loopB = cur; document.getElementById('btn-loop-b').classList.add('btn-active'); showToast(`🔁 Loop: ${fmtTime(loopA)} → ${fmtTime(loopB)}`); }
}
function clearLoopAB() { loopA = null; loopB = null; document.getElementById('btn-loop-a').classList.remove('btn-active'); document.getElementById('btn-loop-b').classList.remove('btn-active'); }

function applyDynamicAccent(song) {
  if (!dynAccent || !song) { applyTheme(currentTheme); return; }
  const palette = ['#22d3ee','#a78bfa','#f472b6','#fbbf24','#34d399','#38bdf8'];
  let h = 0; for (let i = 0; i < song.title.length; i++) h = (h * 31 + song.title.charCodeAt(i)) % palette.length;
  const col = palette[Math.abs(h)]; document.documentElement.style.setProperty('--dyn-accent', col);
  if (isTvConnected) sendToTv({ type: 'SET_DYN_ACCENT', color: col });
}
function toggleDynamicAccent() { dynAccent = !dynAccent; const b = document.getElementById('btn-dyn-accent'); b.textContent = `✨ Auto-Aksen`; b.classList.toggle('btn-active', dynAccent); applyDynamicAccent(currentSong); }
function toggleAutoDim() { autoDim = !autoDim; document.getElementById('btn-autodim')?.classList.toggle('btn-active', autoDim); updateDimState(); }
function updateDimState() { document.body.classList.toggle('dim-active', autoDim && !!currentSong && !isPaused); }
function toggleStageMode() { const on = document.body.classList.toggle('stage-full'); document.getElementById('btn-stage').classList.toggle('btn-active', on); }

function startSong(song) {
  cancelAutoNext(); clearLoopAB(); outroTriggered = false; preloadedSongKey = ''; currentSong = song; isPaused = false;
  if (roomStatus === 'IDLE') { if (!sessionStartMs) { sessionStartMs = Date.now(); safeStorage.set('ktv_session_start', String(sessionStartMs)); } setRoomStatus('ACTIVE'); }
  applyDynamicAccent(song); updateDimState();
  const sLabel = song.singer2 ? `👥 ${song.singer} vs ${song.singer2}` : (song.singer ? `🎤 ${song.singer}` : '');
  const fullLabel = `${song.title}${sLabel ? ' (' + sLabel + ')' : ''}`;
  const npBadge = document.getElementById('np-status-badge'); npBadge.textContent = 'NOW SINGING'; npBadge.className = 'status-tag live';
  document.getElementById('np-eq').classList.add('playing');
  document.getElementById('now-playing-title').textContent = fullLabel;
  document.getElementById('mini-title').textContent = fullLabel;
  broadcastStateToRemotes();

  if (isTvConnected) {
    sendToTv({ type: 'LOAD_SONG', song, startSec: introOffsetSec, rate: playbackRate, semi: pitchSemi, vol: musicVol, quality: ytQuality });
    syncTvTicker();
  } else {
    fadeVolume(0, musicVol, 320);
    playSongOnElement(song, 'local', introOffsetSec, playbackRate, pitchSemi, ytQuality);
    wakeVisualizer();
  }
}

function playSongOnElement(song, prefix, startSec = 0, rate = 1, semi = 0, qual = 'hd720') {
  const ytWrap = document.getElementById(`${prefix}-yt-wrap`), videoEl = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer;
  if (song.source === 'local') {
    if (ytObj?.stopVideo) try { ytObj.stopVideo(); } catch {}
    ytWrap.style.display = 'none'; videoEl.style.display = 'block'; videoEl.src = song.blobUrl; applyPitchTempoOnElement(semi, rate, prefix);
    if (startSec > 0) videoEl.onloadedmetadata = () => { if (videoEl.duration > startSec + 10) videoEl.currentTime = startSec; };
    try { const r = initAudioRouter(videoEl); if (r.ctx.state === 'suspended') r.ctx.resume(); applyAudioMatrix(currentAudioMode); } catch {}
    videoEl.onerror = () => { if (prefix === 'tv') sendTvEventToHost({ type: 'VIDEO_ERROR', code: 'FAIL_TEMPATAN' }); else if (!isTvConnected) handleVideoError('FAIL_TEMPATAN'); };
    videoEl.play().catch(() => {});
    videoEl.onended = () => { if (prefix === 'tv') sendTvEventToHost({ type: 'TV_NATURAL_END' }); else if (!isTvConnected) handleLocalNaturalEnd(); };
  } else {
    if (!IS_HTTP) showToast('⚠️ Ralat 153: Buka melalui https:// atau localhost.');
    videoEl.pause(); videoEl.removeAttribute('src'); videoEl.style.display = 'none'; ytWrap.style.display = 'block';
    if (ytReady && ytObj?.loadVideoById) {
      ytObj.loadVideoById({ videoId: song.videoId, startSeconds: startSec, suggestedQuality: qual });
      setTimeout(() => applyPitchTempoOnElement(semi, rate, prefix), 900);
    }
  }
}

// PRE-LOAD LAGU SETERUSNYA BILA BERBAKI 10 SAAT
function checkPreloadNext(cur, dur) {
  if (!queue.length || !dur || dur < 15 || (dur - cur) > 10) return;
  const nxt = queue[0], key = nxt.videoId || nxt.title;
  if (preloadedSongKey === key) return;
  preloadedSongKey = key;
  if (nxt.thumb) { const img = new Image(); img.src = nxt.thumb; }
  if (nxt.source === 'local' && nxt.blobUrl) {
    if (isTvConnected) sendToTv({ type: 'PRELOAD_LOCAL', blobUrl: nxt.blobUrl });
    else document.getElementById('preload-video').src = nxt.blobUrl;
  }
}

function handleVideoError(code) { if (code === 153) return showToast('⚠️ Ralat 153: Buka melalui https:// atau localhost.'); showToast(`⚠️ Video bermasalah (${code}) — Auto-Skip 3s...`); setTimeout(() => playNextInQueue(true), 3000); }
function handleLocalNaturalEnd() { const res = recordSongOutcome(currentSong); if (enableScore) showToast(res.toastTxt); startAutoNextCountdown(); }

function startAutoNextCountdown() {
  if (!queue.length) return playNextInQueue();
  if (bufferCountdownSec <= 0) return playNextInQueue();
  autoNextRemain = bufferCountdownSec;
  const bar = document.getElementById('autonext-bar'), txt = document.getElementById('autonext-txt'); bar.classList.add('show');
  const nxtSinger = queue[0].singer ? `🎤 ${queue[0].singer} — ` : '';
  const upd = () => { txt.textContent = `⏭ ${nxtSinger}${queue[0].title} (${autoNextRemain}s)`; };
  upd(); clearInterval(autoNextTimer);
  autoNextTimer = setInterval(() => { autoNextRemain--; if (autoNextRemain <= 0) { cancelAutoNext(); playNextInQueue(); } else upd(); }, 1000);
}
function confirmAutoNextNow() { cancelAutoNext(); playNextInQueue(); }
function cancelAutoNext() { clearInterval(autoNextTimer); document.getElementById('autonext-bar').classList.remove('show'); }
function skipIntroJump() { if (!currentSong) return; const p = isTvConnected ? lastTvProgress : getProgressOnElement('local'), t = Math.floor((p.cur||0) + 15); if (isTvConnected) sendToTv({ type:'SEEK', sec:t }); else seekOnElement(t, 'local'); showToast('⏩ Lompat +15 saat'); }

// QUEUE, DUET, PLAYED LOG & LEADERBOARD
function toggleDuetMode() { duetMode = !duetMode; const b = document.getElementById('btn-duet'), s2 = document.getElementById('host-singer2'); b.textContent = `👥 Mod Duet: ${duetMode?'ON':'OFF'}`; b.classList.toggle('btn-active', duetMode); s2.style.display = duetMode?'block':'none'; if (!duetMode) s2.value = ''; }
function isDuplicateSong(song) { const m = s => s && ((song.videoId && s.videoId === song.videoId) || (!song.videoId && s.title === song.title)); return m(currentSong) || queue.some(m); }
function extractVideoId(u) { const s = u.trim(); if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s; const m = s.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i); return m ? m[1] : null; }
function addFromUrl(isVip = false) {
  const u = document.getElementById('paste-url'), vid = extractVideoId(u.value); if (!vid) return showToast('❌ Pautan YouTube tidak sah!');
  addToQueue({ source: 'youtube', videoId: vid, title: `Lagu YouTube (${vid})`, channel: 'Pautan Terus', durSec: 240, singer: document.getElementById('host-singer').value.trim(), singer2: duetMode ? document.getElementById('host-singer2').value.trim() : '' }, isVip);
  u.value = '';
}
function addToQueue(song, isVip = false, skipDup = false) {
  if (!skipDup && isDuplicateSong(song) && !confirm(`Lagu "${song.title}" sudah ada dalam giliran. Tambah juga?`)) return;
  song.isVip = !!isVip; song.durSec = song.durSec || 240;
  if (!currentSong) return startSong(song);
  if (isVip) queue.unshift(song); else queue.push(song);
  saveAndRenderQueue(); syncTvTicker(); broadcastStateToRemotes();
  showToast(isVip ? `👑 VIP Priority: ${song.title}` : `✅ Ditambah: ${song.title}`);
}
function playNextInQueue(manualSkip = false) {
  cancelAutoNext();
  if (manualSkip && currentSong) logPlayedSong(currentSong, null);
  const goNext = () => {
    if (!queue.length) {
      currentSong = null; clearLoopAB(); updateDimState();
      const npBadge = document.getElementById('np-status-badge'); npBadge.textContent = 'STANDBY'; npBadge.className = 'status-tag idle';
      document.getElementById('np-eq').classList.remove('playing');
      document.getElementById('now-playing-title').textContent = 'Sedia untuk berkaraoke';
      document.getElementById('mini-title').textContent = 'Tiada lagu';
      if (isTvConnected) { sendToTv({ type: 'IDLE' }); syncTvTicker(); }
      else { if (localPlayer?.stopVideo) try { localPlayer.stopVideo(); } catch {} const v = document.getElementById('local-video'); v.pause(); v.removeAttribute('src'); }
      broadcastStateToRemotes(); updateMiniPlayerVisibility(false); return;
    }
    const next = queue.shift(); saveAndRenderQueue(); startSong(next);
  };
  if (currentSong && !isPaused) fadeVolume(musicVol, 0, 220, goNext); else goNext();
}
function playSpecificFromQueue(i) { if (currentSong) logPlayedSong(currentSong, null); const item = queue.splice(i, 1)[0]; saveAndRenderQueue(); startSong(item); }
function moveQueueItem(from, to) { if (to < 0 || to >= queue.length || from === to) return; const item = queue.splice(from, 1)[0]; queue.splice(to, 0, item); saveAndRenderQueue(); syncTvTicker(); broadcastStateToRemotes(); }
function makeVipQueue(i) { const item = queue.splice(i, 1)[0]; item.isVip = true; queue.unshift(item); saveAndRenderQueue(); syncTvTicker(); broadcastStateToRemotes(); showToast(`👑 "${item.title}" dinaikkan ke VIP #1!`); }
function removeFromQueue(i) { queue.splice(i, 1); saveAndRenderQueue(); syncTvTicker(); broadcastStateToRemotes(); }
function clearQueue() { queue = []; saveAndRenderQueue(); syncTvTicker(); broadcastStateToRemotes(); showToast('🗑️ Giliran dikosongkan.'); }
function saveAndRenderQueue() { safeStorage.set('ktv_queue', JSON.stringify(queue.filter(s => s.source !== 'local'))); renderQueue(); }

function renderQueue() {
  const c = document.getElementById('queue-list'); document.getElementById('queue-count').textContent = queue.length;
  const totalSec = queue.reduce((a, b) => a + (b.durSec || 240), 0);
  document.getElementById('queue-total-dur').textContent = totalSec ? `• Jumlah ${Math.ceil(totalSec / 60)}m` : '';
  if (!queue.length) { c.innerHTML = '<div class="empty-msg">Senarai giliran kosong. Pilih lagu atau imbas QR!</div>'; return; }

  const p = isTvConnected ? lastTvProgress : getProgressOnElement('local');
  let runningMs = Date.now() + Math.max(0, ((p.dur || 0) - (p.cur || 0)) * 1000);
  c.innerHTML = '';
  queue.forEach((s, i) => {
    const startClock = new Date(runningMs).toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' });
    runningMs += (s.durSec || 240) * 1000;
    const div = document.createElement('div'); div.className = `queue-item ${s.isVip ? 'vip' : ''}`; div.draggable = true;
    div.ondragstart = () => { dragIdx = i; div.classList.add('dragging'); };
    div.ondragend = () => div.classList.remove('dragging');
    div.ondragover = e => { e.preventDefault(); div.classList.add('drag-over'); };
    div.ondragleave = () => div.classList.remove('drag-over');
    div.ondrop = e => { e.preventDefault(); div.classList.remove('drag-over'); if (dragIdx !== null) moveQueueItem(dragIdx, i); dragIdx = null; };
    const badge = s.isVip ? '<span class="status-tag vip">VIP</span>' : (i === 0 ? '<span class="status-tag next">UP NEXT</span>' : '<span class="status-tag idle">QUEUED</span>');
    const singerStr = s.singer2 ? `👥 ${escapeHtml(s.singer)} vs ${escapeHtml(s.singer2)}` : (s.singer ? `🎤 ${escapeHtml(s.singer)}` : '');
    div.innerHTML = `<div class="queue-item-info"><div class="queue-item-title">${badge} ${i+1}. ${escapeHtml(s.title)}</div><div class="queue-item-sub">⏱ ~${startClock} (${fmtTime(s.durSec||240)}) ${singerStr}</div></div><div class="queue-actions"><button class="btn-sm" onclick="moveQueueItem(${i},${i-1})">▲</button><button class="btn-sm" onclick="moveQueueItem(${i},${i+1})">▼</button><button class="btn-primary btn-sm" onclick="playSpecificFromQueue(${i})">▶</button><button class="btn-gold btn-sm" onclick="makeVipQueue(${i})">👑</button><button class="btn-danger btn-sm" onclick="removeFromQueue(${i})">✕</button></div>`;
    c.appendChild(div);
  });
}

function logPlayedSong(song, scoreTxt) {
  if (!song) return;
  const time = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' });
  playedLog.unshift({ source: song.source, videoId: song.videoId || '', title: song.title, singer: song.singer || '', singer2: song.singer2 || '', time, scoreTxt: scoreTxt || '', durSec: song.durSec || 240 });
  if (playedLog.length > 50) playedLog.pop();
  safeStorage.set('ktv_played_log', JSON.stringify(playedLog)); renderPlayedLog();
}
function renderPlayedLog() {
  const el = document.getElementById('played-log-list'); if (!el) return;
  if (!playedLog.length) { el.innerHTML = '<div class="empty-msg">Belum ada lagu selesai dinyanyikan.</div>'; return; }
  el.innerHTML = '';
  playedLog.forEach(item => {
    const row = document.createElement('div'); row.className = 'local-row';
    row.innerHTML = `<div class="local-row-title">[${item.time}] ${escapeHtml(item.title)} ${item.singer ? '('+escapeHtml(item.singer)+')' : ''}</div>${item.scoreTxt ? `<span class="status-pill online">${escapeHtml(item.scoreTxt)}</span>` : ''}${item.videoId ? '<button class="btn-primary btn-sm">↺</button>' : ''}`;
    const btn = row.querySelector('button');
    if (btn) btn.onclick = () => addToQueue({ source: 'youtube', videoId: item.videoId, title: item.title, singer: item.singer, singer2: item.singer2, durSec: item.durSec }, false);
    el.appendChild(row);
  });
}

function recordSongOutcome(song) {
  const s1 = Math.floor(Math.random() * 19) + 82;
  const addBoard = (name, sc) => { const n = (name || 'Penyanyi').trim(); if (!leaderboard[n]) leaderboard[n] = { name: n, songs: 0, best: 0 }; leaderboard[n].songs += 1; if (sc > leaderboard[n].best) leaderboard[n].best = sc; };
  addBoard(song?.singer, s1);
  if (song?.singer2) {
    const s2 = Math.floor(Math.random() * 19) + 82; addBoard(song.singer2, s2);
    safeStorage.set('ktv_leaderboard', JSON.stringify(leaderboard)); renderLeaderboard(); syncTvStandbyData();
    logPlayedSong(song, `${s1}-${s2}`);
    const win = s1 === s2 ? 'Seri!' : (s1 > s2 ? song.singer : song.singer2);
    return { isDuet: true, s1, s2, n1: song.singer || 'Penyanyi 1', n2: song.singer2, win, toastTxt: `👥 Battle: ${song.singer||'P1'} (${s1}) vs ${song.singer2} (${s2}) — 🏆 ${win}!` };
  }
  safeStorage.set('ktv_leaderboard', JSON.stringify(leaderboard)); renderLeaderboard(); syncTvStandbyData();
  logPlayedSong(song, `${s1}/100`);
  return { isDuet: false, s1, toastTxt: `🏆 Skor ${song?.singer || 'Penyanyi'}: ${s1}/100!` };
}

function renderLeaderboard() {
  const el = document.getElementById('leaderboard-list'), arr = Object.values(leaderboard).sort((a,b) => b.best - a.best || b.songs - a.songs);
  if (!arr.length) { el.innerHTML = '<div class="empty-msg">Belum ada markah direkodkan.</div>'; return; }
  el.innerHTML = arr.slice(0, 15).map((r, i) => `<div class="local-row"><div class="local-row-title">${i===0?'🥇':i===1?'🥈':i===2?'🥉':'🎤'} ${escapeHtml(r.name)} (${r.songs} lagu)</div><span class="status-pill online">${r.best}</span></div>`).join('');
}
function toggleFavorite(song) {
  if (song.source !== 'youtube') return;
  const idx = favorites.findIndex(f => f.videoId === song.videoId);
  if (idx >= 0) { favorites.splice(idx, 1); showToast('Dibuang dari kegemaran.'); } else { favorites.unshift(song); showToast('⭐ Disimpan ke Kegemaran!'); }
  safeStorage.set('ktv_favorites', JSON.stringify(favorites)); renderFavorites();
}
function renderFavorites() {
  const el = document.getElementById('fav-list'); if (!favorites.length) { el.innerHTML = '<div class="empty-msg">Belum ada lagu kegemaran.</div>'; return; }
  el.innerHTML = '';
  favorites.forEach((s, i) => {
    const r = document.createElement('div'); r.className = 'local-row';
    r.innerHTML = `<div class="local-row-title">⭐ ${escapeHtml(s.title)}</div><div style="display:flex;gap:5px;"><button class="btn-primary btn-sm">+ Q</button><button class="btn-danger btn-sm" onclick="favorites.splice(${i},1);safeStorage.set('ktv_favorites',JSON.stringify(favorites));renderFavorites();">✕</button></div>`;
    r.querySelector('button').onclick = () => addToQueue({ ...s, singer: document.getElementById('host-singer').value.trim() }, false);
    el.appendChild(r);
  });
}

function handleLocalFiles(fileList) {
  const allowed = /\.(mp4|webm|mkv|avi|mov|mp3|m4a|ogg|wav)$/i; let added = 0;
  Array.from(fileList).forEach(f => {
    if (f.type.startsWith('video/') || f.type.startsWith('audio/') || allowed.test(f.name)) {
      localLibrary.push({ source: 'local', title: f.name.replace(/\.[^/.]+$/, ''), channel: `${(f.size/1048576).toFixed(1)} MB`, durSec: 240, blobUrl: URL.createObjectURL(f) }); added++;
    }
  });
  localLibrary.sort((a,b) => a.title.localeCompare(b.title)); renderLocalLibrary(); showToast(`📁 ${added} fail dimuatkan!`);
}
function renderLocalLibrary() {
  const q = document.getElementById('local-filter').value.trim().toLowerCase(), flt = localLibrary.filter(f => f.title.toLowerCase().includes(q));
  document.getElementById('local-count').textContent = `Menunjukkan ${flt.length} daripada ${localLibrary.length} fail.`;
  const el = document.getElementById('local-list'); el.innerHTML = '';
  flt.slice(0, 100).forEach(s => {
    const r = document.createElement('div'); r.className = 'local-row';
    r.innerHTML = `<div class="local-row-title">🎬 ${escapeHtml(s.title)}</div><div style="display:flex;gap:5px;"><button class="btn-primary btn-sm">+ Q</button><button class="btn-gold btn-sm">👑 VIP</button></div>`;
    const b = r.querySelectorAll('button'); b[0].onclick = () => addToQueue(s, false); b[1].onclick = () => addToQueue(s, true); el.appendChild(r);
  });
}
function exportSetlistJson() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), eventName, queue: queue.filter(s => s.source === 'youtube'), favorites }, null, 2)], { type: 'application/json' }));
  a.download = `ChromeKTV_Setlist_${new Date().toISOString().slice(0,10)}.json`; a.click(); showToast('⬇ Setlist dieksport!');
}
function importSetlistJson(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (Array.isArray(data.queue)) { data.queue.forEach(s => { if (!isDuplicateSong(s)) queue.push(s); }); saveAndRenderQueue(); syncTvTicker(); }
      if (Array.isArray(data.favorites)) { data.favorites.forEach(f => { if (!favorites.some(x => x.videoId === f.videoId)) favorites.push(f); }); safeStorage.set('ktv_favorites', JSON.stringify(favorites)); renderFavorites(); }
      broadcastStateToRemotes(); showToast('⬆ Setlist diimport!');
    } catch { showToast('❌ Fail JSON tidak sah!'); }
  }; r.readAsText(file);
}

function setTheme(thm) { applyTheme(thm); safeStorage.set('ktv_theme', thm); if (isTvConnected) sendToTv({ type: 'SET_THEME', theme: thm }); broadcastStateToRemotes(); }
function applyTheme(thm) { currentTheme = thm; document.documentElement.setAttribute('data-theme', thm); document.documentElement.style.removeProperty('--dyn-accent'); ['neon','gold','midnight'].forEach(t => document.getElementById(`thm-${t}`)?.classList.toggle('btn-active', t === thm)); }

function togglePlayPause() { if (!currentSong) return; isPaused = !isPaused; sendPlayerCmd(isPaused ? 'pause' : 'play'); }
function sendPlayerCmd(action) {
  if (!currentSong) return;
  if (action === 'play') { isPaused = false; document.getElementById('np-eq').classList.add('playing'); wakeVisualizer(); fadeVolume(0, musicVol, 280); }
  if (action === 'pause') { isPaused = true; document.getElementById('np-eq').classList.remove('playing'); }
  updateDimState();
  if (action === 'pause') fadeVolume(musicVol, 0, 240, () => { if (isTvConnected) sendToTv({ type: 'CMD', action }); else execCmdOnElement(action, 'local'); });
  else { if (isTvConnected) sendToTv({ type: 'CMD', action }); else execCmdOnElement(action, 'local'); }
}
function execCmdOnElement(action, prefix) {
  const ytObj = prefix === 'tv' ? tvPlayer : localPlayer, vid = document.getElementById(`${prefix}-video`);
  if (vid.style.display === 'block') {
    if (action==='play') vid.play().catch(()=>{}); if (action==='pause') vid.pause();
    if (action==='restart') { vid.currentTime=0; vid.play().catch(()=>{}); } if (action==='mute') vid.muted=true; if (action==='unmute') vid.muted=false;
  } else if (ytObj?.playVideo) {
    try { if (action==='play') ytObj.playVideo(); if (action==='pause') ytObj.pauseVideo(); if (action==='restart') { ytObj.seekTo(0); ytObj.playVideo(); } if (action==='mute') ytObj.mute(); if (action==='unmute') ytObj.unMute(); } catch {}
  }
}
function toggleMute() { if (!currentSong) return; isMuted = !isMuted; document.getElementById('btn-mute').textContent = isMuted ? '🔊' : '🔇'; if (isTvConnected) sendToTv({ type: 'CMD', action: isMuted?'mute':'unmute' }); else execCmdOnElement(isMuted?'mute':'unmute', 'local'); }

// CPU-FRIENDLY SEEKBAR (750MS, HANYA BILA MAIN)
function setupSeekbar() {
  const sl = document.getElementById('seek-slider'), tip = document.getElementById('seek-tooltip');
  const showTip = clientX => {
    const r = sl.getBoundingClientRect(), pct = Math.max(0, Math.min(1, (clientX - r.left) / r.width)), dur = Number(sl.max) || 0;
    tip.style.left = `${pct * 100}%`; tip.textContent = fmtTime(pct * dur); tip.style.display = dur > 0 ? 'block' : 'none';
  };
  sl.addEventListener('mousemove', e => showTip(e.clientX));
  sl.addEventListener('touchmove', e => { if (e.touches[0]) showTip(e.touches[0].clientX); });
  sl.addEventListener('mouseleave', () => tip.style.display = 'none');
  sl.addEventListener('touchend', () => tip.style.display = 'none');
  sl.addEventListener('mousedown', () => isSeeking = true); sl.addEventListener('touchstart', () => isSeeking = true);
  sl.addEventListener('change', () => { isSeeking = false; const sec = Number(sl.value); if (isTvConnected) sendToTv({ type: 'SEEK', sec }); else seekOnElement(sec, 'local'); });
  setInterval(() => {
    if (!isTvConnected && !isSeeking && currentSong && !isPaused) {
      const p = getProgressOnElement('local');
      updateSeekUI(p.cur, p.dur); checkLoopAndOutro(p.cur, p.dur); checkPreloadNext(p.cur, p.dur);
    }
  }, 750);
}
function checkLoopAndOutro(cur, dur) {
  if (loopA !== null && loopB !== null && cur >= loopB) { if (isTvConnected) sendToTv({ type: 'SEEK', sec: loopA }); else seekOnElement(loopA, 'local'); return; }
  if (outroCutSec > 0 && !outroTriggered && dur > 35 && (dur - cur) <= outroCutSec && (dur - cur) > 0) { outroTriggered = true; showToast(`⏩ Auto-Skip Outro (${outroCutSec}s akhir)...`); handleLocalNaturalEnd(); }
}
function seekOnElement(sec, prefix) { const vid = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer; if (vid.style.display === 'block') vid.currentTime = sec; else if (ytObj?.seekTo) try { ytObj.seekTo(sec, true); } catch {} }
function getProgressOnElement(prefix) {
  const vid = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer;
  if (vid.style.display === 'block') return { cur: vid.currentTime || 0, dur: vid.duration || 0 };
  if (ytObj?.getCurrentTime) try { return { cur: ytObj.getCurrentTime() || 0, dur: ytObj.getDuration() || 0 }; } catch {}
  return { cur: 0, dur: 0 };
}
function updateSeekUI(cur, dur) {
  if (isSeeking || !dur) return;
  if (currentSong && (!currentSong.durSec || Math.abs(currentSong.durSec - dur) > 15)) currentSong.durSec = Math.floor(dur);
  const sl = document.getElementById('seek-slider'); sl.max = Math.floor(dur); sl.value = Math.floor(cur);
  document.getElementById('time-cur').textContent = fmtTime(cur); document.getElementById('time-dur').textContent = fmtTime(dur);
}
function fmtTime(s) { s = Math.floor(s||0); return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; }
function sendMarquee() { const inp = document.getElementById('marquee-input'); customTickerNote = inp.value.trim(); syncTvTicker(); showToast('💬 Pengumuman ticker dikemaskini!'); inp.value = ''; }

// DUAL SCREEN (MATIKAN VIDEO CHROMEBOOK BILA TV AKTIF)
async function openTvScreen() {
  if (!IS_HTTP) return showToast('⚠️ Dual-Screen perlukan https:// atau localhost.');
  let features = 'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no';
  if ('getScreenDetails' in window) { try { const d = await window.getScreenDetails(), ext = d.screens.find(s => s !== d.currentScreen); if (ext) features = `left=${ext.availLeft},top=${ext.availTop},width=${ext.availWidth},height=${ext.availHeight},menubar=no,toolbar=no`; } catch {} }
  tvWindow = window.open(`${location.pathname}?mode=tv`, 'ChromeKTV_TV', features);
  if (!tvWindow) showToast('❌ Pop-up disekat! Benarkan pop-up.');
}
function closeTvScreen() { if (tvWindow && !tvWindow.closed) tvWindow.close(); if (!tvConns.length) setTvDisconnected(); }
function setTvConnected() {
  isTvConnected = true;
  if (localPlayer?.stopVideo) try { localPlayer.stopVideo(); } catch {}
  const lv = document.getElementById('local-video'); lv.pause(); lv.removeAttribute('src');
  document.getElementById('player-stage').classList.add('tv-hidden');
  const st = document.getElementById('tv-status'); st.textContent = tvConns.length ? 'TV: Wi-Fi' : 'TV: Aktif'; st.classList.add('online');
  sendToTv({ type: 'SET_THEME', theme: currentTheme }); sendToTv({ type: 'SET_SCORE_MODE', enabled: enableScore });
  sendToTv({ type: 'SET_TICKER_VIS', visible: tickerVisible }); sendToTv({ type: 'SET_QUALITY', quality: ytQuality });
  syncTvStandbyData(); syncTvTicker();
  if (currentSong) sendToTv({ type: 'LOAD_SONG', song: currentSong, startSec: introOffsetSec, rate: playbackRate, semi: pitchSemi, vol: musicVol, quality: ytQuality });
}
function setTvDisconnected() {
  isTvConnected = false; tvWindow = null;
  document.getElementById('player-stage').classList.remove('tv-hidden');
  const st = document.getElementById('tv-status'); st.textContent = 'TV: Off'; st.classList.remove('online');
}
function syncTvStandbyData() { if (isTvConnected) sendToTv({ type: 'STANDBY_INFO', eventName, eventWelcome, roomStatus, qrUrl: getRemoteUrl(), top: Object.values(leaderboard).sort((a,b) => b.best - a.best).slice(0, 3) }); }

// SMART YOUTUBE SEARCH
function parseIsoDur(iso) { const m = (iso||'').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); return m ? (Number(m[1]||0)*3600 + Number(m[2]||0)*60 + Number(m[3]||0)) : 240; }
function setSearchFilter(kw) {
  searchFilter = kw;
  const map = { 'karaoke':'kw-karaoke','minus one':'kw-minus','rock kapak karaoke':'kw-rock','jiwang karaoke':'kw-jiwang','dangdut karaoke':'kw-dangdut','lirik':'kw-lirik','':'kw-none' };
  Object.values(map).forEach(id => document.getElementById(id)?.classList.remove('btn-active'));
  document.getElementById(map[kw])?.classList.add('btn-active');
}
async function fetchYouTubeApi(rawQuery, forcedKw = null) {
  const key = getApiKey(); if (!key) return { items: [], error: 'API Key belum ditetapkan.' };
  const kw = forcedKw !== null ? forcedKw : searchFilter, q = (kw && !rawQuery.toLowerCase().includes(kw)) ? `${rawQuery} ${kw}` : rawQuery, ck = q.toLowerCase();
  if (searchCache[ck]) return { items: searchCache[ck], fromCache: true };
  try {
    const res = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=12&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`);
    const data = await res.json(); if (data.error) return { items: [], error: data.error.message };
    const items = (data.items || []).map(it => ({ source: 'youtube', videoId: it.id.videoId, title: decodeHtmlEntities(it.snippet.title), channel: it.snippet.channelTitle, thumb: it.snippet.thumbnails.medium.url, durSec: 240 }));
    if (items.length) {
      try {
        const dres = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${items.map(x=>x.videoId).join(',')}&key=${encodeURIComponent(key)}`);
        const ddata = await dres.json();
        (ddata.items || []).forEach(v => { const f = items.find(x => x.videoId === v.id); if (f) f.durSec = parseIsoDur(v.contentDetails.duration); });
      } catch {}
    }
    searchCache[ck] = items; const keys = Object.keys(searchCache); if (keys.length > 35) delete searchCache[keys[0]];
    safeStorage.set('ktv_search_cache', JSON.stringify(searchCache)); return { items };
  } catch { return { items: [], error: 'Gagal menyambung ke YouTube.' }; }
}
async function searchYouTube() {
  const q = document.getElementById('search-input').value.trim(); if (!q) return;
  const st = document.getElementById('search-status'), grid = document.getElementById('results-grid');
  st.textContent = `Sedang mencari "${q}"...`; grid.innerHTML = '';
  const res = await fetchYouTubeApi(q);
  if (res.error) { st.innerHTML = `<span style="color:#fda4af;">Ralat: ${escapeHtml(res.error)}</span>`; return; }
  st.textContent = `Dijumpai ${res.items.length} video${res.fromCache ? ' (cache)' : ''}.`; grid.innerHTML = '';
  res.items.forEach(item => {
    const c = document.createElement('div'); c.className = 'result-card';
    c.innerHTML = `<img class="result-thumb" src="${escapeHtml(item.thumb)}" loading="lazy" /><div class="result-body"><div><div class="result-title">${escapeHtml(item.title)}</div><div class="result-channel">${escapeHtml(item.channel)} • ${fmtTime(item.durSec)}</div></div><div class="result-btns"><button class="btn-primary btn-sm">+ Q</button><button class="btn-gold btn-sm">👑 VIP</button><button class="btn-sm" style="flex:0;">⭐</button></div></div>`;
    const b = c.querySelectorAll('button'), add = vip => addToQueue({ ...item, singer: document.getElementById('host-singer').value.trim(), singer2: duetMode ? document.getElementById('host-singer2').value.trim() : '' }, vip);
    b[0].onclick = () => add(false); b[1].onclick = () => add(true); b[2].onclick = () => toggleFavorite(item); grid.appendChild(c);
  });
}

// TV MODE LOGIC (1 SAAT INTERVAL, 3 SAAT NOW SINGING CARD)
let annTimer = null;
function setupTvMode() {
  window.addEventListener('beforeunload', () => sendTvEventToHost({ type: 'TV_CLOSED' }));
  document.addEventListener('contextmenu', e => e.preventDefault());
  setInterval(() => {
    const now = new Date();
    document.getElementById('tv-clock').textContent = now.toLocaleTimeString('ms-MY', { hour12: false });
    document.getElementById('tv-date').textContent = now.toLocaleDateString('ms-MY', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
    const p = getProgressOnElement('tv'); if (p.dur) sendTvEventToHost({ type: 'TIME_UPDATE', cur: p.cur, dur: p.dur });
  }, 1000);
}
function unlockTvFullscreen() { if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(()=>{}); document.getElementById('tv-unlock-bar').style.display = 'none'; execCmdOnElement('play', 'tv'); }
function enforceTvKioskFullscreen() { if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(()=>{}); }

function handleTvIncomingMsg(msg) {
  if (msg.type === 'TV_READY') setTvConnected();
  if (msg.type === 'TV_CLOSED') { if (!tvConns.length) setTvDisconnected(); }
  if (msg.type === 'VIDEO_ERROR') handleVideoError(msg.code);
  if (msg.type === 'TIME_UPDATE') { lastTvProgress = { cur: msg.cur, dur: msg.dur }; updateSeekUI(msg.cur, msg.dur); checkLoopAndOutro(msg.cur, msg.dur); checkPreloadNext(msg.cur, msg.dur); }
  if (msg.type === 'TV_NATURAL_END') {
    const res = recordSongOutcome(currentSong);
    if (enableScore) sendToTv({ type: 'SHOW_SCORE', res, nextTxt: queue.length ? `🎤 ${queue[0].singer||'Seterusnya'}: ${queue[0].title}` : 'Senarai giliran tamat', bufSec: bufferCountdownSec });
    startAutoNextCountdown();
  }
}

function handleHostMsgOnTv(msg) {
  const standby = document.getElementById('tv-standby'), banner = document.getElementById('tv-banner');
  const bottomMask = document.getElementById('tv-bottom-mask'), livePill = document.getElementById('tv-live-pill'), mqEl = document.getElementById('tv-marquee-text');

  if (msg.type === 'LOAD_SONG') {
    standby.style.display = 'none'; document.getElementById('tv-score').style.display = 'none'; document.getElementById('tv-timeup').style.display = 'none';
    const sTxt = msg.song.singer2 ? `👥 ${msg.song.singer} vs ${msg.song.singer2}` : (msg.song.singer || 'Penyanyi');
    banner.textContent = `🎤 ${msg.song.title} (${sTxt})`;
    const ann = document.getElementById('tv-announce-card');
    document.getElementById('tv-ann-singer').textContent = sTxt;
    document.getElementById('tv-ann-title').textContent = msg.song.title;
    ann.classList.add('show'); clearTimeout(annTimer); annTimer = setTimeout(() => ann.classList.remove('show'), 3000);
    if (tvPlayer?.setVolume) try { tvPlayer.setVolume(msg.vol ?? 100); } catch {}
    document.getElementById('tv-video').volume = (msg.vol ?? 100) / 100;
    playSongOnElement(msg.song, 'tv', msg.startSec || 0, msg.rate || 1, msg.semi || 0, msg.quality || ytQuality);
  }
  if (msg.type === 'PRELOAD_LOCAL' && msg.blobUrl) { document.getElementById('preload-video').src = msg.blobUrl; }
  if (msg.type === 'SET_QUALITY') { ytQuality = msg.quality; if (tvPlayer?.setPlaybackQuality) try { tvPlayer.setPlaybackQuality(ytQuality); } catch {} }
  if (msg.type === 'IDLE') { standby.style.display = 'flex'; document.getElementById('tv-score').style.display = 'none'; banner.textContent = `🎤 ${eventName}`; if (tvPlayer?.stopVideo) try { tvPlayer.stopVideo(); } catch {} const v = document.getElementById('tv-video'); v.pause(); v.removeAttribute('src'); }
  if (msg.type === 'TIME_UP') { document.getElementById('tv-timeup-room').textContent = `Terima kasih kerana berkaraoke di ${msg.eventName}! Hubungi kaunter atau hos jika ingin menyambung masa.`; document.getElementById('tv-timeup').style.display = 'flex'; }
  if (msg.type === 'CLEAR_TIME_UP') document.getElementById('tv-timeup').style.display = 'none';
  if (msg.type === 'TICKER_UPDATE') {
    bottomMask.classList.toggle('hidden-ticker', !msg.visible);
    livePill.style.display = msg.mode === 'upcoming' ? 'none' : 'flex';
    if (mqEl.dataset.lastTxt !== msg.text) { mqEl.dataset.lastTxt = msg.text; mqEl.textContent = msg.text; }
  }
  if (msg.type === 'SET_TICKER_VIS') bottomMask.classList.toggle('hidden-ticker', !msg.visible);
  if (msg.type === 'TIMER_TICK') {
    document.getElementById('tv-standby-timer').textContent = msg.timerText;
    livePill.textContent = msg.livePillText; livePill.className = `tv-live-pill ${msg.warnLevel || ''}`;
    const stLabels = { IDLE:'⚪ IDLE / STANDBY', ACTIVE:'🟢 ACTIVE SESSION', EXTEND:'🟡 EXTEND TIME', ENDED:'🔴 SESSION ENDED' };
    const lbl = stLabels[msg.roomStatus] || '⚪ STANDBY';
    document.getElementById('tv-standby-status').textContent = lbl; document.getElementById('tv-corner-status').textContent = lbl;
    document.getElementById('tv-room-badge').textContent = `🎤 ${msg.eventName}`;
  }
  if (msg.type === 'SHOW_SCORE') {
    const r = msg.res, box = document.getElementById('tv-score-content');
    if (r.isDuet) box.innerHTML = `<div style="display:flex;gap:36px;justify-content:center;align-items:center;margin:16px 0;"><div><div style="font-size:1.3rem;">🎤 ${escapeHtml(r.n1)}</div><div class="score-num">${r.s1}</div></div><div style="font-size:2rem;font-weight:900;color:var(--pink);">VS</div><div><div style="font-size:1.3rem;">🎤 ${escapeHtml(r.n2)}</div><div class="score-num">${r.s2}</div></div></div><div style="font-size:1.6rem;font-weight:800;color:var(--gold);">🏆 Pemenang Battle: ${escapeHtml(r.win)}!</div>`;
    else { const msgTxt = r.s1 >= 95 ? '🏆 Suara Emas!' : r.s1 >= 90 ? '🌟 Bintang KTV!' : r.s1 >= 85 ? '🔥 Padu & Mantap!' : '👏 Persembahan Hebat!'; box.innerHTML = `<div class="score-num">${r.s1}</div><div style="font-size:1.7rem;font-weight:700;">${msgTxt}</div>`; }
    document.getElementById('tv-score-next').textContent = `${msg.nextTxt} (dalam ${msg.bufSec || 5}s...)`;
    document.getElementById('tv-score').style.display = 'flex';
    playChime([523.25, 659.25, 783.99, 1046.5], 0.14); playSynthSfx('applause', 65);
  }
  if (msg.type === 'STANDBY_INFO') {
    eventName = msg.eventName; document.getElementById('tv-event-title').textContent = msg.eventName; document.getElementById('tv-event-welcome').textContent = msg.eventWelcome;
    document.getElementById('tv-room-badge').textContent = `🎤 ${msg.eventName}`;
    const qrBox = document.getElementById('tv-standby-qr');
    if (qrBox && typeof QRCode !== 'undefined' && !qrBox.dataset.qrBuilt) { qrBox.innerHTML = ''; new QRCode(qrBox, { text: msg.qrUrl, width: 200, height: 200 }); qrBox.dataset.qrBuilt = '1'; }
    document.getElementById('tv-standby-top').innerHTML = msg.top?.length ? msg.top.map((t, i) => `<div>${i===0?'🥇':i===1?'🥈':'🥉'} <strong>${escapeHtml(t.name)}</strong> — ${t.best} (${t.songs} lagu)</div>`).join('') : 'Belum ada skor lagi.';
  }
  if (msg.type === 'CMD') execCmdOnElement(msg.action, 'tv');
  if (msg.type === 'SEEK') seekOnElement(msg.sec, 'tv');
  if (msg.type === 'SET_VOL') { if (tvPlayer?.setVolume) try { tvPlayer.setVolume(msg.val); } catch {} document.getElementById('tv-video').volume = msg.val/100; }
  if (msg.type === 'SET_PITCH') applyPitchTempoOnElement(msg.semi, msg.rate, 'tv');
  if (msg.type === 'SET_AUDIO_MODE') applyAudioMatrix(msg.mode);
  if (msg.type === 'SET_SCORE_MODE') enableScore = msg.enabled;
  if (msg.type === 'PLAY_SFX') playSynthSfx(msg.sfx, msg.vol);
  if (msg.type === 'SET_THEME') applyTheme(msg.theme);
  if (msg.type === 'SET_DYN_ACCENT') document.documentElement.style.setProperty('--dyn-accent', msg.color);
}

channel.onmessage = e => {
  if (!IS_TV_MODE && !REMOTE_ROOM_ID) handleTvIncomingMsg(e.data);
  else if (IS_TV_MODE) handleHostMsgOnTv(e.data);
};

function switchTab(id, btn) {
  activeTab = id;
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`tab-${id}`).classList.add('active'); btn.classList.add('active');
  updateMiniPlayerVisibility(false);
}
function updateMiniPlayerVisibility(scrolledOut = false) {
  const mp = document.getElementById('mini-player');
  mp.classList.toggle('show', !!currentSong && (scrolledOut || (activeTab !== 'yt' && window.innerWidth <= 1050)));
}
function scrollBackToPlayer() { document.getElementById('player-stage').scrollIntoView({ behavior: 'smooth' }); }

function openSettings() { document.getElementById('api-key-input').value = customApiKey; document.getElementById('new-pin-input').value = ''; document.getElementById('btn-score-set').textContent = `🏆 Skor KTV: ${enableScore ? 'ON' : 'OFF'}`; document.getElementById('settings-modal').classList.add('open'); }
function toggleScoreSetting() { enableScore = !enableScore; document.getElementById('btn-score-set').textContent = `🏆 Skor KTV: ${enableScore ? 'ON' : 'OFF'}`; if (isTvConnected) sendToTv({ type: 'SET_SCORE_MODE', enabled: enableScore }); }
function saveHostSettings() {
  customApiKey = document.getElementById('api-key-input').value.trim(); safeStorage.set('ktv_yt_api_key', customApiKey);
  const np = document.getElementById('new-pin-input').value.trim();
  if (np) { if (/^\d{4,6}$/.test(np)) { hostPin = np; safeStorage.set('ktv_host_pin', hostPin); } else return showToast('❌ PIN mestilah 4 hingga 6 digit!'); }
  document.getElementById('settings-modal').classList.remove('open'); showToast('✅ Tetapan disimpan!');
}
function showToast(txt) { const t = document.getElementById('toast'); t.textContent = txt; t.style.display = 'block'; clearTimeout(t._tm); t._tm = setTimeout(() => t.style.display = 'none', 3200); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function decodeHtmlEntities(s) { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; }
