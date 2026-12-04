/**
 * Daily Setup hub: a small private web API over the "docs" tab of this Google Sheet.
 * Every device (Windows widget, iPhone widget, web app) and every scheduled task reads and
 * writes the same rows, so a change made anywhere shows up everywhere.
 *
 * Each row is one document:  path | json | updatedMs | rev | by
 *   path  e.g. days/2026-12-04, checks/2026-12-04, weeks/2026-W49, weekchecks/2026-W49,
 *         config/projects, config/settings
 *   json  the document as JSON text
 *   rev   goes up by one on every write (used to detect two devices writing at once)
 *
 * One-time setup (in this Sheet: Extensions → Apps Script):
 *   1. Paste this file, save, then pick "setup" in the toolbar and press Run (allow access).
 *      It creates your private key and shows it on the "setup" tab.
 *   2. Deploy → New deployment → type "Web app" → Execute as: Me, Who has access: Anyone → Deploy.
 *      Copy the Web app URL into the "setup" tab (cell B3) and into each device's settings.
 * The key works like a password: anyone with the URL and the key can read and change your tasks.
 */
const DOCS = 'docs';
const PATH_RE = /^(days|checks|weeks|weekchecks)\/[0-9A-Za-z-]{4,20}$|^config\/(projects|settings)$/;

function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('KEY');
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
    props.setProperty('KEY', key);
  }
  const ss = SpreadsheetApp.getActive();
  const s = ss.getSheetByName('setup') || ss.insertSheet('setup');
  s.getRange('A1:B4').setValues([
    ['Daily Setup hub', 'Keep this tab private'],
    ['Key', key],
    ['Web app URL', s.getRange('B3').getValue() || '(paste the Web app URL here after Deploy)'],
    ['Status', 'Key ready ' + new Date().toISOString()]
  ]);
  docsSheet_();
}

function docsSheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(DOCS);
  if (!s) { s = ss.insertSheet(DOCS); }
  if (s.getRange('A1').getValue() !== 'path') s.getRange('A1:E1').setValues([['path', 'json', 'updatedMs', 'rev', 'by']]);
  return s;
}

function rows_(s) {
  const n = s.getLastRow();
  return n < 2 ? [] : s.getRange(2, 1, n - 1, 5).getValues();
}
function parse_(t) { try { return JSON.parse(t); } catch (e) { return null; } }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet(e) { return handle_((e && e.parameter) || {}); }
function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (x) {}
  return handle_(body);
}

function handle_(p) {
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || p.k !== key) return out_({ ok: false, error: 'bad-key' });
  const op = p.op || 'get';
  const s = docsSheet_();

  if (op === 'ping') return out_({ ok: true, now: Date.now() });

  if (op === 'get') {
    const want = String(p.paths || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 40);
    const docs = {};
    want.forEach(w => { docs[w] = null; });
    rows_(s).forEach(r => {
      if (Object.prototype.hasOwnProperty.call(docs, r[0])) docs[r[0]] = { data: parse_(r[1]), updatedMs: Number(r[2]) || 0, rev: Number(r[3]) || 0 };
    });
    return out_({ ok: true, docs: docs, now: Date.now() });
  }

  if (op === 'list') {
    const prefix = String(p.prefix || '');
    const list = rows_(s).filter(r => String(r[0]).indexOf(prefix) === 0)
      .map(r => ({ path: r[0], updatedMs: Number(r[2]) || 0, rev: Number(r[3]) || 0 }));
    return out_({ ok: true, list: list, now: Date.now() });
  }

  if (op === 'put') {
    const docs = Array.isArray(p.docs) ? p.docs.slice(0, 20) : [];
    const by = String(p.by || 'device').slice(0, 40);
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const rows = rows_(s);
      const index = {};
      rows.forEach((r, i) => { index[r[0]] = i; });
      const results = [];
      docs.forEach(d => {
        if (!d || !PATH_RE.test(String(d.path))) { results.push({ path: d && d.path, ok: false, error: 'bad-path' }); return; }
        const json = JSON.stringify(d.data === undefined ? null : d.data);
        if (json.length > 45000) { results.push({ path: d.path, ok: false, error: 'too-big' }); return; }
        const i = index[d.path];
        const curRev = i === undefined ? 0 : (Number(rows[i][3]) || 0);
        if (d.rev !== undefined && d.rev !== null && Number(d.rev) !== curRev) {
          results.push({ path: d.path, ok: false, conflict: true, rev: curRev, data: i === undefined ? null : parse_(rows[i][1]) });
          return;
        }
        const now = Date.now();
        const row = [d.path, json, now, curRev + 1, by];
        if (i === undefined) {
          s.appendRow(row);
          index[d.path] = rows.length;
          rows.push(row);
        } else {
          s.getRange(i + 2, 1, 1, 5).setValues([row]);
          rows[i] = row;
        }
        results.push({ path: d.path, ok: true, rev: curRev + 1, updatedMs: now });
      });
      return out_({ ok: true, results: results, now: Date.now() });
    } finally {
      lock.releaseLock();
    }
  }

  return out_({ ok: false, error: 'bad-op' });
}
