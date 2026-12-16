window.__ktvBooted = true;
const DEFAULT_YT_API_KEY = 'AIzaSyDUznSE7aFbggU6kXuFLA1rW3rhIYsz6XQ';

const safeStorage = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
function safeJson(k, fallback) {
  try { const raw = safeStorage.get(k, ''); return raw ? JSON.parse(raw) : fallback; }
  catch { return fallback; }
}
let channel = { postMessage: () => {}, onmessage: null };
try { if ('BroadcastChannel' in window && location.protocol.startsWith('http')) channel = new BroadcastChannel('chromektv_pro_v5'); } catch {}

const params = new URLSearchParams(location.search);
const IS_TV_MODE = params.get('mode') === 'tv';
const REMOTE_ROOM_ID = params.get('remote');
const IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';

try {
  const iconUri = document.getElementById('app-favicon').href;
  const manifest = {
    name: 'ChromeKTV PRO v5.0', short_name: 'ChromeKTV',
    start_url: location.pathname || '/', display: 'standalone',
    background_color: '#05070e', theme_color: '#05070e',
    icons: [{ src: iconUri, sizes: '192x192', type: 'image/svg+xml' }, { src: iconUri, sizes: '512x512', type: 'image/svg+xml' }]
  };
  document.getElementById('pwa-manifest').href = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
} catch {}

let ytReady = false, localPlayer = null, tvPlayer = null, tvWindow = null, isTvConnected = false;
let isMuted = false, isPaused = false, isSeeking = false, enableScore = true;
let musicVol = 100, sfxVol = 85, duckTimer = null, playbackRate = 1;
let searchFilter = 'karaoke', currentAudioMode = 'stereo', audioRouter = null;
let introOffsetSec = Number(safeStorage.get('ktv_intro_sec', '0'));
let outroCutSec = Number(safeStorage.get('ktv_outro_sec', '0'));
let outroTriggered = false;

let currentSong = null;
let queue = safeJson('ktv_queue', []);
let favorites = safeJson('ktv_favorites', []);
let leaderboard = safeJson('ktv_leaderboard', {});
let customApiKey = safeStorage.get('ktv_yt_api_key', '');
let hostPin = safeStorage.get('ktv_host_pin', '1234');
let searchCache = safeJson('ktv_search_cache', {});
let localLibrary = [];

let eventName = safeStorage.get('ktv_event_name', 'Bilik VIP 01 • Majlis Karaoke');
let eventWelcome = safeStorage.get('ktv_event_welcome', 'Imbas Kod QR untuk meminta lagu kegemaran anda!');
let sessionEnd = Number(safeStorage.get('ktv_session_end', '0'));
let sessionWarned = false, currentTheme = safeStorage.get('ktv_theme', 'neon');
let marqueeText = `🎤 ${eventName} — ${eventWelcome}`;

let roomId = safeStorage.get('ktv_room_id', '') || ('ktv-' + Math.random().toString(36).slice(2, 8));
safeStorage.set('ktv_room_id', roomId);
let hostPeer = null, remoteConns = [], guestPeer = null, guestConn = null, lastRemQueue = [];
let pinEntry = '', pinCallback = null, pinHardLock = false;
let autoNextTimer = null, autoNextRemain = 0, lastTvProgress = { cur: 0, dur: 0 };

function getApiKey() { return (customApiKey && customApiKey.trim()) || DEFAULT_YT_API_KEY; }
function setSfxVolume(val) { sfxVol = Number(val); }
function setIntroOffset(val) { introOffsetSec = Number(val); safeStorage.set('ktv_intro_sec', val); }
function setOutroCut(val) { outroCutSec = Number(val); safeStorage.set('ktv_outro_sec', val); }
function onRemoteSingerInput(val) { safeStorage.set('ktv_rem_singer', val); renderRemoteQueue(lastRemQueue); }

function runOpeningChecks() {
  setTimeout(() => document.getElementById('chk-audio').classList.add('ready'), 350);
  setTimeout(() => {
    const apiPill = document.getElementById('chk-api');
    apiPill.textContent = getApiKey() ? '🔍 API Ready ✓' : '🔍 Offline Mode ✓';
    apiPill.classList.add('ready');
  }, 750);
  setTimeout(() => document.getElementById('chk-sync').classList.add('ready'), 1150);
}
window.dismissOpening = function(chime = false) {
  const sp = document.getElementById('opening-splash');
  if (!sp || sp.classList.contains('hide')) return;
  if (chime) playChime([440, 554.37, 659.25, 880], 0.08);
  sp.classList.add('hide'); setTimeout(() => sp.style.display = 'none', 600);
};
function replayOpening() {
  document.getElementById('settings-modal').classList.remove('open');
  const sp = document.getElementById('opening-splash');
  sp.style.display = 'flex'; sp.classList.remove('hide');
  setTimeout(() => dismissOpening(false), 2400);
}

