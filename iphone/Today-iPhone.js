// Today — iPhone widget for Scriptable (https://scriptable.app)
// Home screen (small / medium / large) and lock screen widgets.
// Tap the widget to open the interactive list: tick tasks, add tasks (#vpc files one), notes, close the day.
// Data lives in your private GitHub repo "today-widget", the same one the Windows widget and Claude's scheduled tasks use.

const REPO = 'today-widget';
const BRANCH = 'main';
const PLANNER_URL = 'https://claude.ai/artifact/HGQdrwkGdgDDhJ3HRcgra1';
const K_OWNER = 'today_gh_owner', K_TOKEN = 'today_gh_token';

const ACC = new Color('#ff6b4d');
const INK = Color.white();
const MUTE = new Color('#ffffff', 0.6);
const FAINT = new Color('#ffffff', 0.16);

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const today = ymd(now);
const empty = () => ({ done: {}, extra: [], notes: '', closedAt: null });

/* ---------- setup ---------- */
function configured() { return Keychain.contains(K_OWNER) && Keychain.contains(K_TOKEN); }
async function setup() {
  const a = new Alert();
  a.title = 'Connect Today';
  a.message = 'Your GitHub username, and a fine-grained token that can read and write Contents of the today-widget repo only. The token is stored in this iPhone\'s Keychain.';
  a.addTextField('GitHub username', Keychain.contains(K_OWNER) ? Keychain.get(K_OWNER) : '');
  a.addSecureTextField('Token (github_pat_…)', '');
  a.addAction('Save');
  a.addCancelAction('Cancel');
  if (await a.presentAlert() === -1) return false;
  const o = a.textFieldValue(0).trim(), t = a.textFieldValue(1).trim();
  if (o) Keychain.set(K_OWNER, o);
  if (t) Keychain.set(K_TOKEN, t);
  return configured();
}

/* ---------- GitHub ---------- */
const url = p => `https://api.github.com/repos/${encodeURIComponent(Keychain.get(K_OWNER))}/${REPO}/contents/${p}`;
const headers = () => ({ 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + Keychain.get(K_TOKEN), 'X-GitHub-Api-Version': '2022-11-28' });
async function load(path) {
  const r = new Request(url(path) + '?ref=' + BRANCH);
  r.headers = headers();
  let j = null;
  try { j = await r.loadJSON(); } catch (e) { return { data: null, sha: null, error: 'Offline' }; }
  const s = r.response.statusCode;
  if (s === 404) return { data: null, sha: null };
  if (s !== 200) return { data: null, sha: null, error: s === 401 ? 'Token not accepted' : 'GitHub ' + s };
  return { data: JSON.parse(Data.fromBase64String(j.content.replace(/\s/g, '')).toRawString()), sha: j.sha };
}
async function put(path, data, sha) {
  const r = new Request(url(path));
  r.method = 'PUT';
  r.headers = Object.assign(headers(), { 'Content-Type': 'application/json' });
  const body = { message: 'iphone: update ' + today, content: Data.fromString(JSON.stringify(data, null, 2)).toBase64String(), branch: BRANCH };
  if (sha) body.sha = sha;
  r.body = JSON.stringify(body);
  let j = null;
  try { j = await r.loadJSON(); } catch (e) { return { status: 0 }; }
  return { status: r.response.statusCode, sha: j && j.content ? j.content.sha : null };
}
// Apply a change to today's checks on top of the latest copy, retrying once on a conflict.
async function change(fn) {
  const path = `data/checks/${today}.json`;
  for (let i = 0; i < 3; i++) {
    const cur = await load(path);
    const next = Object.assign(empty(), cur.data || {});
    fn(next);
    const r = await put(path, next, cur.sha);
    if (r.status === 200 || r.status === 201) return next;
    if (r.status !== 409 && r.status !== 422) break;
  }
  const a = new Alert(); a.title = 'Could not save'; a.message = 'Check the connection and try again.'; a.addAction('OK'); await a.present();
  return null;
}

/* ---------- data ---------- */
async function fetchAll() {
  const [d, c, p] = await Promise.all([load(`data/days/${today}.json`), load(`data/checks/${today}.json`), load('data/projects.json')]);
  return { day: d.data, chk: Object.assign(empty(), c.data || {}), projects: (p.data && p.data.projects) || [], error: d.error || c.error || p.error };
}
function taskList(s) {
  const base = (s.day && Array.isArray(s.day.tasks)) ? s.day.tasks : [];
  return [
    ...base.map(t => Object.assign({}, t, { done: !!(s.chk.done || {})[t.id] })),
    ...(s.chk.extra || []).map(t => Object.assign({}, t, { done: !!t.done, extra: true }))
  ];
}
const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
function nextEvent(s) {
  const sc = (s.day && s.day.brief && Array.isArray(s.day.brief.schedule)) ? s.day.brief.schedule : [];
  const mins = now.getHours() * 60 + now.getMinutes();
  return sc.map(e => Object.assign({}, e, { m: toMin(e.time) })).filter(e => e.m !== null && e.m + 30 >= mins).sort((a, b) => a.m - b.m)[0] || null;
}
const evTitle = e => e.focus ? 'Focus · ' + String(e.title || '').replace(/^focus\s*[:·-]\s*/i, '') : e.title;
const openSorted = ts => ts.filter(t => !t.done).sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0));

