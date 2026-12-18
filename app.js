const DB_NAME = 'atelier-brand-workspace';
const DB_VERSION = 1;
const STORE = 'workspace';
const LOCAL_KEY = 'atelier-brand-workspace-v1';
const STATUSES = [
  { id: 'planned', label: 'К плану', color: '#bd9398' },
  { id: 'in-progress', label: 'В работе', color: '#7889a5' },
  { id: 'review', label: 'На согласовании', color: '#b88b55' },
  { id: 'done', label: 'Готово', color: '#649175' },
];
const AVATAR_COLORS = ['avatar-owner', 'avatar-mint', 'avatar-blue', 'avatar-gold', 'avatar-lilac'];
const initialState = () => ({
  brand: { name: 'Muzaexsl', tagline: 'пространство бренда', accent: '#438875', secondary: '#e5a564', description: '' },
  profile: { name: 'Анна' },
  tasks: [], assets: [], team: [], activity: [{ id: uid(), text: 'Рабочее пространство создано', when: new Date().toISOString(), icon: '✳' }],
});

let state = initialState();
let currentView = 'home';
let taskFilter = 'all';
let assetFilter = 'all';
let taskSearch = '';
let assetSearch = '';
let assetSection = '';
let saveTimer;
const root = document.getElementById('viewRoot');
const modalLayer = document.getElementById('modalLayer');
const toastRegion = document.getElementById('toastRegion');

