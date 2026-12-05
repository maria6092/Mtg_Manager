/**
 * auth-firebase.js
 * Toda la lógica de autenticación Firebase centralizada.
 * Se expone como window.AuthService para que el monolito lo use.
 *
 * Requiere en index.html: fbAuth, fbDb y fbFunctions
 *   const fbFunctions = firebase.app().functions('us-central1');
 */

const AuthService = (() => {

  /* ── MENSAJES DE ERROR ── */
  function errMsg(err) {
    const map = {
      'auth/user-not-found':         'No existe una cuenta con ese email.',
      'auth/wrong-password':         'Contraseña incorrecta.',
      'auth/invalid-credential':     'Email o contraseña incorrectos.',
      'auth/email-already-in-use':   'Ya existe una cuenta con ese email.',
      'auth/weak-password':          'Contraseña demasiado débil (mínimo 6 caracteres).',
      'auth/invalid-email':          'El email no es válido.',
      'auth/too-many-requests':      'Demasiados intentos. Espera un momento.',
      'auth/network-request-failed': 'Sin conexión. Revisa tu red.',
      'auth/email-not-verified':     'Debes verificar tu email antes de entrar. Revisa tu bandeja.',
      'auth/permission-denied':      'No tienes permisos para realizar esta operación.',
      'functions/internal':          'No se pudo enviar el email. Inténtalo más tarde.',
      'functions/not-found':         'El servicio de email no está disponible.',
    };
    return map[err?.code] || err?.message || 'Error desconocido.';
  }

  /* ── VALIDACIONES ── */
  function isValidEmail(e) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
  }

  function isValidPassword(p) {
    return String(p || '').length >= 6;
  }

  function normalizeUsername(username) {
    return String(username || '').trim().toLowerCase();
  }

  /* ─────────────────────────────────────────────
     CREAR PERFIL + RESERVAR USERNAME (transacción)
     ───────────────────────────────────────────── */
  async function createProfileAndReserveUsername(user, rawUsername) {
    const uname = normalizeUsername(rawUsername);
    if (!uname) throw new Error('El nombre de usuario no es válido.');

    const usernameRef = fbDb.collection('usernames').doc(uname);
    const userRef     = fbDb.collection('users').doc(user.uid);

    await fbDb.runTransaction(async (tx) => {
      const existing = await tx.get(usernameRef);
      if (existing.exists) {
        throw new Error('Ese nombre de usuario ya está en uso.');
      }

      tx.set(usernameRef, { uid: user.uid });

      tx.set(userRef, {
        uid:         user.uid,
        username:    uname,
        displayName: rawUsername.trim(),
        email:       user.email ? user.email.toLowerCase() : '',
        avatarUrl:   '',
        bio:         '',
        isPublic:    true,
        createdAt:   firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt:   firebase.firestore.FieldValue.serverTimestamp(),
      });
    });
  }

  /* ─────────────────────────────────────────────
     REGISTRO
     El email de verificación NO se envía aquí:
     lo envía el trigger onUserCreated (Cloud Functions)
     con la plantilla personalizada.
     ───────────────────────────────────────────── */
  async function register({ username, email, password }) {
    if (!username)                  throw new Error('Escribe un nombre de usuario.');
    if (!isValidEmail(email))       throw new Error('El email no es válido.');
    if (!isValidPassword(password)) throw new Error('Contraseña demasiado corta (mínimo 6 caracteres).');

    // Evita que onAuthStateChanged (index.html) cierre la sesión durante el registro
    window.__authBusy = true;

    let cred = null;
    let profileCreated = false;

    try {
      cred = await fbAuth.createUserWithEmailAndPassword(email.trim(), password);

      // Refrescar token para que Firestore reconozca la sesión
      await cred.user.getIdToken(true);

      if (!fbAuth.currentUser || fbAuth.currentUser.uid !== cred.user.uid) {
        throw new Error('No se pudo establecer la sesión de Firebase.');
      }

      await cred.user.updateProfile({ displayName: username.trim() });

      await createProfileAndReserveUsername(cred.user, username);
      profileCreated = true;

      // No entra hasta verificar el email
      await fbAuth.signOut();

      return cred.user;

    } catch (err) {
      console.error('ERROR DURANTE EL REGISTRO:', err);

      if (cred && !profileCreated) {
        // Falló antes de tener perfil: borramos la cuenta para no dejarla a medias
        try {
          await cred.user.delete();
        } catch (delErr) {
          console.error('No se pudo borrar la cuenta a medias:', delErr);
          try { await fbAuth.signOut(); } catch (_) {}
        }
      }

      throw err;

    } finally {
      window.__authBusy = false;
    }
  }

  /* ─────────────────────────────────────────────
     LOGIN
     ───────────────────────────────────────────── */
  async function loginInner({ email, password }) {
    if (!isValidEmail(email)) throw new Error('El email no es válido.');
    if (!password)            throw new Error('Escribe tu contraseña.');

    const cred = await fbAuth.signInWithEmailAndPassword(email.trim(), password);

    // Con DEV_SKIP_EMAIL_VERIFICATION = true se permite entrar sin verificar
    if (!window.DEV_SKIP_EMAIL_VERIFICATION && !cred.user.emailVerified) {
      await fbAuth.signOut();
      const err = new Error('Debes verificar tu email antes de entrar. Revisa tu bandeja.');
      err.code = 'auth/email-not-verified';
      throw err;
    }

    return cred.user;
  }

  /* ─────────────────────────────────────────────
     LOGOUT
     ───────────────────────────────────────────── */
  async function logout() {
    await fbAuth.signOut();
  }

  /* ─────────────────────────────────────────────
     RECUPERAR CONTRASEÑA (Cloud Function)
     ───────────────────────────────────────────── */
  async function sendPasswordReset(email) {
    if (!isValidEmail(email)) throw new Error('El email no es válido.');
    await fbFunctions.httpsCallable('sendPasswordResetEmail')({ email: email.trim() });
  }

  /* ─────────────────────────────────────────────
     REENVIAR VERIFICACIÓN (Cloud Function)
     ───────────────────────────────────────────── */
  async function resendVerificationInner(email, password) {
    if (!isValidEmail(email)) throw new Error('El email no es válido.');
    if (!password)            throw new Error('Escribe tu contraseña para reenviar.');

    const cred = await fbAuth.signInWithEmailAndPassword(email.trim(), password);

    if (cred.user.emailVerified) {
      await fbAuth.signOut();
      throw new Error('Este email ya está verificado. Puedes iniciar sesión.');
    }

    await fbFunctions.httpsCallable('resendVerificationEmail')({ email: email.trim() });
    await fbAuth.signOut();
  }

  /* ─────────────────────────────────────────────
     WRAPPERS: marcan "operación de auth en curso"
     para que onAuthStateChanged no interfiera
     ───────────────────────────────────────────── */
  async function login(args) {
    window.__authBusy = true;
    try { return await loginInner(args); }
    finally { window.__authBusy = false; }
  }

  async function resendVerification(email, password) {
    window.__authBusy = true;
    try { return await resendVerificationInner(email, password); }
    finally { window.__authBusy = false; }
  }

  /* ─────────────────────────────────────────────
     API PÚBLICA
     ───────────────────────────────────────────── */
  return {
    register,
    login,
    logout,
    sendPasswordReset,
    resendVerification,
    errMsg,
    isValidEmail,
  };

})();

window.AuthService = AuthService;