/* ---------- drawing ---------- */
function ring(done, total, size) {
  const dc = new DrawContext();
  dc.size = new Size(size, size); dc.opaque = false; dc.respectScreenScale = true;
  const c = size / 2, r = size / 2 - 5, w = 5;
  const arc = (from, to, color) => {
    const pts = [];
    for (let a = from; a <= to; a += 0.05) pts.push(new Point(c + r * Math.cos(a), c + r * Math.sin(a)));
    if (pts.length < 2) return;
    const p = new Path(); p.addLines(pts);
    dc.addPath(p); dc.setStrokeColor(color); dc.setLineWidth(w); dc.strokePath();
  };
  arc(0, Math.PI * 2 + 0.05, FAINT);
  if (total && done) arc(-Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * done / total, ACC);
  dc.setTextAlignedCenter(); dc.setFont(Font.semiboldSystemFont(size * 0.26)); dc.setTextColor(INK);
  dc.drawTextInRect(`${done}/${total}`, new Rect(0, c - size * 0.17, size, size * 0.34));
  return dc.getImage();
}
function bg(w) {
  const g = new LinearGradient();
  g.colors = [new Color('#26262e'), new Color('#121216')];
  g.locations = [0, 1];
  w.backgroundGradient = g;
}
function txt(stack, s, font, color, lines) {
  const t = stack.addText(s); t.font = font; t.textColor = color || INK; if (lines) t.lineLimit = lines; return t;
}

/* ---------- widgets ---------- */
async function buildWidget(s) {
  const fam = config.widgetFamily || 'medium';
  const ts = taskList(s), open = openSorted(ts), n = ts.length - open.length, nx = nextEvent(s);
  const w = new ListWidget();
  w.url = URLScheme.forRunningScript();
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);

  if (fam.startsWith('accessory')) {
    if (fam === 'accessoryCircular') { w.addImage(ring(n, ts.length, 60)); return w; }
    txt(w, `${n}/${ts.length} done`, Font.semiboldSystemFont(13));
    const first = nx ? `${nx.time} ${evTitle(nx)}` : (open[0] ? open[0].text : 'All clear');
    txt(w, first, Font.systemFont(12), null, 2);
    return w;
  }

  bg(w);
  w.setPadding(14, 14, 14, 14);
  const head = w.addStack(); head.centerAlignContent();
  const hl = head.addStack(); hl.layoutVertically();
  txt(hl, now.toLocaleDateString('en-GB', { weekday: 'long' }), Font.semiboldSystemFont(fam === 'small' ? 15 : 17));
  txt(hl, now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), Font.mediumSystemFont(12), MUTE);
  head.addSpacer();
  const img = head.addImage(ring(n, ts.length, 80)); img.imageSize = new Size(fam === 'small' ? 38 : 42, fam === 'small' ? 38 : 42);
  w.addSpacer(fam === 'small' ? 6 : 8);

  if (s.error && !s.day) { txt(w, s.error, Font.systemFont(12), MUTE, 2); w.addSpacer(); return w; }

  if (nx && fam !== 'small') {
    const ev = w.addStack(); ev.backgroundColor = new Color('#ffffff', 0.08); ev.cornerRadius = 11; ev.setPadding(6, 9, 6, 9); ev.centerAlignContent();
    const tt = txt(ev, nx.time || '', Font.semiboldMonospacedSystemFont(12), ACC); ev.addSpacer(8);
    txt(ev, evTitle(nx), Font.mediumSystemFont(12), INK, 1); ev.addSpacer();
    w.addSpacer(6);
  }

  const max = fam === 'small' ? 3 : fam === 'medium' ? (nx ? 3 : 4) : (nx ? 8 : 9);
  if (!ts.length) txt(w, 'Nothing yet. Tap to add.', Font.systemFont(12), MUTE);
  else if (!open.length) txt(w, `All ${ts.length} done. Nice work.`, Font.systemFont(12), MUTE);
  for (const t of open.slice(0, max)) {
    const r = w.addStack(); r.centerAlignContent();
    const dot = r.addText(t.important ? '●' : '○'); dot.font = Font.systemFont(fam === 'small' ? 9 : 10); dot.textColor = t.important ? ACC : MUTE;
    r.addSpacer(6);
    txt(r, t.text, Font.systemFont(fam === 'small' ? 12 : 13), INK, 1);
    w.addSpacer(fam === 'large' ? 5 : 3);
  }
  if (open.length > max) txt(w, `+${open.length - max} more`, Font.systemFont(11), MUTE);
  w.addSpacer();
  return w;
}

