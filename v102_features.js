window.__ktv102Ready = true;

let musicHistory = safeJson('ktv_mus_hist_v102', []);
let musicFavs = safeJson('ktv_mus_favs_v102', []);
let familyProfiles = safeJson('ktv_family_v102', []);
let notifHistory = safeJson('ktv_notif_hist_v102', []);
let errorLogs = safeJson('ktv_err_logs_v102', []);
let slidePhotos = [], slideTimer = null, slideIdx = 0, slideshowOn = false;
let lastDarkTheme = 'neon', lastSearchResults = [];

// TANGKAP SEBARANG RALAT SISTEM KE ERROR LOG
window.addEventListener('error', (e) => logSystemError(e.message || 'Ralat skrip'));
window.addEventListener('unhandledrejection', (e) => logSystemError(String(e.reason || 'Ralat async')));

function logSystemError(msg) {
  errorLogs.unshift({ time: new Date().toLocaleTimeString('ms-MY'), msg: String(msg).slice(0, 120) });
  if (errorLogs.length > 30) errorLogs.pop();
  safeStorage.set('ktv_err_logs_v102', JSON.stringify(errorLogs));
  renderErrorLogs();
}
function renderErrorLogs() {
  const el = document.getElementById('error-log-list'); if (!el) return;
  if (!errorLogs.length) { el.innerHTML = '<div class="empty-msg">✓ Tiada ralat dikesan (Sistem Bersih).</div>'; return; }
  el.innerHTML = errorLogs.map(e => `<div class="local-row"><div class="local-row-title" style="color:#fda4af;">[${e.time}] ${escapeHtml(e.msg)}</div></div>`).join('');
}

function initV102Module() {
  const br = safeStorage.get('ktv_disp_bright', '100'), sc = safeStorage.get('ktv_disp_scale', '100');
  if (document.getElementById('rng-bright')) document.getElementById('rng-bright').value = br;
  if (document.getElementById('rng-scale')) document.getElementById('rng-scale').value = sc;
  updateDisplayAdjust(true);

  const cbg = safeStorage.get('ktv_custom_bg', '');
  if (cbg) document.body.style.backgroundImage = `url(${cbg})`;
  const clogo = safeStorage.get('ktv_custom_logo', '');
  if (clogo) applyCustomLogoUi(clogo);

  renderMusicCollection('all'); renderMusicHistory(); renderFamilyProfiles();
  renderNotifHistory(); renderErrorLogs(); updateLibraryStats(); populateAudioOutputs();
}

// ==================== A. NAVIGATION, QUICK MENU, THEME, HELP & SHUTDOWN ====================
function openMainMenuJump(tabId) {
  enterWorkspaceMode('biasa');
  setTimeout(() => { if (typeof kfSwitchTab === 'function') kfSwitchTab(tabId, null); }, 100);
}
function toggleQuickAccessMenu() { document.getElementById('quick-menu-popover')?.classList.toggle('open'); }
function toggleDarkLightMode() {
  if (currentTheme === 'light') setTheme(lastDarkTheme || 'neon');
  else { lastDarkTheme = currentTheme; setTheme('light'); }
  showToast(currentTheme === 'light' ? '☀️ Light Mode Aktif' : '🌙 Dark Mode Aktif');
}
function toggleFullscreenApp() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(()=>{});
  else document.exitFullscreen?.().catch(()=>{});
}
function openHelpModal() { document.getElementById('help-modal')?.classList.add('open'); }
function shutdownSystem() {
  if (typeof saveCurrentRoomSnapshot === 'function') saveCurrentRoomSnapshot();
  if (typeof currentSong !== 'undefined' && currentSong) sendPlayerCmd('pause');
  document.getElementById('shutdown-screen')?.classList.add('show');
  try { if (window.matchMedia('(display-mode: standalone)').matches) window.close(); } catch {}
}
function logRecentActivity(txt) {
  const el = document.getElementById('open-recent-activity');
  if (el) el.textContent = `Aktiviti Terkini: ${txt} (${new Date().toLocaleTimeString('ms-MY',{hour:'2-digit',minute:'2-digit'})})`;
}

