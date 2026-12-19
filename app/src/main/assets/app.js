(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const state = {
    tracks: [], trash: [], currentUri: null, lastTrackUri: null, positionMs: 0, durationMs: 0,
    playing: false, ready: false, speed: 1, pitch: 1, repeatOne: false,
    muted: false, skipSeconds: 20, sleepEndAt: 0, artwork: null,
    filter: 'all', screen: 'libraryScreen', sort: 'newest', search: '', renderedArtwork: undefined,
    renameUri: null, pendingConfirm: null, lastToastTimer: null, lastQueue: []
  };

  const bridge = (name, ...args) => {
    try {
      if (window.Velora && typeof window.Velora[name] === 'function') return window.Velora[name](...args);
      toast('هذه الوظيفة متاحة داخل تطبيق Android فقط.');
    } catch (error) { toast('تعذر تنفيذ العملية: ' + (error?.message || 'خطأ')); }
  };
  const safeText = (value) => String(value ?? '');
  const escapeHtml = (value) => safeText(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmtTime = (ms) => {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
    return [h,m,s].map(n => String(n).padStart(2,'0')).join(':');
  };
  const fmtSize = (bytes) => {
    const n = Number(bytes) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  };
  const toast = (message) => {
    const el = $('toast');
    if (!el) return;
    el.textContent = safeText(message);
    el.classList.add('visible');
    clearTimeout(state.lastToastTimer);
    state.lastToastTimer = setTimeout(() => el.classList.remove('visible'), 2600);
  };
  const show = (id, yes) => $(id)?.classList.toggle('hidden', !yes);
  const currentTrack = () => state.tracks.find(t => t.uri === state.currentUri) || state.trash.find(t => t.uri === state.currentUri) || null;
  const byteSort = (a,b) => (a.title || '').localeCompare(b.title || '', 'ar', {sensitivity:'base'});
  function sortedTracks() {
    let list = state.tracks.filter(t => state.filter !== 'favorites' || t.favorite);
    if (state.search.trim()) list = list.filter(t => (t.title || '').toLocaleLowerCase().includes(state.search.trim().toLocaleLowerCase()));
    const date = key => Number(key) || 0;
    switch (state.sort) {
      case 'oldest': list.sort((a,b)=>date(a.dateAddedSec)-date(b.dateAddedSec)); break;
      case 'modifiedNew': list.sort((a,b)=>date(b.dateModifiedSec)-date(a.dateModifiedSec)); break;
      case 'modifiedOld': list.sort((a,b)=>date(a.dateModifiedSec)-date(b.dateModifiedSec)); break;
      case 'metadataNew': list.sort((a,b)=>date(b.metadataDateMs || b.dateAddedSec*1000)-date(a.metadataDateMs || a.dateAddedSec*1000)); break;
      case 'metadataOld': list.sort((a,b)=>date(a.metadataDateMs || a.dateAddedSec*1000)-date(b.metadataDateMs || b.dateAddedSec*1000)); break;
      case 'downloads': list.sort((a,b)=>Number(String(b.relativePath||'').toLowerCase().includes('download'))-Number(String(a.relativePath||'').toLowerCase().includes('download')) || date(b.dateAddedSec)-date(a.dateAddedSec)); break;
      case 'nameAsc': list.sort(byteSort); break;
      case 'nameDesc': list.sort((a,b)=>byteSort(b,a)); break;
      case 'longest': list.sort((a,b)=>date(b.durationMs)-date(a.durationMs)); break;
      case 'shortest': list.sort((a,b)=>date(a.durationMs)-date(b.durationMs)); break;
      case 'biggest': list.sort((a,b)=>date(b.sizeBytes)-date(a.sizeBytes)); break;
      default: list.sort((a,b)=>date(b.dateAddedSec)-date(a.dateAddedSec));
    }
    return list;
  }
  function renderLibrary() {
    const list = sortedTracks();
    $('audioList').replaceChildren();
    $('libraryCount').textContent = `${state.tracks.length} مقطع صوتي على الهاتف`;
    $('visibleCount').textContent = `${list.length} ملف`;
    $('allCount').textContent = state.tracks.length;
    $('favoriteCount').textContent = state.tracks.filter(t=>t.favorite).length;
    $('sortSelect').value = state.sort;
    $('searchInput').value = state.search;
    $('clearSearch').classList.toggle('hidden', !state.search);
    $('emptyState').classList.toggle('hidden', list.length !== 0);
    list.forEach(track => $('audioList').appendChild(makeTrackRow(track, false)));
    renderFavoriteAction();
    renderMiniPlayer();
    renderLastTrackButton();
  }
  function makeTrackRow(track, isTrash) {
    const row = document.createElement('article');
    row.className = 'audio-row' + (track.uri === state.currentUri ? ' current' : '');
    const icon = document.createElement('div'); icon.className='track-icon'; icon.textContent='♫';
    const info = document.createElement('div'); info.className='track-info';
    const title = document.createElement('button'); title.className='track-title'; title.textContent=track.title || 'مقطع صوتي';
    title.addEventListener('click', () => isTrash ? bridge('restore', track.uri) : play(track.uri));
    const meta = document.createElement('div'); meta.className='track-meta-line';
    if (!isTrash && Number(track.lastPositionMs)>500) {
      const resume=document.createElement('span'); resume.className='resume-chip'; resume.textContent='متابعة '+fmtTime(track.lastPositionMs); meta.appendChild(resume);
    }
    const duration=document.createElement('span'); duration.textContent=fmtTime(track.durationMs); meta.appendChild(duration);
    const size=document.createElement('span'); size.textContent=fmtSize(track.sizeBytes); meta.appendChild(size);
    info.append(title,meta);
    const menuWrap=document.createElement('div'); menuWrap.className='row-menu-wrap';
    const menuButton=document.createElement('button'); menuButton.className='row-menu-button'; menuButton.textContent='⋮'; menuButton.setAttribute('aria-label','خيارات المقطع');
    const menu=document.createElement('div'); menu.className='row-menu hidden';
    const add=(label,action,danger=false)=>{const b=document.createElement('button');b.textContent=label;if(danger)b.classList.add('danger');b.addEventListener('click',()=>{menu.classList.add('hidden');action();});menu.appendChild(b);};
    if (isTrash) {
      add('استعادة',()=>bridge('restore',track.uri));
      add('حذف نهائي من الهاتف',()=>confirmAction('حذف نهائي','سيطلب Android موافقتك لحذف الملف الأصلي من الجهاز. لا يمكن التراجع بعد الموافقة.',()=>bridge('deletePermanently',track.uri)),true);
    } else {
      add('تشغيل',()=>play(track.uri));
      add(track.favorite?'إزالة من المفضلة':'إضافة إلى المفضلة',()=>bridge('toggleFavorite',track.uri));
      add('مشاركة',()=>bridge('share',track.uri));
      add('تعديل الاسم',()=>openRename(track));
      add('حذف إلى السلة',()=>confirmAction('نقل إلى السلة','سيختفي المقطع من المكتبة ويتوقف فوراً إذا كان هو المقطع المشغّل. يمكن استعادته من السلة.',()=>bridge('moveToTrash',track.uri)),true);
    }
    menuButton.addEventListener('click',(event)=>{event.stopPropagation();document.querySelectorAll('.row-menu').forEach(m=>{if(m!==menu)m.classList.add('hidden');});menu.classList.toggle('hidden');});
    menuWrap.append(menuButton,menu);
    row.append(icon,info,menuWrap);
    return row;
  }
  function renderTrash() {
    $('trashList').replaceChildren();
    $('trashCount').textContent=state.trash.length;
    $('trashEmpty').classList.toggle('hidden',state.trash.length!==0);
    state.trash.forEach(item=>$('trashList').appendChild(makeTrackRow(item,true)));
  }
  function renderPlayer() {
    const track=currentTrack();
    $('playerTitle').textContent=track?.title || 'اختر مقطعاً من المكتبة';
    $('playerAlbum').textContent=track ? `${fmtSize(track.sizeBytes)} · ${fmtTime(track.durationMs)}` : 'Velora Player · High Fidelity';
    $('currentTime').textContent=fmtTime(state.positionMs);
    $('durationTime').textContent=fmtTime(state.durationMs || track?.durationMs || 0);
    $('jumpCurrent').textContent=fmtTime(state.positionMs);
    const max=Math.max(1,state.durationMs || track?.durationMs || 1);
    const pct=Math.max(0,Math.min(1000,state.positionMs/max*1000));
    if (!$('seekSlider').matches(':active')) $('seekSlider').value=String(pct);
    $('playPauseBtn').querySelector('.transport-disc').textContent=state.playing?'Ⅱ':'▶';
    $('playPauseLabel').textContent=state.playing?'إيقاف مؤقت':'تشغيل';
    $('repeatBtn').classList.toggle('active',state.repeatOne);
    $('muteBtn').querySelector('span').textContent=state.muted?'◖̸':'◖';
    $('muteBtn').querySelector('small').textContent=state.muted?'إلغاء الكتم':'كتم الصوت';
    $('rewindValue').textContent=state.skipSeconds;
    $('forwardValue').textContent=state.skipSeconds;
    $('waveform').classList.toggle('playing',state.playing);
    if (state.renderedArtwork !== state.artwork) { state.renderedArtwork=state.artwork; if (state.artwork) { $('coverImage').src=state.artwork; show('coverImage',true); show('coverFallback',false); } else { $('coverImage').removeAttribute('src'); show('coverImage',false); show('coverFallback',true); } }
    renderFavoriteAction(); renderMiniPlayer(); renderSleep(); renderLastTrackButton();
  }
  function renderFavoriteAction() {
    const isFav=!!currentTrack()?.favorite;
    const btn=$('favoriteCurrentBtn');
    if(btn){btn.classList.toggle('active',isFav);btn.querySelector('span').textContent=isFav?'★':'☆';btn.querySelector('small').textContent=isFav?'إزالة من المفضلة':'إضافة للمفضلة';}
  }
  function renderMiniPlayer() {
    const track=currentTrack();
    show('miniPlayer',!!track && state.screen!=='playerScreen');
    if(!track)return;
    $('miniTitle').textContent=track.title;
    $('miniSubtitle').textContent=state.playing?'يعمل الآن · '+fmtTime(state.positionMs):'متابعة من '+fmtTime(state.positionMs);
    const duration=state.durationMs||track.durationMs||1;
    $('miniMeterFill').style.width=Math.min(100,state.positionMs/duration*100)+'%';
    $('miniPlay').textContent=state.playing?'Ⅱ':'▶';
  }
  function lastListenedTrack() {
    const uri = state.currentUri || state.lastTrackUri;
    return uri ? state.tracks.find(track => track.uri === uri) || null : null;
  }
  function renderLastTrackButton() {
    const button = $('lastTrackBtn');
    if (!button) return;
    const track = lastListenedTrack();
    const visible = !!track && state.screen === 'libraryScreen';
    show('lastTrackBtn', visible);
    if (!track) return;
    $('lastTrackTitle').textContent = track.title || 'آخر مقطع صوتي';
    const position = state.currentUri === track.uri ? state.positionMs : Number(track.lastPositionMs) || 0;
    $('lastTrackSubtitle').textContent = position > 500 ? 'متابعة من ' + fmtTime(position) : 'تشغيل آخر مقطع استمعت إليه';
  }
  function playLastTrack() {
    const track = lastListenedTrack();
    if (!track) { toast('لا يوجد مقطع سابق محفوظ في المكتبة.'); return; }
    play(track.uri);
  }
  function renderSleep() {
    const active=state.sleepEndAt>Date.now();
    show('sleepBanner',active);
    if(active){const left=Math.ceil((state.sleepEndAt-Date.now())/1000);$('sleepText').textContent='مؤقت النوم · '+fmtTime(left*1000);}
  }
  function renderScreen(screen) {
    if(screen!=='playerScreen' && state.fullscreen){state.fullscreen=false;bridge('setFullScreen',false);$('fullscreenBtn').classList.remove('active');}
    state.screen=screen;
    ['libraryScreen','playerScreen','trashScreen'].forEach(id=>$(id).classList.toggle('active',id===screen));
    document.querySelectorAll('.nav-item[data-screen]').forEach(b=>b.classList.toggle('active',b.dataset.screen===screen));
    $('bottomNav').classList.toggle('hidden',screen==='playerScreen' && window.innerHeight<540);
    renderMiniPlayer();
    renderLastTrackButton();
  }
  function play(uri) {
    state.lastTrackUri = uri;
    const queue=sortedTracks();
    state.lastQueue=queue.map(t=>t.uri);
    bridge('play',uri,JSON.stringify(state.lastQueue));
    renderScreen('playerScreen');
  }
  function openRename(track) {
    state.renameUri=track.uri; $('renameInput').value=track.title||''; show('renameOverlay',true);
    setTimeout(()=>$('renameInput').focus(),120);
  }
  function confirmAction(title,message,action){state.pendingConfirm=action;$('confirmTitle').textContent=title;$('confirmText').textContent=message;show('confirmOverlay',true);}
  function closeConfirm(){show('confirmOverlay',false);state.pendingConfirm=null;}
  function requestSettings(){show('settingsOverlay',true);syncSettings();}
  function syncSettings(){
    $('speedSlider').value=String(state.speed);$('speedValue').textContent=Number(state.speed).toFixed(2)+'×';
    $('skipInput').value=state.skipSeconds;
    document.querySelectorAll('[data-pitch]').forEach(b=>b.classList.toggle('active',Math.abs(Number(b.dataset.pitch)-state.pitch)<0.001));
  }
  function callNativePosition(position){bridge('seekTo',String(Math.max(0,Math.floor(position))));}

  window.onNativeLibrary = (items) => { state.tracks=Array.isArray(items)?items:[]; renderLibrary(); renderPlayer(); };
  window.onNativeTrash = (items) => { state.trash=Array.isArray(items)?items:[]; renderTrash(); };
  window.onNativePermission = (info) => {
    const granted=!!info?.audioGranted;
    show('permissionPanel',!granted);
    if(!granted) toast('إذن الصوتيات غير مفعل. يمكنك منحه من إعدادات Android.');
  };
  window.onNativePlayerState = (info) => {
    if(!info)return;
    state.currentUri=info.currentUri||null;
    if (Object.prototype.hasOwnProperty.call(info, 'lastTrackUri')) {
      state.lastTrackUri = info.lastTrackUri || info.currentUri || null;
    } else if (info.currentUri) {
      state.lastTrackUri = info.currentUri;
    }
    state.positionMs=Number(info.positionMs)||0;state.durationMs=Number(info.durationMs)||0;
    state.playing=!!info.playing;state.ready=!!info.ready;state.speed=Number(info.speed)||1;state.pitch=Number(info.pitch)||1;
    state.repeatOne=!!info.repeatOne;state.muted=!!info.muted;state.skipSeconds=Number(info.skipSeconds)||20;
    state.sleepEndAt=Number(info.sleepEndAt)||0;const previousSort=state.sort;state.sort=info.sort||state.sort;if(Object.prototype.hasOwnProperty.call(info,'artwork'))state.artwork=info.artwork||null;
    if(previousSort!==state.sort)renderLibrary();
    renderPlayer();
  };
  window.onNativeMessage = (message) => { $('duplicatesBtn').textContent='⧉ فحص التطابق'; toast(message); };
  window.onDuplicateProgress = (progress) => { if(progress?.total) $('duplicatesBtn').textContent=`${progress.done}/${progress.total}`; };
  window.veloraBack = () => {
    if(!$('settingsOverlay').classList.contains('hidden')){show('settingsOverlay',false);return true;}
    if(!$('renameOverlay').classList.contains('hidden')){show('renameOverlay',false);return true;}
    if(!$('confirmOverlay').classList.contains('hidden')){closeConfirm();return true;}
    if(state.screen!=='libraryScreen'){
      if(state.fullscreen){state.fullscreen=false;bridge('setFullScreen',false);$('fullscreenBtn').classList.remove('active');}
      renderScreen('libraryScreen');return true;
    }
    return false;
  };

  $('permissionBtn').addEventListener('click',()=>bridge('requestAudioPermission'));
  $('emptyPermissionBtn').addEventListener('click',()=>bridge('requestAudioPermission'));
  $('refreshBtn').addEventListener('click',()=>bridge('refreshLibrary'));
  $('settingsRefresh').addEventListener('click',()=>{show('settingsOverlay',false);bridge('refreshLibrary');});
  $('settingsPermission').addEventListener('click',()=>bridge('openPermissionSettings'));
  $('searchInput').addEventListener('input',e=>{state.search=e.target.value;renderLibrary();});
  $('clearSearch').addEventListener('click',()=>{state.search='';renderLibrary();$('searchInput').focus();});
  $('sortSelect').addEventListener('change',e=>{state.sort=e.target.value;bridge('setSort',state.sort);renderLibrary();});
  document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>{state.filter=b.dataset.filter;document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t===b));renderLibrary();}));
  $('duplicatesBtn').addEventListener('click',()=>confirmAction('فحص المكررات الدقيقة','سيقرأ التطبيق الملفات المتساوية في الحجم ويحسِب بصمة SHA-256 كاملة. سينقل النسخ المتطابقة بايتاً ببايت إلى السلة، ولن يحذف شيئاً نهائياً.',()=>{ $('duplicatesBtn').textContent='جارٍ الفحص…';bridge('removeDuplicates');}));
  $('settingsDuplicates').addEventListener('click',()=>{show('settingsOverlay',false);$('duplicatesBtn').click();});
  $('trashBtn').addEventListener('click',()=>renderScreen('trashScreen'));
  $('settingsTrash').addEventListener('click',()=>{show('settingsOverlay',false);renderScreen('trashScreen');});
  $('backFromTrash').addEventListener('click',()=>renderScreen('libraryScreen'));
  $('emptyTrashBtn').addEventListener('click',()=>{if(!state.trash.length){toast('السلة فارغة.');return;}confirmAction('إفراغ سلة المهملات','سيطلب Android موافقتك لحذف الملفات الموجودة في السلة نهائياً من الهاتف.',()=>bridge('deleteAllTrash'));});
  $('backToLibrary').addEventListener('click',()=>renderScreen('libraryScreen'));
  document.querySelectorAll('.nav-item[data-screen]').forEach(b=>b.addEventListener('click',()=>renderScreen(b.dataset.screen)));
  $('settingsBtn').addEventListener('click',requestSettings);$('playerSettingsBtn').addEventListener('click',requestSettings);$('playerSettingsBottom').addEventListener('click',requestSettings);$('navSettings').addEventListener('click',requestSettings);$('closeSettings').addEventListener('click',()=>show('settingsOverlay',false));
  $('playPauseBtn').addEventListener('click',()=>bridge('togglePlayPause'));
  $('miniPlay').addEventListener('click',()=>bridge('togglePlayPause'));
  $('miniOpen').addEventListener('click',()=>renderScreen('playerScreen'));
  $('lastTrackBtn').addEventListener('click', playLastTrack);
  $('nextBtn').addEventListener('click',()=>bridge('next'));$('previousBtn').addEventListener('click',()=>bridge('previous'));
  $('rewindBtn').addEventListener('click',()=>bridge('seekBy',String(-state.skipSeconds)));
  $('forwardBtn').addEventListener('click',()=>bridge('seekBy',String(state.skipSeconds)));
  $('repeatBtn').addEventListener('click',()=>bridge('setRepeat',!state.repeatOne));
  $('muteBtn').addEventListener('click',()=>bridge('toggleMute'));
  $('favoriteCurrentBtn').addEventListener('click',()=>{const t=currentTrack();if(t)bridge('toggleFavorite',t.uri);});
  $('seekSlider').addEventListener('change',e=>{const d=state.durationMs||currentTrack()?.durationMs||0;callNativePosition(d*Number(e.target.value)/1000);});
  $('timeJumpToggle').addEventListener('click',()=>show('timeJumpPanel',$('timeJumpPanel').classList.contains('hidden')));
  $('jumpGo').addEventListener('click',()=>{
    const h=Math.max(0,Number($('jumpHours').value)||0),m=Number($('jumpMinutes').value),s=Number($('jumpSeconds').value);
    if(!Number.isFinite(h)||h<0||h>999||m<0||m>59||s<0||s>59){toast('الساعة بين 0 و999، والدقائق والثواني بين 0 و59.');return;}
    const target=(h*3600+m*60+s)*1000;const duration=state.durationMs||currentTrack()?.durationMs||0;
    if(duration>0&&target>duration){toast('الموضع يتجاوز مدة المقطع.');return;}
    callNativePosition(target);show('timeJumpPanel',false);
  });
  $('coverEditBtn').addEventListener('click',()=>bridge('selectArtwork'));
  $('coverRemoveBtn').addEventListener('click',()=>confirmAction('إزالة الغلاف','سيعود المشغل إلى الغلاف الافتراضي.',()=>bridge('clearArtwork')));
  $('fullscreenBtn').addEventListener('click',()=>{state.fullscreen=!state.fullscreen;bridge('setFullScreen',state.fullscreen);$('fullscreenBtn').classList.toggle('active',state.fullscreen);});
  $('speedSlider').addEventListener('input',e=>{$('speedValue').textContent=Number(e.target.value).toFixed(2)+'×';});
  $('speedSlider').addEventListener('change',e=>bridge('setSpeed',String(Number(e.target.value))));
  $('resetSpeed').addEventListener('click',()=>{bridge('setSpeed','1');state.speed=1;syncSettings();});
  document.querySelectorAll('[data-pitch]').forEach(b=>b.addEventListener('click',()=>{bridge('setPitch',b.dataset.pitch);state.pitch=Number(b.dataset.pitch);syncSettings();}));
  $('resetPitch').addEventListener('click',()=>{bridge('setPitch','1');state.pitch=1;syncSettings();});
  $('saveSkip').addEventListener('click',()=>{const value=Math.floor(Number($('skipInput').value));if(!Number.isFinite(value)||value<1||value>86400){toast('أدخل قيمة من 1 إلى 86400 ثانية.');return;}bridge('setSkipSeconds',String(value));state.skipSeconds=value;renderPlayer();toast('تم حفظ مدة التقديم والرجوع.');});
  document.querySelectorAll('[data-skip]').forEach(b=>b.addEventListener('click',()=>{$('skipInput').value=b.dataset.skip;}));
  $('startSleep').addEventListener('click',()=>{const value=Math.floor(Number($('sleepMinutes').value));if(value<1||value>1440){toast('أدخل مدة من دقيقة إلى 1440 دقيقة.');return;}bridge('setSleepTimer',String(value));});
  $('stopSleep').addEventListener('click',()=>bridge('cancelSleepTimer'));$('sleepBtn').addEventListener('click',requestSettings);$('cancelSleepBtn').addEventListener('click',()=>bridge('cancelSleepTimer'));
  $('renameCancel').addEventListener('click',()=>show('renameOverlay',false));
  $('renameSave').addEventListener('click',()=>{const title=$('renameInput').value.trim();if(!title){toast('اكتب اسماً صالحاً.');return;}bridge('rename',state.renameUri,title);show('renameOverlay',false);});
  $('confirmCancel').addEventListener('click',closeConfirm);$('confirmOk').addEventListener('click',()=>{const action=state.pendingConfirm;closeConfirm();if(action)action();});
  document.addEventListener('click',e=>{if(!e.target.closest('.row-menu-wrap'))document.querySelectorAll('.row-menu').forEach(m=>m.classList.add('hidden'));});
  document.addEventListener('visibilitychange',()=>{/* Android lifecycle sends a fresh player snapshot when the app resumes. */});
  window.addEventListener('resize',()=>renderMiniPlayer());
  setInterval(renderSleep,1000);
  renderLibrary();renderTrash();renderPlayer();
})();

