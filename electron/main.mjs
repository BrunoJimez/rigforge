import { app, BrowserWindow, dialog, ipcMain, screen, session, shell } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const DIST_ROOT = path.join(APP_ROOT, 'dist');
const PRELOAD = path.join(__dirname, 'preload.cjs');
const STAGE_SCRIPT = path.join(__dirname, 'stage-window.ps1');
const IS_DEV = process.argv.includes('--dev');
const DEV_URL = 'http://127.0.0.1:5174/';
const LOOPFORGE_URL = 'http://127.0.0.1:4700/';
const LOOPFORGE_HEALTH = `${LOOPFORGE_URL}api/health`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

let mainWindow = null;
let staticServer = null;
let appUrl = IS_DEV ? DEV_URL : '';
let quitting = false;

app.setName('RigForge');
if (process.platform === 'win32') app.setAppUserModelId('com.rigforge.app');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function loopForgeCandidates() {
  const candidates = [];
  const local = process.env.LOCALAPPDATA;
  if (local) {
    candidates.push(path.join(local, 'Programs', 'loopforge', 'LoopForge.exe'));
    candidates.push(path.join(local, 'Programs', 'LoopForge', 'LoopForge.exe'));
    candidates.push(path.join(local, 'LoopForge', 'LoopForge.exe'));
  }
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (base) candidates.push(path.join(base, 'LoopForge', 'LoopForge.exe'));
  }
  return candidates;
}

function findLoopForgeExe() {
  return loopForgeCandidates().find((candidate) => {
    try {
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  }) ?? null;
}

async function isLoopForgeUp() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 900);
  try {
    const response = await fetch(LOOPFORGE_HEALTH, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function launchLoopForge() {
  const exe = findLoopForgeExe();
  if (exe) {
    try {
      const child = spawn(exe, [], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: `Não foi possível abrir o LoopForge: ${error?.message || error}` };
    }
  }
  if (await isLoopForgeUp()) {
    await shell.openExternal(LOOPFORGE_URL);
    return { ok: true };
  }
  return {
    ok: false,
    error: 'LoopForge não encontrado. Instale o LoopForge primeiro para usar o link de áudio.',
  };
}

function tileStage() {
  if (!mainWindow) return;
  const area = screen.getPrimaryDisplay().workArea;
  const half = Math.floor(area.width / 2);
  mainWindow.setAlwaysOnTop(false);
  if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  mainWindow.setBounds({ x: area.x, y: area.y, width: half, height: area.height }, true);
}

function tileLoopForge() {
  if (process.platform !== 'win32') return;
  const exe = findLoopForgeExe();
  if (!exe) return;
  const area = screen.getPrimaryDisplay().workArea;
  const leftWidth = Math.floor(area.width / 2);
  const args = [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-WindowStyle',
    'Hidden',
    '-File',
    STAGE_SCRIPT,
    '-ExePath',
    exe,
    '-X',
    String(area.x + leftWidth),
    '-Y',
    String(area.y),
    '-Width',
    String(area.width - leftWidth),
    '-Height',
    String(area.height),
  ];
  try {
    const child = spawn('powershell.exe', args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch (error) {
    console.warn('Não foi possível posicionar o LoopForge:', error);
  }
}

function serveFile(request, response) {
  const url = new URL(request.url || '/', 'http://127.0.0.1');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400).end('Pedido inválido');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const candidate = path.normalize(path.join(DIST_ROOT, pathname));
  if (!candidate.startsWith(DIST_ROOT + path.sep) && candidate !== DIST_ROOT) {
    response.writeHead(403).end('Acesso negado');
    return;
  }
  fs.stat(candidate, (statError, stats) => {
    if (statError || !stats.isFile()) {
      if (path.extname(pathname)) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Arquivo não encontrado');
        return;
      }
      const fallback = path.join(DIST_ROOT, 'index.html');
      fs.readFile(fallback, (fallbackError, data) => {
        if (fallbackError) {
          response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Interface não encontrada');
          return;
        }
        response.writeHead(200, {
          'Content-Type': MIME['.html'],
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        response.end(data);
      });
      return;
    }
    const ext = path.extname(candidate).toLowerCase();
    response.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    fs.createReadStream(candidate).pipe(response);
  });
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    let port = 4701;
    let attempts = 0;
    const tryListen = () => {
      const server = http.createServer(serveFile);
      server.once('error', (error) => {
        if (error.code === 'EADDRINUSE' && attempts < 10) {
          attempts += 1;
          port += 1;
          tryListen();
          return;
        }
        reject(error);
      });
      server.listen(port, '127.0.0.1', () => {
        staticServer = server;
        resolve(`http://127.0.0.1:${port}/`);
      });
    };
    tryListen();
  });
}

function allowLocalPermissions() {
  const allowed = new Set(['media', 'audioCapture', 'midi', 'midiSysex', 'fullscreen']);
  const isLocal = (url) => typeof url === 'string' && (url.startsWith(appUrl) || url.startsWith(DEV_URL));

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (!isLocal(webContents?.getURL())) {
      callback(false);
      return;
    }
    if (permission === 'media') {
      const types = details?.mediaTypes || [];
      callback(types.length === 0 || types.includes('audio'));
      return;
    }
    callback(allowed.has(permission));
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission, origin) => {
    if (!isLocal(origin) && !isLocal(webContents?.getURL())) return false;
    return allowed.has(permission) || permission === 'media';
  });
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1440, Math.max(960, area.width - 40));
  const height = Math.min(940, Math.max(660, area.height - 40));
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 900,
    minHeight: 620,
    center: true,
    show: false,
    frame: false,
    title: 'RigForge',
    backgroundColor: '#070a08',
    icon: path.join(APP_ROOT, 'build', 'icon.ico'),
    webPreferences: {
      preload: PRELOAD,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(appUrl) || url.startsWith(DEV_URL)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(appUrl).catch((error) => {
    dialog.showErrorBox(
      'RigForge — não foi possível abrir',
      `A interface do RigForge não carregou.\n\n${error?.message || error}`,
    );
    app.quit();
  });
}