// ==================== D. MUSIC MODE (NON-KARAOKE) ====================
async function searchOriginalMusic() {
  const q = document.getElementById('mus-search-inp')?.value.trim(); if (!q) return;
  showToast(`🎧 Mencari lagu asal "${q}"...`);
  const res = await fetchYouTubeApi(q + ' official audio', '');
  if (res.error) return showToast(`⚠️ ${res.error}`);
  renderMusicListCards(res.items);
}
function filterMusicCollection(cat) { renderMusicCollection(cat); }
function renderMusicCollection(cat = 'all') {
  const el = document.getElementById('music-collection-list'); if (!el) return;
  let items = cat === 'fav' ? musicFavs : [...musicFavs, ...songDb, ...localLibrary];
  if (cat !== 'all' && cat !== 'fav') items = items.filter(s => (s.title + ' ' + (s.genre||'')).toLowerCase().includes(cat.toLowerCase()));
  renderMusicListCards(items.slice(0, 25));
}
function renderMusicListCards(items) {
  const el = document.getElementById('music-collection-list'); if (!el) return;
  if (!items.length) { el.innerHTML = '<div class="empty-msg">Tiada koleksi muzik ditemui. Cari di kotak atas!</div>'; return; }
  el.innerHTML = '';
  items.forEach(s => {
    const r = document.createElement('div'); r.className = 'local-row';
    r.innerHTML = `<div class="local-row-title">🎧 ${escapeHtml(s.title)} <small style="color:var(--muted);">(${escapeHtml(s.channel||'Muzik')})</small></div><div style="display:flex;gap:4px;"><button class="btn-cyan btn-sm">▶</button><button class="btn-sm">⭐</button></div>`;
    const b = r.querySelectorAll('button');
    b[0].onclick = () => { if (appMode !== 'music') toggleAppMode(); addToQueue({ ...s, singer: 'Music Mode' }, false); logMusicHistory(s); };
    b[1].onclick = () => toggleMusicFav(s);
    el.appendChild(r);
  });
}
function toggleMusicFav(song) {
  const i = musicFavs.findIndex(f => (f.videoId && f.videoId === song.videoId) || f.title === song.title);
  if (i >= 0) { musicFavs.splice(i, 1); showToast('Dibuang dari Muzik Favorit.'); }
  else { musicFavs.unshift(song); showToast('⭐ Disimpan ke Muzik Favorit!'); }
  safeStorage.set('ktv_mus_favs_v102', JSON.stringify(musicFavs));
}
function logMusicHistory(song) {
  musicHistory.unshift({ title: song.title, channel: song.channel || '', time: new Date().toLocaleTimeString('ms-MY',{hour:'2-digit',minute:'2-digit'}), videoId: song.videoId || '' });
  if (musicHistory.length > 30) musicHistory.pop();
  safeStorage.set('ktv_mus_hist_v102', JSON.stringify(musicHistory)); renderMusicHistory();
}
function renderMusicHistory() {
  const el = document.getElementById('music-history-list'); if (!el) return;
  if (!musicHistory.length) { el.innerHTML = '<div class="empty-msg">Belum ada sejarah muzik.</div>'; return; }
  el.innerHTML = musicHistory.slice(0, 12).map(m => `<div class="local-row"><div class="local-row-title">[${m.time}] ${escapeHtml(m.title)}</div></div>`).join('');
}
function playMusicPlaylistAll() {
  const pool = [...musicFavs, ...songDb].slice(0, 15);
  if (!pool.length) return showToast('Koleksi muzik kosong!');
  if (appMode !== 'music') toggleAppMode();
  pool.forEach(s => addToQueue({ ...s, singer: 'Music Lounge' }, false, true));
  showToast(`🎧 ${pool.length} lagu ditambah ke giliran muzik!`);
}
function toggleTvLoungeMode() {
  tvLoungeMode = !tvLoungeMode;
  const b = document.getElementById('btn-tv-lounge');
  if (b) { b.textContent = tvLoungeMode ? '🎧 Cover Lounge TV: ON' : '🖼️ Cover Lounge TV'; b.classList.toggle('btn-active', tvLoungeMode); }
  sendToTv({ type: 'SET_LOUNGE', enabled: tvLoungeMode });
}

