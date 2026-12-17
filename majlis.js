window.__ktvMajlisReady = true;

let majlisPreset = safeStorage.get('ktv_mj_preset', 'wedding');
let registeredGuests = safeJson('ktv_mj_guests', []);
let tvAdImg = safeStorage.get('ktv_tv_ad_img', '');
let screenSaverMins = Number(safeStorage.get('ktv_saver_mins', '3'));
let tvLyricsVisible = false;
let parsedLrcLines = [];
let plainLyricText = '';
let lyricStyle = safeJson('ktv_lyric_style', { font: 'Inter, sans-serif', size: '40', color: 'neon' });

function initMajlisModule() {
  const sched = safeStorage.get('ktv_mj_sched', '');
  const spon = safeStorage.get('ktv_mj_sponsor', '');
  if (document.getElementById('mj-sched-inp')) document.getElementById('mj-sched-inp').value = sched;
  if (document.getElementById('mj-sponsor-inp')) document.getElementById('mj-sponsor-inp').value = spon;
  if (document.getElementById('sel-saver-mins')) document.getElementById('sel-saver-mins').value = String(screenSaverMins);
  if (document.getElementById('sel-lyric-font')) document.getElementById('sel-lyric-font').value = lyricStyle.font;
  if (document.getElementById('sel-lyric-size')) document.getElementById('sel-lyric-size').value = String(lyricStyle.size);
  if (document.getElementById('sel-lyric-color')) document.getElementById('sel-lyric-color').value = lyricStyle.color;
  ['wedding','birthday','dinner'].forEach(p => document.getElementById(`ev-${p}`)?.classList.toggle('btn-active', p === majlisPreset));
  renderRegisteredGuests();
}

// ==================== 10 MODUL KTV MAJLIS ====================
function setMajlisPreset(preset) {
  majlisPreset = preset; safeStorage.set('ktv_mj_preset', preset);
  ['wedding','birthday','dinner'].forEach(p => document.getElementById(`ev-${p}`)?.classList.toggle('btn-active', p === preset));
  const cfg = {
    wedding: { theme:'gold', welcome:'💍 Selamat Pengantin Baru! Imbas QR untuk dedikasi lagu kepada pengantin.', promo:'💐 Majlis Persandingan & Karaoke VIP' },
    birthday: { theme:'neon', welcome:'🎂 Selamat Hari Jadi! Jom nyanyi dan raikan bersama-sama!', promo:'🎉 Majlis Sambutan Hari Jadi Istimewa' },
    dinner: { theme:'gold', welcome:'🥂 Selamat Datang ke Majlis Makan Malam Tahunan (Annual Dinner)!', promo:'🏆 Gala Night & Pertandingan Karaoke VIP' }
  }[preset];
  if (cfg) {
    setTheme(cfg.theme);
    eventWelcome = cfg.welcome; safeStorage.set('ktv_event_welcome', eventWelcome);
    if (document.getElementById('inp-event-welcome')) document.getElementById('inp-event-welcome').value = eventWelcome;
    if (typeof shopPromo !== 'undefined') { shopPromo = cfg.promo; safeStorage.set('ktv_shop_promo', shopPromo); }
    syncTvStandbyData(); syncTvTicker();
    showToast(`🎉 Mod Majlis ditukar: ${preset.toUpperCase()}`);
  }
}

function sendMajlisOverlay(tag, title, sub, chime = true) {
  if (chime) playChime([523.25, 659.25, 783.99], 0.12);
  sendToTv({ type: 'MAJLIS_OVERLAY', show: true, tag, title, sub });
  showToast(`📺 Dipapar di TV: ${title}`);
}
function hideMajlisTvOverlay() { sendToTv({ type: 'MAJLIS_OVERLAY', show: false }); }

function showVipIntroOnTv() {
  const n = document.getElementById('mj-vip-name')?.value.trim() || 'Tetamu Kehormat';
  const t = document.getElementById('mj-vip-title')?.value.trim() || 'Selamat Datang ke Majlis Kami';
  sendMajlisOverlay('🌟 PENGENALAN TETAMU VIP', n, t, true);
}

