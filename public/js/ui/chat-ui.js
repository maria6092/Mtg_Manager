/**
 * chat-ui.js
 * Pantalla "Chat": lista de amigos + conversación. Solo se puede hablar con
 * amigos (solicitud aceptada). Depende de globales de index.html:
 * getFriendsData, getPublicProfileByUserId, currentUserId, getProfileName,
 * fsCreateNotification, escapeHtml, showPage.
 */
const ChatUI = (() => {

  let root = null, built = false;
  let convs = new Map();            // otherUid → conversación
  let current = '';                 // uid del amigo con quien se habla
  let messages = [], older = [], noMore = false;
  let unsubConvs = null, unsubMsgs = null;

  const $ = sel => root ? root.querySelector(sel) : null;
  const myUid   = () => currentUserId();
  const friends = () => { try { return getFriendsData().friends; } catch { return []; } };
  const isFriend = uid => friends().some(f => f.id === uid);
  const esc = s => escapeHtml(s);
  const chatVisible = () => {
    const s = document.querySelector('section[data-page="chat"]');
    return !!s && s.style.display !== 'none';
  };

  function fmt(ms) {
    const d = new Date(ms), now = new Date();
    const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return hm;
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) + ' ' + hm;
  }

  function showError(msg) {
    const el = $('#chatErr');
    if (el) el.textContent = msg || '';
  }

  function friendlyError(e) {
    if (e?.code === 'permission-denied')
      return 'No se pudo completar la acción. Solo puedes hablar con tus amigos y las reglas de Firestore deben estar publicadas.';
    if (e?.code === 'failed-precondition')
      return 'Falta un índice de Firestore: despliega firestore.indexes.json.';
    return e?.message || 'Error inesperado.';
  }

  /* ── construcción del DOM (una sola vez) ── */
  function build() {
    root = document.getElementById('chatRoot');
    if (!root || built) return;
    built = true;
    root.innerHTML = `
      <div class="chatShell" id="chatShell">
        <aside class="chatList">
          <div class="chatListHead">Amigos</div>
          <div id="chatFriends"></div>
        </aside>
        <section class="chatPane">
          <div class="chatEmpty" id="chatEmpty">Elige un amigo de la lista para empezar a hablar.</div>
          <div class="chatConv" id="chatConv" style="display:none;">
            <div class="chatConvHead">
              <button class="btn ghost tiny" id="chatBack" aria-label="Volver">←</button>
              <img id="chatPeerAvatar" class="chatAvatar" src="assets/logo.png" alt="">
              <div><b id="chatPeerName"></b><div class="small mono" id="chatPeerUser"></div></div>
            </div>
            <div class="chatMsgs" id="chatMsgs"></div>
            <div class="chatErr" id="chatErr"></div>
            <div class="chatInputRow">
              <input id="chatInput" maxlength="1000" placeholder="Escribe un mensaje…" autocomplete="off">
              <button class="btn" id="chatSend">Enviar</button>
            </div>
          </div>
        </section>
      </div>`;

    $('#chatSend').addEventListener('click', send);
    $('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
    $('#chatBack').addEventListener('click', closeConversation);
    $('#chatFriends').addEventListener('click', e => {
      const it = e.target.closest('[data-chat-open]');
      if (it) selectConversation(it.dataset.chatOpen);
    });
    $('#chatMsgs').addEventListener('click', async e => {
      if (!e.target.closest('#chatOlder')) return;
      await loadOlder();
    });
  }

  /* ── lista de amigos / conversaciones ── */
  function renderList() {
    const box = $('#chatFriends');
    if (!box) return;
    const list = friends().slice();
    if (!list.length) {
      box.innerHTML = '<div class="hint" style="padding:10px;">Aún no tienes amigos. Envía una solicitud desde Perfil → Amigos; cuando la acepten podréis hablar.</div>';
      return;
    }
    list.sort((a, b) => {
      const ca = convs.get(a.id), cb = convs.get(b.id);
      if (ca && cb) return cb.lastMessageAt - ca.lastMessageAt;
      if (ca) return -1;
      if (cb) return 1;
      return String(a.displayName).localeCompare(String(b.displayName), 'es', { sensitivity: 'base' });
    });
    box.innerHTML = list.map(f => {
      const c = convs.get(f.id);
      const prev = c ? ((c.lastSender === myUid() ? 'Tú: ' : '') + c.lastMessage) : 'Sin mensajes todavía';
      return `<div class="chatFriend ${f.id === current ? 'active' : ''}" data-chat-open="${esc(f.id)}">
        <img class="chatAvatar" src="${esc(f.avatar || 'assets/logo.png')}" alt="">
        <div class="chatFriendTxt">
          <div class="chatFriendName">${esc(f.displayName || 'Usuario')}</div>
          <div class="chatFriendPrev small">${esc(prev)}</div>
        </div>
        ${c && c.unreadMine > 0 ? `<span class="chatBadge">${c.unreadMine > 99 ? '99+' : c.unreadMine}</span>` : ''}
      </div>`;
    }).join('');
  }

  function updateTabBadge() {
    let total = 0;
    convs.forEach(c => { total += c.unreadMine || 0; });
    document.querySelectorAll('.tabbtn[data-page="chat"]').forEach(b => {
      b.textContent = total > 0 ? `Chat (${total > 99 ? '99+' : total})` : 'Chat';
    });
  }

  /* ── mensajes ── */
  function renderMessages(stick) {
    const box = $('#chatMsgs');
    if (!box) return;
    const prevBottom = box.scrollHeight - box.scrollTop;
    const seen = new Set();
    const all = older.concat(messages).filter(m => !seen.has(m.id) && seen.add(m.id));
    const me = myUid();

    let html = '';
    if (!noMore && messages.length >= ChatService.PAGE)
      html += '<div class="chatOlderRow"><button class="btn ghost tiny" id="chatOlder">Cargar mensajes anteriores</button></div>';
    if (!all.length) html += '<div class="hint" style="text-align:center;">Todavía no hay mensajes. ¡Saluda!</div>';
    html += all.map(m => `
      <div class="chatMsg ${m.uid === me ? 'mine' : 'theirs'}">
        <div class="chatBubble">${esc(m.text)}</div>
        <div class="chatTime small">${fmt(m.createdAt)}${m.pending ? ' · enviando…' : ''}</div>
      </div>`).join('');
    box.innerHTML = html;
    box.scrollTop = stick ? box.scrollHeight : box.scrollHeight - prevBottom;
  }

  async function loadOlder() {
    if (!current) return;
    const all = older.concat(messages);
    if (!all.length) return;
    const cid = ChatService.chatId(myUid(), current);
    try {
      const res = await ChatService.fetchOlder(cid, all[0].createdAt);
      older = res.list.concat(older);
      noMore = !res.more;
      renderMessages(false);
    } catch (e) { showError(friendlyError(e)); }
  }

  /* ── abrir / cerrar conversación ── */
  function selectConversation(uid) {
    if (!isFriend(uid)) {
      alert('Solo puedes hablar con tus amigos. Envíale una solicitud de amistad y espera a que la acepte.');
      return;
    }
    build();
    if (unsubMsgs) { try { unsubMsgs(); } catch {} unsubMsgs = null; }
    current = uid; messages = []; older = []; noMore = false;
    showError('');

    const p = getPublicProfileByUserId(uid);
    $('#chatPeerName').textContent = p.displayName || 'Usuario';
    $('#chatPeerUser').textContent = '@' + (p.username || 'usuario');
    $('#chatPeerAvatar').src = p.avatar || 'assets/logo.png';
    $('#chatEmpty').style.display = 'none';
    $('#chatConv').style.display = '';
    $('#chatShell').classList.add('inConv');
    renderMessages(true);
    renderList();

    const cid = ChatService.chatId(myUid(), uid);
    let first = true;
    unsubMsgs = ChatService.subscribeMessages(cid, list => {
      const box = $('#chatMsgs');
      const nearBottom = !box || (box.scrollHeight - box.scrollTop - box.clientHeight) < 80;
      messages = list;
      renderMessages(first || nearBottom);
      first = false;
      markReadIfOpen();
    }, e => showError(friendlyError(e)));
    $('#chatInput')?.focus();
  }

  function closeConversation() {
    if (unsubMsgs) { try { unsubMsgs(); } catch {} unsubMsgs = null; }
    current = ''; messages = []; older = [];
    if (!root) return;
    $('#chatConv').style.display = 'none';
    $('#chatEmpty').style.display = '';
    $('#chatShell').classList.remove('inConv');
    renderList();
  }

  function markReadIfOpen() {
    const c = convs.get(current);
    if (current && c && c.unreadMine > 0 && chatVisible()) {
      ChatService.markRead(c.id).catch(e => console.warn('markRead:', e));
    }
  }

  /* ── enviar ── */
  async function send() {
    const input = $('#chatInput');
    const text = (input?.value || '').trim();
    if (!text || !current) return;
    if (!isFriend(current)) { showError('Ya no sois amigos: no se puede enviar el mensaje.'); return; }

    showError('');
    input.value = '';
    const c = convs.get(current);
    const notify = !c || c.unreadOther === 0;     // un aviso por ráfaga de mensajes
    try {
      await ChatService.send(current, text);
      if (notify) {
        fsCreateNotification(current, 'chat_message', `Mensaje de ${getProfileName()}`, text.slice(0, 80), { from: myUid() })
          .catch(() => {});
      }
    } catch (e) {
      input.value = text;
      showError(friendlyError(e));
    }
  }

  /* ── API pública ── */
  function start() {
    build();
    stop(true);
    if (!myUid()) return;
    unsubConvs = ChatService.subscribeConversations(list => {
      convs = new Map(list.map(c => [c.other, c]));
      renderList();
      updateTabBadge();
      markReadIfOpen();
    }, e => console.warn('chat conversaciones:', e));
  }

  function stop(keepDom) {
    if (unsubConvs) { try { unsubConvs(); } catch {} unsubConvs = null; }
    if (unsubMsgs)  { try { unsubMsgs(); }  catch {} unsubMsgs = null; }
    convs = new Map(); current = ''; messages = []; older = [];
    if (!keepDom && root) { root.innerHTML = ''; built = false; }
    updateTabBadge();
  }

  function onShow() {
    build();
    renderList();
    markReadIfOpen();
  }

  function onFriendsChanged() {
    if (!built) return;
    if (current && !isFriend(current)) closeConversation();
    renderList();
  }

  function openWith(uid) {
    if (!isFriend(uid)) {
      alert('Solo puedes hablar con tus amigos. Envíale una solicitud de amistad y espera a que la acepte.');
      return;
    }
    showPage('chat');
    selectConversation(uid);
  }

  // Botones «Mensaje» de la lista de amigos
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-chat-friend]');
    if (b) openWith(b.dataset.chatFriend);
  });

  return { start, stop, onShow, onFriendsChanged, openWith };
})();

window.ChatUI = ChatUI;