// ==================== G. LOCAL LIBRARY EDITOR & INTEGRITY ====================
function updateLibraryStats() {
  const el = document.getElementById('lib-stats-bar'); if (!el) return;
  el.textContent = `📊 Jumlah: ${localLibrary.length} Fail Offline • ${songDb.length} Katalog Online • ${favorites.length} Kegemaran`;
}
function checkLibraryIntegrity() {
  const seen = new Set(); let dups = 0, missing = 0;
  const cleanDb = [];
  songDb.forEach(s => {
    const k = (s.videoId || s.title).toLowerCase();
    if (seen.has(k)) dups++;
    else if (!s.title || (!s.videoId && !s.blobUrl)) missing++;
    else { seen.add(k); cleanDb.push(s); }
  });
  if (dups > 0 || missing > 0) {
    songDb = cleanDb; safeStorage.set('ktv_song_db_v10', JSON.stringify(songDb));
    if (document.getElementById('db-count')) document.getElementById('db-count').textContent = songDb.length;
  }
  updateLibraryStats();
  showToast(`🔍 Semakan selesai: ${dups} duplikat & ${missing} rekod rosak dibersihkan!`);
}
function editLocalSongMeta(idx) {
  const s = localLibrary[idx]; if (!s) return;
  const nt = prompt('Edit Tajuk Lagu:', s.title); if (nt === null) return;
  const ns = prompt('Edit Nama Penyanyi / Artis:', s.singer || '');
  const ng = prompt('Edit Genre (cth: Rock / Pop / Jiwang):', s.genre || 'Karaoke');
  s.title = nt.trim() || s.title; s.singer = (ns || '').trim(); s.genre = (ng || '').trim();
  renderLocalLibrary(); showToast('✏️ Maklumat lagu dikemaskini!');
}
function deleteLocalSong(idx) {
  localLibrary.splice(idx, 1); renderLocalLibrary(); updateLibraryStats(); showToast('🗑️ Lagu dibuang daripada senarai.');
}

// ==================== H. AUDIO OUTPUT, TEST TONE & LATENCY ====================
async function populateAudioOutputs() {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devs = await navigator.mediaDevices.enumerateDevices(), outs = devs.filter(d => d.kind === 'audiooutput');
    const sel = document.getElementById('sel-audio-out');
    if (sel && outs.length) sel.innerHTML = outs.map((o, i) => `<option value="${o.deviceId}">${escapeHtml(o.label || 'Speaker '+(i+1))}</option>`).join('');
  } catch {}
}
async function changeAudioOutputDevice(sinkId) {
  const vid = document.getElementById('local-video');
  if (vid && typeof vid.setSinkId === 'function') {
    try { await vid.setSinkId(sinkId); showToast('🔊 Output audio tempatan ditukar!'); }
    catch { showToast('⚠️ Pelayar menyekat pertukaran output audio.'); }
  } else showToast('ℹ️ Pertukaran output automatik disokong pada fail tempatan Chrome.');
}
function runAudioDeviceTest() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), now = ctx.currentTime;
    [440, 554.37, 659.25].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.15, now + i * 0.22); g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.22 + 0.3);
      o.connect(g); g.connect(ctx.destination); o.start(now + i * 0.22); o.stop(now + i * 0.22 + 0.32);
    });
    const lat = Math.round(((ctx.baseLatency || 0.01) + (ctx.outputLatency || 0.01)) * 1000);
    const pill = document.getElementById('audio-latency-pill');
    if (pill) pill.textContent = `Latency: ~${lat}ms`;
    showToast(`🔊 Ujian Audio Berjaya! (Latency ~${lat}ms)`);
  } catch { showToast('❌ AudioContext tidak tersedia.'); }
}