function showAwardOnTv() {
  const n = document.getElementById('mj-vip-name')?.value.trim() || 'Pemenang Bertuah';
  const t = document.getElementById('mj-vip-title')?.value.trim() || 'Anugerah Persembahan Terbaik!';
  triggerSfx('applause');
  sendMajlisOverlay('🏆 PENYAMPAIAN ANUGERAH', n, t, false);
}

function showMcDisplayOnTv() {
  const note = document.getElementById('mj-mc-note')?.value.trim();
  if (!note) return showToast('Taip nota MC terlebih dahulu!');
  sendMajlisOverlay('🎤 PENGACARA MAJLIS (MC)', 'PENGUMUMAN MAJLIS', note, false);
}

function showScheduleOnTv() {
  const sched = document.getElementById('mj-sched-inp')?.value.trim();
  if (!sched) return showToast('Isi jadual aturcara majlis dahulu!');
  safeStorage.set('ktv_mj_sched', sched);
  sendMajlisOverlay('📅 ATURCARA MAJLIS', eventName, sched, false);
}

function saveSponsorTicker() {
  const sp = document.getElementById('mj-sponsor-inp')?.value.trim();
  if (!sp) return showToast('Isi nama penaja majlis dahulu!');
  safeStorage.set('ktv_mj_sponsor', sp);
  customTickerNote = `🤝 PENAJA RASMI: ${sp}`;
  syncTvTicker();
  sendMajlisOverlay('🤝 PENGHARGAAN PENAJA', 'TERIMA KASIH KEPADA PENAJA', sp, false);
}

function triggerClosingCeremony() {
  fadeVolume(musicVol, Math.max(20, Math.round(musicVol * 0.35)), 500);
  playChime([523, 659, 784, 1046], 0.14);
  sendMajlisOverlay('🎆 MAJLIS PENUTUP • CLOSING CEREMONY', 'TERIMA KASIH ATAS KEHADIRAN ANDA', `Semoga berjumpa lagi di acara akan datang! — ${eventName}`, false);
}

function addRegisteredGuest(name, note = '') {
  const clean = String(name || '').trim(); if (!clean) return;
  const time = new Date().toLocaleTimeString('ms-MY', { hour:'2-digit', minute:'2-digit' });
  registeredGuests.unshift({ name: clean, note: String(note || '').slice(0, 40), time });
  if (registeredGuests.length > 120) registeredGuests.pop();
  safeStorage.set('ktv_mj_guests', JSON.stringify(registeredGuests));
  renderRegisteredGuests();
}
function renderRegisteredGuests() {
  const cnt = document.getElementById('mj-guest-count'), el = document.getElementById('mj-guest-list');
  if (cnt) cnt.textContent = registeredGuests.length;
  if (!el) return;
  if (!registeredGuests.length) { el.innerHTML = '<div class="empty-msg">Belum ada tetamu check-in melalui QR.</div>'; return; }
  el.innerHTML = registeredGuests.map((g, i) => `<div class="local-row"><div class="local-row-title">${registeredGuests.length - i}. <strong>${escapeHtml(g.name)}</strong> ${g.note ? '• '+escapeHtml(g.note) : ''}</div><span class="status-pill">${g.time}</span></div>`).join('');
}

// ==================== SMART LYRICS ENGINE (.LRC & TEKS) ====================
function parseLrcContent(raw) {
  const lines = [], rgx = /^\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\](.*)$/;
  String(raw || '').split(/\r?\n/).forEach(line => {
    const m = line.trim().match(rgx);
    if (m) lines.push({ time: Number(m[1]) * 60 + Number(m[2]), text: m[3].trim() });
  });
  return lines.sort((a, b) => a.time - b.time);
}

function toggleTvLyricsOverlay() {
  tvLyricsVisible = !tvLyricsVisible;
  const b = document.getElementById('btn-tv-lyrics');
  if (b) { b.classList.toggle('btn-active', tvLyricsVisible); b.textContent = tvLyricsVisible ? '📺 Lirik TV: ON' : '📺 Papar Lirik di TV'; }
  sendToTv({ type: 'LYRICS_VIS', show: tvLyricsVisible });
  if (tvLyricsVisible) syncLyricsToTv();
}

