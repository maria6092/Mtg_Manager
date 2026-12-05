/**
 * auth-firebase.js
 * Toda la lógica de autenticación Firebase centralizada.
 * Se expone como window.AuthService para que el monolito lo use.
 */

const AuthService = (() => {

  /* ── HELPERS DE MENSAJE ── */

  function errMsg(err) {

    const map = {

      'auth/user-not-found':
        'No existe una cuenta con ese email.',

      'auth/wrong-password':
        'Contraseña incorrecta.',

      'auth/invalid-credential':
        'Email o contraseña incorrectos.',

      'auth/email-already-in-use':
        'Ya existe una cuenta con ese email.',

      'auth/weak-password':
        'Contraseña demasiado débil (mínimo 6 caracteres).',

      'auth/invalid-email':
        'El email no es válido.',

      'auth/too-many-requests':
        'Demasiados intentos. Espera un momento.',

      'auth/network-request-failed':
        'Sin conexión. Revisa tu red.',

      'auth/email-not-verified':
        'Debes verificar tu email antes de entrar. Revisa tu bandeja.',

      'auth/permission-denied':
        'No tienes permisos para realizar esta operación.'
    };

    return map[err?.code] || err?.message || 'Error desconocido.';
  }


  /* ── VALIDAR EMAIL ── */

  function isValidEmail(e) {

    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(
      String(e || '').trim()
    );

  }


  /* ── VALIDAR PASSWORD ── */

  function isValidPassword(p) {

    return String(p || '').length >= 6;

  }


  /* ── NORMALIZAR USERNAME ── */

  function normalizeUsername(username) {

    return String(username || '')
      .trim()
      .toLowerCase();

  }


  /* ─────────────────────────────────────────────
     CREAR PERFIL + RESERVAR USERNAME
     ───────────────────────────────────────────── */

  async function createProfileAndReserveUsername(
    user,
    rawUsername
  ) {

    const uname = normalizeUsername(rawUsername);

    if (!uname) {

      throw new Error(
        'El nombre de usuario no es válido.'
      );

    }


    const usernameRef = fbDb
      .collection('usernames')
      .doc(uname);


    const userRef = fbDb
      .collection('users')
      .doc(user.uid);


    console.log(
      'Comprobando disponibilidad del username:',
      uname
    );


    await fbDb.runTransaction(async (tx) => {

      /* Comprobar si el username ya existe */

      const existing =
        await tx.get(usernameRef);


      if (existing.exists) {

        throw new Error(
          'Ese nombre de usuario ya está en uso.'
        );

      }


      /* Reservar username */

      tx.set(usernameRef, {

        uid: user.uid

      });


      /* Crear perfil */

      tx.set(userRef, {

        uid: user.uid,

        username: uname,

        displayName:
          rawUsername.trim(),

        email:
          user.email
            ? user.email.toLowerCase()
            : '',

        avatarUrl: '',

        bio: '',

        isPublic: true,

        createdAt:
          firebase.firestore.FieldValue.serverTimestamp(),

        updatedAt:
          firebase.firestore.FieldValue.serverTimestamp()

      });

    });


    console.log(
      'Perfil y username creados correctamente.'
    );

  }


  /* ─────────────────────────────────────────────
     REGISTRO
     ───────────────────────────────────────────── */

  async function register({
    username,
    email,
    password
  }) {

    /* Validaciones */

    if (!username) {

      throw new Error(
        'Escribe un nombre de usuario.'
      );

    }


    if (!isValidEmail(email)) {

      throw new Error(
        'El email no es válido.'
      );

    }


    if (!isValidPassword(password)) {

      throw new Error(
        'Contraseña demasiado corta (mínimo 6 caracteres).'
      );

    }


    console.log(
      'Creando usuario en Firebase Authentication...'
    );

    /*
     * Mientras dura el registro, index.html NO debe cerrar la sesión
     * del usuario recién creado (aún no tiene el email verificado).
     * Antes onAuthStateChanged hacía signOut() justo al crearlo y por
     * eso fallaba con "No se pudo establecer la sesión" y nunca se
     * enviaba el correo de verificación.
     */
    window.__authBusy = true;

    let cred = null;
    let profileCreated = false;

    try {

      /* Crear usuario en Firebase Authentication */

      cred = await fbAuth.createUserWithEmailAndPassword(
        email.trim(),
        password
      );

      console.log('Usuario creado:', cred.user.uid);

      /* Actualizar token */

      await cred.user.getIdToken(true);

      /* Comprobar sesión */

      if (
        !fbAuth.currentUser ||
        fbAuth.currentUser.uid !== cred.user.uid
      ) {
        throw new Error(
          'No se pudo establecer la sesión de Firebase.'
        );
      }

      /* Guardar nombre visible */

      await cred.user.updateProfile({
        displayName: username.trim()
      });

      /* Crear perfil y reservar username (transacción atómica) */

      await createProfileAndReserveUsername(
        cred.user,
        username
      );

      profileCreated = true;

      /* Enviar correo de verificación */

      console.log(
        'Enviando correo de verificación a:',
        cred.user.email
      );

      await cred.user.sendEmailVerification();

      console.log(
        'Correo de verificación aceptado por Firebase.'
      );

      /* Cerramos sesión: no entra hasta verificar el email */

      await fbAuth.signOut();

      return cred.user;

    } catch (err) {

      console.error('ERROR DURANTE EL REGISTRO:', err);

      if (cred && !profileCreated) {

        /*
         * Falló antes de tener perfil y username: borramos la cuenta de
         * Authentication para no dejar un usuario a medias (si no, el
         * email quedaría "ya en uso" sin poder registrarse otra vez).
         */
        try {
          await cred.user.delete();
        } catch (delErr) {
          console.error('No se pudo borrar la cuenta a medias:', delErr);
          try { await fbAuth.signOut(); } catch (_) {}
        }

      } else if (cred && profileCreated) {

        /*
         * La cuenta y el perfil existen pero el correo no salió.
         * Se conserva la cuenta y se indica cómo reenviarlo.
         */
        try { await fbAuth.signOut(); } catch (_) {}

        const e2 = new Error(
          'Cuenta creada, pero no se pudo enviar el correo de ' +
          'verificación. Usa "Reenviar email de verificación".'
        );
        e2.code = err?.code;
        throw e2;
      }

      throw err;

    } finally {

      window.__authBusy = false;

    }

  }


  /* ─────────────────────────────────────────────
     LOGIN
     ───────────────────────────────────────────── */

  async function loginInner({
    email,
    password
  }) {

    if (!isValidEmail(email)) {

      throw new Error(
        'El email no es válido.'
      );

    }


    if (!password) {

      throw new Error(
        'Escribe tu contraseña.'
      );

    }


    console.log(
      'Intentando iniciar sesión con:',
      email.trim()
    );


    const cred =
      await fbAuth.signInWithEmailAndPassword(
        email.trim(),
        password
      );


    console.log(
      'Login correcto:',
      cred.user.uid
    );


    /*
     * Comprobar verificación del email.
     *
     * Si DEV_SKIP_EMAIL_VERIFICATION es true,
     * permite entrar aunque el email no esté verificado.
     */

    if (
      !window.DEV_SKIP_EMAIL_VERIFICATION &&
      !cred.user.emailVerified
    ) {

      await fbAuth.signOut();


      const err =
        new Error(
          'Debes verificar tu email antes de entrar. Revisa tu bandeja.'
        );


      err.code =
        'auth/email-not-verified';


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
     RECUPERAR CONTRASEÑA
     ───────────────────────────────────────────── */

  async function sendPasswordReset(email) {

    if (!isValidEmail(email)) {

      throw new Error(
        'El email no es válido.'
      );

    }


    console.log(
      'Solicitando recuperación de contraseña para:',
      email
    );


    const fn =
      fbFunctions.httpsCallable(
        'sendPasswordResetEmail'
      );


    await fn({

      email

    });


    console.log(
      'Solicitud de recuperación enviada.'
    );

  }


  /* ─────────────────────────────────────────────
     REENVIAR VERIFICACIÓN
     ───────────────────────────────────────────── */

  async function resendVerificationInner(
    email,
    password
  ) {

    if (!isValidEmail(email)) {

      throw new Error(
        'El email no es válido.'
      );

    }


    if (!password) {

      throw new Error(
        'Escribe tu contraseña para reenviar.'
      );

    }


    console.log(
      'Iniciando sesión para reenviar verificación...'
    );


    const cred =
      await fbAuth.signInWithEmailAndPassword(
        email.trim(),
        password
      );


    /* Si ya está verificado */

    if (cred.user.emailVerified) {

      await fbAuth.signOut();


      throw new Error(
        'Este email ya está verificado. Puedes iniciar sesión.'
      );

    }


    console.log(
      'Reenviando correo de verificación a:',
      cred.user.email
    );


    /*
     * Envío directo mediante Firebase Authentication.
     */

    await cred.user.sendEmailVerification();


    console.log(
      'Correo de verificación reenviado correctamente.'
    );


    /* Cerrar sesión */

    await fbAuth.signOut();

  }



  /* Wrappers: marcan "operación de auth en curso" para que
     onAuthStateChanged (index.html) no interfiera. */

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

    isValidEmail

  };

})();


/* ─────────────────────────────────────────────
   EXPONER GLOBALMENTE
   ───────────────────────────────────────────── */

window.AuthService = AuthService;