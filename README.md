# LifeOS v3

App de organización personal **local-first** construida con Tauri 2.x, Rust y React.  
Todos los datos se almacenan en una **base SQLite encriptada con SQLCipher (AES-256)** en tu máquina. Sin servidores, sin telemetría.

## Módulos
- **Hoy** — Tareas de hoy y atrasadas, notas recientes y balance del mes
- **Notas** — Editor TipTap con autoguardado en Markdown (`tiptap-markdown`), listas de verificación, imágenes pegadas o arrastradas, etiquetas con filtro, notas fijadas, orden, búsqueda FTS5, importar/exportar `.md` y vínculos a tareas y gastos
- **Tareas / Calendario** — Bandejas Atrasadas, Hoy, Próximas, Sin fecha y Cerradas; hora, prioridad, repetición diaria/semanal/mensual y avisos del sistema
- **Finanzas** — Movimientos recurrentes, categorías propias, presupuestos, tendencia de 12 meses, filtro, importar y exportar CSV, y fotos de facturas adjuntas (cifradas, hasta 10 por movimiento)
- **Papelera** — Restaurar o eliminar definitivamente
- **Ajustes** — Contraseña, respaldos automáticos y restauración, exportar todo, auto-bloqueo, moneda, arranque con el computador (desactivado por defecto), tema y animaciones

### Atajos
`Ctrl+K` buscar y ejecutar · `Ctrl+N` nota · `Ctrl+Shift+T` tarea · `Ctrl+Shift+G` gasto · `Ctrl+1…7` cambiar de vista · `Ctrl+L` bloquear

## Stack técnico
| Capa | Tecnología |
|------|-----------|
| Frontend | React 18 + TypeScript 5 + Tailwind CSS v3 |
| Estado | Zustand (slices) |
| Editor | TipTap 2 (StarterKit, TaskList, Image) + tiptap-markdown |
| Estilo | Variables CSS estilo iOS y animaciones CSS (respetan "reducir movimiento") |
| Desktop shell | Tauri 2.x |
| Base de datos | SQLite + SQLCipher (rusqlite, `bundled-sqlcipher-vendored-openssl`) |
| Pool | r2d2 + r2d2_sqlite |
| Encriptación clave | Argon2id (m=19456 KiB, t=2, p=1) |

## Prerequisitos

| Herramienta | Versión mínima |
|-------------|---------------|
| Rust (stable) | 1.77+ |
| Node.js | 22.18+ (las pruebas ejecutan TypeScript directamente) |
| npm | 9+ |
| **Windows** | Visual Studio Build Tools (C++) + Strawberry Perl + WebView2 |
| **macOS** | Xcode Command Line Tools |
| **Linux** | `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev` |

## Instalar y abrir con un clic

Descarga desde [Releases](https://github.com/Valencia221/LifeOS/releases/latest). Cada archivo funciona solo, sin nada más al lado (`npm run build:desktop` los genera en `dist-app/`):

- **`LifeOS-1-Clic.exe`** — instala sin preguntas en la carpeta del usuario, crea los accesos directos y abre LifeOS.
- **`LifeOS-Instalador.exe`** — pregunta en qué carpeta instalar, crea los accesos directos e incluye desinstalador. No pide administrador, así que la carpeta debe ser una donde el usuario pueda escribir (no `Archivos de programa`).
- **`LifeOS.exe`** — portable: doble clic y abre, sin instalar.

Los datos cifrados se guardan siempre en `%APPDATA%\com.lifeos.app`, no en la carpeta de instalación. Si LifeOS ya está abierta, un segundo clic la trae al frente.

Motor web mínimo: WebView2 123+ (Windows) o WebKit equivalente a Safari 17.5+ (macOS/Linux).

## Cómo ejecutar

```bash
# 1. Instalar dependencias frontend
npm install

# 2. Modo desarrollo (Tauri + Vite en paralelo)
npm run dev

# 3. Build de producción (genera instalador en src-tauri/target/release/bundle/)
npm run build:desktop
```

### Linux — dependencias del sistema
```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev \
  libayatana-appindicator3-dev librsvg2-dev
```

### macOS
```bash
xcode-select --install
```

### Windows
Instala [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) con el workload **Desktop development with C++** y instala [Strawberry Perl](https://strawberryperl.com/) (compila el OpenSSL que usa SQLCipher) y asegúrate de tener [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/).

## Seguridad
- El salt de Argon2id se guarda en `lifeos.salt.json` junto a la DB (nunca dentro de ella).
- La contraseña **nunca** se almacena en disco. SQLCipher verifica la clave al abrir.
- La DB arranca bloqueada; los comandos de datos retornan `AppError::Locked` hasta que se llama `unlock_db`.

- Al bloquear, los datos descifrados se borran de la memoria de la interfaz.
- El CSV exportado neutraliza celdas que Excel ejecutaría como fórmula.

## Respaldo y restauración

En **Ajustes** puedes guardar una copia manual o activar una **copia automática** diaria o semanal (conserva las últimas N). Cada copia son dos archivos: `nombre.db` (cifrada) y `nombre.salt.json`; sin el segundo no se puede abrir. Para recuperarla usa **Restaurar desde copia…** (también disponible en la pantalla de bienvenida de un equipo nuevo). Se abre con la contraseña que tenías al crear la copia, y antes de reemplazar tus datos se guarda `antes-de-restaurar-*.db` en `%APPDATA%\com.lifeos.app`.

La copia automática solo corre con la app desbloqueada. **Exportar todo** y los CSV salen **sin cifrar**.

## Publicar una versión

Actualiza `version` en `src-tauri/tauri.conf.json` y sube la etiqueta: `git tag v0.1.0 && git push origin v0.1.0`. GitHub Actions prueba, compila y publica la release.

## Pruebas
```bash
npm test              # guardado automático
cd src-tauri
cargo test            # cifrado, búsqueda, CSV y migraciones
```