function syncLyricsToTv() {
  const raw = document.getElementById('txt-smart-lyrics')?.value || '';
  const lrc = parseLrcContent(raw);
  parsedLrcLines = lrc;
  plainLyricText = raw.trim();
  sendToTv({ type: 'LYRICS_DATA', lrc, text: plainLyricText });
}

function updateLyricsStyle() {
  lyricStyle = {
    font: document.getElementById('sel-lyric-font')?.value || 'Inter, sans-serif',
    size: document.getElementById('sel-lyric-size')?.value || '40',
    color: document.getElementById('sel-lyric-color')?.value || 'neon'
  };
  safeStorage.set('ktv_lyric_style', JSON.stringify(lyricStyle));
  sendToTv({ type: 'LYRICS_STYLE', style: lyricStyle });
}

function applyLyricsStyleOnTv(st) {
  const box = document.getElementById('tv-lyrics-text'); if (!box || !st) return;
  box.style.fontFamily = st.font || 'Inter, sans-serif';
  box.style.fontSize = (st.size || '40') + 'px';
  box.style.fontWeight = '800';
  box.className = `lc-${st.color || 'neon'}`;
}

function updateSyncedLyricsOnTv(curSec) {
  const el = document.getElementById('tv-lyrics-text'); if (!el) return;
  if (parsedLrcLines.length) {
    let idx = -1;
    for (let i = 0; i < parsedLrcLines.length; i++) {
      if (parsedLrcLines[i].time <= curSec + 0.3) idx = i; else break;
    }
    const curLine = idx >= 0 ? parsedLrcLines[idx].text : '♪ ♪ ♪';
    const nxtLine = (idx + 1 < parsedLrcLines.length) ? parsedLrcLines[idx + 1].text : '';
    el.innerHTML = `<div>${escapeHtml(curLine || '♪')}</div>${nxtLine ? `<div style="font-size:0.55em;opacity:0.65;margin-top:4px;">${escapeHtml(nxtLine)}</div>` : ''}`;
  } else if (plainLyricText) {
    el.textContent = plainLyricText.split(/\r?\n/).slice(0, 3).join(' • ');
  }
}

// ==================== IKLAN, KECEMASAN & SCREEN SAVER ====================
function uploadTvAdImage(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => { tvAdImg = r.result; safeStorage.set('ktv_tv_ad_img', tvAdImg); syncTvStandbyData(); showToast('🖼️ Poster iklan TV dikemaskini!'); };
  r.readAsDataURL(file);
}

function triggerEmergencyAlert() {
  const msg = prompt('Masukkan mesej kecemasan untuk Skrin TV:', 'Sila beri perhatian dan bergerak ke pintu keluar berhampiran dengan tenang.');
  if (msg === null) return;
  fadeVolume(musicVol, 0, 150, () => {
    if (isTvConnected) sendToTv({ type: 'CMD', action: 'pause' }); else execCmdOnElement('pause', 'local');
  });
  playChime([880, 660, 880, 660], 0.2);
  sendToAllTvs({ type: 'EMERGENCY', show: true, msg: msg.trim() || 'PENGUMUMAN KECEMASAN!' });
  showToast('🚨 AMARAN KECEMASAN DIAKTIFKAN DI TV!');
}
function clearEmergencyAlert() {
  sendToAllTvs({ type: 'EMERGENCY', show: false });
  showToast('✓ Amaran kecemasan ditutup.');
}

function setScreenSaverMins(v) {
  screenSaverMins = Number(v); safeStorage.set('ktv_saver_mins', String(screenSaverMins));
  sendToTv({ type: 'SET_SAVER_MINS', mins: screenSaverMins });
  showToast(screenSaverMins ? `🌙 Screen Saver: ${screenSaverMins} minit idle` : '🌙 Screen Saver dimatikan');
}
function toggleTvScreenSaver(show) {
  sendToTv({ type: 'SET_SAVER_SHOW', show: !!show });
}