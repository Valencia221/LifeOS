import { copyFile, mkdir, readFile } from 'fs/promises';

const { version } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
const release = 'src-tauri/target/release';
await mkdir('dist-app', { recursive: true });
await copyFile(`${release}/bundle/nsis/LifeOS_${version}_x64-setup.exe`, 'dist-app/LifeOS-Instalador.exe');
await copyFile(`${release}/lifeos.exe`, 'dist-app/LifeOS.exe');
console.log('✓ dist-app/LifeOS-Instalador.exe y dist-app/LifeOS.exe');
