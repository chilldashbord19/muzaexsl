let chatPeer = '';
let chatDirectory = [];
let chatTimer;
let chatGeneration = 0;
let chatSignature = '';
const chatDrafts = new Map();

function renderChat() {
  if(!window.AtelierCloud?.isReady()) return pageHead('СВЯЗЬ КОМАНДЫ','Чат','Войдите в облачное пространство, чтобы обмениваться сообщениями.');
  return `${pageHead('СВЯЗЬ КОМАНДЫ','Чат','Обсуждайте работу вместе или напишите участнику лично.')}
    <div class="chat-layout"><aside class="chat-contacts"><h2>Диалоги</h2><div id="chatContacts"></div></aside>
    <section class="chat-panel"><header id="chatHeader" class="chat-header"></header><div id="chatMessages" class="chat-messages" aria-live="polite"></div>
    <form id="chatForm" class="chat-compose"><textarea id="chatBody" name="body" maxlength="4000" rows="2" required placeholder="Напишите сообщение…">${h(chatDrafts.get(chatPeer)||'')}</textarea>
    <button class="button button-primary" type="submit">${icon('send')}<span>Отправить</span></button></form></section></div>`;
}
function stopChat() {
  clearInterval(chatTimer); chatTimer=null; chatGeneration++; chatSignature='';
}
function chatName(email) {
  return state.team.find(p=>p.email?.toLowerCase()===email)?.name || email;
}
function drawChatContacts() {
  const el=document.getElementById('chatContacts'); if(!el)return;
  const peers=chatDirectory.filter(p=>p.email!==window.AtelierCloud.email());
  el.innerHTML=[{email:'',name:'Общий чат'},...peers.map(p=>({email:p.email,name:chatName(p.email)}))].map(p=>
    `<button class="chat-contact ${chatPeer===p.email?'selected':''}" data-chat-peer="${h(p.email)}">
      <span class="chat-contact-icon">${p.email?h(initials(p.name)):icon('team')}</span><span>${h(p.name)}</span></button>`).join('');
  const header=document.getElementById('chatHeader');
  if(header)header.innerHTML=`<strong>${h(chatPeer?chatName(chatPeer):'Общий чат')}</strong><small>${chatPeer?'Личная переписка':'Видно всей команде'}</small>`;
}
async function loadChatMessages() {
  const generation=chatGeneration, peer=chatPeer, self=window.AtelierCloud.email();
  const params=new URLSearchParams({select:'id,sender_email,recipient_email,body,created_at',order:'created_at.desc',limit:'100'});
  if(!peer)params.set('recipient_email','is.null');
  else params.set('or',`(and(sender_email.eq.${JSON.stringify(self)},recipient_email.eq.${JSON.stringify(peer)}),and(sender_email.eq.${JSON.stringify(peer)},recipient_email.eq.${JSON.stringify(self)}))`);
  try {
    const rows=await window.AtelierCloud.api('/rest/v1/atelier_messages?'+params);
    if(generation!==chatGeneration || !document.getElementById('chatMessages'))return;
    const signature=JSON.stringify(rows); if(signature===chatSignature)return;
    chatSignature=signature;
    const list=document.getElementById('chatMessages');
    const atBottom=list.scrollHeight-list.scrollTop-list.clientHeight<55;
    list.innerHTML=rows.length?rows.slice().reverse().map(m=>`<div class="chat-message ${m.sender_email===self?'mine':''}">
      <div class="chat-bubble"><strong>${h(m.sender_email===self?'Вы':chatName(m.sender_email))}</strong><p>${h(m.body)}</p>
      <time>${h(new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',day:'numeric',month:'short'}).format(new Date(m.created_at)))}</time></div></div>`).join(''):
      '<div class="chat-empty">Сообщений пока нет. Начните обсуждение.</div>';
    if(atBottom || rows.length<2)list.scrollTop=list.scrollHeight;
  } catch(err) {
    if(generation===chatGeneration){const list=document.getElementById('chatMessages');if(list && !chatSignature)list.textContent=err.message;}
  }
}
async function startChat() {
  stopChat();
  if(!window.AtelierCloud?.isReady() || !document.getElementById('chatContacts'))return;
  const generation=chatGeneration;
  try {
    const directory=await window.AtelierCloud.api('/rest/v1/rpc/atelier_directory',{method:'POST',json:{}});
    if(generation!==chatGeneration)return;
    chatDirectory=directory || [];
    if(chatPeer && !chatDirectory.some(p=>p.email===chatPeer))chatPeer='';
    drawChatContacts(); await loadChatMessages();
  } catch(err) { if(generation===chatGeneration)toast(err.message); }
  if(generation===chatGeneration)chatTimer=setInterval(loadChatMessages,8000);
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-chat-peer]'); if(!btn)return;
  chatPeer=btn.dataset.chatPeer; chatGeneration++; clearInterval(chatTimer);
  const input=document.getElementById('chatBody');if(input)input.value=chatDrafts.get(chatPeer)||'';
  chatSignature=''; const list=document.getElementById('chatMessages');if(list)list.innerHTML='';
  drawChatContacts(); loadChatMessages(); chatTimer=setInterval(loadChatMessages,8000);
});
document.addEventListener('input',e=>{
  if(e.target.id==='chatBody')chatDrafts.set(chatPeer,e.target.value);
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='chatForm')return;
  e.preventDefault(); const input=document.getElementById('chatBody'), body=input.value.trim();
  if(!body)return;
  const button=e.target.querySelector('button'), peer=chatPeer; button.disabled=true;
  try {
    await window.AtelierCloud.api('/rest/v1/atelier_messages',{method:'POST',json:{body,recipient_email:peer||null}});
    chatDrafts.delete(peer);if(chatPeer===peer)input.value=''; await loadChatMessages();
  } catch(err){toast(err.message);}
  finally{button.disabled=false;input.focus();}
});