function uid() { return globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`; }
function h(value = '') { return String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
function safeWebUrl(value) { try { const url=new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } }
function initials(name = '') { return String(name).trim().split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase() || '?'; }
function memberColor(id = '') { const index = Math.max(0, state.team.findIndex(p => p.id === id)); return AVATAR_COLORS[index % AVATAR_COLORS.length]; }
function memberName(id) { return state.team.find(p => p.id === id)?.name || 'Без исполнителя'; }
function statusOf(id) { return STATUSES.find(s => s.id === id) || STATUSES[0]; }
function dateLabel(value) { if (!value) return 'Без срока'; const date = new Date(`${value}T12:00:00`); return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(date).replace('.', ''); }
function timeAgo(value) { const delta = Math.max(0, Date.now() - new Date(value).getTime()); const m = Math.floor(delta / 60000); if (m < 1) return 'только что'; if (m < 60) return `${m} мин. назад`; const hr = Math.floor(m / 60); if (hr < 24) return `${hr} ч. назад`; const d = Math.floor(hr / 24); return d === 1 ? 'вчера' : `${d} дн. назад`; }
function dbOpen() { return new Promise((resolve, reject) => { const req = indexedDB.open(DB_NAME, DB_VERSION); req.onupgradeneeded = () => req.result.createObjectStore(STORE); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
async function loadState() {
  try { const db = await dbOpen(); const saved = await new Promise((resolve, reject) => { const req = db.transaction(STORE).objectStore(STORE).get('main'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); db.close(); if (saved) state = { ...initialState(), ...saved, brand: { ...initialState().brand, ...saved.brand }, profile: { ...initialState().profile, ...saved.profile } }; }
  catch (err) {
    console.info('Using browser storage fallback', err);
    try { const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); if (saved) { state = { ...initialState(), ...saved, brand: { ...initialState().brand, ...saved.brand }, profile: { ...initialState().profile, ...saved.profile } }; for (const asset of state.assets) if (asset.blobData) { asset.blob = dataToBlob(asset.blobData, asset.fileType); delete asset.blobData; } } }
    catch (fallbackError) { console.warn('Browser storage is unavailable', fallbackError); toast('Браузер заблокировал сохранение на этом устройстве'); }
  }
  applyBrand(); render();
}
function blobToData(blob) { return new Promise((resolve,reject) => { const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(blob); }); }
function dataToBlob(dataUrl, mime) { const [meta,data]=dataUrl.split(','); const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0)); return new Blob([bytes],{type:mime||meta.match(/data:([^;]+)/)?.[1]||'application/octet-stream'}); }
function saveState() {
  if (window.AtelierCloud?.isReady()) { window.AtelierCloud.schedule(); return; }
  if (window.AtelierCloud?.configured()) { toast('Войдите в облачное пространство'); return; }
  document.querySelector('.saved-indicator')?.classList.add('is-saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { const db = await dbOpen(); await new Promise((resolve, reject) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(state, 'main'); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); db.close(); }
    catch (err) {
      try { const fallback={...state,assets:await Promise.all(state.assets.map(async a=>({...a,blob:undefined,blobData:a.blob?await blobToData(a.blob):undefined})))}; localStorage.setItem(LOCAL_KEY,JSON.stringify(fallback)); }
      catch (fallbackError) { console.error(err,fallbackError); document.querySelector('.saved-indicator')?.classList.remove('is-saving'); toast('Не удалось сохранить. Возможно, файлы слишком большие.'); return; }
    }
    document.querySelector('.saved-indicator')?.classList.remove('is-saving');
  }, 180);
}
function logActivity(text, icon = '•') { state.activity.unshift({ id: uid(), text, icon, when: new Date().toISOString() }); state.activity = state.activity.slice(0, 24); saveState(); }
function toast(message, success = false) { const el = document.createElement('div'); el.className = `toast${success ? ' success' : ''}`; el.textContent = message; toastRegion.append(el); setTimeout(() => el.remove(), 3000); }
function applyBrand() {
  const accent = /^#[0-9a-f]{6}$/i.test(state.brand.accent) ? state.brand.accent : '#c9858e';
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--accent-soft', `${accent}22`);
  const name = state.brand.name || 'Muzaexsl';
  document.title = `${name} — пространство бренда`;
  document.getElementById('sideBrandName').textContent = name;
  document.getElementById('workspaceLabel').textContent = 'Основной бренд';
  document.getElementById('crumbBrand').textContent = name;
  document.getElementById('brandMark').innerHTML = `${h(initials(name).slice(0,1))}<span>.</span>`;
}
const viewLabels = { home:'Обзор', tasks:'Задачи', assets:'Материалы', team:'Команда', chat:'Чат', brand:'Бренд-центр' };
function render() {
  if (window.AtelierCloud?.configured() && !window.AtelierCloud.isReady()) { window.AtelierCloud.gate(); return; }
  applyBrand();
  document.getElementById('crumbView').textContent = viewLabels[currentView];
  document.getElementById('taskCountNav').textContent = state.tasks.filter(t => t.status !== 'done').length;
  document.getElementById('profileName').textContent = state.profile.name || 'Владелец';
  document.getElementById('topName').textContent = state.profile.name || 'Владелец';
  document.getElementById('topAvatar').textContent = initials(state.profile.name);
  document.querySelector('#profileButton .avatar').textContent = initials(state.profile.name);
  document.querySelectorAll('.nav-item[data-view]').forEach(btn => btn.classList.toggle('active', btn.dataset.view === currentView));
  root.innerHTML = ({ home: renderWorkspaceHome, tasks: renderTasks, assets: renderLibrary, team: renderTeam, chat: renderChat, brand: renderBrand })[currentView]();
  if(currentView==='chat') startChat(); else stopChat();
  root.querySelectorAll('a.task-link').forEach(link => {
    const url=safeWebUrl(link.getAttribute('href'));
    if(url) link.href=url; else link.remove();
  });
  if (currentView === 'assets' && window.AtelierCloud?.isReady()) {
    root.querySelectorAll('[data-remote-preview]').forEach(async img => {
      const asset=state.assets.find(a=>a.id===img.dataset.remotePreview);
      if(asset) try { img.src=await window.AtelierCloud.assetUrl(asset); } catch { img.alt='Фото недоступно'; }
    });
  }
}
function setView(view) { currentView = view; taskSearch = ''; assetSearch = ''; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
function pageHead(kicker, title, subtitle, actions = '') { return `<div class="page-head"><div><div class="eyebrow">${h(kicker)}</div><h1 class="page-title">${title}</h1>${subtitle ? `<p class="page-subtitle">${subtitle}</p>` : ''}</div><div class="page-actions">${actions}</div></div>`; }
function icon(name) {
  const paths = {
    plus:'<path d="M12 5v14M5 12h14"/>', task:'<path d="M8 6h12M8 12h12M8 18h12"/><path d="m3.5 6 .8.8L5.8 5M3.5 12l.8.8 1.5-1.6M3.5 18l.8.8 1.5-1.6"/>',
    asset:'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 4-4 3 3 2-2 5 4"/>', team:'<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.3-4.5 5.5-4.5s5 1.5 5.5 4.5M16 5.5a3 3 0 0 1 0 5.8M17 14.5c2.2.3 3.4 1.8 3.7 4.5"/>',
    calendar:'<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17"/>', file:'<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v5h5M9 13h6M9 16.5h6"/>', search:'<circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4 4"/>', arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
    external:'<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>', upload:'<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>', send:'<path d="m21 3-7.5 18-3.8-7.7L2 9.5 21 3Z"/><path d="M21 3 9.7 13.3"/>', link:'<path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m3 3v7m6-7v7"/>', download:'<path d="M12 4v11m-5-5 5 5 5-5"/><path d="M4 20h16"/>', more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.file}</svg>`;
}
function avatar(person, extra = '') { return `<span class="avatar ${h(memberColor(person.id))} ${extra}" title="${h(person.name)}">${h(initials(person.name))}</span>`; }
function statusPill(status) { const s = statusOf(status); return `<span class="status-pill ${s.id}">${h(s.label)}</span>`; }
function emptyState(title, text, buttonText, action) { const symbol=action==='upload'?'asset':action==='add-member'?'team':'task'; return `<div class="empty-state"><div><div class="empty-icon">${icon(symbol)}</div><strong>${h(title)}</strong><p>${h(text)}</p>${buttonText ? `<button class="button button-primary button-small" data-action="${action}">${icon('plus')}${h(buttonText)}</button>` : ''}</div></div>`; }
function renderWorkspaceHome() {
  const active=state.tasks.filter(t=>t.status!=='done').sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')).slice(0,5);
  const recent=state.assets.slice().sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'')).slice(0,4);
  const date=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long'}).format(new Date());
  return `<div class="workspace-heading"><div><div class="eyebrow">ПРОСТРАНСТВО БРЕНДА</div><h1 class="page-title">Рабочий стол</h1></div><div class="workspace-date">${icon('calendar')}${h(date)}</div></div>
    <section class="workspace-hero"><div class="workspace-hero-copy"><span class="hero-label"><i></i> ${h(state.brand.name || 'Muzaexsl')}</span><h2>Всё для работы<br>с брендом</h2><p>Задачи, материалы и обсуждения команды в одном пространстве.</p><button class="button button-primary" data-action="add-task">${icon('plus')}Новая задача</button></div>
    <div class="workspace-art" aria-hidden="true"><svg viewBox="0 0 430 280" preserveAspectRatio="xMidYMid meet"><defs><linearGradient id="ribbonA" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d1ead4"/><stop offset=".48" stop-color="#65a993"/><stop offset="1" stop-color="#286c61"/></linearGradient><linearGradient id="ribbonB" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#267869"/><stop offset=".55" stop-color="#80bd9e"/><stop offset="1" stop-color="#dcebd0"/></linearGradient><linearGradient id="ribbonC" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f9d59d"/><stop offset="1" stop-color="#e79758"/></linearGradient></defs><g fill="none" stroke="#81aa91" opacity=".28">${Array.from({length:15},(_,i)=>`<ellipse cx="235" cy="143" rx="${100+i*9}" ry="${46+i*5}" transform="rotate(-22 235 143)"/>`).join('')}</g><path d="M86 181C109 108 166 48 238 42c65-6 114 28 126 78-32-37-74-43-112-23-46 25-66 84-117 108-22 10-40 1-49-24Z" fill="url(#ribbonA)"/><path d="M135 205c49-22 69-78 117-108 33-20 76-19 112 23-12-11-32-14-50-6-44 20-64 75-113 103-37 21-69 11-87-8 7 2 14 0 21-4Z" fill="url(#ribbonB)"/><path d="M201 217c49-28 69-83 113-103 18-8 38-5 50 6-2 23-19 46-45 60-33 18-65 41-104 52-31 9-65 2-86-18 25 15 50 15 72 3Z" fill="url(#ribbonC)"/></svg></div></section>
    <section class="quick-section"><div class="section-caption"><h2>Быстрые действия</h2></div><div class="quick-grid">
      <button class="quick-card" data-action="add-task"><span class="quick-icon mint">${icon('task')}</span><span><strong>Создать задачу</strong><small>План и ответственные</small></span>${icon('arrow')}</button>
      <button class="quick-card" data-action="upload"><span class="quick-icon peach">${icon('upload')}</span><span><strong>Загрузить файл</strong><small>Фото и документы</small></span>${icon('arrow')}</button>
      <button class="quick-card" data-action="add-link"><span class="quick-icon lilac">${icon('link')}</span><span><strong>Добавить ссылку</strong><small>Рабочие ресурсы</small></span>${icon('arrow')}</button></div></section>
    <section class="workspace-grid"><div class="workspace-panel"><div class="section-caption"><div><h2>Ближайшие задачи</h2><p>Активный план команды</p></div><button class="text-button" data-view="tasks">Все задачи ${icon('arrow')}</button></div>
      ${active.length?`<div class="workspace-list">${active.map(t=>`<div class="workspace-row"><input class="task-check" type="checkbox" data-complete="${h(t.id)}" aria-label="Завершить задачу"><button class="row-title" data-open-task="${h(t.id)}"><strong>${h(t.title)}</strong><small>${h(dateLabel(t.due))} · ${h(memberName(t.assignee))}</small></button>${statusPill(t.status)}</div>`).join('')}</div>`:`<div class="workspace-empty"><span class="quick-icon mint">${icon('task')}</span><strong>Пока нет задач</strong><p>Создайте первую задачу и назначьте ответственного.</p><button class="text-button" data-action="add-task">Создать задачу ${icon('arrow')}</button></div>`}</div>
      <div class="workspace-panel"><div class="section-caption"><div><h2>Материалы</h2><p>Последние добавления</p></div><button class="text-button" data-view="assets">Библиотека ${icon('arrow')}</button></div>
      ${recent.length?`<div class="workspace-list">${recent.map(a=>`<div class="workspace-row material-row"><span class="quick-icon peach">${icon(a.type==='link'?'link':a.type==='image'?'asset':'file')}</span><div class="row-title"><strong>${h(a.title)}</strong><small>${h(dateLabel(a.createdAt?.slice(0,10)))}</small></div></div>`).join('')}</div>`:`<div class="workspace-empty"><span class="quick-icon peach">${icon('asset')}</span><strong>Библиотека пуста</strong><p>Соберите здесь фотографии, файлы и ссылки.</p><button class="text-button" data-action="upload">Добавить материал ${icon('arrow')}</button></div>`}</div></section>`;
}
function renderTasks() {
  const filtered = state.tasks.filter(t => (!taskSearch || `${t.title} ${t.description} ${memberName(t.assignee)}`.toLowerCase().includes(taskSearch.toLowerCase())) && (taskFilter === 'all' || t.status === taskFilter));
  const columns = STATUSES.map(s => { const cards = filtered.filter(t => t.status === s.id); return `<section class="board-column" data-drop-status="${s.id}"><div class="column-head"><div class="column-title"><i style="background:${s.color}"></i>${s.label}<span class="column-count">${cards.length}</span></div><button class="column-add" data-action="add-task" data-status="${s.id}" title="Добавить задачу">${icon('plus')}</button></div>${cards.map(taskCard).join('')}${!cards.length ? `<div class="column-empty">${state.tasks.length ? 'Перетащите задачу сюда' : 'Здесь появятся задачи'}</div>` : ''}</section>`; }).join('');
  return `${pageHead('ПЛАН КОМАНДЫ', 'Задачи', 'Планируйте, назначайте ответственных и отслеживайте согласования.', `<button class="button" data-action="add-link">${icon('link')}Добавить ссылку</button><button class="button button-primary" data-action="add-task">${icon('plus')}Новая задача</button>`)}
    <div class="toolbar"><label class="search-box">${icon('search')}<input id="taskSearch" placeholder="Поиск по задачам" value="${h(taskSearch)}"></label><select class="select-control" id="taskFilter"><option value="all">Все статусы</option>${STATUSES.map(s => `<option value="${s.id}" ${taskFilter===s.id?'selected':''}>${s.label}</option>`).join('')}</select><span class="toolbar-spacer"></span><span class="muted-count">${filtered.length} ${ruCount(filtered.length,'задача','задачи','задач')}</span></div>
    ${filtered.length ? `<div class="board">${columns}</div>` : state.tasks.length ? emptyState('Ничего не найдено', 'Измените поисковый запрос или фильтр.', '', '') : `<div class="panel">${emptyState('Создайте первый план', 'Добавьте задачу, укажите срок и назначьте участника команды.', 'Добавить первую задачу', 'add-task')}</div>`}`;
}
function ruCount(n, one, few, many) { const n100=n%100; if(n100>=11&&n100<=14)return many; const n10=n%10; return n10===1?one:n10>=2&&n10<=4?few:many; }
function taskCard(t) {
  const due = t.due ? new Date(`${t.due}T23:59:59`) : null; const overdue = due && due < new Date() && t.status !== 'done';
  const priorityClass = t.priority === 'Высокий' ? 'high' : t.priority === 'Низкий' ? 'low' : '';
  const p = state.team.find(m => m.id === t.assignee);
  return `<article class="task-card" draggable="true" data-task-card="${h(t.id)}"><div class="task-card-top"><span class="priority ${priorityClass}">${h(t.priority || 'Средний')} приоритет</span><button class="card-menu" data-open-task="${h(t.id)}" aria-label="Открыть задачу">${icon('more')}</button></div><h3 data-open-task="${h(t.id)}">${h(t.title)}</h3>${t.description?`<p>${h(t.description)}</p>`:''}${t.link?`<p><a class="task-link" href="${h(t.link)}" target="_blank" rel="noopener">Открыть материал ↗</a></p>`:''}<div class="task-card-bottom"><span class="due-date ${overdue?'overdue':''}">${icon('calendar')}${h(dateLabel(t.due))}</span><span class="card-assignee">${p?avatar(p):''}${h(p?.name || 'Назначить')}</span></div></article>`;
}
function sections() { return Array.isArray(state.brand.sections) ? state.brand.sections : []; }
function sectionOptions(selected='') {
  return `<option value="">Без раздела</option>${sections().map(s=>`<option value="${h(s.id)}" ${s.id===selected?'selected':''}>${h(s.name)}</option>`).join('')}`;
}
function renderLibrary() {
  const list=state.assets.filter(a=>(assetFilter==='all'||a.type===assetFilter) &&
    (!assetSection||(assetSection==='__none'?!a.section:a.section===assetSection)) &&
    (!assetSearch||`${a.title} ${a.note||''}`.toLowerCase().includes(assetSearch.toLowerCase())));
  return `${pageHead('БИБЛИОТЕКА БРЕНДА','Материалы','Разделы, фотографии, документы и ссылки команды.',
    `<button class="button" data-action="add-link">${icon('link')}Ссылка</button><button class="button button-primary" data-action="upload">${icon('upload')}Загрузить</button>`)}
    <div class="library-sections"><div class="section-caption"><h2>Разделы</h2><button class="text-button" data-action="add-section">${icon('plus')}Новый раздел</button></div>
      <div class="section-chips"><button class="${!assetSection?'selected':''}" data-section="">Все материалы</button>
      ${sections().map(s=>`<button class="${assetSection===s.id?'selected':''}" data-section="${h(s.id)}">${h(s.name)}</button>`).join('')}
      <button class="${assetSection==='__none'?'selected':''}" data-section="__none">Без раздела</button>
      ${sections().length?`<button data-action="manage-sections">Настроить</button>`:''}</div></div>
    <div class="toolbar"><label class="search-box">${icon('search')}<input id="assetSearch" placeholder="Найти материал" value="${h(assetSearch)}"></label>
      <div class="asset-tabs">${[['all','Все'],['image','Фото'],['file','Файлы'],['link','Ссылки']].map(([id,label])=>`<button class="asset-tab ${assetFilter===id?'active':''}" data-asset-filter="${id}">${label}</button>`).join('')}</div>
      <span class="muted-count">${list.length} ${ruCount(list.length,'материал','материала','материалов')}</span></div>
    <div class="dropzone" id="dropzone"><span class="drop-icon">${icon('upload')}</span><div class="drop-copy"><strong>Перетащите файлы сюда</strong><span>Фотографии и документы с устройства</span></div><button class="button" data-action="upload">Выбрать файлы</button></div>
    ${list.length?`<div class="asset-grid">${list.map(a=>`<div class="library-item">${assetCard(a)}${sections().length?`<label class="asset-section-select">Раздел<select data-move-asset="${h(a.id)}">${sectionOptions(a.section)}</select></label>`:''}</div>`).join('')}</div>`:
      emptyState('Материалов пока нет','Добавьте файл, фотографию или рабочую ссылку.','Загрузить материал','upload')}`;
}
function assetCard(a) {
  const preview = a.type === 'image' && a.path ? `<img data-remote-preview="${h(a.id)}" alt="${h(a.title)}">` : a.type === 'image' && a.blob ? `<img src="${URL.createObjectURL(a.blob)}" alt="${h(a.title)}">` : `<span class="asset-file-icon">${icon(a.type === 'link' ? 'link' : 'file')}</span>`;
  const ext = a.type === 'link' ? 'ССЫЛКА' : a.fileName?.split('.').pop()?.toUpperCase() || 'ФАЙЛ';
  return `<article class="asset-card"><div class="asset-preview">${preview}<span class="asset-file-tag">${h(ext)}</span></div><div class="asset-card-body"><div class="asset-name" title="${h(a.title)}">${h(a.title)}</div><div class="asset-meta">${h(a.note || (a.type === 'link' ? a.url : a.fileName || 'Файл бренда'))}</div><div class="asset-card-foot"><span class="asset-by">${h(a.author || state.profile.name)} · ${h(dateLabel(a.createdAt?.slice(0,10)))}</span><span class="asset-actions">${a.type === 'link' ? `<button title="Открыть ссылку" data-open-asset="${h(a.id)}">${icon('external')}</button>` : `<button title="Открыть файл" ${a.path ? 'data-remote-download' : 'data-download-asset'}="${h(a.id)}">${icon('download')}</button>`}<button title="Удалить" data-delete-asset="${h(a.id)}">${icon('trash')}</button></span></div></div></article>`;
}
function renderTeam() {
  return `${pageHead('ЛЮДИ И РОЛИ', 'Команда', 'Добавьте участников и назначайте их ответственными за задачи.', `<button class="button button-primary" data-action="add-member">${icon('plus')}Добавить участника</button>`)}
    <div class="team-notice"><span class="notice-icon">${icon('team')}</span><div><strong>Команда бренда</strong><p>Добавьте людей и назначайте ответственных. Приглашайте участников и назначайте ответственных за задачи.</p></div><button class="text-button" data-view="tasks">К задачам ${icon('arrow')}</button></div>
    ${state.team.length ? `<div class="team-grid">${state.team.map(memberCard).join('')}<button class="invite-card" data-action="add-member"><span>+</span>Добавить человека в команду</button></div>` : `<div class="panel">${emptyState('Соберите команду', 'Добавьте людей, которые работают с брендом. Их можно назначать на задачи.', 'Добавить участника', 'add-member')}</div>`}`;
}
function memberCard(p) { return `<article class="team-card"><div class="team-card-head">${avatar(p)}<div class="member-info"><strong>${h(p.name)}</strong><span>${h(p.role || 'Участник')}</span></div><button class="team-card-menu" data-edit-member="${h(p.id)}" aria-label="Изменить участника">${icon('more')}</button></div><div class="team-card-email">${p.email ? `<a href="mailto:${h(p.email)}">${h(p.email)}</a>` : 'Почта не указана'}</div><div class="team-card-foot"><span class="member-status">В команде</span><span class="member-role">${state.tasks.filter(t=>t.assignee===p.id&&t.status!=='done').length} активных задач</span></div></article>`; }
function renderBrand() {
  return `${pageHead('НАСТРОЙКИ ПРОСТРАНСТВА', 'Бренд-центр', 'Задайте имя и палитру. Оформление сразу обновится во всём приложении.', `<button class="button button-primary" data-action="save-brand">Сохранить изменения</button>`)}
    <div class="brand-layout"><section class="panel"><div class="brand-form"><div class="brand-form-section"><h2 class="form-section-title"><i></i>Идентичность бренда</h2><div class="field-grid"><div class="field"><label for="brandName">Название бренда</label><input id="brandName" value="${h(state.brand.name)}" placeholder="Название бренда"></div><div class="field"><label for="brandTagline">Подпись пространства</label><input id="brandTagline" value="${h(state.brand.tagline)}" placeholder="Например, пространство бренда"></div><div class="field full"><label for="brandDescription">Коротко о бренде</label><textarea id="brandDescription" placeholder="Что команда должна знать о бренде">${h(state.brand.description)}</textarea><span class="field-hint">Эта информация видна участникам рабочего пространства.</span></div></div></div><div class="brand-form-section"><h2 class="form-section-title"><i></i>Фирменная палитра</h2><div class="field-grid"><div class="field"><label for="brandAccent">Основной акцент</label><input type="color" id="brandAccent" value="${h(state.brand.accent)}"></div><div class="field"><label for="brandSecondary">Дополнительный цвет</label><input type="color" id="brandSecondary" value="${h(state.brand.secondary)}"></div></div></div><div class="brand-form-section"><h2 class="form-section-title"><i></i>Владелец пространства</h2><div class="field-grid"><div class="field"><label for="ownerName">Ваше имя</label><input id="ownerName" value="${h(state.profile.name)}" placeholder="Ваше имя"></div><div class="field"><label>Хранение</label><input value="${window.AtelierCloud?.isReady()?'Общее пространство':'На этом устройстве'}" disabled></div></div></div></div></section>
    <aside class="panel brand-preview"><div class="brand-preview-top"><span class="preview-caption">ПРЕДПРОСМОТР</span><span class="preview-seal">${h(initials(state.brand.name).slice(0,1))}</span><div class="preview-brand">${h(state.brand.name || 'Название бренда')}</div></div><div class="brand-preview-body"><div class="preview-row"><span>Фирменные цвета</span><span class="preview-swatch"><i style="background:${h(state.brand.accent)}"></i><i style="background:${h(state.brand.secondary)}"></i><i></i></span></div><div class="preview-row"><span>Материалы</span><strong>${state.assets.length}</strong></div><div class="preview-row"><span>Участники</span><strong>${state.team.length}</strong></div><div class="preview-row"><span>Активные задачи</span><strong>${state.tasks.filter(t=>t.status!=='done').length}</strong></div></div></aside></div>`;
}

