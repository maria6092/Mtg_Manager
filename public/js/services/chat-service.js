/**
 * chat-service.js
 * Chat 1 a 1 entre AMIGOS (Firestore). Usa los globales de index.html:
 * fbDb, firebase y currentUserId().
 *
 * Modelo de datos
 *   chats/{uidA__uidB}              uids ordenados; el id es el MISMO que el de
 *                                   friendships/{uidA__uidB} (así las reglas
 *                                   pueden comprobar que sois amigos).
 *     members:       [uidA, uidB]
 *     lastMessage, lastMessageAt, lastSender
 *     unread:        { uidA: n, uidB: n }   mensajes sin leer de cada uno
 *   chats/{id}/messages/{mid}       uid, text, createdAt
 */
const ChatService = (() => {

  const PAGE    = 50;
  const MAX_LEN = 1000;

  const FV      = () => firebase.firestore.FieldValue;
  const me      = () => (typeof currentUserId === 'function' ? currentUserId() : '');
  const chatId  = (a, b) => [a, b].sort().join('__');
  const chatRef = cid => fbDb.collection('chats').doc(cid);
  const msgsRef = cid => chatRef(cid).collection('messages');
  const toMs    = t => (t && typeof t.toMillis === 'function') ? t.toMillis() : 0;

  function mapMsg(d) {
    const x = d.data();
    return {
      id: d.id,
      uid: x.uid,
      text: x.text || '',
      createdAt: toMs(x.createdAt) || Date.now(),   // pendiente de servidor → ahora
      pending: !!d.metadata?.hasPendingWrites,
    };
  }

  /** Envía un mensaje (crea la conversación si es el primero). */
  async function send(friendUid, text) {
    const uid = me();
    text = String(text || '').trim();
    if (!uid || !friendUid) throw new Error('Sesión no válida.');
    if (!text) return;
    if (text.length > MAX_LEN) throw new Error(`Máximo ${MAX_LEN} caracteres.`);

    const cid   = chatId(uid, friendUid);
    const batch = fbDb.batch();

    batch.set(msgsRef(cid).doc(), {
      uid,
      text,
      createdAt: FV().serverTimestamp(),
    });

    batch.set(chatRef(cid), {
      members:       [uid, friendUid].sort(),
      lastMessage:   text.slice(0, 120),
      lastMessageAt: FV().serverTimestamp(),
      lastSender:    uid,
      unread: {
        [friendUid]: FV().increment(1),
        [uid]:       0,
      },
    }, { merge: true });

    await batch.commit();
  }

  /** Conversaciones del usuario, la más reciente primero. */
  function subscribeConversations(cb, onError) {
    const uid = me();
    return fbDb.collection('chats')
      .where('members', 'array-contains', uid)
      .orderBy('lastMessageAt', 'desc')
      .onSnapshot(snap => {
        cb(snap.docs.map(d => {
          const x = d.data();
          const other = (x.members || []).find(m => m !== uid) || '';
          const unread = x.unread || {};
          return {
            id: d.id,
            other,
            lastMessage:   x.lastMessage || '',
            lastSender:    x.lastSender || '',
            lastMessageAt: toMs(x.lastMessageAt) || Date.now(),
            unreadMine:    unread[uid]   || 0,
            unreadOther:   unread[other] || 0,
          };
        }));
      }, onError);
  }

  /** Últimos PAGE mensajes en tiempo real (devuelve la lista en orden cronológico). */
  function subscribeMessages(cid, cb, onError) {
    return msgsRef(cid)
      .orderBy('createdAt', 'desc')
      .limit(PAGE)
      .onSnapshot(snap => cb(snap.docs.map(mapMsg).reverse()), onError);
  }

  /** Mensajes anteriores a `beforeMs` (paginación). */
  async function fetchOlder(cid, beforeMs) {
    const snap = await msgsRef(cid)
      .orderBy('createdAt', 'desc')
      .where('createdAt', '<', firebase.firestore.Timestamp.fromMillis(beforeMs))
      .limit(PAGE)
      .get();
    return { list: snap.docs.map(mapMsg).reverse(), more: snap.size >= PAGE };
  }

  /** Pone a 0 los no leídos del usuario actual. */
  function markRead(cid) {
    return chatRef(cid).set({ unread: { [me()]: 0 } }, { merge: true });
  }

  return { PAGE, MAX_LEN, chatId, send, subscribeConversations, subscribeMessages, fetchOlder, markRead };
})();

window.ChatService = ChatService;