// ==================== I. DISPLAY BRIGHTNESS, SCALING, LOGO & CUSTOM BG ====================
function updateDisplayAdjust(silent = false) {
  const br = document.getElementById('rng-bright')?.value || '100';
  const sc = document.getElementById('rng-scale')?.value || '100';
  if (document.getElementById('lbl-bright')) document.getElementById('lbl-bright').textContent = br + '%';
  if (document.getElementById('lbl-scale')) document.getElementById('lbl-scale').textContent = sc + '%';
  document.documentElement.style.setProperty('--disp-bright', String(Number(br) / 100));
  document.documentElement.style.setProperty('--disp-scale', String(Number(sc) / 100));
  if (!silent) { safeStorage.set('ktv_disp_bright', br); safeStorage.set('ktv_disp_scale', sc); }
}
function uploadCustomLogo(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => { safeStorage.set('ktv_custom_logo', r.result); applyCustomLogoUi(r.result); showToast('👑 Logo tersuai disimpan!'); };
  r.readAsDataURL(file);
}
function applyCustomLogoUi(url) {
  const img = `<img src="${url}" alt="Logo" />`;
  if (document.getElementById('custom-logo-slot')) document.getElementById('custom-logo-slot').innerHTML = img;
  if (document.getElementById('hdr-logo-sm')) document.getElementById('hdr-logo-sm').innerHTML = img;
}
function uploadCustomBg(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => { safeStorage.set('ktv_custom_bg', r.result); document.body.style.backgroundImage = `url(${r.result})`; showToast('🖼️ Latar belakang tersuai dipasang!'); };
  r.readAsDataURL(file);
}
function clearCustomBg() { safeStorage.set('ktv_custom_bg', ''); document.body.style.backgroundImage = ''; showToast('🖼️ Latar belakang kembali ke asal.'); }

// ==================== K. FAMILY ENTERTAINMENT HUB ====================
function addFamilyProfile() {
  const inp = document.getElementById('fam-name-inp'), nm = inp?.value.trim(); if (!nm) return;
  if (familyProfiles.some(f => f.name.toLowerCase() === nm.toLowerCase())) return showToast('Nama ahli keluarga sudah ada!');
  familyProfiles.push({ name: nm, songs: 0, best: 0 });
  safeStorage.set('ktv_family_v102', JSON.stringify(familyProfiles));
  inp.value = ''; renderFamilyProfiles(); showToast(`👨‍👩‍👧‍👦 Profil "${nm}" ditambah!`);
}
function selectFamilySinger(name) {
  if (document.getElementById('host-singer')) document.getElementById('host-singer').value = name;
  showToast(`🎤 Penyanyi dipilih: ${name}`);
}
function spinRandomSinger() {
  if (!familyProfiles.length) return showToast('Tambah nama ahli keluarga dahulu!');
  const pick = familyProfiles[Math.floor(Math.random() * familyProfiles.length)];
  selectFamilySinger(pick.name);
  sendOsdToTv(`🎡 PENYANYI SETERUSNYA: ${pick.name.toUpperCase()}!`);
  playChime([523, 659, 784, 1046], 0.1);
}
function sendBirthdayGreetingTv() {
  const nm = document.getElementById('fam-bday-inp')?.value.trim() || 'Tetamu Istimewa';
  playChime([523, 523, 587, 523, 698, 659], 0.14);
  sendToTv({ type: 'MAJLIS_OVERLAY', show: true, tag: '🎂 SELAMAT HARI JADI!', title: `Happy Birthday, ${nm}!`, sub: 'Semoga panjang umur & dimurahkan rezeki! 🎉' });
  setTimeout(() => sendToTv({ type: 'MAJLIS_OVERLAY', show: false }), 6500);
}
function startSingingChallenge() {
  if (!duetMode) toggleDuetMode();
  showToast('⚔️ Mod Cabaran Nyanyian / Duet Diaktifkan! Masukkan 2 nama penyanyi.');
}
function renderFamilyProfiles() {
  const el = document.getElementById('family-profiles-list'), lb = document.getElementById('family-leaderboard-list');
  if (el) {
    el.innerHTML = familyProfiles.length ? familyProfiles.map((f, i) => `<div class="local-row"><div class="local-row-title">👤 <strong>${escapeHtml(f.name)}</strong></div><div style="display:flex;gap:4px;"><button class="btn-primary btn-sm" onclick="selectFamilySinger('${escapeHtml(f.name)}')">Pilih</button><button class="btn-danger btn-sm" onclick="familyProfiles.splice(${i},1);safeStorage.set('ktv_family_v102',JSON.stringify(familyProfiles));renderFamilyProfiles();">✕</button></div></div>`).join('') : '<div class="empty-msg">Belum ada profil ahli keluarga.</div>';
  }
  if (lb) {
    const arr = Object.values(leaderboard).sort((a,b) => b.best - a.best);
    lb.innerHTML = arr.length ? arr.slice(0, 10).map((r, i) => `<div class="local-row"><div class="local-row-title">${i===0?'🥇':i===1?'🥈':'🥉'} ${escapeHtml(r.name)} (${r.songs} lagu)</div><span class="status-pill online">${r.best}</span></div>`).join('') : '<div class="empty-msg">Belum ada skor keluarga.</div>';
  }
}