/* ---------- interactive list (tap the widget) ---------- */
async function showApp() {
  let s = await fetchAll();
  const table = new UITable(); table.showSeparators = true;
  const pname = id => (s.projects.find(p => p.id === id) || {}).name || '';
  const render = () => {
    table.removeAllRows();
    const ts = taskList(s), open = openSorted(ts), done = ts.filter(t => t.done), nx = nextEvent(s);
    const h = new UITableRow(); h.isHeader = true; h.height = 60;
    const hc = h.addText(now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), `${done.length} of ${ts.length} done${s.chk.closedAt ? ' · day closed' : ''}`);
    hc.titleFont = Font.boldSystemFont(20); hc.subtitleColor = Color.gray();
    table.addRow(h);
    if (nx) {
      const r = new UITableRow(); r.height = 52;
      const c = r.addText(`${nx.time} · ${evTitle(nx)}`, nx.place || (nx.link ? 'Tap to join' : '')); c.titleColor = ACC;
      if (nx.link && /^https:\/\//.test(nx.link)) { r.dismissOnSelect = false; r.onSelect = () => Safari.open(nx.link); }
      table.addRow(r);
    }
    for (const t of [...open, ...done]) {
      const r = new UITableRow(); r.height = 50; r.dismissOnSelect = false;
      const c = r.addText(`${t.done ? '✓' : '○'}  ${t.text}`, [pname(t.project), t.detail].filter(Boolean).join(' · '));
      c.titleColor = t.done ? Color.gray() : (t.important ? ACC : Color.dynamic(Color.black(), Color.white()));
      r.onSelect = async () => {
        const on = !t.done;
        const next = await change(k => {
          if (t.extra) k.extra = (k.extra || []).map(x => x.id === t.id ? Object.assign({}, x, { done: on }) : x);
          else { k.done = Object.assign({}, k.done || {}); if (on) k.done[t.id] = true; else delete k.done[t.id]; }
        });
        if (next) { s.chk = next; render(); table.reload(); }
      };
      table.addRow(r);
    }
    const action = (label, fn, color) => { const r = new UITableRow(); r.height = 48; r.dismissOnSelect = false; const c = r.addText(label); c.titleColor = color || ACC; r.onSelect = fn; table.addRow(r); };
    action('+  Add a task', async () => {
      const a = new Alert(); a.title = 'Add a task'; a.message = 'Any language. Add #vpc, #ppidk, #church… to file it under a project.';
      a.addTextField('e.g. call Prof. Viroon about root test #vpc', ''); a.addAction('Add'); a.addCancelAction('Cancel');
      if (await a.presentAlert() === -1) return;
      let text = a.textFieldValue(0).trim(), proj = '';
      text = text.replace(/(^|\s)#([\w-]+)/g, (m, sp, tag) => { const k = tag.toLowerCase().replace(/[^a-z0-9]/g, ''); const hit = s.projects.find(p => !p.archived && (p.id === tag.toLowerCase() || p.name.toLowerCase().replace(/[^a-z0-9]+/g, '').startsWith(k))); if (hit && !proj) { proj = hit.id; return sp; } return m; }).trim();
      if (!text) return;
      const t = { id: 'i' + Date.now().toString(36), text, done: false }; if (proj) t.project = proj;
      const next = await change(k => { k.extra = [...(k.extra || []), t]; });
      if (next) { s.chk = next; render(); table.reload(); }
    });
    action('✎  Add a note', async () => {
      const a = new Alert(); a.title = 'Note'; a.message = s.chk.notes ? 'Current notes:\n' + s.chk.notes : 'Findings, problems, promises… any language.';
      a.addTextField('Write a note', ''); a.addAction('Save'); a.addCancelAction('Cancel');
      if (await a.presentAlert() === -1) return;
      const line = a.textFieldValue(0).trim(); if (!line) return;
      const next = await change(k => { k.notes = (k.notes ? k.notes + '\n' : '') + line; });
      if (next) { s.chk = next; render(); table.reload(); }
    });
    action(s.chk.closedAt ? '☾  Reopen the day' : '☾  Close the day', async () => {
      const v = s.chk.closedAt ? null : new Date().toISOString();
      const next = await change(k => { k.closedAt = v; });
      if (next) { s.chk = next; render(); table.reload(); }
    });
    action('Open the full planner', () => Safari.open(PLANNER_URL), Color.gray());
    action('Connection settings', async () => { if (await setup()) { s = await fetchAll(); render(); table.reload(); } }, Color.gray());
  };
  render();
  await table.present(false);
}

/* ---------- main ---------- */
if (config.runsInWidget) {
  if (!configured()) {
    const w = new ListWidget(); bg(w); txt(w, 'Today', Font.boldSystemFont(16)); txt(w, 'Tap to connect', Font.systemFont(12), MUTE);
    w.url = URLScheme.forRunningScript(); Script.setWidget(w);
  } else Script.setWidget(await buildWidget(await fetchAll()));
} else {
  if (configured() || await setup()) await showApp();
}
Script.complete();