function bootApp() {
  applyTheme(currentTheme);
  if (!IS_HTTP) {
    document.getElementById('protocol-alert').style.display = 'block';
    document.getElementById('proto-name').textContent = location.protocol;
  }
  if (REMOTE_ROOM_ID) {
    document.getElementById('opening-splash').style.display = 'none';
    document.getElementById('remote-view').style.display = 'block';
    waitForPeer(() => initGuestRemote(REMOTE_ROOM_ID));
  } else {
    runOpeningChecks();
    setTimeout(() => dismissOpening(false), 2600);
    if (IS_TV_MODE) {
      document.body.classList.add('tv-mode');
      document.getElementById('tv-view').style.display = 'block';
      setupTvMode();
    } else {
      document.getElementById('controller-view').style.display = 'block';
      initHostUI();
      if (IS_HTTP) waitForPeer(initHostPeer);
    }
    if (window.YT && window.YT.Player && !ytReady) onYouTubeIframeAPIReady();
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootApp);
else bootApp();

function waitForPeer(cb, tries = 0) {
  if (typeof Peer !== 'undefined') return cb();
  if (tries < 30) setTimeout(() => waitForPeer(cb, tries + 1), 500);
}

function initHostUI() {
  document.getElementById('hdr-event-name').textContent = eventName;
  document.getElementById('inp-event-name').value = eventName;
  document.getElementById('inp-event-welcome').value = eventWelcome;
  document.getElementById('inp-intro-offset').value = String(introOffsetSec);
  document.getElementById('inp-outro-cut').value = String(outroCutSec);
  renderQueue(); renderFavorites(); renderLeaderboard(); setupSeekbar(); startHostClockTimer();
  document.addEventListener('keydown', handleHostShortcuts);
}
function handleHostShortcuts(e) {
  if (['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) return;
  if (document.getElementById('pin-modal').classList.contains('open')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlayPause(); }
  else if (e.key.toLowerCase() === 'n') playNextInQueue(true);
  else if (e.key.toLowerCase() === 'm') toggleMute();
  else if (['1','2','3','4'].includes(e.key)) triggerSfx({'1':'applause','2':'cheer','3':'drum','4':'airhorn'}[e.key]);
}

window.onYouTubeIframeAPIReady = function() {
  if (REMOTE_ROOM_ID || ytReady) return;
  ytReady = true;
  const pVars = { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, disablekb: 1, fs: 0, iv_load_policy: 3 };
  if (IS_HTTP) pVars.origin = location.origin;
  const patchRef = p => { try { const ifr = p.getIframe(); if (ifr) ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin'); } catch {} };

  if (IS_TV_MODE) {
    tvPlayer = new YT.Player('tv-player', {
      height: '100%', width: '100%', playerVars: pVars,
      events: {
        onReady: e => { patchRef(e.target); channel.postMessage({ type: 'TV_READY' }); },
        onStateChange: e => { if (e.data === YT.PlayerState.ENDED) channel.postMessage({ type: 'TV_NATURAL_END' }); },
        onError: e => channel.postMessage({ type: 'VIDEO_ERROR', code: e.data })
      }
    });
  } else {
    localPlayer = new YT.Player('local-player', {
      height: '100%', width: '100%', playerVars: pVars,
      events: {
        onReady: e => patchRef(e.target),
        onStateChange: e => { if (!isTvConnected && e.data === YT.PlayerState.ENDED) handleLocalNaturalEnd(); },
        onError: e => { if (!isTvConnected) handleVideoError(e.data); }
      }
    });
  }
};

function openHostAction(fn) {
  pinHardLock = false;
  document.getElementById('pin-modal-title').textContent = '🔒 Pengesahan PIN Hos';
  document.getElementById('pin-modal-desc').textContent = 'Masukkan PIN Hos untuk akses tetapan/tindakan ini.';
  document.getElementById('pin-cancel-btn').style.display = 'inline-flex';
  pinCallback = fn; pinClear();
  document.getElementById('pin-modal').classList.add('open');
}
function lockHostScreen() {
  pinHardLock = true;
  document.getElementById('pin-modal-title').textContent = '🔐 Skrin Hos Dikunci';
  document.getElementById('pin-modal-desc').textContent = 'Masukkan PIN Hos untuk membuka semula papan kawalan.';
  document.getElementById('pin-cancel-btn').style.display = 'none';
  pinCallback = () => showToast('🔓 Papan kawalan dibuka!');
  pinClear(); document.getElementById('pin-modal').classList.add('open');
}
function pinKey(d) { if (pinEntry.length < 6) { pinEntry += d; updatePinDots(); } }
function pinClear() { pinEntry = ''; updatePinDots(); }
function updatePinDots() { document.getElementById('pin-dots').textContent = pinEntry ? '•'.repeat(pinEntry.length) : '----'; }
function pinSubmit() {
  if (pinEntry === hostPin) { const cb = pinCallback; closePinModal(); if (cb) cb(); }
  else { pinClear(); showToast('❌ PIN Hos tidak sah!'); }
}
function closePinModal() { if (!pinHardLock || pinEntry === hostPin) document.getElementById('pin-modal').classList.remove('open'); }

function getRemoteUrl() { return `${location.origin}${location.pathname}?remote=${encodeURIComponent(roomId)}`; }
function initHostPeer() {
  if (typeof Peer === 'undefined') return;
  hostPeer = new Peer(roomId);
  hostPeer.on('error', err => {
    if (err.type === 'unavailable-id') { roomId = 'ktv-' + Math.random().toString(36).slice(2, 8); safeStorage.set('ktv_room_id', roomId); initHostPeer(); }
  });
  hostPeer.on('connection', conn => {
    remoteConns.push(conn); updateGuestCount();
    conn.on('open', () => conn.send({ type: 'STATE', currentSong: slimSong(currentSong), queue: queue.map(slimSong), eventName, theme: currentTheme }));
    conn.on('data', msg => handleGuestMessage(conn, msg));
    conn.on('close', () => { remoteConns = remoteConns.filter(c => c !== conn); updateGuestCount(); });
  });
}
function slimSong(s) { return s ? { videoId: s.videoId || '', title: s.title, singer: s.singer || '' } : null; }
function updateGuestCount() { const p = document.getElementById('remote-count-pill'); p.textContent = `📱 Tetamu: ${remoteConns.length}`; p.classList.toggle('online', remoteConns.length > 0); }
function broadcastStateToRemotes() {
  const payload = { type: 'STATE', currentSong: slimSong(currentSong), queue: queue.map(slimSong), eventName, theme: currentTheme };
  remoteConns.forEach(c => { if (c.open) c.send(payload); });
}
async function handleGuestMessage(conn, msg) {
  if (msg.type === 'ADD_SONG' && msg.song) {
    if (isDuplicateSong(msg.song)) { if (conn.open) conn.send({ type: 'GUEST_ALERT', text: '⚠️ Lagu ini sudah berada dalam senarai giliran!' }); return; }
    addToQueue({ ...msg.song, isVip: false }, false, true);
    if (conn.open) conn.send({ type: 'GUEST_ALERT', text: `✅ "${msg.song.title}" dimasukkan ke giliran!` });
  }
  if (msg.type === 'GUEST_GREETING' && msg.text) {
    const clean = String(msg.text).slice(0, 70), who = msg.singer ? String(msg.singer).slice(0, 20) : 'Tetamu';
    marqueeText = `💬 ${who}: "${clean}"   •   🎤 ${eventName}`;
    if (isTvConnected) channel.postMessage({ type: 'MARQUEE', text: marqueeText });
    showToast(`💬 Ucapan daripada ${who}: ${clean}`);
  }
  if (msg.type === 'SEARCH') { const res = await fetchYouTubeApi(msg.query, 'karaoke'); if (conn.open) conn.send({ type: 'SEARCH_RESULTS', items: res.items, error: res.error }); }
}

function openQrModal() {
  if (!IS_HTTP) return showToast('⚠️ QR Remote perlukan https:// atau localhost.');
  const url = getRemoteUrl(), box = document.getElementById('qr-container'); box.innerHTML = '';
  if (typeof QRCode !== 'undefined') new QRCode(box, { text: url, width: 200, height: 200 });
  else box.innerHTML = '<div style="color:#000;padding:12px;">QR sedang dimuatkan... salin pautan di bawah.</div>';
  document.getElementById('qr-link-text').textContent = url;
  document.getElementById('qr-modal').classList.add('open');
}
function copyRemoteLink() { navigator.clipboard?.writeText(getRemoteUrl()); showToast('📋 Pautan Mod Tetamu disalin!'); }

function initGuestRemote(targetId) {
  document.getElementById('rem-singer').value = safeStorage.get('ktv_rem_singer', '');
  const pill = document.getElementById('rem-conn-pill');
  if (typeof Peer === 'undefined') { pill.textContent = '❌ Ralat PeerJS'; return; }
  guestPeer = new Peer();
  guestPeer.on('open', () => {
    guestConn = guestPeer.connect(targetId);
    guestConn.on('open', () => { pill.textContent = '🟢 Disambung'; pill.classList.add('online'); });
    guestConn.on('data', msg => {
      if (msg.type === 'STATE') {
        if (msg.theme) applyTheme(msg.theme);
        if (msg.eventName) document.getElementById('rem-event-sub').textContent = msg.eventName;
        document.getElementById('rem-now-playing').textContent = msg.currentSong ? `🎵 ${msg.currentSong.title}${msg.currentSong.singer ? ' (' + msg.currentSong.singer + ')' : ''}` : 'Tiada lagu dimainkan';
        lastRemQueue = msg.queue || []; renderRemoteQueue(lastRemQueue);
      }
      if (msg.type === 'SEARCH_RESULTS') renderRemoteResults(msg.items || [], msg.error);
      if (msg.type === 'GUEST_ALERT') showToast(msg.text);
    });
    guestConn.on('close', () => { pill.textContent = '🔴 Terputus'; pill.classList.remove('online'); });
  });
  guestPeer.on('error', () => { pill.textContent = '🔴 Gagal Sambung'; pill.classList.remove('online'); });
}
function remSend(p) { if (!guestConn?.open) return showToast('❌ Belum bersambung ke bilik!'); guestConn.send(p); }
function remAddUrl() {
  const inp = document.getElementById('rem-url'), vid = extractVideoId(inp.value);
  if (!vid) return showToast('❌ Pautan YouTube tidak sah!');
  const singer = document.getElementById('rem-singer').value.trim() || 'Tetamu';
  remSend({ type: 'ADD_SONG', song: { source: 'youtube', videoId: vid, title: `Lagu YouTube (${vid})`, channel: 'Tetamu', singer } });
  inp.value = '';
}
function remSearch() {
  const q = document.getElementById('rem-search-q').value.trim(); if (!q) return;
  document.getElementById('rem-search-status').textContent = `Mencari "${q}"...`; remSend({ type: 'SEARCH', query: q });
}
function remSendCheer() {
  const inp = document.getElementById('rem-marquee'); if (!inp.value.trim()) return;
  remSend({ type: 'GUEST_GREETING', text: inp.value.trim(), singer: document.getElementById('rem-singer').value.trim() || 'Tetamu' });
  inp.value = ''; showToast('💬 Ucapan dihantar!');
}
function renderRemoteResults(items, error) {
  const st = document.getElementById('rem-search-status'), box = document.getElementById('rem-results'); box.innerHTML = '';
  if (error) { st.textContent = `⚠️ ${error}`; return; }
  st.textContent = `Dijumpai ${items.length} lagu:`;
  items.forEach(item => {
    const row = document.createElement('div'); row.className = 'local-row';
    row.innerHTML = `<div class="local-row-title">${escapeHtml(item.title)}</div><button class="btn-primary btn-sm">+ Queue</button>`;
    row.querySelector('button').onclick = () => remSend({ type: 'ADD_SONG', song: { ...item, singer: document.getElementById('rem-singer').value.trim() || 'Tetamu' } });
    box.appendChild(row);
  });
}
function renderRemoteQueue(q) {
  document.getElementById('rem-q-count').textContent = q.length;
  const me = (document.getElementById('rem-singer').value || '').trim().toLowerCase();
  const myIdx = me ? q.findIndex(s => (s.singer || '').toLowerCase() === me) : -1;
  document.getElementById('rem-my-pos').textContent = myIdx >= 0 ? `📍 Kedudukan giliran anda: #${myIdx + 1}` : '';
  const el = document.getElementById('rem-queue');
  if (!q.length) { el.innerHTML = '<div class="empty-msg">Senarai kosong.</div>'; return; }
  el.innerHTML = q.map((s, i) => {
    const mine = me && (s.singer || '').toLowerCase() === me;
    return `<div class="local-row" style="${mine ? 'border-color:var(--cyan);background:rgba(34,211,238,0.1);' : ''}"><div class="local-row-title">${i+1}. ${escapeHtml(s.title)} ${s.singer ? '('+escapeHtml(s.singer)+')' : ''}</div></div>`;
  }).join('');
}

function initAudioRouter(videoEl) {
  if (audioRouter) return audioRouter;
  const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaElementSource(videoEl), sp = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2);
  const gLL = ctx.createGain(), gLR = ctx.createGain(), gRL = ctx.createGain(), gRR = ctx.createGain();
  src.connect(sp); sp.connect(gLL,0); gLL.connect(mg,0,0); sp.connect(gLR,0); gLR.connect(mg,0,1); sp.connect(gRL,1); gRL.connect(mg,0,0); sp.connect(gRR,1); gRR.connect(mg,0,1); mg.connect(ctx.destination);
  audioRouter = { ctx, gLL, gLR, gRL, gRR }; applyAudioMatrix(currentAudioMode); return audioRouter;
}
function applyAudioMatrix(mode) {
  currentAudioMode = mode; if (!audioRouter) return; const { gLL, gLR, gRL, gRR } = audioRouter;
  if (mode === 'stereo') { gLL.gain.value = 1; gRR.gain.value = 1; gLR.gain.value = 0; gRL.gain.value = 0; }
  else if (mode === 'left') { gLL.gain.value = 1; gLR.gain.value = 1; gRL.gain.value = 0; gRR.gain.value = 0; }
  else { gLL.gain.value = 0; gLR.gain.value = 0; gRL.gain.value = 1; gRR.gain.value = 1; }
}
function setAudioMode(mode) {
  currentAudioMode = mode; ['stereo','left','right'].forEach(m => document.getElementById(`aud-${m}`).classList.toggle('btn-active', m === mode));
  if (isTvConnected) channel.postMessage({ type: 'SET_AUDIO_MODE', mode }); else applyAudioMatrix(mode);
}
function setMusicVolume(val) { musicVol = Number(val); applyActualVolume(musicVol); if (isTvConnected) channel.postMessage({ type: 'SET_VOL', val: musicVol }); }
function applyActualVolume(val) { if (localPlayer?.setVolume) try { localPlayer.setVolume(val); } catch {} document.getElementById('local-video').volume = val / 100; }
function setTempo(rate) {
  playbackRate = rate; ['0.85','0.9','1','1.1'].forEach(r => document.getElementById(`spd-${r}`).classList.toggle('btn-active', Number(r) === rate));
  if (isTvConnected) channel.postMessage({ type: 'SET_RATE', rate }); else applyRateOnElement(rate, 'local');
}
function applyRateOnElement(rate, prefix) {
  const vid = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer;
  if (vid.style.display === 'block') vid.playbackRate = rate; else if (ytObj?.setPlaybackRate) try { ytObj.setPlaybackRate(rate); } catch {}
}

function triggerSfx(type) {
  const duckVol = Math.max(12, Math.round(musicVol * 0.25));
  if (isTvConnected) { channel.postMessage({ type: 'SET_VOL', val: duckVol }); channel.postMessage({ type: 'PLAY_SFX', sfx: type, vol: sfxVol }); }
  else { applyActualVolume(duckVol); playSynthSfx(type, sfxVol); }
  clearTimeout(duckTimer);
  duckTimer = setTimeout(() => { if (isTvConnected) channel.postMessage({ type: 'SET_VOL', val: musicVol }); else applyActualVolume(musicVol); }, 1600);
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
      if (type === 'cheer') [523.25, 659.25, 783.99].forEach(f => {
        const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(f, now);
        og.gain.setValueAtTime(0.08 * v, now); og.gain.exponentialRampToValueAtTime(0.001, now + 1.2); o.connect(og); og.connect(ctx.destination); o.start(now); o.stop(now + 1.25);
      });
    } else if (type === 'drum') {
      for (let i = 0; i < 12; i++) {
        const t = now + i * 0.08, o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.06);
        g.gain.setValueAtTime(0.25 * v, t); g.gain.exponentialRampToValueAtTime(0.01, t + 0.07); o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.08);
      }
    } else if (type === 'airhorn') {
      [349.2, 440, 523.3].forEach(f => {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, now);
        g.gain.setValueAtTime(0.14 * v, now); g.gain.setValueAtTime(0.14 * v, now + 0.45); g.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
        o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.9);
      });
    }
  } catch {}
}
function playChime(notes, vol) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(vol, ctx.currentTime + i * 0.09); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.09 + 0.5);
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + i * 0.09); o.stop(ctx.currentTime + i * 0.09 + 0.55);
    });
  } catch {}
}

