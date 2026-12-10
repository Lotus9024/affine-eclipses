// Partida do AFFiNE na Square Cloud.
// A Square exige certificado de cliente no Postgres e TLS no Redis (com um único banco numerado).
// Em vez de mexer no AFFiNE, duas pontes locais (127.0.0.1) fazem essa tradução.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';

const root = import.meta.dirname;

// A Square roda `npm install` a cada restart e ele apaga o node_modules (o package.json não tem
// dependências). A cópia fica em deps/node_modules e volta para o lugar quando some.
{
  const deps = path.join(root, 'deps', 'node_modules');
  const prisma = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
  if (!fs.existsSync(prisma) && fs.existsSync(deps)) {
    console.log('[start] node_modules sumiu; restaurando de deps/node_modules');
    fs.cpSync(deps, path.join(root, 'node_modules'), { recursive: true, force: true, verbatimSymlinks: true });
    console.log('[start] node_modules restaurado');
  }
}
const port = Number(process.env.PORT || 80);
const need = ['PARTS_OK', 'dist/main.js', 'node_modules/prisma/build/index.js', 'static'];
const missing = need.filter((f) => !fs.existsSync(path.join(root, f)));
const required = ['AFFINE_DB_URL', 'AFFINE_DB_PEM_B64', 'AFFINE_PRIVATE_KEY_B64', 'AFFINE_REDIS_URL', 'AFFINE_PUBLIC_HOST'];
const unset = required.filter((k) => !process.env[k]);
const PG_PORT = 15432;
const REDIS_PORT = 16379;
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]);

function pgBridge(target, pem) {
  const key = pem.match(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/)[0];
  const cert = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)[0];
  return net.createServer((client) => {
    const pending = [];
    let secure = null;
    let first = true;
    const fail = () => { client.destroy(); upstream.destroy(); secure?.destroy(); };
    client.on('data', (chunk) => {
      if (first) {
        first = false;
        // Cliente pedindo TLS: a ponte responde "não" e ele segue em texto puro até aqui.
        if (chunk.length === 8 && chunk.equals(SSL_REQUEST)) { client.write('N'); return; }
      }
      if (secure) secure.write(chunk); else pending.push(chunk);
    });
    const upstream = net.connect(Number(target.port), target.hostname, () => upstream.write(SSL_REQUEST));
    upstream.once('data', (answer) => {
      if (answer[0] !== 0x53) return fail();
      const s = tls.connect({ socket: upstream, key, cert, servername: target.hostname, rejectUnauthorized: false }, () => {
        secure = s;
        for (const c of pending.splice(0)) s.write(c);
        s.pipe(client);
      });
      s.on('error', fail); s.on('close', fail);
    });
    upstream.on('error', fail); client.on('error', fail); client.on('close', fail);
  });
}

function redisBridge(target) {
  // O Redis da Square tem só o banco 0; o AFFiNE pede os bancos 2, 3 e 4. Troca "SELECT n" por "SELECT 0".
  const select = /\*2\r\n\$6\r\nselect\r\n\$1\r\n\d\r\n/gi;
  return net.createServer((client) => {
    const s = tls.connect({ host: target.hostname, port: Number(target.port), servername: target.hostname, rejectUnauthorized: false });
    const fail = () => { client.destroy(); s.destroy(); };
    client.on('data', (chunk) => {
      const text = chunk.toString('latin1');
      s.write(select.test(text) ? Buffer.from(text.replace(select, '*2\r\n$6\r\nselect\r\n$1\r\n0\r\n'), 'latin1') : chunk);
      select.lastIndex = 0;
    });
    s.pipe(client);
    s.on('error', fail); s.on('close', fail); client.on('error', fail); client.on('close', fail);
  });
}

