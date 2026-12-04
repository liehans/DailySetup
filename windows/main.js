// Today Widget: a clear, frameless desktop widget pinned to the top-right corner.
const { app, BrowserWindow, screen, Tray, Menu, globalShortcut, ipcMain, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const WIDTH = 340;
const POPUP_WIDTH = 400;
const WEB_URL = "https://liehans.github.io/DailySetup/";
let width = WIDTH;
let popupOn = false;
let plannerWin = null;
const MARGIN = 16;
let win = null;
let tray = null;
let height = 420;

const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
function readCfg() { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { return {}; } }
function writeCfg(c) { fs.mkdirSync(path.dirname(cfgFile()), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(c, null, 2)); }

if (!app.requestSingleInstanceLock()) { app.quit(); }

/* ---------- self-update: the widget's screen is loaded from app/index.html in your repo ---------- */
const uiDir = () => path.join(app.getPath('userData'), 'ui');
const cachedUi = () => path.join(uiDir(), 'index.html');
function uiPath() { return fs.existsSync(cachedUi()) ? cachedUi() : path.join(__dirname, 'index.html'); }
async function checkForUpdate() {
  const c = readCfg();
  if (!c.token || !c.owner || !c.repo) return false;
  try {
    const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/app/index.html?ref=${encodeURIComponent(c.branch || 'main')}`,
      { headers: { 'Accept': 'application/vnd.github+json', 'Authorization': `Bearer ${c.token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'today-widget' } });
    if (r.status !== 200) return false;
    const j = await r.json();
    if (j.sha === c.uiSha && fs.existsSync(cachedUi())) return false;
    const html = Buffer.from(j.content, 'base64').toString('utf8');
    if (!/^<!DOCTYPE html>/i.test(html.trim()) || !html.includes('window.today')) return false;
    fs.mkdirSync(uiDir(), { recursive: true });
    fs.writeFileSync(cachedUi(), html);
    writeCfg({ ...readCfg(), uiSha: j.sha });
    return true;
  } catch { return false; }
}
async function updateAndReload() { if (await checkForUpdate() && win) win.loadFile(uiPath()); }

function place() {
  if (!win) return;
  const wa = screen.getPrimaryDisplay().workArea;
  win.setBounds({ x: wa.x + wa.width - width - MARGIN, y: wa.y + MARGIN, width, height: Math.round(Math.min(height, wa.height - 2 * MARGIN)) });
}

function createWindow() {
  const cfg = readCfg();
  const blur = cfg.blur === true && process.platform === 'win32';
  win = new BrowserWindow({
    width: WIDTH, height,
    frame: false,
    transparent: !blur,
    backgroundColor: '#00000000',
    ...(blur ? { backgroundMaterial: 'acrylic' } : {}),
    resizable: false, movable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: cfg.onTop === true,
    hasShadow: false,
    show: false,
    title: 'Daily Setup',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(uiPath());
  place();
  win.once('ready-to-show', () => win.showInactive());
  // Stay put in the corner even if the display changes.
  screen.on('display-metrics-changed', place);
  // Open links (e.g. Zoom) in the normal browser, never inside the widget.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
}

function showAndFocusAdd() {
  if (!win) return;
  win.show(); win.focus();
  win.webContents.send('focus-add');
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
  tray.setToolTip('Daily Setup');
  const refresh = () => {
    const cfg = readCfg();
    const login = app.getLoginItemSettings().openAtLogin;
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show widget', click: () => { win.show(); } },
      { label: 'Open Daily Setup', click: openPlanner },
      { label: 'Quick add  (Alt+Shift+T)', click: showAndFocusAdd },
      { label: 'Refresh now', click: () => win.webContents.send('refresh') },
      { label: 'Check for updates', click: updateAndReload },
      { type: 'separator' },
      { label: 'Keep above other windows', type: 'checkbox', checked: cfg.onTop === true, click: (i) => { writeCfg({ ...readCfg(), onTop: i.checked }); win.setAlwaysOnTop(i.checked); } },
      { label: 'Frosted blur (Windows 11, restarts)', type: 'checkbox', checked: cfg.blur === true, click: (i) => { writeCfg({ ...readCfg(), blur: i.checked }); app.relaunch(); app.exit(0); } },
      { label: 'Start with Windows', type: 'checkbox', checked: login, click: (i) => { app.setLoginItemSettings({ openAtLogin: i.checked }); refresh(); } },
      { label: 'Settings…', click: () => { win.show(); win.webContents.send('open-settings'); } },
      { type: 'separator' },
      { label: 'Quit', click: () => app.exit(0) }
    ]));
  };
  refresh();
  tray.on('click', () => { if (win.isVisible()) win.hide(); else win.show(); });
}