function loadFamilySlideshowPhotos(files) {
  slidePhotos = [];
  Array.from(files).slice(0, 10).forEach(f => {
    const r = new FileReader();
    r.onload = () => { slidePhotos.push(r.result); };
    r.readAsDataURL(f);
  });
  showToast(`🖼️ ${Math.min(10, files.length)} gambar slideshow keluarga dimuatkan!`);
}
function toggleFamilySlideshowTv() {
  if (!slidePhotos.length && !slideshowOn) return showToast('Pilih gambar keluarga terlebih dahulu!');
  slideshowOn = !slideshowOn;
  const b = document.getElementById('btn-slideshow-tv');
  if (b) { b.textContent = `📺 Slideshow TV: ${slideshowOn?'ON':'OFF'}`; b.classList.toggle('btn-active', slideshowOn); }
  clearInterval(slideTimer);
  if (slideshowOn) {
    slideIdx = 0;
    const pushSlide = () => { sendToTv({ type: 'SLIDESHOW_SET', show: true, src: slidePhotos[slideIdx % slidePhotos.length] }); slideIdx++; };
    pushSlide(); slideTimer = setInterval(pushSlide, 5000);
  } else sendToTv({ type: 'SLIDESHOW_SET', show: false });
}

// ==================== M, P, Q. SETTINGS CENTRE, NOTIFICATIONS & DIAGNOSTICS ====================
function exportSettingsOnly() {
  const cfg = { theme: currentTheme, hourlyRate, gracePeriodMins, maxSongsPerGuest, skipVoteThreshold, ytQuality, tickerMode, shopName, shopWifi, shopPromo };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }));
  a.download = 'ChromeKTV_Settings.json'; a.click(); showToast('⬇ Tetapan dieksport!');
}
function importSettingsOnly(file) {
  if (!file) return; const r = new FileReader();
  r.onload = () => {
    try {
      const c = JSON.parse(r.result);
      if (c.theme) setTheme(c.theme);
      if (c.hourlyRate !== undefined) { hourlyRate = Number(c.hourlyRate); safeStorage.set('ktv_hourly_rate', String(hourlyRate)); }
      if (c.gracePeriodMins !== undefined) { gracePeriodMins = Number(c.gracePeriodMins); safeStorage.set('ktv_grace_mins', String(gracePeriodMins)); }
      if (c.ytQuality) setYtQuality(c.ytQuality);
      renderBillingSummary(); showToast('⬆ Tetapan diimport!');
    } catch { showToast('❌ Fail tetapan tidak sah!'); }
  }; r.readAsText(file);
}
function clearAppCaches() {
  safeStorage.set('ktv_search_cache', '{}'); searchCache = {};
  if ('caches' in window) caches.keys().then(ks => ks.forEach(k => caches.delete(k)));
  showToast('🧹 Cache carian & aplikasi dibersihkan!');
}
function restartSystem() { showToast('🔄 Memulakan semula sistem...'); setTimeout(() => location.reload(), 600); }
function resetAllSettingsToDefault() {
  ['ktv_theme','ktv_disp_bright','ktv_disp_scale','ktv_custom_bg','ktv_custom_logo','ktv_yt_quality','ktv_grace_mins'].forEach(k => safeStorage.set(k, ''));
  setTheme('neon'); clearCustomBg(); location.reload();
}