function startSong(song) {
  cancelAutoNext(); outroTriggered = false; currentSong = song; isPaused = false;
  document.getElementById('np-eq').classList.add('playing');
  document.getElementById('now-playing-title').textContent = `${song.title}${song.singer ? ' (🎤 ' + song.singer + ')' : ''}`;
  document.getElementById('vocal-bar').style.display = song.source === 'local' ? 'inline-flex' : 'none';
  broadcastStateToRemotes();
  const nextTxt = queue.length > 0 ? `${queue[0].title}${queue[0].singer ? ' - ' + queue[0].singer : ''}` : 'Tiada lagi';
  if (isTvConnected) channel.postMessage({ type: 'LOAD_SONG', song, nextTitle: nextTxt, startSec: introOffsetSec, rate: playbackRate });
  else playSongOnElement(song, 'local', introOffsetSec, playbackRate);
}

function playSongOnElement(song, prefix, startSec = 0, rate = 1) {
  const ytWrap = document.getElementById(`${prefix}-yt-wrap`), videoEl = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer;
  if (song.source === 'local') {
    if (ytObj?.stopVideo) try { ytObj.stopVideo(); } catch {}
    ytWrap.style.display = 'none'; videoEl.style.display = 'block'; videoEl.src = song.blobUrl; videoEl.playbackRate = rate;
    if (startSec > 0) videoEl.onloadedmetadata = () => { if (videoEl.duration > startSec + 10) videoEl.currentTime = startSec; };
    try { const r = initAudioRouter(videoEl); if (r.ctx.state === 'suspended') r.ctx.resume(); applyAudioMatrix(currentAudioMode); } catch {}
    videoEl.onerror = () => { if (prefix === 'tv') channel.postMessage({ type: 'VIDEO_ERROR', code: 'FAIL_TEMPATAN' }); else if (!isTvConnected) handleVideoError('FAIL_TEMPATAN'); };
    videoEl.play().catch(() => {});
    videoEl.onended = () => { if (prefix === 'tv') channel.postMessage({ type: 'TV_NATURAL_END' }); else if (!isTvConnected) handleLocalNaturalEnd(); };
  } else {
    if (!IS_HTTP) showToast('⚠️ Ralat 153: Buka melalui https:// atau localhost.');
    videoEl.pause(); videoEl.removeAttribute('src'); videoEl.style.display = 'none'; ytWrap.style.display = 'block';
    if (ytReady && ytObj?.loadVideoById) { ytObj.loadVideoById({ videoId: song.videoId, startSeconds: startSec }); setTimeout(() => { try { ytObj.setPlaybackRate(rate); } catch {} }, 900); }
  }
}

