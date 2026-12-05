const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore'); 
const authV1 = require('firebase-functions/v1');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const { Resend } = require('resend');

admin.initializeApp();

const RESEND_API_KEY = defineSecret('RESEND_API_KEY');

// ── Config general ──
const APP_NAME    = 'MTG Manager';
const FROM_EMAIL  = 'MTG Manager <onboarding@resend.dev>';
const CONTINUE_URL = 'https://maria6092.github.io/Mtg_Manager/'; 

// ── Plantilla HTML compartida (tema cósmico/dorado, igual que la app) ──
function baseTemplate({ title, message, buttonText, link, footer, preheader }) {
  const year = new Date().getFullYear();
  const LOGO = 'https://maria6092.github.io/Mtg_Manager/public/assets/logo.png';
  const SERIF = "Georgia,'Times New Roman',serif";
  const SANS  = "Verdana,Geneva,Arial,sans-serif";

  // Los 5 colores de maná de Magic
  const mana = ['#f4efc6', '#2b6fb5', '#2a2320', '#c9372c', '#1f8a52']
    .map(c => `
      <td width="14" height="14" bgcolor="${c}"
          style="width:14px;height:14px;border-radius:50%;border:1px solid #c9963a;font-size:0;line-height:0;">&nbsp;</td>
      <td width="8" style="width:8px;font-size:0;">&nbsp;</td>`)
    .join('');

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f0817;">

  <!-- Texto de vista previa en la bandeja de entrada -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#0f0817;">
    ${preheader || message}
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0f0817" style="background-color:#0f0817;">
    <tr>
      <td align="center" style="padding:40px 14px;">

        <table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:520px;">

          <!-- Cabecera -->
          <tr>
            <td align="center" style="padding-bottom:26px;">
              <img src="${LOGO}" width="84" height="84" alt="${APP_NAME}"
                   style="display:block;width:84px;height:84px;border-radius:50%;border:2px solid #c9963a;background-color:#21143d;">
              <div style="margin-top:16px;font-family:${SERIF};font-size:24px;font-weight:bold;letter-spacing:4px;color:#e8b84b;text-transform:uppercase;">
                ${APP_NAME}
              </div>
              <div style="margin-top:6px;font-family:${SANS};font-size:12px;font-style:italic;color:#9e86c2;">
                Tu colección, sin complicaciones
              </div>
            </td>
          </tr>

          <!-- Tarjeta -->
          <tr>
            <td bgcolor="#21143d" style="background-color:#21143d;border:1px solid #6b4f1f;border-radius:18px;">

              <!-- Franja dorada superior -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr><td height="4" bgcolor="#c9963a" style="height:4px;font-size:0;line-height:0;border-radius:18px 18px 0 0;">&nbsp;</td></tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="padding:34px 34px 8px;">

                    <!-- Maná -->
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
                      <tr>${mana}</tr>
                    </table>

                    <h1 style="margin:22px 0 14px;font-family:${SERIF};font-size:26px;line-height:1.25;color:#e8b84b;font-weight:bold;">
                      ${title}
                    </h1>

                    <p style="margin:0 0 30px;font-family:${SANS};font-size:15px;line-height:1.75;color:#e8d5b0;">
                      ${message}
                    </p>

                    <!-- Botón -->
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
                      <tr>
                        <td align="center" bgcolor="#c9963a" style="background-color:#c9963a;border-radius:8px;">
                          <a href="${link}" target="_blank"
                             style="display:inline-block;padding:16px 40px;font-family:${SERIF};font-size:14px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:#1a0f2e;text-decoration:none;border-radius:8px;">
                            ${buttonText}
                          </a>
                        </td>
                      </tr>
                    </table>

                    <!-- Separador -->
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:34px;">
                      <tr><td height="1" bgcolor="#3d2a5c" style="height:1px;font-size:0;line-height:0;">&nbsp;</td></tr>
                    </table>

                    <!-- Enlace alternativo, discreto -->
                    <p style="margin:18px 0 6px;font-family:${SANS};font-size:11px;line-height:1.5;color:#7a6a95;">
                      ¿No funciona el botón? Copia este enlace en tu navegador:
                    </p>
                    <p style="margin:0 0 8px;font-family:${SANS};font-size:10px;line-height:1.5;color:#6d5d88;word-break:break-all;">
                      <a href="${link}" style="color:#8a76a8;text-decoration:underline;">${link}</a>
                    </p>

                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Pie -->
          <tr>
            <td align="center" style="padding:26px 20px 0;">
              <p style="margin:0 0 12px;font-family:${SANS};font-size:12px;line-height:1.6;font-style:italic;color:#9e86c2;">
                ${footer}
              </p>
              <p style="margin:0;font-family:${SANS};font-size:11px;letter-spacing:1px;color:#5a4d70;">
                ✦ &nbsp;© ${year} ${APP_NAME}&nbsp; ✦
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function verifyEmailHtml(link) {
  return baseTemplate({
    title: '¡Bienvenido a tu colección!',
    message: 'Confirma tu email para activar tu cuenta y empezar a gestionar tus cartas, mazos y deseos.',
    buttonText: 'Verificar mi cuenta',
    link,
    footer: 'Si no creaste esta cuenta, puedes ignorar este correo con total tranquilidad.',
  });
}

function resetPasswordHtml(link) {
  return baseTemplate({
    title: 'Restablece tu contraseña',
    message: 'Hemos recibido una solicitud para cambiar tu contraseña. Si fuiste tú, pulsa el botón de abajo.',
    buttonText: 'Restablecer contraseña',
    link,
    footer: 'Si no solicitaste este cambio, ignora este correo — tu contraseña actual seguirá funcionando.',
  });
}

async function sendMail(resendKey, { to, subject, html }) {
  const resend = new Resend(resendKey);
  const { error } = await resend.emails.send({ from: FROM_EMAIL, to, subject, html });
  if (error) throw new Error(error.message || 'Error enviando el email.');
}

// ── 1. Se dispara SOLO al crear un usuario nuevo (registro) ──
exports.onUserCreated = authV1
  .runWith({ secrets: [RESEND_API_KEY] })
  .auth.user()
  .onCreate(async (user) => {
    if (!user.email) return;
    try {
      const link = await admin.auth().generateEmailVerificationLink(user.email, {
        url: CONTINUE_URL,
      });
      await sendMail(RESEND_API_KEY.value(), {
        to: user.email,
        subject: `✦ Verifica tu cuenta en ${APP_NAME}`,
        html: verifyEmailHtml(link),
      });
    } catch (err) {
      console.error('onUserCreated / envío verificación:', err);
    }
  });

// ── 2. Callable: reenviar verificación (botón "Reenviar email de verificación") ──
exports.resendVerificationEmail = onCall({ secrets: [RESEND_API_KEY] }, async (req) => {
  const email = String(req.data?.email || '').trim();
  if (!email) throw new HttpsError('invalid-argument', 'Falta el email.');

  try {
    const link = await admin.auth().generateEmailVerificationLink(email, { url: CONTINUE_URL });
    await sendMail(RESEND_API_KEY.value(), {
      to: email,
      subject: `✦ Verifica tu cuenta en ${APP_NAME}`,
      html: verifyEmailHtml(link),
    });
    return { ok: true };
  } catch (err) {
    console.error('resendVerificationEmail:', err);
    throw new HttpsError('internal', 'No se pudo reenviar el email de verificación.');
  }
});

// ── 3. Callable: enviar email de restablecer contraseña ──
exports.sendPasswordResetEmail = onCall({ secrets: [RESEND_API_KEY] }, async (req) => {
  const email = String(req.data?.email || '').trim();
  if (!email) throw new HttpsError('invalid-argument', 'Falta el email.');

  try {
    const link = await admin.auth().generatePasswordResetLink(email, { url: CONTINUE_URL });
    await sendMail(RESEND_API_KEY.value(), {
      to: email,
      subject: `✦ Restablece tu contraseña — ${APP_NAME}`,
      html: resetPasswordHtml(link),
    });
    return { ok: true };
  } catch (err) {
    // No revelamos si el email existe o no, por seguridad
    console.error('sendPasswordResetEmail:', err);
    return { ok: true };
  }
});