# MTG Manager

App web (HTML + JS + Firebase) para gestionar tu colección de Magic.

## Desarrollo
```
npm install
npm run dev        # servidor local con recarga
npm run build      # genera dist/ (rutas relativas)
npm run preview    # prueba el build
```
En `npm run dev` puedes cambiar `window.DEV_SKIP_EMAIL_VERIFICATION` en `index.html`; déjalo en `false` para publicar.

## Estructura
```
index.html              página + lógica principal (script clásico)
styles/                 CSS que procesa Vite
public/assets/          imágenes (se copian tal cual)
public/js/              scripts clásicos (auth, logros, cloud) que usan variables globales
functions/              Cloud Functions de Firebase (no forman parte de la web)
firestore.rules, storage.rules, firestore.indexes.json
_legacy/                intento antiguo de modularización, NO se usa ni se publica
```

## Publicar en GitHub Pages
1. Repo → Settings → Pages → Source: **GitHub Actions**.
2. Haz push a `main`: `.github/workflows/deploy.yml` compila y publica `dist/`.
3. Firebase Console → Authentication → Settings → **Authorized domains**: añade `maria6092.github.io`.

## Pasar a Netlify o dominio propio
- Netlify: importa el repo; `netlify.toml` ya trae build (`npm run build`) y publish (`dist`).
- Añade el nuevo dominio en Firebase → Authentication → Authorized domains.
- Cambia `CONTINUE_URL` en `functions/index.js` y ejecuta `firebase deploy --only functions`.
- No hace falta tocar rutas: el build usa `base: './'`.