function handleVideoError(code) {
  if (code === 153) return showToast('⚠️ Ralat 153: Sila buka melalui https:// atau localhost.');
  showToast(`⚠️ Video bermasalah/disekat (${code}) — Auto-Skip dalam 3 saat...`);
  setTimeout(() => playNextInQueue(true), 3000);
}
function handleLocalNaturalEnd() {
  const sc = recordSingerScore(currentSong);
  if (enableScore) showToast(`🏆 Skor ${currentSong?.singer || 'Penyanyi'}: ${sc}/100!`);
  startAutoNextCountdown();
}
function startAutoNextCountdown() {
  if (!queue.length) return playNextInQueue(true);
  autoNextRemain = 5;
  const bar = document.getElementById('autonext-bar'), txt = document.getElementById('autonext-txt'); bar.classList.add('show');
  txt.textContent = `⏭ Lagu seterusnya (${queue[0].title}) dalam ${autoNextRemain}s...`;
  clearInterval(autoNextTimer);
  autoNextTimer = setInterval(() => {
    autoNextRemain--;
    if (autoNextRemain <= 0) { cancelAutoNext(); playNextInQueue(true); }
    else txt.textContent = `⏭ Lagu seterusnya (${queue[0].title}) dalam ${autoNextRemain}s...`;
  }, 1000);
}
function confirmAutoNextNow() { cancelAutoNext(); playNextInQueue(true); }
function cancelAutoNext() { clearInterval(autoNextTimer); document.getElementById('autonext-bar').classList.remove('show'); }
function skipIntroJump() {
  if (!currentSong) return;
  const p = isTvConnected ? lastTvProgress : getProgressOnElement('local'), target = Math.floor((p.cur || 0) + 15);
  if (isTvConnected) channel.postMessage({ type: 'SEEK', sec: target }); else seekOnElement(target, 'local');
  showToast('⏩ Lompat +15 saat');
}

