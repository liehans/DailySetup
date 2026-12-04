// Daily Setup — iPhone widget for Scriptable (https://scriptable.app)
// Home screen (small / medium / large) and lock screen widgets.
// Tap the widget to open the interactive list: tick, move to another day, cancel, add tasks (#vpc files one), notes, close the day.
// Data lives in your Daily Setup hub (a private Google Sheet), the same one the Windows widget, the web app and Claude's scheduled tasks use.

const WEB_URL = 'https://liehans.github.io/DailySetup/';
const K_URL = 'dailysetup_hub_url', K_KEY = 'dailysetup_hub_key';

const ACC = new Color('#ff6b4d');
const INK = Color.white();
const MUTE = new Color('#ffffff', 0.6);
const FAINT = new Color('#ffffff', 0.16);

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const today = ymd(now);
const empty = () => ({ done: {}, extra: [], notes: '', closedAt: null, moved: {}, dropped: {} });
const norm = c => { const o = Object.assign(empty(), c || {}); o.done = Object.assign({}, o.done); o.moved = Object.assign({}, o.moved); o.dropped = Object.assign({}, o.dropped); o.extra = Array.isArray(o.extra) ? o.extra : []; return o; };
const shiftDay = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };
const dayLabel = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };

/* ---------- setup ---------- */
function configured() { return Keychain.contains(K_URL) && Keychain.contains(K_KEY); }
async function setup() {
  const a = new Alert();
  a.title = 'Connect Daily Setup';
  a.message = 'Paste the Web app URL and the key from your Daily Setup Google Sheet ("setup" tab). They are stored in this iPhone\x27s Keychain.';
  a.addTextField('https://script.google.com/macros/s/…/exec', Keychain.contains(K_URL) ? Keychain.get(K_URL) : '');
  a.addSecureTextField('Key', '');
  a.addAction('Save');
  a.addCancelAction('Cancel');
  if (await a.presentAlert() === -1) return false;
  const u = a.textFieldValue(0).trim(), k = a.textFieldValue(1).trim();
  if (u) Keychain.set(K_URL, u);
  if (k) Keychain.set(K_KEY, k);
  return configured();
}

/* ---------- the Daily Setup hub (Google Sheet web app) ---------- */
async function hub(body) {
  let r;
  if (body.op === 'put') {
    r = new Request(Keychain.get(K_URL));
    r.method = 'POST';
    r.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
    r.body = JSON.stringify(Object.assign({}, body, { k: Keychain.get(K_KEY), by: 'iphone' }));
  } else {
    r = new Request(Keychain.get(K_URL) + '?k=' + encodeURIComponent(Keychain.get(K_KEY)) + '&op=' + body.op + '&paths=' + encodeURIComponent((body.paths || []).join(',')));
  }
  try { return await r.loadJSON(); } catch (e) { return { ok: false, error: 'Offline' }; }
}
async function load(paths) {
  const j = await hub({ op: 'get', paths });
  if (!j || !j.ok) return { error: j && j.error === 'bad-key' ? 'Key not accepted' : 'Cannot reach the hub', docs: {} };
  return { docs: j.docs || {} };
}
// Apply a change to one document on top of the latest copy, retrying on a conflict.
async function change(path, fn) {
  for (let i = 0; i < 4; i++) {
    const cur = await load([path]);
    if (cur.error) break;
    const d = cur.docs[path];
    const next = norm(d ? d.data : null);
    fn(next);
    const j = await hub({ op: 'put', docs: [{ path, data: next, rev: d ? d.rev : 0 }] });
    const res = j && j.results && j.results[0];
    if (j && j.ok && res && res.ok) return next;
    if (!(res && res.conflict)) break;
  }
  const a = new Alert(); a.title = 'Could not save'; a.message = 'Check the connection and try again.'; a.addAction('OK'); await a.present();
  return null;
}

