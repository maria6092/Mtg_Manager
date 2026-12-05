import { defineConfig } from 'vite';

// base './' = rutas relativas. Así el mismo build funciona en
//   - GitHub Pages (https://usuario.github.io/Mtg_Manager/)
//   - Netlify o un dominio propio (raíz del dominio)
// sin cambiar nada.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
});