function senderIsMain(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

function registerIpc() {
  ipcMain.on('window:minimize', (event) => {
    if (senderIsMain(event)) mainWindow.minimize();
  });
  ipcMain.on('window:maximize', (event) => {
    if (!senderIsMain(event)) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', (event) => {
    if (senderIsMain(event)) mainWindow.close();
  });
  ipcMain.handle('rig:set-always-on-top', (event, value) => {
    if (!senderIsMain(event)) return false;
    mainWindow.setAlwaysOnTop(Boolean(value));
    return mainWindow.isAlwaysOnTop();
  });
  ipcMain.handle('rig:toggle-fullscreen', (event) => {
    if (!senderIsMain(event)) return false;
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
    return mainWindow.isFullScreen();
  });
  ipcMain.handle('rig:get-info', (event) => {
    if (!senderIsMain(event)) return null;
    return {
      version: app.getVersion(),
      platform: process.platform === 'win32' ? 'Windows' : process.platform,
      loopforgeInstalled: Boolean(findLoopForgeExe()),
    };
  });
  ipcMain.handle('rig:open-loopforge', async (event) => {
    if (!senderIsMain(event)) return { ok: false, error: 'Janela inválida.' };
    return launchLoopForge();
  });
  ipcMain.handle('rig:stage-mode', async (event) => {
    if (!senderIsMain(event)) return { ok: false, error: 'Janela inválida.' };
    const result = await launchLoopForge();
    if (!result.ok) return result;
    tileStage();
    tileLoopForge();
    return { ok: true };
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    if (!IS_DEV) {
      if (!fs.existsSync(path.join(DIST_ROOT, 'index.html'))) {
        dialog.showErrorBox(
          'RigForge — arquivos ausentes',
          'A interface compilada não foi encontrada. Execute "npm run build" antes de abrir o aplicativo.',
        );
        app.quit();
        return;
      }
      try {
        appUrl = await startStaticServer();
      } catch (error) {
        dialog.showErrorBox(
          'RigForge — não foi possível iniciar',
          `O servidor local do RigForge não subiu.\n\n${error?.message || error}`,
        );
        app.quit();
        return;
      }
    }

    allowLocalPermissions();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    try {
      staticServer?.close();
    } catch {
      /* noop */
    }
  });

  app.on('activate', () => {
    if (!mainWindow && !quitting) createWindow();
  });
}