function openModal(title, subtitle, body, footer, wide = false) {
  modalLayer.innerHTML = `<section class="modal ${wide?'modal-wide':''}" role="dialog" aria-modal="true"><header class="modal-head"><div><h2 class="modal-title">${title}</h2>${subtitle?`<div class="modal-subtitle">${subtitle}</div>`:''}</div><button class="modal-close" data-close-modal aria-label="Закрыть">${icon('close')}</button></header><div class="modal-body">${body}</div>${footer?`<footer class="modal-footer">${footer}</footer>`:''}</section>`;
  modalLayer.classList.add('open'); modalLayer.setAttribute('aria-hidden','false');
  setTimeout(() => modalLayer.querySelector('input:not([type=hidden]),textarea,select')?.focus(), 30);
}
function closeModal() { modalLayer.classList.remove('open'); modalLayer.setAttribute('aria-hidden','true'); modalLayer.innerHTML=''; }
function taskModal(id = null, status = 'planned') {
  const task = state.tasks.find(t => t.id === id); const edit = Boolean(task);
  const t = task || { title:'',description:'',status,priority:'Средний',assignee:'',due:'',link:'',comments:[] };
  const statusOptions = STATUSES.map(s => `<option value="${s.id}" ${t.status===s.id?'selected':''}>${s.label}</option>`).join('');
  const memberOptions = `<option value="">Не назначен</option>${state.team.map(p=>`<option value="${h(p.id)}" ${t.assignee===p.id?'selected':''}>${h(p.name)}</option>`).join('')}`;
  const comments = (t.comments||[]).map(c=>`<div class="comment"><span class="avatar avatar-owner">${h(initials(c.author))}</span><div class="comment-text"><strong>${h(c.author)}</strong><small>${h(timeAgo(c.when))}</small><div>${h(c.text)}</div></div></div>`).join('');
  const body = `<form id="taskForm"><input type="hidden" name="id" value="${h(task?.id||'')}"><div class="form-grid"><div class="field full"><label for="taskTitle">Название задачи</label><input id="taskTitle" name="title" required maxlength="100" placeholder="Например, подготовить запуск коллекции" value="${h(t.title)}"></div><div class="field full"><label for="taskDescription">Описание</label><textarea id="taskDescription" name="description" placeholder="Детали, результат и важные условия">${h(t.description)}</textarea></div><div class="field"><label for="taskStatus">Статус</label><select id="taskStatus" name="status">${statusOptions}</select></div><div class="field"><label for="taskPriority">Приоритет</label><select id="taskPriority" name="priority">${['Высокий','Средний','Низкий'].map(x=>`<option ${t.priority===x?'selected':''}>${x}</option>`).join('')}</select></div><div class="field"><label for="taskAssignee">Ответственный</label><select id="taskAssignee" name="assignee">${memberOptions}</select></div><div class="field"><label for="taskDue">Срок</label><input type="date" id="taskDue" name="due" value="${h(t.due)}"></div><div class="field full"><label for="taskLink">Рабочая ссылка</label><input id="taskLink" name="link" type="url" placeholder="https://…" value="${h(t.link)}"></div></div><div class="comment-thread"><h4>Обсуждение ${t.comments?.length?`(${t.comments.length})`:''}</h4>${comments||'<div class="panel-kicker" style="margin-bottom:10px">Добавьте решение или вопрос к задаче.</div>'}<div class="comment-input"><textarea id="commentText" placeholder="Написать комментарий…"></textarea><button type="button" data-add-comment="${h(task?.id||'new')}">${icon('send')}</button></div></div></form>`;
  const footer = `${edit?`<button class="danger-button" data-delete-task="${h(task.id)}">Удалить задачу</button>`:''}<div class="modal-footer-right"><button class="button" data-close-modal>Отмена</button><button class="button button-primary" data-save-task>${edit?'Сохранить':'Создать задачу'}</button></div>`;
  openModal(edit?'Задача':'Новая задача', edit?'Обновите детали и оставьте комментарий команде.':'Добавьте задачу в план команды.', body, footer, true);
}
function memberModal(id = null) {
  const p = state.team.find(m => m.id === id); const edit = Boolean(p);
  const body = `<form id="memberForm"><input type="hidden" name="id" value="${h(p?.id||'')}"><div class="form-grid"><div class="field full"><label for="memberName">Имя</label><input id="memberName" name="name" required maxlength="70" placeholder="Имя и фамилия" value="${h(p?.name||'')}"></div><div class="field full"><label for="memberEmail">Рабочая почта</label><input id="memberEmail" name="email" type="email" placeholder="name@brand.com" value="${h(p?.email||'')}"></div><div class="field full"><label for="memberRole">Роль в работе с брендом</label><input id="memberRole" name="role" placeholder="Например, маркетинг" value="${h(p?.role||'')}"></div></div></form>`;
  const footer = `${edit?`<button class="danger-button" data-delete-member="${h(p.id)}">Удалить участника</button>`:''}<div class="modal-footer-right"><button class="button" data-close-modal>Отмена</button><button class="button button-primary" data-save-member>${edit?'Сохранить':'Добавить в команду'}</button></div>`;
  openModal(edit?'Участник команды':'Новый участник', 'Контакты и роли для совместной работы.', body, footer);
}
function linkModal() {
  const body = `<form id="linkForm"><div class="form-grid"><div class="field full"><label for="linkTitle">Название ссылки</label><input id="linkTitle" name="title" required placeholder="Например, макеты упаковки"></div><div class="field full"><label for="linkUrl">Адрес</label><input id="linkUrl" name="url" required type="url" placeholder="https://…"></div><div class="field full"><label for="linkNote">Описание (необязательно)</label><input id="linkNote" name="note" placeholder="Короткая заметка для команды"></div></div></form>`;
  openModal('Добавить рабочую ссылку', 'Сохраните важный ресурс в библиотеке бренда.', body, `<div class="modal-footer-right"><button class="button" data-close-modal>Отмена</button><button class="button button-primary" data-save-link>Сохранить ссылку</button></div>`);
  if(sections().length)document.querySelector('#linkForm .form-grid').insertAdjacentHTML('beforeend',`<div class="field full"><label>Раздел</label><select name="section">${sectionOptions(assetSection)}</select></div>`);
}
function sectionModal(id='') {
  const section=sections().find(s=>s.id===id);
  openModal(section?'Изменить раздел':'Новый раздел','Организуйте материалы по темам.',
    `<form id="sectionForm"><input type="hidden" name="id" value="${h(id)}"><div class="field"><label>Название раздела</label><input name="name" required maxlength="60" value="${h(section?.name||'')}" placeholder="Например, Съёмка"></div></form>`,
    `${section?`<button class="danger-button" data-delete-section="${h(id)}">Удалить раздел</button>`:''}<div class="modal-footer-right"><button class="button" data-close-modal>Отмена</button><button class="button button-primary" data-save-section>Сохранить</button></div>`);
}
function saveSection() {
  const form=document.getElementById('sectionForm');if(!form.reportValidity())return;
  const data=Object.fromEntries(new FormData(form)), name=data.name.trim();if(!name)return;
  if(!state.brand.sections)state.brand.sections=[];
  if(sections().some(s=>s.name.toLowerCase()===name.toLowerCase()&&s.id!==data.id)){toast('Такой раздел уже есть');return;}
  const existing=sections().find(s=>s.id===data.id);
  if(existing)existing.name=name;else state.brand.sections.push({id:uid(),name});
  saveState();closeModal();render();toast('Раздел сохранён',true);
}
function saveTask() {
  const form = document.getElementById('taskForm'); if (!form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form).entries());
  if (data.link && !/^https?:\/\//i.test(data.link)) { toast('Ссылка должна начинаться с http:// или https://'); return; }
  const existing = state.tasks.find(t => t.id === data.id); const task = { ...existing, id: existing?.id || uid(), title:data.title.trim(), description:data.description.trim(), status:data.status, priority:data.priority, assignee:data.assignee || '', due:data.due, link:data.link.trim(), comments:existing?.comments || [], updatedAt:new Date().toISOString() };
  if (existing) state.tasks[state.tasks.indexOf(existing)] = task; else state.tasks.unshift(task);
  logActivity(`${existing?'Обновлена':'Создана'} задача «${task.title}»`, '✓'); closeModal(); render(); toast(existing?'Изменения сохранены':'Задача добавлена', true);
}
function saveMember() {
  const form = document.getElementById('memberForm'); if (!form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form).entries()); const existing=state.team.find(p=>p.id===data.id); const person={...existing,id:existing?.id||uid(),name:data.name.trim(),email:data.email.trim(),role:data.role.trim()};
  if(existing)state.team[state.team.indexOf(existing)]=person;else state.team.push(person);
  logActivity(`${existing?'Обновлён профиль':'Добавлен участник'}: ${person.name}`, '＋'); closeModal(); render(); toast(existing?'Профиль обновлён':'Участник добавлен',true);
}
function saveLink() {
  const form=document.getElementById('linkForm'); if(!form.reportValidity())return; const data=Object.fromEntries(new FormData(form).entries());
  let url=data.url.trim(); if(!/^https?:\/\//i.test(url)){toast('Укажите ссылку, начинающуюся с http:// или https://');return;}
  state.assets.unshift({id:uid(),title:data.title.trim(),type:'link',url,section:data.section||'',note:data.note.trim(),author:state.profile.name,createdAt:new Date().toISOString()}); logActivity(`Добавлена ссылка «${data.title.trim()}»`, '↗'); closeModal(); render(); toast('Ссылка сохранена',true);
}
function saveBrand() {
  state.brand.name=document.getElementById('brandName').value.trim()||'Muzaexsl'; state.brand.tagline=document.getElementById('brandTagline').value.trim()||'пространство бренда'; state.brand.description=document.getElementById('brandDescription').value.trim(); state.brand.accent=document.getElementById('brandAccent').value; state.brand.secondary=document.getElementById('brandSecondary').value; state.profile.name=document.getElementById('ownerName').value.trim()||'Владелец'; window.AtelierCloud?.saveProfile(state.profile.name); saveState(); render(); toast('Стиль пространства обновлён',true);
}
function addComment(taskId) {
  const text=document.getElementById('commentText')?.value.trim(); if(!text)return;
  const task=state.tasks.find(t=>t.id===taskId); if(!task)return;
  task.comments=task.comments||[]; task.comments.push({id:uid(),author:state.profile.name||'Владелец',text,when:new Date().toISOString()}); logActivity(`Новый комментарий к задаче «${task.title}»`, '↗'); taskModal(taskId);
}
async function addFiles(files) {
  const list=Array.from(files||[]); if(!list.length)return;
  for(const file of list) state.assets.unshift({id:uid(),title:file.name.replace(/\.[^.]+$/,''),type:file.type.startsWith('image/')?'image':'file',fileName:file.name,fileType:file.type,blob:file,section:currentView==='assets'&&assetSection!=='__none'?assetSection:'',note:`${(file.size/1024/1024).toFixed(file.size<1048576?0:1)} МБ`,author:state.profile.name,createdAt:new Date().toISOString()});
  logActivity(`Добавлено материалов: ${list.length}`, '＋'); render(); toast(`Загружено: ${list.length} ${ruCount(list.length,'файл','файла','файлов')}`,true);
}
function downloadAsset(id) { const a=state.assets.find(x=>x.id===id); if(!a?.blob)return; const url=URL.createObjectURL(a.blob); const link=document.createElement('a'); link.href=url; link.download=a.fileName||a.title; link.click(); setTimeout(()=>URL.revokeObjectURL(url),2000); }
function removeAsset(id) { const a=state.assets.find(x=>x.id===id); if(!a||!confirm(`Удалить «${a.title}» из материалов бренда?`))return; state.assets=state.assets.filter(x=>x.id!==id); logActivity(`Удалён материал «${a.title}»`, '−'); render(); toast('Материал удалён'); }
function removeTask(id) { const t=state.tasks.find(x=>x.id===id); if(!t||!confirm(`Удалить задачу «${t.title}»?`))return; state.tasks=state.tasks.filter(x=>x.id!==id); logActivity(`Удалена задача «${t.title}»`, '−'); closeModal(); render(); toast('Задача удалена'); }
function removeMember(id) { const p=state.team.find(x=>x.id===id); if(!p||!confirm(`Удалить участника ${p.name}?`))return; state.team=state.team.filter(x=>x.id!==id); state.tasks.forEach(t=>{if(t.assignee===id)t.assignee='';}); logActivity(`Удалён участник ${p.name}`, '−'); closeModal(); render(); toast('Участник удалён'); }

document.addEventListener('click', event => {
  const viewBtn=event.target.closest('[data-view]'); if(viewBtn){setView(viewBtn.dataset.view);return;}
  if(event.target.closest('[data-close-modal]')||event.target===modalLayer){closeModal();return;}
  const action=event.target.closest('[data-action]')?.dataset.action;
  const section=event.target.closest('[data-section]');if(section){assetSection=section.dataset.section;render();return;}
  if(action==='add-section'){sectionModal();return;}
  if(action==='manage-sections'){
    openModal('Разделы библиотеки','Выберите раздел для изменения.',
      `<div class="section-management">${sections().map(s=>`<button class="button" data-edit-section="${h(s.id)}">${h(s.name)} ${icon('arrow')}</button>`).join('')}</div>`,'');return;
  }
  const editSection=event.target.closest('[data-edit-section]');if(editSection){sectionModal(editSection.dataset.editSection);return;}
  if(event.target.closest('[data-save-section]')){saveSection();return;}
  const deleteSection=event.target.closest('[data-delete-section]');
  if(deleteSection){
    if(!confirm('Удалить раздел? Материалы останутся в библиотеке.'))return;
    const id=deleteSection.dataset.deleteSection;
    state.brand.sections=sections().filter(s=>s.id!==id);
    state.assets.forEach(a=>{if(a.section===id)a.section='';});
    if(assetSection===id)assetSection='';
    saveState();closeModal();render();return;
  }
  if(action==='load-demo' && !window.AtelierCloud?.configured() && !state.tasks.length && !state.team.length && !state.assets.length){
    state.team=[{id:uid(),name:'Анна Волкова',role:'Бренд-менеджер',email:''},{id:uid(),name:'Илья Миронов',role:'Дизайнер',email:''}];
    const due=days=>{const d=new Date();d.setDate(d.getDate()+days);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
    state.tasks=[['Подготовить визуалы кампании','in-progress',1],['Согласовать упаковку','review',0],['Собрать референсы съёмки','planned',1],['Утвердить палитру','done',0]].map(([title,status,person],i)=>({id:uid(),title:'Пример · '+title,status,priority:i===0?'Высокий':'Средний',assignee:state.team[person].id,due:due(i+1),description:'Пример задачи для знакомства с пространством.',link:'',comments:[],updatedAt:new Date().toISOString()}));
    logActivity('Добавлены демонстрационные задачи','✳');render();toast('Примеры добавлены',true);return;
  }
  if(action==='add-task'){taskModal(null,event.target.closest('[data-status]')?.dataset.status||'planned');return;}
  if(action==='upload'){document.getElementById('fileInput').click();return;}
  if(action==='add-link'){linkModal();return;}
  if(action==='add-member'){if(window.AtelierCloud?.isReady())window.AtelierCloud.invite();else memberModal();return;}
  if(action==='save-brand'){saveBrand();return;}
  if(event.target.closest('[data-save-task]')){saveTask();return;}
  if(event.target.closest('[data-save-member]')){saveMember();return;}
  if(event.target.closest('[data-save-link]')){saveLink();return;}
  const openTask=event.target.closest('[data-open-task]'); if(openTask){taskModal(openTask.dataset.openTask);return;}
  const comment=event.target.closest('[data-add-comment]');if(comment){addComment(comment.dataset.addComment);return;}
  const delTask=event.target.closest('[data-delete-task]');if(delTask){removeTask(delTask.dataset.deleteTask);return;}
  const editMember=event.target.closest('[data-edit-member]');if(editMember){memberModal(editMember.dataset.editMember);return;}
  const delMember=event.target.closest('[data-delete-member]');if(delMember){removeMember(delMember.dataset.deleteMember);return;}
  const delAsset=event.target.closest('[data-delete-asset]');if(delAsset){removeAsset(delAsset.dataset.deleteAsset);return;}
  const down=event.target.closest('[data-download-asset]');if(down){downloadAsset(down.dataset.downloadAsset);return;}
  const open=event.target.closest('[data-open-asset]');if(open){const a=state.assets.find(x=>x.id===open.dataset.openAsset);if(a && safeWebUrl(a.url))window.open(safeWebUrl(a.url),'_blank','noopener,noreferrer');return;}
  const filter=event.target.closest('[data-asset-filter]');if(filter){assetFilter=filter.dataset.assetFilter;render();return;}
  if(event.target.closest('#activityButton')){openModal('Активность команды','Последние изменения пространства.',`<div class="activity-list">${state.activity.length?state.activity.map(a=>`<div class="activity-item"><span class="activity-symbol">${h(a.icon||'•')}</span><div class="activity-text">${h(a.text)}<span class="activity-time">${h(timeAgo(a.when))}</span></div></div>`).join(''):'<p>Пока нет обновлений.</p>'}</div>`,'');return;}
  if(event.target.closest('#collapseSidebar')){document.getElementById('sidebar').classList.toggle('collapsed');return;}
  if(event.target.closest('#profileButton')||event.target.closest('#userChip')){
    if(window.AtelierCloud?.isReady())window.AtelierCloud.invite();
    else {setView('brand');setTimeout(()=>document.getElementById('ownerName')?.focus(),50);}
    return;
  }
});
document.addEventListener('input', event => {
  if(event.target.id==='taskSearch'){taskSearch=event.target.value;const pos=event.target.selectionStart;render();const i=document.getElementById('taskSearch');i.focus();i.setSelectionRange(pos,pos);}
  if(event.target.id==='assetSearch'){assetSearch=event.target.value;const pos=event.target.selectionStart;render();const i=document.getElementById('assetSearch');i.focus();i.setSelectionRange(pos,pos);}
});
document.addEventListener('change', event => {
  if(event.target.matches('[data-move-asset]')){
    const asset=state.assets.find(a=>a.id===event.target.dataset.moveAsset);
    if(asset){asset.section=event.target.value;saveState();render();toast('Раздел обновлён',true);}return;
  }
  if(event.target.id==='taskFilter'){taskFilter=event.target.value;render();}
  if(event.target.matches('[data-complete]')){const t=state.tasks.find(x=>x.id===event.target.dataset.complete);if(t){t.status=event.target.checked?'done':'planned';logActivity(`${event.target.checked?'Завершена':'Возобновлена'} задача «${t.title}»`,'✓');render();}}
});
document.addEventListener('dragstart', event => { const card=event.target.closest('[data-task-card]');if(card){event.dataTransfer.setData('text/task-id',card.dataset.taskCard);event.dataTransfer.effectAllowed='move';} });
document.addEventListener('dragover', event => { const col=event.target.closest('[data-drop-status]');const dz=event.target.closest('#dropzone');if(col||dz){event.preventDefault();if(col)col.classList.add('drag-over');if(dz)dz.classList.add('drag-over');} });
document.addEventListener('dragleave', event => { const col=event.target.closest('[data-drop-status]');const dz=event.target.closest('#dropzone');col?.classList.remove('drag-over');dz?.classList.remove('drag-over'); });
document.addEventListener('drop', event => {
  const col=event.target.closest('[data-drop-status]');const dz=event.target.closest('#dropzone');
  if(dz){event.preventDefault();dz.classList.remove('drag-over');addFiles(event.dataTransfer.files);return;}
  if(col){event.preventDefault();col.classList.remove('drag-over');const id=event.dataTransfer.getData('text/task-id');const t=state.tasks.find(x=>x.id===id);if(t&&t.status!==col.dataset.dropStatus){t.status=col.dataset.dropStatus;logActivity(`Задача «${t.title}» перемещена в «${statusOf(t.status).label}»`,'↗');render();}}
});
modalLayer.addEventListener('click', event=>{if(event.target===modalLayer)closeModal();});
document.getElementById('fileInput').addEventListener('change',event=>addFiles(event.target.files));
window.AtelierCloud.start().then(connected => { if (!connected) loadState(); }).catch(err => { console.error(err); toast('Не удалось запустить облачное пространство'); });