function isDuplicateSong(song) { const m = s => s && ((song.videoId && s.videoId === song.videoId) || (!song.videoId && s.title === song.title)); return m(currentSong) || queue.some(m); }
function extractVideoId(u) { const s = u.trim(); if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s; const m = s.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i); return m ? m[1] : null; }
function addFromUrl(isVip = false) {
  const u = document.getElementById('paste-url'), vid = extractVideoId(u.value);
  if (!vid) return showToast('❌ Pautan YouTube tidak sah!');
  addToQueue({ source: 'youtube', videoId: vid, title: `Lagu YouTube (${vid})`, channel: 'Pautan Terus', singer: document.getElementById('host-singer').value.trim() }, isVip);
  u.value = '';
}
function addToQueue(song, isVip = false, skipDup = false) {
  if (!skipDup && isDuplicateSong(song) && !confirm(`Lagu "${song.title}" sudah ada dalam giliran. Tambah juga?`)) return;
  song.isVip = !!isVip;
  if (!currentSong) return startSong(song);
  if (isVip) queue.unshift(song); else queue.push(song);
  saveAndRenderQueue(); syncNextBanner(); broadcastStateToRemotes();
  showToast(isVip ? `👑 VIP Priority: ${song.title}` : `✅ Ditambah: ${song.title}`);
}
function playNextInQueue() {
  cancelAutoNext();
  if (!queue.length) {
    currentSong = null; document.getElementById('np-eq').classList.remove('playing');
    document.getElementById('now-playing-title').textContent = 'Sedia untuk berkaraoke'; document.getElementById('vocal-bar').style.display = 'none';
    if (isTvConnected) channel.postMessage({ type: 'IDLE' });
    else { if (localPlayer?.stopVideo) try { localPlayer.stopVideo(); } catch {} const v = document.getElementById('local-video'); v.pause(); v.removeAttribute('src'); }
    broadcastStateToRemotes(); return;
  }
  const next = queue.shift(); saveAndRenderQueue(); startSong(next);
}
function playSpecificFromQueue(i) { const item = queue.splice(i, 1)[0]; saveAndRenderQueue(); startSong(item); }
function makeVipQueue(i) { const item = queue.splice(i, 1)[0]; item.isVip = true; queue.unshift(item); saveAndRenderQueue(); syncNextBanner(); broadcastStateToRemotes(); showToast(`👑 "${item.title}" dinaikkan ke VIP #1!`); }
function removeFromQueue(i) { queue.splice(i, 1); saveAndRenderQueue(); syncNextBanner(); broadcastStateToRemotes(); }
function clearQueue() { queue = []; saveAndRenderQueue(); syncNextBanner(); broadcastStateToRemotes(); showToast('🗑️ Giliran dikosongkan.'); }
function saveAndRenderQueue() { safeStorage.set('ktv_queue', JSON.stringify(queue.filter(s => s.source !== 'local'))); renderQueue(); }

function renderQueue() {
  const c = document.getElementById('queue-list'); document.getElementById('queue-count').textContent = queue.length;
  if (!queue.length) { c.innerHTML = '<div class="empty-msg">Senarai giliran kosong. Pilih lagu atau imbas QR!</div>'; return; }
  c.innerHTML = '';
  queue.forEach((s, i) => {
    const div = document.createElement('div'); div.className = `queue-item ${s.isVip ? 'vip' : ''}`;
    div.innerHTML = `<div class="queue-item-info"><div class="queue-item-title">${s.isVip?'👑 ':''}${i+1}. ${escapeHtml(s.title)}</div><div class="queue-item-sub">${escapeHtml(s.channel||'')}${s.singer ? ' • 🎤 '+escapeHtml(s.singer) : ''}</div></div><div class="queue-actions"><button class="btn-primary btn-sm" onclick="playSpecificFromQueue(${i})">▶</button><button class="btn-gold btn-sm" onclick="makeVipQueue(${i})">👑</button><button class="btn-danger btn-sm" onclick="removeFromQueue(${i})">✕</button></div>`;
    c.appendChild(div);
  });
}