function recordNotification(msg) {
  notifHistory.unshift({ time: new Date().toLocaleTimeString('ms-MY',{hour:'2-digit',minute:'2-digit'}), msg });
  if (notifHistory.length > 40) notifHistory.pop();
  safeStorage.set('ktv_notif_hist_v102', JSON.stringify(notifHistory));
  renderNotifHistory(); logRecentActivity(msg);
}
function renderNotifHistory() {
  const el = document.getElementById('notif-history-list'); if (!el) return;
  if (!notifHistory.length) { el.innerHTML = '<div class="empty-msg">Tiada sejarah notifikasi.</div>'; return; }
  el.innerHTML = notifHistory.map(n => `<div class="local-row"><div class="local-row-title">[${n.time}] ${escapeHtml(n.msg)}</div></div>`).join('');
}
function clearNotifHistory() { notifHistory = []; safeStorage.set('ktv_notif_hist_v102', '[]'); renderNotifHistory(); }

function runSystemDiagnostics() {
  const res = document.getElementById('diag-result'); if (!res) return;
  const checks = [
    `Network: ${navigator.onLine ? 'OK' : 'OFFLINE'}`,
    `LocalStorage: ${typeof localStorage !== 'undefined' ? 'OK' : 'FAIL'}`,
    `Web Audio: ${(window.AudioContext||window.webkitAudioContext) ? 'OK' : 'FAIL'}`,
    `YouTube API: ${ytReady ? 'READY' : 'LOADING'}`,
    `PeerJS: ${typeof Peer !== 'undefined' ? 'OK' : 'FAIL'}`,
    `Katalog: ${songDb.length} lagu`,
    `Ralat direkod: ${errorLogs.length}`
  ];
  res.textContent = '🧪 Diagnostik: ' + checks.join('  •  ');
  showToast('🧪 Diagnostik Sistem Selesai!');
}

// GROUP SINGING & SEARCH SUGGESTIONS/HISTORY
let groupSingMode = false;
let searchHistoryList = safeJson('ktv_search_hist_v102', []);

function toggleGroupSinging() {
  groupSingMode = !groupSingMode;
  const b = document.getElementById('btn-group-sing');
  if (b) b.classList.toggle('btn-active', groupSingMode);
  if (groupSingMode && document.getElementById('host-singer')) document.getElementById('host-singer').value = 'Nyanyian Beramai-ramai';
  showToast(groupSingMode ? '👨‍👩‍👧 Group Singing Mode Aktif!' : '👨‍👩‍👧 Group Mode Dimatikan');
}
function recordSearchQuery(q) {
  const clean = q.trim(); if (!clean) return;
  searchHistoryList = [clean, ...searchHistoryList.filter(x => x.toLowerCase() !== clean.toLowerCase())].slice(0, 10);
  safeStorage.set('ktv_search_hist_v102', JSON.stringify(searchHistoryList));
}
function renderSearchSuggestions(val) {
  const row = document.getElementById('search-suggest-row'); if (!row) return;
  const q = (val || '').trim().toLowerCase();
  const pool = [...new Set([...searchHistoryList, ...songDb.slice(0, 20).map(s => s.title)])];
  const matches = pool.filter(x => !q || x.toLowerCase().includes(q)).slice(0, 5);
  row.innerHTML = '';
  matches.forEach(txt => {
    const b = document.createElement('button'); b.className = 'btn-sm'; b.textContent = `🔍 ${txt.slice(0, 24)}`;
    b.onclick = () => { document.getElementById('search-input').value = txt; searchYouTube(); };
    row.appendChild(b);
  });
}
function clearSearchHistory() { searchHistoryList = []; safeStorage.set('ktv_search_hist_v102', '[]'); renderSearchSuggestions(''); showToast('🧹 Sejarah carian dikosongkan.'); }
function sortCurrentSearchResults(mode) {
  if (!lastSearchResults.length) return;
  const copy = [...lastSearchResults];
  if (mode === 'az') copy.sort((a,b) => a.title.localeCompare(b.title));
  if (mode === 'dur') copy.sort((a,b) => (a.durSec||240) - (b.durSec||240));
  renderSearchCards(copy);
}