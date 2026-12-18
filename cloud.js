// Supabase Auth, Data API and Storage integration. Only public project keys belong here.
window.AtelierCloud = (() => {
  const configKey = 'atelier-cloud-config-v1';
  const sessionKey = 'atelier-cloud-session-v1';
  const bucket = 'atelier-materials';
  let config = {}, session = null, ready = false, baseline = new Map(), timer, poll, busy = false, dirty = false, failed = false, pendingUser = null;
  let authMode = 'login';
  const appUrl = 'https://chilldashbord19.github.io/muzaexsl/';
  const read = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  function validConfig(c) {
    try {
      const u = new URL(c.url);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname))) return false;
      if (u.username || u.password || u.search || u.hash || u.pathname !== '/') return false;
      const key = c.publishableKey || '';
      if (key.startsWith('sb_publishable_')) return true;
      const parts = key.split('.');
      return parts.length === 3 && JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/'))).role === 'anon';
    } catch { return false; }
  }
  function initConfig() {
    const saved = read(configKey);
    config = validConfig(saved || {}) ? saved : (window.ATELIER_CLOUD_CONFIG || {});
    session = validConfig(config) ? read(sessionKey) : null;
    if (session?.project !== config.url) session = null;
  }
  function configured() { return validConfig(config); }
  function status() {
    const button = document.getElementById('connectionButton');
    if (!button) return;
    button.textContent = !configured() ? 'Подключить облако' : !ready ? 'Настроить вход' : failed ? 'Ошибка синхронизации' : dirty || busy ? 'Синхронизация…' : 'Доступ команды';
    button.classList.toggle('connected', ready && !failed);
  }
  async function request(path, options = {}, authenticated = true) {
    if (authenticated && session && session.expires_at * 1000 < Date.now() + 60000) await refresh();
    const headers = { apikey: config.publishableKey, ...options.headers };
    if (authenticated && session?.access_token) headers.Authorization = 'Bearer ' + session.access_token;
    if (options.json !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(config.url.replace(/\/$/,'') + path, { ...options, headers, body: options.json !== undefined ? JSON.stringify(options.json) : options.body });
    const body = await response.text();
    let data; try { data = body ? JSON.parse(body) : null; } catch { data = body; }
    if (!response.ok) throw new Error(data?.msg || data?.message || data?.error_description || data?.error || 'Ошибка Supabase (' + response.status + ')');
    return data;
  }
  function setSession(s) {
    session = { ...s, expires_at: s.expires_at || Math.floor(Date.now()/1000) + (s.expires_in || 3600), project: config.url };
    write(sessionKey, session);
  }
  let refreshing;
  async function refresh() {
    if (!refreshing) refreshing = request('/auth/v1/token?grant_type=refresh_token', { method:'POST', json:{refresh_token:session.refresh_token} }, false)
      .then(setSession).catch(e => { pendingUser=session?.user?.id; dirty=true; failed=true; ready=false; session=null; localStorage.removeItem(sessionKey); status(); gate('Сессия истекла. Войдите снова.'); throw e; })
      .finally(() => { refreshing=null; });
    return refreshing;
  }
  function records() {
    const map = new Map();
    map.set('brand', { kind:'brand', payload:state.brand });
    for (const kind of ['tasks','assets','team','activity']) for (const item of state[kind] || []) {
      const payload = { ...item }; delete payload.blob; delete payload.blobData;
      map.set(kind + ':' + item.id, { kind, payload });
    }
    return map;
  }
  async function fetchRecords() {
    const rows = [];
    for (let offset=0;;offset+=500) {
      const page = await request('/rest/v1/atelier_records?select=id,kind,payload,version&deleted=eq.false&order=id&limit=500&offset=' + offset);
      rows.push(...page); if (page.length < 500) break;
    }
    return rows;
  }
  function hydrate(rows) {
    const brand = rows.find(r => r.id === 'brand')?.payload;
    const next = initialState();
    next.brand = { ...next.brand, ...brand };
    next.profile = { name: read('atelier-profile-' + session.user.id) || session.user?.email?.split('@')[0] || 'Участник' };
    next.tasks=[]; next.assets=[]; next.team=[]; next.activity=[];
    for (const row of rows) if (row.kind !== 'brand' && Array.isArray(next[row.kind])) next[row.kind].push(row.payload);
    next.activity.sort((a,b) => (b.when || '').localeCompare(a.when || ''));
    next.tasks.sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    next.assets.sort((a,b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    state = next;
    baseline = new Map(rows.map(r => [r.id, { version:r.version, signature:JSON.stringify({kind:r.kind,payload:r.payload}) }]));
  }
  // JSONB object key order may differ from the client. Canonicalize for comparisons.
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
    return value;
  }
  const signature = value => JSON.stringify(canonical(value));
  function normalizeBaseline() {
    for (const entry of baseline.values()) entry.signature = signature(JSON.parse(entry.signature));
  }
  async function connectSession() {
    const access = await request('/rest/v1/atelier_access?select=email,role');
    if (!access.some(a => a.email.toLowerCase() === session.user?.email?.toLowerCase())) throw new Error('Для этого адреса не открыт доступ к бренду. Обратитесь к владельцу.');
    if(pendingUser && pendingUser!==session.user.id) throw new Error('Войдите под прежним аккаунтом для сохранения изменений.');
    if(!pendingUser){hydrate(await fetchRecords()); normalizeBaseline(); failed=false; dirty=false;}
    else { pendingUser=null; failed=true; dirty=true; }
    ready=true; status(); render();
    clearInterval(poll);
    poll=setInterval(async () => {
      if (!ready || busy || dirty || document.hidden || modalLayer.classList.contains('open')) return;
      try {
        const rows=await fetchRecords();
        if (busy || dirty || modalLayer.classList.contains('open')) return;
        const changed=rows.length!==baseline.size || rows.some(r=>baseline.get(r.id)?.version!==r.version);
        if(changed){hydrate(rows);normalizeBaseline();render();}
      } catch { /* Retry on the next poll. */ }
    }, 15000);
  }
  function schedule() {
    if (!ready) return;
    dirty=true; status(); clearTimeout(timer);
    timer=setTimeout(flush, 350);
  }
  async function flush() {
    if (!ready || busy || !dirty) return;
    busy=true; dirty=false; status();
    try {
      // Upload new files before publishing their metadata.
      for (const asset of state.assets) if (asset.blob && !asset.path) {
        const path = asset.id + '/' + encodeURIComponent(asset.fileName || 'file');
        await request('/storage/v1/object/' + bucket + '/' + path, {method:'POST', body:asset.blob, headers:{'Content-Type':asset.fileType || asset.blob.type || 'application/octet-stream'}});
        asset.path=path;
      }
      const current=records();
      for (const [id, record] of current) {
        const sig=signature(record), old=baseline.get(id);
        if (old?.signature===sig) continue;
        let rows;
        if (old) rows=await request('/rest/v1/atelier_records?id=eq.'+encodeURIComponent(id)+'&version=eq.'+old.version, {method:'PATCH', headers:{Prefer:'return=representation'}, json:{payload:record.payload}});
        else rows=await request('/rest/v1/atelier_records', {method:'POST', headers:{Prefer:'return=representation'}, json:{id,...record}});
        if (!rows.length) throw new Error('Запись изменена другим участником. Сохраните локальные изменения и обновите данные.');
        baseline.set(id,{version:rows[0].version,signature:sig});
      }
      for (const [id, old] of [...baseline]) if (!current.has(id)) {
        const rows=await request('/rest/v1/atelier_records?id=eq.'+encodeURIComponent(id)+'&version=eq.'+old.version,{method:'PATCH',headers:{Prefer:'return=representation'},json:{deleted:true}});
        if (!rows.length) throw new Error('Удаляемая запись уже изменилась.');
        baseline.delete(id);
      }
      failed=false;
    } catch(e) { dirty=true; failed=true; toast(e.message); }
    finally { busy=false; status(); if(dirty && !failed) { clearTimeout(timer); timer=setTimeout(flush,350); } }
  }
  async function assetUrl(asset) {
    if (!asset.path) return asset.blob ? URL.createObjectURL(asset.blob) : '';
    const result=await request('/storage/v1/object/sign/'+bucket+'/'+asset.path,{method:'POST',json:{expiresIn:3600}});
    const signed=result.signedURL || result.signedUrl;
    if (!signed) throw new Error('Не удалось получить ссылку на файл');
    return config.url.replace(/\/$/,'') + '/storage/v1' + signed;
  }
  function setup() {
    openModal('Подключение Supabase','Введите публичные параметры проекта.',
      '<form id="cloudSetup"><div class="form-grid"><div class="field full"><label>Project URL</label><input name="url" type="url" required placeholder="https://project.supabase.co" value="'+h(config.url||'')+'"></div><div class="field full"><label>Publishable key или anon key</label><input name="key" required placeholder="sb_publishable_…" value="'+h(config.publishableKey||'')+'"><span class="field-hint">Публичный ключ из Settings → API Keys. Секретные ключи сюда не вводите.</span></div></div></form>',
      '<div class="modal-footer-right"><button class="button" data-close-modal>Отмена</button><button class="button button-primary" data-cloud-setup>Подключить</button></div>');
  }
  function gate(message='') {
    const signup=authMode==='signup';
    root.innerHTML=`<div class="auth-screen"><section class="auth-story"><div class="auth-brand"><span class="auth-logo">M<span>.</span></span><strong>Muzaexsl</strong></div><div class="auth-story-art" aria-hidden="true"><i></i><i></i><i></i></div><div class="auth-story-copy"><span class="auth-overline">ПРОСТРАНСТВО БРЕНДА</span><h2>Работа команды<br>в одном месте.</h2><p>Задачи, материалы и рабочие ссылки всегда под рукой.</p></div></section><section class="auth-form-side"><div class="auth-form-wrap"><div class="auth-tabs"><button type="button" data-auth-mode="login" class="${signup?'':'selected'}">Вход</button><button type="button" data-auth-mode="signup" class="${signup?'selected':''}">Регистрация</button></div><h1>${signup?'Создать аккаунт':'С возвращением'}</h1><p class="auth-description">${signup?'Зарегистрируйтесь с рабочей почтой, чтобы получить доступ к пространству.':'Войдите с рабочей почтой и паролем.'}</p><form id="cloudLogin" class="cloud-form"><div class="field"><label for="authEmail">Рабочая почта</label><input id="authEmail" name="email" type="email" required autocomplete="email" placeholder="name@brand.com"></div><div class="field"><label for="authPassword">Пароль</label><input id="authPassword" name="password" type="password" minlength="8" required autocomplete="${signup?'new-password':'current-password'}" placeholder="Не менее 8 символов"></div><p id="cloudMessage" role="status">${h(message)}</p><button class="button button-primary auth-submit" type="submit">${signup?'Зарегистрироваться':'Войти в пространство'} <span>→</span></button></form><p class="auth-help">${signup?'После регистрации подтвердите адрес по ссылке из письма.':'Нет аккаунта? <button type="button" class="text-button" data-auth-mode="signup">Зарегистрироваться</button>'}</p>${pendingUser?'<button class="button" data-cloud-export>Скачать копию изменений</button>':''}</div></section></div>`;
  }
  function passwordGate() {
    root.innerHTML='<div class="auth-screen auth-confirm"><section class="auth-form-side"><div class="auth-form-wrap"><div class="auth-brand"><span class="auth-logo">M<span>.</span></span><strong>Muzaexsl</strong></div><h1>Создайте пароль</h1><p class="auth-description">Завершите настройку рабочего аккаунта.</p><form id="cloudPassword" class="cloud-form"><div class="field"><label>Новый пароль</label><input name="password" type="password" minlength="8" autocomplete="new-password" required></div><p id="cloudMessage"></p><button class="button button-primary auth-submit" type="submit">Сохранить пароль</button></form></div></section></div>';
  }
  function prepareEmailConfirmation() {
    const params=new URLSearchParams(location.search), token=params.get('token_hash');
    if(!token || params.get('type')!=='email')return false;
    history.replaceState(null,'',location.pathname);
    root.innerHTML=`<div class="auth-screen auth-confirm"><section class="auth-form-side"><div class="auth-form-wrap">
      <div class="auth-brand"><span class="auth-logo">M<span>.</span></span><strong>Muzaexsl</strong></div>
      <h1>Подтверждение почты</h1><p class="auth-description">Подтвердите адрес, чтобы войти в пространство.</p>
      <button class="button button-primary auth-submit" id="confirmEmail">Подтвердить адрес</button><p id="confirmMessage" role="status"></p>
    </div></section></div>`;
    document.getElementById('confirmEmail').addEventListener('click',async e=>{
      const button=e.currentTarget;button.disabled=true;
      try {
        const result=await request('/auth/v1/verify',{method:'POST',json:{token_hash:token,type:'email'}},false);
        if(!result.access_token)throw new Error('Не удалось подтвердить адрес');
        setSession(result);await connectSession();
      } catch(err) {
        session=null;localStorage.removeItem(sessionKey);
        document.getElementById('confirmMessage').textContent=err.message+' . Вернитесь ко входу или запросите новое письмо.';
        button.disabled=false;
      }
    });
    return true;
  }
  async function acceptInvite() {
    const params=new URLSearchParams(location.hash.slice(1));
    const type=params.get('type');
    if(!['invite','signup','email','magiclink'].includes(type) || !params.get('access_token')) return false;
    history.replaceState(null,'',location.pathname+location.search);
    const access_token=params.get('access_token'), refresh_token=params.get('refresh_token');
    const response=await fetch(config.url+'/auth/v1/user',{headers:{apikey:config.publishableKey,Authorization:'Bearer '+access_token}});
    if(!response.ok) throw new Error('Приглашение недействительно или истекло');
    const user=await response.json();
    setSession({access_token,refresh_token,expires_at:Number(params.get('expires_at')) || undefined,expires_in:Number(params.get('expires_in')) || 3600,user});
    if(type==='invite') { write('atelier-password-pending',user.id); passwordGate(); }
    else await connectSession();
    return true;
  }
  async function authenticate(form, signup) {
    if (!form.reportValidity()) return;
    const data=Object.fromEntries(new FormData(form));
    const msg=document.getElementById('cloudMessage'); msg.textContent='Подключение…';
    try {
      const result=await request(signup?'/auth/v1/signup?redirect_to='+encodeURIComponent(appUrl):'/auth/v1/token?grant_type=password',{method:'POST',json:{email:data.email,password:data.password}},false);
      if (!result.access_token) {
        msg.textContent='Откройте письмо и подтвердите почту. Затем вернитесь к входу.';
        msg.insertAdjacentHTML('beforeend',' <button type="button" class="text-button" data-resend-confirm>Отправить ещё раз</button>'); return;
      }
      setSession(result); await connectSession();
    } catch(e) { session=null; localStorage.removeItem(sessionKey); msg.textContent=e.message; }
  }
  async function manage() {
    if (!configured()) return setup();
    if (!ready) { closeModal(); gate(); return; }
    if (failed) {
      openModal('Синхронизация остановлена','Локальные изменения пока не отправлены.',
        '<p>Скачайте копию перед загрузкой облачной версии. При сетевой ошибке можно повторить отправку.</p><div class="page-actions"><button class="button" data-cloud-export>Скачать копию</button><button class="button" data-cloud-reload>Загрузить из облака</button></div>',
        '<div class="modal-footer-right"><button class="button button-primary" data-cloud-retry>Повторить отправку</button></div>');
      return;
    }
    const access=await request('/rest/v1/atelier_access?select=email,role');
    const owner=access.some(a=>a.email.toLowerCase()===session.user.email.toLowerCase() && a.role==='owner');
    openModal('Общее пространство','Вход выполнен как '+h(session.user.email),
      (owner?'<form id="cloudInvite"><div class="field"><label>Добавить рабочую почту участника</label><input name="email" type="email" required placeholder="name@brand.com"></div></form><div class="cloud-access-list">'+access.map(a=>'<div>'+h(a.email)+' · '+(a.role==='owner'?'Владелец':'Участник')+(a.role==='member'?'<button class="text-button" data-cloud-remove="'+h(a.email)+'">Отозвать</button>':'')+'</div>').join('')+'</div>':'<p>Доступ предоставлен владельцем пространства.</p>')+
      (failed?'<p>Синхронизация остановлена. Сохраните копию изменений перед обновлением.</p><button class="button" data-cloud-export>Скачать копию</button> <button class="button" data-cloud-reload>Загрузить данные из облака</button>':'')+'<button class="text-button" data-cloud-setup-open>Изменить подключение</button>',
      '<button class="button" data-cloud-logout>Выйти</button><div class="modal-footer-right">'+(owner?'<button class="button button-primary" data-cloud-invite>Добавить доступ</button>':'<button class="button" data-close-modal>Закрыть</button>')+'</div>');
  }
  document.addEventListener('click', async e => {
    const el=e.target.closest('button'); if (!el) return;
    try {
      if(el.id==='connectionButton') { await manage(); return; }
      if(el.matches('[data-cloud-setup-open]')) { setup(); return; }
      if(el.matches('[data-cloud-export]')) {
        const copy={...state,assets:await Promise.all(state.assets.map(async a=>({...a,blob:undefined,blobData:a.blob?await blobToData(a.blob):undefined})))};
        const url=URL.createObjectURL(new Blob([JSON.stringify(copy,null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='atelier-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);return;
      }
      if(el.matches('[data-cloud-reload]')) {
        if(!confirm('Загрузить облачную версию? Несохранённые локальные изменения будут заменены.'))return;
        if(busy)return;
        hydrate(await fetchRecords());normalizeBaseline();dirty=false;failed=false;closeModal();render();status();return;
      }
      if(el.matches('[data-cloud-retry]')) {
        await flush();
        if(!failed){closeModal();toast('Синхронизация завершена',true);} else await manage();
        return;
      }
      if(el.matches('[data-cloud-setup]')) {
        const form=document.getElementById('cloudSetup'); if(!form.reportValidity())return;
        const data=Object.fromEntries(new FormData(form)); const next={url:data.url.replace(/\/$/,''),publishableKey:data.key.trim()};
        if(!validConfig(next)){toast('Укажите URL проекта и публичный ключ Supabase');return;}
        if(busy||dirty){toast('Сначала завершите синхронизацию');return;}
        write(configKey,next); localStorage.removeItem(sessionKey); location.reload(); return;
      }
    if(el.matches('[data-auth-mode]')) { authMode=el.dataset.authMode; gate(); return; }
      if(el.matches('[data-resend-confirm]')) {
        const email=document.getElementById('authEmail'); if(!email.reportValidity())return;
        await request('/auth/v1/resend?redirect_to='+encodeURIComponent(appUrl),{method:'POST',json:{type:'signup',email:email.value}},false);
        document.getElementById('cloudMessage').textContent='Если адрес ожидает подтверждения, письмо будет отправлено.'; return;
      }
      if(el.matches('[data-cloud-logout]')) {
        if(busy||dirty){toast('Сначала завершите синхронизацию');return;}
        try { await request('/auth/v1/logout',{method:'POST'}); } catch { /* Local sign out still applies. */ }
        localStorage.removeItem(sessionKey); location.reload(); return;
      }
      if(el.matches('[data-cloud-invite]')) {
        const f=document.getElementById('cloudInvite');if(!f.reportValidity())return;
        const email=new FormData(f).get('email').trim().toLowerCase();
        const result=await request('/functions/v1/create-invite',{method:'POST',json:{email}});
        if(!state.team.some(p=>p.email?.toLowerCase()===email)){state.team.push({id:uid(),name:email.split('@')[0],email,role:'Участник'});schedule();render();}
        openModal('Ссылка-приглашение','Передайте ссылку участнику лично. Она даёт доступ к пространству.',
          '<div class="field"><label>Одноразовая ссылка</label><input id="inviteLink" readonly value="'+h(result.link)+'"></div>',
          '<div class="modal-footer-right"><button class="button" data-close-modal>Закрыть</button><button class="button button-primary" data-copy-invite>Скопировать</button></div>');return;
      }
      if(el.matches('[data-copy-invite]')) {
        const input=document.getElementById('inviteLink'); input.select();
        try { await navigator.clipboard.writeText(input.value); toast('Ссылка скопирована',true); }
        catch { document.execCommand('copy'); toast('Ссылка скопирована',true); }
        return;
      }
      if(el.matches('[data-cloud-remove]')) {
        if(!confirm('Отозвать доступ для '+el.dataset.cloudRemove+'?'))return;
        await request('/rest/v1/atelier_access?email=eq.'+encodeURIComponent(el.dataset.cloudRemove),{method:'DELETE'});await manage();return;
      }
      if(el.matches('[data-remote-download]')) {
        const asset=state.assets.find(a=>a.id===el.dataset.remoteDownload);if(!asset)return;
        const url=await assetUrl(asset);const response=await fetch(url);if(!response.ok)throw new Error('Не удалось скачать файл');
        const objectUrl=URL.createObjectURL(await response.blob());const a=document.createElement('a');a.href=objectUrl;a.download=asset.fileName||asset.title;a.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),2000);return;
      }
    } catch(err) { toast(err.message); }
  });
  document.addEventListener('submit',async e=>{
    if(e.target.id==='cloudLogin'){e.preventDefault();authenticate(e.target,authMode==='signup');}
    if(e.target.id==='cloudPassword'){
      e.preventDefault(); if(!e.target.reportValidity())return;
      const msg=document.getElementById('cloudMessage');
      try {
        await request('/auth/v1/user',{method:'PUT',json:{password:new FormData(e.target).get('password')}});
        localStorage.removeItem('atelier-password-pending'); await connectSession();
      } catch(err){msg.textContent=err.message;}
    }
  });
  window.addEventListener('beforeunload',e=>{if(pendingUser || (ready&&(dirty||busy))){e.preventDefault();e.returnValue='';}});
  async function start() {
    initConfig(); status();
    if (!configured()) return false;
    if(prepareEmailConfirmation()) return true;
    try { if(await acceptInvite()) return true; } catch(e) { gate(e.message); return true; }
    if(session?.user?.id && read('atelier-password-pending')===session.user.id) { passwordGate(); return true; }
    if (!session) { gate(); return true; }
    try { await connectSession(); } catch(e) { session=null;localStorage.removeItem(sessionKey);gate(e.message); }
    return true;
  }
  function saveProfile(name) { if(session?.user?.id) write('atelier-profile-'+session.user.id,name); }
  return {start, schedule, configured, isReady:()=>ready, gate, assetUrl, status, flush, saveProfile, invite:manage,
    email:()=>session?.user?.email?.toLowerCase() || '',
    api:(path,options)=>{if(!ready)throw new Error('Войдите в пространство');return request(path,options);}};
})();