function recordSingerScore(song) {
  const sc = Math.floor(Math.random() * 19) + 82, name = (song?.singer || 'Penyanyi').trim();
  if (!leaderboard[name]) leaderboard[name] = { name, songs: 0, best: 0, total: 0 };
  leaderboard[name].songs += 1; leaderboard[name].total += sc; if (sc > leaderboard[name].best) leaderboard[name].best = sc;
  safeStorage.set('ktv_leaderboard', JSON.stringify(leaderboard)); renderLeaderboard(); syncTvStandbyData(); return sc;
}
function renderLeaderboard() {
  const el = document.getElementById('leaderboard-list'), arr = Object.values(leaderboard).sort((a, b) => b.best - a.best || b.songs - a.songs);
  if (!arr.length) { el.innerHTML = '<div class="empty-msg">Belum ada markah direkodkan.</div>'; return; }
  el.innerHTML = arr.slice(0, 15).map((r, i) => `<div class="local-row"><div class="local-row-title">${i===0?'🥇':i===1?'🥈':i===2?'🥉':'🎤'} ${escapeHtml(r.name)} (${r.songs} lagu)</div><span class="status-pill online">Terbaik: ${r.best}</span></div>`).join('');
}
function toggleFavorite(song) {
  if (song.source !== 'youtube') return;
  const idx = favorites.findIndex(f => f.videoId === song.videoId);
  if (idx >= 0) { favorites.splice(idx, 1); showToast('Dibuang dari kegemaran.'); } else { favorites.unshift(song); showToast('⭐ Disimpan ke Kegemaran!'); }
  safeStorage.set('ktv_favorites', JSON.stringify(favorites)); renderFavorites();
}
function renderFavorites() {
  const el = document.getElementById('fav-list');
  if (!favorites.length) { el.innerHTML = '<div class="empty-msg">Belum ada lagu kegemaran.</div>'; return; }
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
      localLibrary.push({ source: 'local', title: f.name.replace(/\.[^/.]+$/, ''), channel: `${(f.size/1048576).toFixed(1)} MB`, blobUrl: URL.createObjectURL(f) }); added++;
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
      if (Array.isArray(data.queue)) { data.queue.forEach(s => { if (!isDuplicateSong(s)) queue.push(s); }); saveAndRenderQueue(); }
      if (Array.isArray(data.favorites)) { data.favorites.forEach(f => { if (!favorites.some(x => x.videoId === f.videoId)) favorites.push(f); }); safeStorage.set('ktv_favorites', JSON.stringify(favorites)); renderFavorites(); }
      broadcastStateToRemotes(); showToast('⬆ Setlist berjaya diimport!');
    } catch { showToast('❌ Fail JSON tidak sah!'); }
  }; r.readAsText(file);
}