// Blobs e avatares ficam dentro da pasta do app (o home da Square não é garantido entre deploys).
function setupStorage() {
  const storageDir = path.join(root, 'storage');
  const home = os.homedir();
  const oldDir = path.join(home, '.affine', 'storage');
  const countFiles = (dir) => {
    try { return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length; }
    catch { return 0; }
  };
  const oldExists = fs.existsSync(oldDir) && path.resolve(oldDir) !== path.resolve(storageDir);
  console.log(`[start] storage: ${storageDir} | home: ${home} | caminho antigo: ${oldDir} (${oldExists ? `${countFiles(oldDir)} arquivos` : 'não existe'})`);
  if (!fs.existsSync(storageDir) && oldExists) {
    fs.cpSync(oldDir, storageDir, { recursive: true });
    console.log(`[start] storage copiado do caminho antigo: ${countFiles(storageDir)} arquivos`);
  }
  fs.mkdirSync(storageDir, { recursive: true });

  const configPath = path.join(root, 'config.json');
  let config = {};
  try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch { config = {}; }
  if (!config || typeof config !== 'object' || Array.isArray(config)) config = {};
  config.$schema ??= 'https://github.com/toeverything/affine/releases/latest/download/config.schema.json';
  config.storages = {
    ...(config.storages && typeof config.storages === 'object' ? config.storages : {}),
    'blob.storage': { provider: 'fs', bucket: 'blobs', config: { path: storageDir } },
    'avatar.storage': { provider: 'fs', bucket: 'avatars', config: { path: storageDir } },
  };
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`[start] config.json: storages em ${storageDir}`);
}

const listen = (server, p) => new Promise((ok, bad) => server.once('error', bad).listen(p, '127.0.0.1', ok));
const run = (label, args, env) => new Promise((ok, bad) => {
  console.log(`[start] ${label}`);
  spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' })
    .on('exit', (code, signal) => (code === 0 ? ok() : bad(new Error(`${label} falhou (${code ?? signal})`))));
});

if (missing.length || unset.length) {
  console.log('[start] aguardando instalação. Faltam arquivos:', missing.join(', ') || '-', '| variáveis:', unset.join(', ') || '-');
  http.createServer((_, res) => { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Instalação em andamento.'); }).listen(port, '0.0.0.0');
} else {
  setupStorage();
  const db = new URL(process.env.AFFINE_DB_URL);
  const redis = new URL(process.env.AFFINE_REDIS_URL);
  await listen(pgBridge(db, Buffer.from(process.env.AFFINE_DB_PEM_B64, 'base64').toString('utf8')), PG_PORT);
  await listen(redisBridge(redis), REDIS_PORT);
  const local = new URL(db);
  local.hostname = '127.0.0.1'; local.port = String(PG_PORT); local.search = '?sslmode=disable&connection_limit=10';
  const host = process.env.AFFINE_PUBLIC_HOST;
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    DEPLOYMENT_TYPE: 'selfhosted',
    DATABASE_URL: local.toString(),
    REDIS_SERVER_HOST: '127.0.0.1',
    REDIS_SERVER_PORT: String(REDIS_PORT),
    REDIS_SERVER_USERNAME: decodeURIComponent(redis.username || 'default'),
    REDIS_SERVER_PASSWORD: decodeURIComponent(redis.password),
    AFFINE_PRIVATE_KEY: Buffer.from(process.env.AFFINE_PRIVATE_KEY_B64, 'base64').toString('utf8'),
    AFFINE_SERVER_PORT: String(port),
    LISTEN_ADDR: '0.0.0.0',
    AFFINE_SERVER_HOST: host,
    AFFINE_SERVER_HTTPS: 'true',
    AFFINE_SERVER_EXTERNAL_URL: `https://${host}`,
  };
  try {
    await run('migrations do banco', ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', 'schema.prisma'], env);
    await run('migrations de dados', ['dist/main.js', 'run'], { ...env, SERVER_FLAVOR: 'script' });
  } catch (error) { console.error('[start]', error.message); process.exit(1); }
  console.log('[start] subindo o servidor');
  const child = spawn(process.execPath, ['dist/main.js'], { cwd: root, env, stdio: 'inherit' });
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => child.kill(s));
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}
