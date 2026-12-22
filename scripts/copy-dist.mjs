import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { copyFile, mkdir, readdir, readFile } from 'fs/promises';
import { join } from 'path';

const { version } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
const release = 'src-tauri/target/release';
await mkdir('dist-app', { recursive: true });
await copyFile(`${release}/bundle/nsis/LifeOS_${version}_x64-setup.exe`, 'dist-app/LifeOS-Instalador.exe');
await copyFile(`${release}/lifeos.exe`, 'dist-app/LifeOS.exe');
// Tauri ya descargó NSIS (carpeta NSIS o NSIS-<versión>) para crear el instalador; se reutiliza.
const cache = join(process.env.LOCALAPPDATA, 'tauri');
const makensis = (await readdir(cache)).map((d) => join(cache, d, 'makensis.exe')).find(existsSync);
if (!makensis) throw new Error(`No se encontró makensis.exe en ${cache}`);
execFileSync(makensis, ['/V2', '/NOCD', 'scripts/one-click.nsi'], { stdio: 'inherit' });
console.log('✓ dist-app/: LifeOS-1-Clic.exe, LifeOS-Instalador.exe y LifeOS.exe');