function saveEventSettings() {
  eventName = document.getElementById('inp-event-name').value.trim() || 'Bilik VIP 01';
  eventWelcome = document.getElementById('inp-event-welcome').value.trim() || 'Imbas Kod QR untuk meminta lagu!';
  safeStorage.set('ktv_event_name', eventName); safeStorage.set('ktv_event_welcome', eventWelcome);
  document.getElementById('hdr-event-name').textContent = eventName;
  const mins = Number(document.getElementById('inp-timer-mins').value);
  sessionEnd = mins > 0 ? Date.now() + mins * 60000 : 0; sessionWarned = false; safeStorage.set('ktv_session_end', String(sessionEnd));
  marqueeText = `🎤 ${eventName} — ${eventWelcome}`; syncTvStandbyData(); broadcastStateToRemotes();
  if (isTvConnected) channel.postMessage({ type: 'MARQUEE', text: marqueeText });
  showToast('✅ Tetapan acara & pemasa dikemaskini!');
}
function resetFullSession() {
  queue = []; leaderboard = {}; currentSong = null; sessionEnd = 0; sessionWarned = false;
  safeStorage.set('ktv_queue', '[]'); safeStorage.set('ktv_leaderboard', '{}'); safeStorage.set('ktv_session_end', '0');
  renderQueue(); renderLeaderboard(); playNextInQueue();
  marqueeText = `🎤 ${eventName} — ${eventWelcome}`; if (isTvConnected) channel.postMessage({ type: 'MARQUEE', text: marqueeText });
  syncTvStandbyData(); showToast('🔄 Sesi majlis baharu berjaya ditetapkan semula!');
}
function startHostClockTimer() {
  setInterval(() => {
    const pill = document.getElementById('session-timer-pill');
    if (!sessionEnd) { pill.textContent = '⏱️ Tanpa Had'; pill.className = 'status-pill'; return; }
    const rem = Math.max(0, Math.floor((sessionEnd - Date.now()) / 1000)), h = Math.floor(rem/3600), m = Math.floor((rem%3600)/60), s = rem%60;
    pill.textContent = `⏱️ ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    if (rem <= 300 && rem > 0) { pill.className = 'status-pill warn'; if (!sessionWarned) { sessionWarned = true; playChime([659, 523], 0.12); showToast('⏰ Amaran: Masa sesi tinggal 5 minit lagi!'); } }
    else if (rem === 0) { pill.textContent = '⏰ Masa Tamat!'; pill.className = 'status-pill warn'; } else pill.className = 'status-pill online';
  }, 1000);
}
function setTheme(thm) { applyTheme(thm); safeStorage.set('ktv_theme', thm); if (isTvConnected) channel.postMessage({ type: 'SET_THEME', theme: thm }); broadcastStateToRemotes(); }
function applyTheme(thm) { currentTheme = thm; document.documentElement.setAttribute('data-theme', thm); ['neon','gold','midnight'].forEach(t => document.getElementById(`thm-${t}`)?.classList.toggle('btn-active', t === thm)); }

function togglePlayPause() { if (!currentSong) return; isPaused = !isPaused; sendPlayerCmd(isPaused ? 'pause' : 'play'); }
function sendPlayerCmd(action) {
  if (!currentSong) return;
  if (action === 'play') { isPaused = false; document.getElementById('np-eq').classList.add('playing'); }
  if (action === 'pause') { isPaused = true; document.getElementById('np-eq').classList.remove('playing'); }
  if (isTvConnected) channel.postMessage({ type: 'CMD', action }); else execCmdOnElement(action, 'local');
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
function toggleMute() { if (!currentSong) return; isMuted = !isMuted; document.getElementById('btn-mute').textContent = isMuted ? '🔊 Unmute' : '🔇 Mute'; sendPlayerCmd(isMuted ? 'mute' : 'unmute'); }
function setupSeekbar() {
  const sl = document.getElementById('seek-slider');
  sl.addEventListener('mousedown', () => isSeeking = true); sl.addEventListener('touchstart', () => isSeeking = true);
  sl.addEventListener('change', () => { isSeeking = false; const sec = Number(sl.value); if (isTvConnected) channel.postMessage({ type: 'SEEK', sec }); else seekOnElement(sec, 'local'); });
  setInterval(() => { if (!isTvConnected && !isSeeking && currentSong) { const p = getProgressOnElement('local'); updateSeekUI(p.cur, p.dur); checkOutroCut(p.cur, p.dur); } }, 500);
}
function checkOutroCut(cur, dur) { if (outroCutSec > 0 && !outroTriggered && dur > 35 && (dur - cur) <= outroCutSec && (dur - cur) > 0) { outroTriggered = true; showToast(`⏩ Auto-Skip Outro (${outroCutSec}s akhir)...`); handleLocalNaturalEnd(); } }
function seekOnElement(sec, prefix) { const vid = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer; if (vid.style.display === 'block') vid.currentTime = sec; else if (ytObj?.seekTo) try { ytObj.seekTo(sec, true); } catch {} }
function getProgressOnElement(prefix) {
  const vid = document.getElementById(`${prefix}-video`), ytObj = prefix === 'tv' ? tvPlayer : localPlayer;
  if (vid.style.display === 'block') return { cur: vid.currentTime || 0, dur: vid.duration || 0 };
  if (ytObj?.getCurrentTime) try { return { cur: ytObj.getCurrentTime() || 0, dur: ytObj.getDuration() || 0 }; } catch {}
  return { cur: 0, dur: 0 };
}
function updateSeekUI(cur, dur) { if (isSeeking || !dur) return; const sl = document.getElementById('seek-slider'); sl.max = Math.floor(dur); sl.value = Math.floor(cur); document.getElementById('time-cur').textContent = fmtTime(cur); document.getElementById('time-dur').textContent = fmtTime(dur); }
function fmtTime(s) { s = Math.floor(s||0); return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; }
function sendMarquee() { const inp = document.getElementById('marquee-input'); if (!inp.value.trim()) return; marqueeText = inp.value.trim(); if (isTvConnected) channel.postMessage({ type: 'MARQUEE', text: marqueeText }); showToast('💬 Teks TV dikemaskini!'); inp.value = ''; }

async function openTvScreen() {
  if (!IS_HTTP) return showToast('⚠️ Dual-Screen perlukan https:// atau localhost.');
  let features = 'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no';
  if ('getScreenDetails' in window) { try { const d = await window.getScreenDetails(), ext = d.screens.find(s => s !== d.currentScreen); if (ext) features = `left=${ext.availLeft},top=${ext.availTop},width=${ext.availWidth},height=${ext.availHeight},menubar=no,toolbar=no`; } catch {} }
  tvWindow = window.open(`${location.pathname}?mode=tv`, 'ChromeKTV_TV', features);
  if (!tvWindow) showToast('❌ Pop-up disekat! Benarkan pop-up.');
}
function closeTvScreen() { if (tvWindow && !tvWindow.closed) tvWindow.close(); setTvDisconnected(); }
function setTvConnected() {
  isTvConnected = true; if (localPlayer?.stopVideo) try { localPlayer.stopVideo(); } catch {}
  document.getElementById('local-video').pause(); document.getElementById('tv-overlay').classList.add('show');
  const st = document.getElementById('tv-status'); st.textContent = 'TV: Aktif'; st.classList.add('online');
  channel.postMessage({ type: 'SET_THEME', theme: currentTheme }); channel.postMessage({ type: 'SET_SCORE_MODE', enabled: enableScore }); channel.postMessage({ type: 'MARQUEE', text: marqueeText });
  syncTvStandbyData();
  if (currentSong) channel.postMessage({ type: 'LOAD_SONG', song: currentSong, nextTitle: queue.length ? `${queue[0].title}${queue[0].singer ? ' - ' + queue[0].singer : ''}` : 'Tiada lagi', startSec: introOffsetSec, rate: playbackRate });
}
function setTvDisconnected() { isTvConnected = false; tvWindow = null; document.getElementById('tv-overlay').classList.remove('show'); const st = document.getElementById('tv-status'); st.textContent = 'TV: Off'; st.classList.remove('online'); }
setInterval(() => { if (!IS_TV_MODE && !REMOTE_ROOM_ID && isTvConnected && tvWindow?.closed) setTvDisconnected(); }, 1000);
function syncNextBanner() { if (isTvConnected) channel.postMessage({ type: 'UPDATE_NEXT', nextTitle: queue.length ? `${queue[0].title}${queue[0].singer ? ' - ' + queue[0].singer : ''}` : 'Tiada lagi' }); }
function syncTvStandbyData() { if (isTvConnected) channel.postMessage({ type: 'STANDBY_INFO', eventName, eventWelcome, qrUrl: getRemoteUrl(), top: Object.values(leaderboard).sort((a,b) => b.best - a.best).slice(0, 3) }); }

function setSearchFilter(kw) { searchFilter = kw; ['karaoke','minus one','lirik',''].forEach(k => document.getElementById(k === '' ? 'kw-none' : (k === 'minus one' ? 'kw-minus' : `kw-${k}`)).classList.toggle('btn-active', k === kw)); }
async function fetchYouTubeApi(rawQuery, forcedKw = null) {
  const key = getApiKey(); if (!key) return { items: [], error: 'API Key belum ditetapkan.' };
  const kw = forcedKw !== null ? forcedKw : searchFilter, q = (kw && !rawQuery.toLowerCase().includes(kw)) ? `${rawQuery} ${kw}` : rawQuery, ck = q.toLowerCase();
  if (searchCache[ck]) return { items: searchCache[ck], fromCache: true };
  try {
    const res = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=14&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`);
    const data = await res.json(); if (data.error) return { items: [], error: data.error.message };
    const items = (data.items || []).map(it => ({ source: 'youtube', videoId: it.id.videoId, title: decodeHtmlEntities(it.snippet.title), channel: it.snippet.channelTitle, thumb: it.snippet.thumbnails.medium.url }));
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
    c.innerHTML = `<img class="result-thumb" src="${escapeHtml(item.thumb)}" loading="lazy" /><div class="result-body"><div><div class="result-title">${escapeHtml(item.title)}</div><div class="result-channel">${escapeHtml(item.channel)}</div></div><div class="result-btns"><button class="btn-primary btn-sm">+ Queue</button><button class="btn-gold btn-sm">👑 VIP</button><button class="btn-sm" style="flex:0;">⭐</button></div></div>`;
    const b = c.querySelectorAll('button'), add = vip => addToQueue({ ...item, singer: document.getElementById('host-singer').value.trim() }, vip);
    b[0].onclick = () => add(false); b[1].onclick = () => add(true); b[2].onclick = () => toggleFavorite(item); grid.appendChild(c);
  });
}

