/* SPDX-License-Identifier: Apache-2.0 */
/**
 * pacote-empresa.mjs — o pacote de atualização da Extratech: um .zip que põe este branch num CadCraft Studio oficial já
 * instalado, em qualquer Windows, sem Node nem git (devshell/pacote/: instalar.cmd, desfazer.cmd, os .ps1 e o LEIA-ME).
 *
 *   node devshell/pacote-empresa.mjs --base-page <index.html da versão oficial> [--out <pasta>]
 *
 * Os arquivos saem do próprio install-into-studio.mjs, rodado numa instalação de mentira: a página oficial (--base-page,
 * a index.html de apps/cadcraft do Studio oficial, sem nada deste branch) e os arquivos da tag no lugar dos instalados.
 * O que ele trocou, acrescentou e a página que escreveu vão para arquivos/ (caminhos a partir de app/apps/cadcraft), com
 * o SHA-256 de cada um e o da página oficial no manifesto.json: instalar.ps1 só instala sobre essa página ou a deste pacote.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const fail = (why) => { console.error(why); process.exit(1); };
const git = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'buffer', maxBuffer: 1 << 28 }); if (r.status !== 0) fail('git ' + a.join(' ') + ': ' + r.stderr.toString()); return r.stdout; };
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const src = fs.readFileSync(path.join(REPO, 'devshell/install-into-studio.mjs'), 'utf8');
const BASE = /const BASE = '([^']+)'/.exec(src)?.[1] || fail('BASE não encontrado no install-into-studio.mjs');
const TAG = 'cadcraft-v' + BASE, PASTA = BASE.replace(/\.0$/, '');
const basePage = path.resolve(opt('--base-page') || fail('Falta --base-page <index.html da versão oficial>'));
if (!fs.existsSync(basePage)) fail('Não existe: ' + basePage);
if (git('status', '--porcelain', '--', 'app', 'devshell').toString().trim()) console.warn('Aviso: há mudanças sem commit em app/ ou devshell/; elas entram no pacote.');
const COMMIT = git('rev-parse', '--short', 'HEAD').toString().trim();
const GERADO = new Date().toISOString().slice(0, 10);

// ---- a instalação de mentira: a página oficial e os arquivos da tag
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-pacote-'));
const studio = path.join(tmp, 'CadCraft Studio'), APP = path.join(studio, 'app/apps/cadcraft'), VER = path.join(APP, 'assets/apps/cadcraft', PASTA);
fs.mkdirSync(VER, { recursive: true });
fs.copyFileSync(basePage, path.join(APP, 'index.html'));
const changed = git('diff', '--name-only', '--diff-filter=M', TAG, '--', 'app').toString().split(/\r?\n/).filter(Boolean);
for (const f of [...new Set([...changed, 'app/lang/en.json'])]) {
  const to = path.join(VER, f.replace(/^app\//, ''));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, git('show', `${TAG}:${f}`));
}
const r = spawnSync(process.execPath, [path.join(REPO, 'devshell/install-into-studio.mjs'), '--studio', studio, '--running-ok'], { cwd: REPO, encoding: 'utf8' });
process.stdout.write(r.stdout); process.stderr.write(r.stderr);
if (r.status !== 0) fail('O instalador falhou na instalação de mentira.');
const bkDir = fs.readdirSync(studio).find((n) => n.startsWith('backup-before-branch-')) || fail('O instalador não deixou backup.');
const bk = JSON.parse(fs.readFileSync(path.join(studio, bkDir, 'backup.json'), 'utf8'));

// ---- o pacote
const nome = `CadCraft-Studio-${BASE}-Extratech-${GERADO}`;
const out = path.resolve(opt('--out') || path.join(REPO, 'dist'));
const dir = path.join(out, nome);
fs.rmSync(dir, { recursive: true, force: true });
const rel = (f) => path.posix.normalize(path.posix.join('assets/apps/cadcraft', PASTA, f.replace(/\\/g, '/')));   // a partir de app/apps/cadcraft
const lista = [...bk.replaced, ...bk.added].map(rel);
if (bk.page) lista.push('index.html');
const arquivos = [];
for (const c of [...new Set(lista)].sort()) {
  const from = path.join(APP, c), to = path.join(dir, 'arquivos', c);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  arquivos.push({ caminho: c, sha256: sha(from) });
}
const fill = (t) => t.replace(/\{\{VERSAO\}\}/g, PASTA).replace(/\{\{GERADO\}\}/g, GERADO).replace(/\{\{COMMIT\}\}/g, COMMIT);
for (const f of ['instalar.ps1', 'desfazer.ps1', 'comum.ps1', 'instalar.cmd', 'desfazer.cmd']) fs.copyFileSync(path.join(REPO, 'devshell/pacote', f), path.join(dir, f));
fs.writeFileSync(path.join(dir, 'LEIA-ME.txt'), '﻿' + fill(fs.readFileSync(path.join(REPO, 'devshell/pacote/LEIA-ME.txt'), 'utf8')).replace(/\r?\n/g, '\r\n'));
for (const f of ['LICENSE', 'NOTICE']) if (fs.existsSync(path.join(REPO, f))) fs.copyFileSync(path.join(REPO, f), path.join(dir, f + '.txt'));
fs.writeFileSync(path.join(dir, 'manifesto.json'), JSON.stringify({ formato: 'cadcraft-extratech-pacote', versao: PASTA, pasta: PASTA, gerado: GERADO, commit: COMMIT,
  pagina_original: sha(basePage), pagina_nova: sha(path.join(APP, 'index.html')), arquivos }, null, 2) + '\n');
fs.rmSync(tmp, { recursive: true, force: true });

// ---- o .zip (Compress-Archive do Windows)
const zip = dir + '.zip';
fs.rmSync(zip, { force: true });
const z = spawnSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${dir.replace(/'/g, "''")}' -DestinationPath '${zip.replace(/'/g, "''")}'`], { encoding: 'utf8' });
if (z.status !== 0) fail('Compress-Archive falhou: ' + z.stderr);
console.log(`Pacote: ${zip}\n  ${arquivos.length} arquivos, ${(fs.statSync(zip).size / 1048576).toFixed(1)} MB, CadCraft Studio ${PASTA}, commit ${COMMIT}`);