/* ---------- data ---------- */
async function fetchAll() {
  const r = await load(['days/' + today, 'checks/' + today, 'config/projects']);
  const g = p => (r.docs[p] && r.docs[p].data) || null;
  const pj = g('config/projects');
  return { day: g('days/' + today), chk: norm(g('checks/' + today)), projects: (pj && pj.projects) || [], error: r.error };
}
function taskList(s) {
  const base = (s.day && Array.isArray(s.day.tasks)) ? s.day.tasks : [];
  return [
    ...base.map(t => Object.assign({}, t, { done: !!(s.chk.done || {})[t.id] })),
    ...(s.chk.extra || []).map(t => Object.assign({}, t, { done: !!t.done, extra: true }))
  ].map(t => Object.assign(t, { moved: s.chk.moved[t.id] || '', dropped: !!s.chk.dropped[t.id] }));
}
const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
function nextEvent(s) {
  const sc = (s.day && s.day.brief && Array.isArray(s.day.brief.schedule)) ? s.day.brief.schedule : [];
  const mins = now.getHours() * 60 + now.getMinutes();
  return sc.map(e => Object.assign({}, e, { m: toMin(e.time) })).filter(e => e.m !== null && e.m + 30 >= mins).sort((a, b) => a.m - b.m)[0] || null;
}
const evTitle = e => e.focus ? 'Focus · ' + String(e.title || '').replace(/^focus\s*[:·-]\s*/i, '') : e.title;
const live = t => !t.moved && !t.dropped;
const openSorted = ts => ts.filter(t => live(t) && !t.done).sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0));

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
  const ts = taskList(s).filter(live), open = openSorted(ts), n = ts.length - open.length, nx = nextEvent(s);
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
    const all = taskList(s), ts = all.filter(live), open = openSorted(ts), done = ts.filter(t => t.done), gone = all.filter(t => !live(t)), nx = nextEvent(s);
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
    const P = 'checks/' + today;
    const pick = async (title, msg, opts) => { const a = new Alert(); a.title = title; if (msg) a.message = msg; opts.forEach(o => a.addAction(o)); a.addCancelAction('Back'); return await a.presentSheet(); };
    const moveTo = async (t, day) => {
      const copy = { id: 'm-' + t.id.replace(/^m-/, ''), text: t.text, done: false, source: 'carry', from: today };
      ['project', 'detail', 'important'].forEach(k => { if (t[k]) copy[k] = t[k]; });
      const other = await change('checks/' + day, k => { if (!k.extra.some(x => x.id === copy.id)) k.extra.push(copy); });
      if (!other) return;
      const next = await change(P, k => { k.moved[t.id] = day; delete k.dropped[t.id]; });
      if (next) { s.chk = next; render(); table.reload(); }
    };
    const undo = async t => {
      if (t.moved) await change('checks/' + t.moved, k => { k.extra = k.extra.filter(x => x.id !== 'm-' + t.id.replace(/^m-/, '')); });
      const next = await change(P, k => { delete k.moved[t.id]; delete k.dropped[t.id]; });
      if (next) { s.chk = next; render(); table.reload(); }
    };
    const setDone = async (t, on) => {
      const next = await change(P, k => {
        if (t.extra) k.extra = k.extra.map(x => x.id === t.id ? Object.assign({}, x, { done: on }) : x);
        else { if (on) k.done[t.id] = true; else delete k.done[t.id]; }
      });
      if (next) { s.chk = next; render(); table.reload(); }
    };
    for (const t of [...open, ...done, ...gone]) {
      const r = new UITableRow(); r.height = 50; r.dismissOnSelect = false;
      const mark = t.dropped ? '✕' : t.moved ? '→' : t.done ? '✓' : '○';
      const sub = t.dropped ? 'Cancelled' : t.moved ? 'Moved to ' + dayLabel(t.moved) : [pname(t.project), t.detail].filter(Boolean).join(' · ');
      const c = r.addText(`${mark}  ${t.text}`, sub);
      c.titleColor = (t.done || !live(t)) ? Color.gray() : (t.important ? ACC : Color.dynamic(Color.black(), Color.white()));
      r.onSelect = async () => {
        if (!live(t)) { if (await pick(t.text, sub, ['Undo']) === 0) await undo(t); return; }
        const i = await pick(t.text, sub, [t.done ? 'Mark as not done' : 'Done', 'Move to tomorrow', 'Move to another day…', 'Cancel this task']);
        if (i === 0) await setDone(t, !t.done);
        else if (i === 1) await moveTo(t, shiftDay(today, 1));
        else if (i === 2) {
          const days = [2, 3, 4, 5, 6, 7].map(n => shiftDay(today, n));
          const j = await pick('Move to…', t.text, [...days.map(dayLabel), 'Pick a date…']);
          if (j >= 0 && j < days.length) await moveTo(t, days[j]);
          else if (j === days.length) { const dp = new DatePicker(); dp.minimumDate = new Date(Date.now() + 864e5); try { await moveTo(t, ymd(await dp.pickDate())); } catch (e) {} }
        } else if (i === 3) {
          const next = await change(P, k => { k.dropped[t.id] = true; delete k.moved[t.id]; });
          if (next) { s.chk = next; render(); table.reload(); }
        }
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
      const next = await change(P, k => { k.extra = [...k.extra, t]; });
      if (next) { s.chk = next; render(); table.reload(); }
    });
    action('✎  Add a note', async () => {
      const a = new Alert(); a.title = 'Note'; a.message = s.chk.notes ? 'Current notes:\n' + s.chk.notes : 'Findings, problems, promises… any language.';
      a.addTextField('Write a note', ''); a.addAction('Save'); a.addCancelAction('Cancel');
      if (await a.presentAlert() === -1) return;
      const line = a.textFieldValue(0).trim(); if (!line) return;
      const next = await change(P, k => { k.notes = (k.notes ? k.notes + '\n' : '') + line; });
      if (next) { s.chk = next; render(); table.reload(); }
    });
    action(s.chk.closedAt ? '☾  Reopen the day' : '☾  Close the day', async () => {
      const v = s.chk.closedAt ? null : new Date().toISOString();
      const next = await change(P, k => { k.closedAt = v; });
      if (next) { s.chk = next; render(); table.reload(); }
    });
    action('Open Daily Setup', () => Safari.open(WEB_URL), Color.gray());
    action('Connection settings', async () => { if (await setup()) { s = await fetchAll(); render(); table.reload(); } }, Color.gray());
  };
  render();
  await table.present(false);
}

/* ---------- main ---------- */
if (config.runsInWidget) {
  if (!configured()) {
    const w = new ListWidget(); bg(w); txt(w, 'Daily Setup', Font.boldSystemFont(16)); txt(w, 'Tap to connect', Font.systemFont(12), MUTE);
    w.url = URLScheme.forRunningScript(); Script.setWidget(w);
  } else Script.setWidget(await buildWidget(await fetchAll()));
} else {
  if (configured() || await setup()) await showApp();
}
Script.complete();