function setupTvMode() {
  window.addEventListener('beforeunload', () => channel.postMessage({ type: 'TV_CLOSED' }));
  setInterval(() => {
    const now = new Date();
    document.getElementById('tv-clock').textContent = now.toLocaleTimeString('ms-MY', { hour12: false });
    document.getElementById('tv-date').textContent = now.toLocaleDateString('ms-MY', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
    const p = getProgressOnElement('tv'); if (p.dur) channel.postMessage({ type: 'TIME_UPDATE', cur: p.cur, dur: p.dur });
  }, 500);
}
function unlockTvFullscreen() { if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(()=>{}); document.getElementById('tv-unlock-bar').style.display = 'none'; execCmdOnElement('play', 'tv'); }

channel.onmessage = e => {
  const msg = e.data;
  if (!IS_TV_MODE && !REMOTE_ROOM_ID) {
    if (msg.type === 'TV_READY') setTvConnected(); if (msg.type === 'TV_CLOSED') setTvDisconnected();
    if (msg.type === 'VIDEO_ERROR') handleVideoError(msg.code);
    if (msg.type === 'TIME_UPDATE') { lastTvProgress = { cur: msg.cur, dur: msg.dur }; updateSeekUI(msg.cur, msg.dur); checkOutroCut(msg.cur, msg.dur); }
    if (msg.type === 'TV_NATURAL_END') {
      const sc = recordSingerScore(currentSong);
      if (enableScore) channel.postMessage({ type: 'SHOW_SCORE', score: sc, nextTxt: queue.length ? `Seterusnya: ${queue[0].title}` : 'Senarai giliran tamat' });
      startAutoNextCountdown();
    }
  } else if (IS_TV_MODE) {
    const standby = document.getElementById('tv-standby'), banner = document.getElementById('tv-banner');
    if (msg.type === 'LOAD_SONG') {
      standby.style.display = 'none'; document.getElementById('tv-score').style.display = 'none';
      banner.textContent = `🎤 Sedang Main: ${msg.song.title}${msg.song.singer ? ' - ' + msg.song.singer : ''}   |   ⏭ Seterusnya: ${msg.nextTitle}`;
      playSongOnElement(msg.song, 'tv', msg.startSec || 0, msg.rate || 1);
    }
    if (msg.type === 'UPDATE_NEXT') banner.textContent = `${banner.textContent.split('|')[0].trim()}   |   ⏭ Seterusnya: ${msg.nextTitle}`;
    if (msg.type === 'IDLE') { standby.style.display = 'flex'; document.getElementById('tv-score').style.display = 'none'; banner.textContent = `🎤 ${eventName}`; if (tvPlayer?.stopVideo) try { tvPlayer.stopVideo(); } catch {} const v = document.getElementById('tv-video'); v.pause(); v.removeAttribute('src'); }
    if (msg.type === 'SHOW_SCORE') {
      const sc = msg.score; document.getElementById('tv-score-num').textContent = sc;
      document.getElementById('tv-score-msg').textContent = sc >= 95 ? '🏆 Suara Emas!' : sc >= 90 ? '🌟 Bintang KTV!' : sc >= 85 ? '🔥 Padu & Mantap!' : '👏 Persembahan Hebat!';
      document.getElementById('tv-score-next').textContent = `${msg.nextTxt} (dalam 5 saat...)`; document.getElementById('tv-score').style.display = 'flex';
      playChime([523.25, 659.25, 783.99, 1046.5], 0.14); playSynthSfx('applause', 65);
    }
    if (msg.type === 'STANDBY_INFO') {
      eventName = msg.eventName; document.getElementById('tv-event-title').textContent = msg.eventName; document.getElementById('tv-event-welcome').textContent = msg.eventWelcome;
      const qrBox = document.getElementById('tv-standby-qr');
      if (qrBox && typeof QRCode !== 'undefined' && !qrBox.dataset.qrBuilt) { qrBox.innerHTML = ''; new QRCode(qrBox, { text: msg.qrUrl, width: 200, height: 200 }); qrBox.dataset.qrBuilt = '1'; }
      document.getElementById('tv-standby-top').innerHTML = msg.top?.length ? msg.top.map((t, i) => `<div>${i===0?'🥇':i===1?'🥈':'🥉'} <strong>${escapeHtml(t.name)}</strong> — Skor Terbaik: ${t.best} (${t.songs} lagu)</div>`).join('') : 'Belum ada skor direkodkan lagi. Jadilah penyanyi pertama!';
    }
    if (msg.type === 'CMD') execCmdOnElement(msg.action, 'tv');
    if (msg.type === 'SEEK') seekOnElement(msg.sec, 'tv');
    if (msg.type === 'SET_VOL') { if (tvPlayer?.setVolume) try { tvPlayer.setVolume(msg.val); } catch {} document.getElementById('tv-video').volume = msg.val/100; }
    if (msg.type === 'SET_RATE') applyRateOnElement(msg.rate, 'tv');
    if (msg.type === 'SET_AUDIO_MODE') applyAudioMatrix(msg.mode);
    if (msg.type === 'SET_SCORE_MODE') enableScore = msg.enabled;
    if (msg.type === 'PLAY_SFX') playSynthSfx(msg.sfx, msg.vol);
    if (msg.type === 'MARQUEE') document.getElementById('tv-marquee-text').textContent = msg.text;
    if (msg.type === 'SET_THEME') applyTheme(msg.theme);
  }
};

function switchTab(id, btn) { document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active')); document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active')); document.getElementById(`tab-${id}`).classList.add('active'); btn.classList.add('active'); }
function openSettings() { document.getElementById('api-key-input').value = customApiKey; document.getElementById('new-pin-input').value = ''; document.getElementById('btn-score-set').textContent = `🏆 Skor KTV: ${enableScore ? 'ON' : 'OFF'}`; document.getElementById('settings-modal').classList.add('open'); }
function toggleScoreSetting() { enableScore = !enableScore; document.getElementById('btn-score-set').textContent = `🏆 Skor KTV: ${enableScore ? 'ON' : 'OFF'}`; if (isTvConnected) channel.postMessage({ type: 'SET_SCORE_MODE', enabled: enableScore }); }
function saveHostSettings() {
  customApiKey = document.getElementById('api-key-input').value.trim(); safeStorage.set('ktv_yt_api_key', customApiKey);
  const np = document.getElementById('new-pin-input').value.trim();
  if (np) { if (/^\d{4,6}$/.test(np)) { hostPin = np; safeStorage.set('ktv_host_pin', hostPin); } else return showToast('❌ PIN mestilah 4 hingga 6 digit nombor!'); }
  document.getElementById('settings-modal').classList.remove('open'); showToast('✅ Tetapan sistem disimpan!');
}
function showToast(txt) { const t = document.getElementById('toast'); t.textContent = txt; t.style.display = 'block'; clearTimeout(t._tm); t._tm = setTimeout(() => t.style.display = 'none', 3200); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function decodeHtmlEntities(s) { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; }