ipcMain.handle('cfg:get', () => { const c = readCfg(); return { owner: c.owner || '', repo: c.repo || '', branch: c.branch || 'main', hasToken: !!c.token, hubUrl: c.hubUrl || '', hasHub: !!(c.hubUrl && c.hubKey), webUrl: WEB_URL }; });
ipcMain.handle('cfg:set', (_e, c) => {
  const cur = readCfg(); const next = { ...cur };
  if (c.owner !== undefined) { next.owner = c.owner; next.repo = c.repo; next.branch = c.branch || 'main'; }
  if (c.token) next.token = c.token;
  if (c.hubUrl !== undefined) next.hubUrl = String(c.hubUrl).trim();
  if (c.hubKey) next.hubKey = String(c.hubKey).trim();
  writeCfg(next); setTimeout(updateAndReload, 3000); return true;
});
// The Google Sheet hub. The key stays in this process; the screen only asks for documents.
ipcMain.handle('hub', async (_e, req) => {
  const c = readCfg();
  if (!c.hubUrl || !c.hubKey) return { ok: false, error: 'not-configured' };
  if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(c.hubUrl)) return { ok: false, error: 'bad-url' };
  try {
    let r;
    if (req.op === 'put') {
      r = await fetch(c.hubUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ k: c.hubKey, op: 'put', by: 'windows', docs: req.docs || [] }), redirect: 'follow' });
    } else {
      const q = new URLSearchParams({ k: c.hubKey, op: req.op || 'get', paths: (req.paths || []).join(','), prefix: req.prefix || '' });
      r = await fetch(c.hubUrl + (c.hubUrl.includes('?') ? '&' : '?') + q.toString(), { redirect: 'follow' });
    }
    const text = await r.text();
    try { return JSON.parse(text); } catch { return { ok: false, error: 'HTTP ' + r.status + (text.trim().startsWith('<') ? ' (not the Web app URL, or not deployed for Anyone)' : '') }; }
  } catch (err) { return { ok: false, error: 'offline' }; }
});
// Check-in pop-ups: bring the widget forward, wider, above other windows, until dismissed.
ipcMain.on('popup', (_e, on) => {
  if (!win) return;
  popupOn = !!on; width = popupOn ? POPUP_WIDTH : WIDTH;
  if (popupOn) { win.setAlwaysOnTop(true, 'floating'); place(); win.show(); win.focus(); }
  else { win.setAlwaysOnTop(readCfg().onTop === true); place(); }
});
// The token never leaves the main process except as an Authorization header built here.
ipcMain.handle('gh', async (_e, { method, apiPath, body, etag }) => {
  const c = readCfg();
  if (!c.token || !c.owner || !c.repo) return { status: 0, error: 'not-configured' };
  const url = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}${apiPath ? '/' + apiPath : ''}`;
  const headers = { 'Accept': 'application/vnd.github+json', 'Authorization': `Bearer ${c.token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'today-widget' };
  if (etag) headers['If-None-Match'] = etag;
  if (body) headers['Content-Type'] = 'application/json';
  try {
    const r = await fetch(url, { method: method || 'GET', headers, body: body ? JSON.stringify(body) : undefined });
    const text = r.status === 304 ? '' : await r.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
    return { status: r.status, etag: r.headers.get('etag'), json };
  } catch (err) { return { status: 0, error: String(err) }; }
});
// Open the full Daily Setup (web app) in its own normal, resizable window.
function openPlanner() {
  if (plannerWin && !plannerWin.isDestroyed()) { plannerWin.show(); plannerWin.focus(); return; }
  const c = readCfg();
  plannerWin = new BrowserWindow({
    width: 1000, height: 860, minWidth: 360, minHeight: 460, title: 'Daily Setup', autoHideMenuBar: true,
    backgroundColor: '#111114', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'persist:dailysetup' }
  });
  const hash = c.hubUrl && c.hubKey ? '#hub=' + encodeURIComponent(c.hubUrl) + '&k=' + encodeURIComponent(c.hubKey) : '';
  plannerWin.loadURL(WEB_URL + hash);
  plannerWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  plannerWin.on('closed', () => { plannerWin = null; win && win.webContents.send('refresh'); });
}
ipcMain.on('open-planner', openPlanner);
ipcMain.on('resize', (_e, h) => { height = Math.max(160, Math.min(760, h)); place(); });
ipcMain.on('hide', () => win && win.hide());

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.hans.todaywidget');
  createWindow();
  buildTray();
  globalShortcut.register('Alt+Shift+T', showAndFocusAdd);
  setTimeout(updateAndReload, 4000);
  setInterval(updateAndReload, 30 * 60 * 1000);
  if (!readCfg().askedLogin) { app.setLoginItemSettings({ openAtLogin: true }); writeCfg({ ...readCfg(), askedLogin: true }); }
});
app.on('second-instance', showAndFocusAdd);
app.on('window-all-closed', (e) => e.preventDefault());
app.on('will-quit', () => globalShortcut.unregisterAll());