/*
 * VELORA PLAYER — Royal Black & Gold UI patch
 * Paste this entire block at the VERY END of app/src/main/assets/app.js.
 * Presentation only, plus a draggable library scrollbar. Audio bridge is unchanged.
 */
(() => {
  'use strict';
  if (window.__veloraRoyalUiPatchInstalled) return;
  window.__veloraRoyalUiPatchInstalled = true;

  const $ = (id) => document.getElementById(id);
  const style = document.createElement('style');
  style.id = 'velora-royal-ui-overrides';
  style.textContent = `
    :root {
      --velora-black: #03050a;
      --velora-deep: #090e19;
      --velora-panel: #101827;
      --velora-panel-active: #26334f;
      --velora-gold: #d9b85b;
      --velora-gold-light: #f5e3b2;
      --velora-copper: #bd713f;
      --velora-muted: #aab4c5;
    }

    /* PLAYER SCREEN: clean black background and segmented top navigation */
    body.velora-player-mode {
      background: var(--velora-black) !important;
      color: #f6f0e3 !important;
      padding-bottom: calc(14px + var(--safe-bottom)) !important;
    }
    body.velora-player-mode .topbar,
    body.velora-player-mode #bottomNav {
      display: none !important;
    }
    body.velora-player-mode #playerScreen {
      min-height: 100svh !important;
      padding: 12px 0 calc(22px + var(--safe-bottom)) !important;
      background: var(--velora-black) !important;
    }
    #playerScreen .player-top {
      display: flex !important;
      align-items: center !important;
      gap: 10px !important;
      margin: 4px 0 16px !important;
      direction: rtl !important;
    }
    #playerScreen .player-tabs {
      display: flex;
      align-items: stretch;
      flex: 1 1 auto;
      min-width: 0;
      height: 60px;
      gap: 4px;
      padding: 4px;
      border: 1px solid #182338;
      border-radius: 17px;
      background: #111a2a;
      box-shadow: inset 0 1px 0 rgba(255,255,255,.035);
      direction: rtl;
    }
    #playerScreen #backToLibrary,
    #playerScreen .player-caption {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex: 1 1 50% !important;
      min-width: 0 !important;
      height: 100% !important;
      margin: 0 !important;
      padding: 0 6px !important;
      border: 0 !important;
      border-radius: 13px !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      font-family: inherit !important;
      font-size: clamp(13px, 3.7vw, 17px) !important;
      font-weight: 700 !important;
      letter-spacing: 0 !important;
      line-height: 1.1 !important;
    }
    #playerScreen #backToLibrary {
      background: transparent !important;
      color: #aab4c5 !important;
    }
    #playerScreen .player-caption {
      background: #26334f !important;
      color: var(--velora-gold-light) !important;
      box-shadow: inset 0 1px 0 rgba(255,255,255,.09), 0 3px 10px rgba(0,0,0,.24) !important;
    }
    #playerScreen .player-top > .icon-button {
      flex: 0 0 43px !important;
      width: 43px !important;
      height: 43px !important;
      border: 1px solid rgba(217,184,91,.65) !important;
      border-radius: 50% !important;
      background: #111a2a !important;
      color: var(--velora-gold-light) !important;
      box-shadow: 0 5px 14px rgba(0,0,0,.4) !important;
      font-size: 19px !important;
      line-height: 1 !important;
    }

    /* Album artwork frame: black inset with a fine gold rim */
    #playerScreen .cover-card {
      width: 100% !important;
      height: clamp(205px, 58vw, 252px) !important;
      min-height: 195px !important;
      max-height: 252px !important;
      margin: 0 auto !important;
      padding: 14px 12px !important;
      display: grid !important;
      place-items: center !important;
      overflow: hidden !important;
      border: 1.5px solid var(--velora-gold) !important;
      border-radius: 24px !important;
      background: #020307 !important;
      box-shadow: 0 12px 30px rgba(0,0,0,.42), inset 0 0 24px rgba(217,184,91,.045) !important;
    }
    #playerScreen .cover-image {
      position: absolute !important;
      inset: 14px 12px !important;
      width: calc(100% - 24px) !important;
      height: calc(100% - 28px) !important;
      border-radius: 3px !important;
      object-fit: cover !important;
      background: #080a10 !important;
    }
    #playerScreen .cover-glow {
      width: 68% !important;
      height: 68% !important;
      background: rgba(191,132,53,.12) !important;
      filter: blur(42px) !important;
    }
    #playerScreen .cover-note {
      display: grid !important;
      place-items: center !important;
      width: 88px !important;
      height: 88px !important;
      margin: 0 auto !important;
      border: 1px solid rgba(245,227,178,.82) !important;
      border-radius: 22px !important;
      background: linear-gradient(180deg,#17243a 0%,#5a3428 56%,#bd713f 100%) !important;
      color: #fff2d1 !important;
      font-size: 49px !important;
      line-height: 1 !important;
      overflow: hidden !important;
      box-shadow: 0 10px 25px rgba(0,0,0,.45), inset 0 1px 6px rgba(255,255,255,.22) !important;
    }
    #playerScreen .cover-brand {
      margin-top: 11px !important;
      color: var(--velora-gold-light) !important;
      font-size: 10px !important;
      letter-spacing: 3px !important;
    }
    #playerScreen .cover-actions { top: 10px !important; left: 10px !important; gap: 6px !important; }
    #playerScreen .cover-edit,
    #playerScreen .cover-remove {
      width: 32px !important;
      height: 32px !important;
      padding: 0 !important;
      display: grid !important;
      place-items: center !important;
      border-radius: 10px !important;
      font-size: 15px !important;
      line-height: 1 !important;
      overflow: hidden !important;
    }

    /* Track title and compact seven-segment waveform */
    #playerScreen .track-meta { margin: 13px 0 5px !important; text-align: center !important; }
    #playerScreen .track-meta .eyebrow { color: var(--velora-gold) !important; }
    #playerScreen .track-meta h2 {
      margin: 5px 0 !important;
      color: #f8e8c4 !important;
      font-size: clamp(16px, 4.6vw, 20px) !important;
      line-height: 1.35 !important;
      white-space: normal !important;
      display: -webkit-box !important;
      -webkit-box-orient: vertical !important;
      -webkit-line-clamp: 2 !important;
      overflow: hidden !important;
    }
    #playerScreen .track-subtitle { color: var(--velora-muted) !important; font-size: 10px !important; }
    #playerScreen .waveform {
      height: 24px !important;
      margin: 9px 0 14px !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: clamp(12px, 3.4vw, 20px) !important;
    }
    #playerScreen .waveform i {
      display: block !important;
      width: 20px !important;
      height: 9px !important;
      min-height: 9px !important;
      border-radius: 30px !important;
      background: linear-gradient(90deg,#526174,#c7cbd0) !important;
      opacity: .95 !important;
      transform: none !important;
      animation: none !important;
    }
    #playerScreen .waveform i:nth-child(3n) { background: linear-gradient(90deg,#b7a77f,#e6d6b0) !important; }
    #playerScreen .waveform i:nth-child(4n) { background: linear-gradient(90deg,#8a6b2d,#d7b44f) !important; }
    #playerScreen .waveform i:nth-child(n+8) { display: none !important; }
    #playerScreen .waveform.playing i { filter: brightness(1.13); }

    /* Time row, repeat and precise-jump buttons */
    #playerScreen .seek-area { margin-top: 0 !important; }
    #playerScreen .time-row {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 7px !important;
      direction: rtl !important;
    }
    #playerScreen .time-jump-toggle,
    #playerScreen .repeat-button {
      flex: 0 0 48px !important;
      width: 48px !important;
      min-width: 48px !important;
      height: 48px !important;
      padding: 0 !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      border: 1px solid rgba(217,184,91,.78) !important;
      border-radius: 14px !important;
      background: #111a2a !important;
      color: var(--velora-gold-light) !important;
      font-size: 19px !important;
      line-height: 1 !important;
      overflow: hidden !important;
      box-shadow: 0 5px 12px rgba(0,0,0,.32) !important;
    }
    #playerScreen .time-jump-toggle span { display: none !important; }
    #playerScreen .time-readout {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      display: flex !important;
      justify-content: center !important;
      align-items: center !important;
      gap: 5px !important;
      direction: ltr !important;
      white-space: nowrap !important;
      color: #e7d9bd !important;
      font-size: clamp(15px, 4.4vw, 20px) !important;
      font-variant-numeric: tabular-nums !important;
    }
    #playerScreen .time-readout b { color: var(--velora-gold-light) !important; font-size: inherit !important; }
    #playerScreen .repeat-button small { right: 5px !important; bottom: 4px !important; font-size: 8px !important; }
    #playerScreen .repeat-button.active {
      background: linear-gradient(145deg,#fff0bd 0%,#e7c96f 58%,#c99b3e 100%) !important;
      color: #151a25 !important;
      border: 1.5px solid #fff0bd !important;
      box-shadow: 0 0 0 3px rgba(231,201,111,.18), 0 0 19px rgba(231,201,111,.38), inset 0 1px 5px rgba(255,255,255,.65) !important;
    }
    #playerScreen .repeat-button.active small { color: #151a25 !important; }
    #playerScreen .time-jump-panel {
      border-color: rgba(217,184,91,.58) !important;
      border-radius: 15px !important;
      background: #101827 !important;
    }

    /* Seek bar: fine gold rail and visible slim thumb */
    #playerScreen .seek-slider {
      display: block !important;
      width: 100% !important;
      height: 30px !important;
      margin: 7px 0 2px !important;
      padding: 0 !important;
      direction: ltr !important;
      appearance: none !important;
      -webkit-appearance: none !important;
      background: transparent !important;
      accent-color: var(--velora-gold-light) !important;
    }
    #playerScreen .seek-slider::-webkit-slider-runnable-track {
      height: 6px !important;
      border-radius: 99px !important;
      background: linear-gradient(90deg,#43516a 0%,#d5d7d7 32%,#d9b85b 100%) !important;
    }
    #playerScreen .seek-slider::-webkit-slider-thumb {
      width: 8px !important;
      height: 34px !important;
      margin-top: -14px !important;
      border: 1px solid #fff0c8 !important;
      border-radius: 5px !important;
      background: #f5e3b2 !important;
      appearance: none !important;
      -webkit-appearance: none !important;
      box-shadow: 0 2px 8px rgba(0,0,0,.4) !important;
    }
    #playerScreen .seek-slider::-moz-range-track {
      height: 6px !important;
      border-radius: 99px !important;
      background: linear-gradient(90deg,#43516a 0%,#d5d7d7 32%,#d9b85b 100%) !important;
    }
    #playerScreen .seek-slider::-moz-range-thumb {
      width: 8px !important;
      height: 34px !important;
      border: 1px solid #fff0c8 !important;
      border-radius: 5px !important;
      background: #f5e3b2 !important;
    }
    #playerScreen .seek-label { margin-top: 0 !important; color: #aeb8c9 !important; font-size: 9px !important; }

    /* Five aligned round transport buttons with contained glyphs */
    #playerScreen .transport-controls {
      display: flex !important;
      align-items: flex-start !important;
      justify-content: space-between !important;
      width: 100% !important;
      gap: 2px !important;
      margin: 13px 0 15px !important;
      direction: ltr !important;
    }
    #playerScreen .transport {
      flex: 1 1 20% !important;
      width: 20% !important;
      min-width: 0 !important;
      max-width: none !important;
      gap: 5px !important;
      overflow: visible !important;
    }
    #playerScreen .transport-disc {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      position: relative !important;
      width: clamp(46px,13vw,55px) !important;
      height: clamp(46px,13vw,55px) !important;
      max-width: 100% !important;
      margin: 0 auto !important;
      padding: 0 !important;
      border: 1.3px solid rgba(245,227,178,.8) !important;
      border-radius: 50% !important;
      background: linear-gradient(180deg,#1a2334 0%,#70412e 48%,#dba64b 100%) !important;
      color: #fff3d8 !important;
      font-size: clamp(17px,4.8vw,22px) !important;
      font-weight: 700 !important;
      line-height: 1 !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      box-shadow: 0 7px 15px rgba(0,0,0,.48), inset 0 1px 4px rgba(255,255,255,.25) !important;
      text-shadow: 0 1px 3px rgba(0,0,0,.4) !important;
    }
    #playerScreen .play-main .transport-disc {
      width: clamp(60px,17vw,70px) !important;
      height: clamp(60px,17vw,70px) !important;
      border: 2px solid #f5e3b2 !important;
      background: linear-gradient(180deg,#293149 0%,#8b4e2c 47%,#e7b64d 100%) !important;
      color: #fff8e9 !important;
      font-size: clamp(24px,6vw,30px) !important;
      box-shadow: 0 9px 20px rgba(0,0,0,.52), 0 0 16px rgba(217,184,91,.15), inset 0 1px 6px rgba(255,255,255,.3) !important;
    }
    #playerScreen .transport-disc small {
      position: absolute !important;
      right: 5px !important;
      bottom: 5px !important;
      z-index: 2 !important;
      padding: 0 !important;
      font-size: 7px !important;
      line-height: 1 !important;
      color: #fff7e7 !important;
      text-shadow: 0 1px 3px #000 !important;
    }
    #playerScreen .transport em {
      display: block !important;
      width: 100% !important;
      min-height: 2.2em !important;
      font-size: clamp(8px,2.4vw,10px) !important;
      line-height: 1.25 !important;
      text-align: center !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
      color: #e7d7b8 !important;
    }

    /* Bottom action panel: compact navy icon tiles */
    #playerScreen .player-footer {
      display: flex !important;
      align-items: center !important;
      justify-content: space-around !important;
      gap: 2px !important;
      margin: 3px 0 0 !important;
      padding: 9px 4px 7px !important;
      border: 1px solid #182236 !important;
      border-radius: 18px !important;
      background: #090e18 !important;
      box-shadow: inset 0 1px 0 rgba(255,255,255,.025) !important;
    }
    #playerScreen .footer-action {
      display: flex !important;
      flex: 1 1 25% !important;
      min-width: 0 !important;
      align-items: center !important;
      gap: 4px !important;
      padding: 0 2px !important;
      color: #c6cbd4 !important;
    }
    #playerScreen .footer-action span {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 39px !important;
      height: 39px !important;
      flex: 0 0 39px !important;
      padding: 0 !important;
      border: 1px solid #172238 !important;
      border-radius: 12px !important;
      background: #141e30 !important;
      color: #f1dfb7 !important;
      font-size: 19px !important;
      line-height: 1 !important;
      overflow: hidden !important;
      box-shadow: inset 0 1px 3px rgba(255,255,255,.04) !important;
    }
    #playerScreen .footer-action small {
      max-width: 100% !important;
      color: #aeb8c9 !important;
      font-size: 9px !important;
      line-height: 1.2 !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
    }
    #playerScreen .footer-action.active span {
      border-color: var(--velora-gold) !important;
      background: linear-gradient(145deg,#fff0bd,#d9b85b) !important;
      color: #151a25 !important;
      box-shadow: 0 0 13px rgba(217,184,91,.25) !important;
    }

    /* LIBRARY: remove the duplicated floating mini-player */
    body.velora-library-mode .mini-player { display: none !important; }
    #libraryScreen.active .audio-list {
      gap: 8px !important;
      padding-bottom: calc(88px + var(--safe-bottom)) !important;
    }
    #libraryScreen.active .audio-row {
      min-height: 66px !important;
      padding: 9px 10px !important;
      gap: 9px !important;
      border-radius: 17px !important;
    }
    #libraryScreen.active .track-icon {
      width: 43px !important;
      height: 43px !important;
      flex: 0 0 43px !important;
      display: grid !important;
      place-items: center !important;
      overflow: hidden !important;
      border-radius: 13px !important;
      font-size: 21px !important;
      line-height: 1 !important;
    }
    #libraryScreen.active .row-menu-button {
      width: 34px !important;
      height: 38px !important;
      display: grid !important;
      place-items: center !important;
      overflow: hidden !important;
      line-height: 1 !important;
    }
    #libraryScreen.active .track-title {
      font-size: 13px !important;
      line-height: 1.35 !important;
    }
    #libraryScreen.active .track-meta-line { margin-top: 4px !important; gap: 7px !important; }

    #libraryScreen.active #lastTrackBtn.last-track-button:not(.hidden) {
      display: flex !important;
      position: fixed !important;
      z-index: 23 !important;
      left: 12px !important;
      right: auto !important;
      bottom: calc(76px + var(--safe-bottom)) !important;
      align-items: center !important;
      justify-content: center !important;
      width: 49px !important;
      min-width: 49px !important;
      max-width: 49px !important;
      height: 49px !important;
      min-height: 49px !important;
      max-height: 49px !important;
      margin: 0 !important;
      padding: 3px !important;
      border: 1.3px solid #e1c16b !important;
      border-radius: 50% !important;
      background: linear-gradient(180deg,#17243a 0%,#79452e 54%,#d8a449 100%) !important;
      box-shadow: 0 7px 17px rgba(0,0,0,.5),0 0 14px rgba(217,184,91,.18) !important;
      overflow: hidden !important;
    }
    #libraryScreen.active #lastTrackBtn .last-track-copy,
    #libraryScreen.active #lastTrackBtn .last-track-play { display: none !important; }
    #libraryScreen.active #lastTrackBtn .last-track-medal {
      display: grid !important;
      place-items: center !important;
      width: 40px !important;
      height: 40px !important;
      min-width: 40px !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      border-radius: 50% !important;
      background: transparent !important;
      color: #fff4dc !important;
      font-size: 22px !important;
      line-height: 1 !important;
      overflow: hidden !important;
    }

    .library-fast-scrollbar {
      position: fixed;
      z-index: 32;
      top: calc(104px + env(safe-area-inset-top, 0px));
      right: 2px;
      bottom: calc(74px + var(--safe-bottom));
      width: 23px;
      display: none;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      cursor: grab;
      opacity: .94;
    }
    .library-fast-scrollbar.is-visible { display: block; }
    .library-fast-scrollbar:active { cursor: grabbing; }
    .library-fast-scrollbar .rail-line {
      position: absolute;
      top: 3px;
      bottom: 3px;
      left: 9px;
      width: 5px;
      border-radius: 99px;
      background: rgba(157,171,194,.25);
      box-shadow: inset 0 0 3px rgba(0,0,0,.55);
    }
    .library-fast-scrollbar .rail-thumb {
      position: absolute;
      top: 0;
      left: 4px;
      width: 15px;
      height: 70px;
      border: 1px solid #fff0bf;
      border-radius: 99px;
      background: linear-gradient(180deg,#f8e7bd 0%,#d9b85b 48%,#a95f36 100%);
      box-shadow: 0 2px 10px rgba(0,0,0,.5),0 0 10px rgba(217,184,91,.23),inset 0 1px 3px rgba(255,255,255,.65);
      will-change: top;
    }
    body.velora-scroll-dragging { cursor: grabbing !important; user-select: none !important; }

    @media (max-width: 360px) {
      #playerScreen .cover-card { height: 195px !important; min-height: 190px !important; }
      #playerScreen .transport-disc { width: 42px !important; height: 42px !important; font-size: 16px !important; }
      #playerScreen .play-main .transport-disc { width: 56px !important; height: 56px !important; }
      #playerScreen .footer-action span { width: 35px !important; height: 35px !important; flex-basis: 35px !important; }
    }
  `;
  document.head.appendChild(style);

  const library = $('libraryScreen');
  const player = $('playerScreen');
  const playerTop = player?.querySelector('.player-top');
  const backButton = $('backToLibrary');
  const playerCaption = playerTop?.querySelector('.player-caption');
  const countElement = $('allCount');

  if (playerTop && backButton && playerCaption && !playerTop.querySelector('.player-tabs')) {
    const tabs = document.createElement('div');
    tabs.className = 'player-tabs';
    playerTop.insertBefore(tabs, backButton);
    tabs.append(playerCaption, backButton);
  }

  function updatePlayerLibraryCount() {
    if (!backButton) return;
    const count = countElement?.textContent?.trim() || '0';
    backButton.textContent = `المكتبة (${count})`;
    backButton.setAttribute('aria-label', `العودة إلى المكتبة، ${count} ملف`);
    backButton.title = 'العودة إلى مكتبة الموسيقى';
    if (playerCaption) playerCaption.textContent = 'المشغل';
  }
  updatePlayerLibraryCount();
  if (countElement && 'MutationObserver' in window) {
    new MutationObserver(updatePlayerLibraryCount).observe(countElement, {
      childList: true, characterData: true, subtree: true
    });
  }

  function syncScreenClasses() {
    const isPlayer = !!player?.classList.contains('active');
    const isLibrary = !!library?.classList.contains('active');
    document.body.classList.toggle('velora-player-mode', isPlayer);
    document.body.classList.toggle('velora-library-mode', isLibrary);
    requestAnimationFrame(updateScrollbar);
  }
  if ('MutationObserver' in window) {
    const screenObserver = new MutationObserver(syncScreenClasses);
    if (library) screenObserver.observe(library, { attributes: true, attributeFilter: ['class'] });
    if (player) screenObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
  }
  syncScreenClasses();

  let scrollbar = null;
  let thumb = null;
  let dragging = false;
  let lastPointerId = null;
  function getScrollMetrics() {
    const doc = document.documentElement;
    const totalHeight = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
    const maxScroll = Math.max(0, totalHeight - window.innerHeight);
    const style = scrollbar ? window.getComputedStyle(scrollbar) : null;
    const topInset = Number.parseFloat(style?.top || '0') || 0;
    const bottomInset = Number.parseFloat(style?.bottom || '0') || 0;
    const railHeight = scrollbar?.clientHeight || Math.max(1, window.innerHeight - topInset - bottomInset);
    const thumbHeight = Math.min(railHeight, Math.max(66, railHeight * window.innerHeight / Math.max(totalHeight, 1)));
    return { maxScroll, railHeight, thumbHeight, travel: Math.max(0, railHeight - thumbHeight) };
  }
  function updateScrollbar() {
    if (!scrollbar || !thumb || !library) return;
    const { maxScroll, railHeight, thumbHeight, travel } = getScrollMetrics();
    const visible = library.classList.contains('active') && maxScroll > 35 && railHeight > 80;
    scrollbar.classList.toggle('is-visible', visible);
    if (!visible) return;
    thumb.style.height = `${thumbHeight}px`;
    const scrollTop = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    const fraction = maxScroll > 0 ? Math.min(1, scrollTop / maxScroll) : 0;
    thumb.style.top = `${travel * fraction}px`;
    scrollbar.setAttribute('aria-valuemax', String(Math.round(maxScroll)));
    scrollbar.setAttribute('aria-valuenow', String(Math.round(scrollTop)));
  }
  function scrollFromPointer(clientY) {
    if (!scrollbar || !thumb) return;
    const rect = scrollbar.getBoundingClientRect();
    const { maxScroll, thumbHeight, travel } = getScrollMetrics();
    if (maxScroll <= 0 || travel <= 0) return;
    const thumbTop = Math.max(0, Math.min(travel, clientY - rect.top - thumbHeight / 2));
    const fraction = thumbTop / travel;
    window.scrollTo(0, fraction * maxScroll);
    thumb.style.top = `${thumbTop}px`;
  }
  if (library && !$('libraryFastScrollbar')) {
    scrollbar = document.createElement('div');
    scrollbar.id = 'libraryFastScrollbar';
    scrollbar.className = 'library-fast-scrollbar';
    scrollbar.setAttribute('role', 'scrollbar');
    scrollbar.setAttribute('aria-label', 'التمرير السريع في قائمة الموسيقى');
    scrollbar.setAttribute('aria-orientation', 'vertical');
    scrollbar.setAttribute('aria-valuemin', '0');
    scrollbar.setAttribute('aria-valuemax', '0');
    scrollbar.setAttribute('aria-valuenow', '0');
    scrollbar.tabIndex = 0;
    const railLine = document.createElement('div');
    railLine.className = 'rail-line';
    thumb = document.createElement('div');
    thumb.className = 'rail-thumb';
    scrollbar.append(railLine, thumb);
    library.appendChild(scrollbar);

    scrollbar.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      dragging = true;
      lastPointerId = event.pointerId;
      scrollbar.setPointerCapture?.(event.pointerId);
      document.body.classList.add('velora-scroll-dragging');
      scrollFromPointer(event.clientY);
    });
    scrollbar.addEventListener('pointermove', (event) => {
      if (!dragging || event.pointerId !== lastPointerId) return;
      event.preventDefault();
      scrollFromPointer(event.clientY);
    });
    const stopDragging = (event) => {
      if (lastPointerId !== null && event?.pointerId !== undefined && event.pointerId !== lastPointerId) return;
      dragging = false;
      lastPointerId = null;
      document.body.classList.remove('velora-scroll-dragging');
    };
    scrollbar.addEventListener('pointerup', stopDragging);
    scrollbar.addEventListener('pointercancel', stopDragging);
    scrollbar.addEventListener('lostpointercapture', stopDragging);
    scrollbar.addEventListener('keydown', (event) => {
      const step = Math.max(120, Math.round(window.innerHeight * 0.55));
      if (event.key === 'ArrowDown' || event.key === 'PageDown') { event.preventDefault(); window.scrollBy(0, step); }
      else if (event.key === 'ArrowUp' || event.key === 'PageUp') { event.preventDefault(); window.scrollBy(0, -step); }
      else if (event.key === 'Home') { event.preventDefault(); window.scrollTo(0, 0); }
      else if (event.key === 'End') { event.preventDefault(); window.scrollTo(0, document.documentElement.scrollHeight); }
    });

    window.addEventListener('scroll', () => requestAnimationFrame(updateScrollbar), { passive: true });
    window.addEventListener('resize', updateScrollbar, { passive: true });
    if ('ResizeObserver' in window) {
      const resizeObserver = new ResizeObserver(() => requestAnimationFrame(updateScrollbar));
      resizeObserver.observe(library);
      const list = $('audioList');
      if (list) resizeObserver.observe(list);
    }
    const list = $('audioList');
    if (list && 'MutationObserver' in window) {
      new MutationObserver(() => requestAnimationFrame(updateScrollbar)).observe(list, { childList: true });
    }
    requestAnimationFrame(updateScrollbar);
  }
})();
