#!/usr/bin/env node
// today-sync: a tiny local MCP server (stdio) that lets the Today planner artifact,
// running in the Claude desktop app, read and write the private "today-widget" GitHub repo
// that the Windows and iPhone widgets use. No dependencies; needs Node 18+.
//
// It reuses the Windows widget's own settings (owner, repo, branch, token) from
//   %APPDATA%\Today Widget\config.json
// so the token is never copied anywhere else and never sent to the page.

const fs = require('fs');
const path = require('path');
const os = require('os');

const CFG_FILE = process.env.TODAY_WIDGET_CONFIG ||
  path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Today Widget', 'config.json');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cfg() {
  let c;
  try { c = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')); } catch (e) { throw new Error('Windows widget settings not found. Open the widget and connect it first.'); }
  if (!c.owner || !c.repo || !c.token) throw new Error('Windows widget is not connected to GitHub yet (owner, repo or token missing).');
  return { owner: c.owner, repo: c.repo, branch: c.branch || 'main', token: c.token };
}

async function gh(method, p, body) {
  const c = cfg();
  const url = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${p}` +
    (method === 'GET' ? `?ref=${encodeURIComponent(c.branch)}` : '');
  const r = await fetch(url, {
    method,
    headers: { 'Accept': 'application/vnd.github+json', 'Authorization': `Bearer ${c.token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'today-sync', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify({ ...body, branch: c.branch }) : undefined
  });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: r.status, json };
}

async function readJson(p) {
  const r = await gh('GET', p);
  if (r.status === 404) return { data: null, sha: null };
  if (r.status !== 200) throw new Error(`GitHub ${r.status} reading ${p}` + (r.status === 401 ? ': token expired or wrong' : ''));
  return { data: JSON.parse(Buffer.from(r.json.content, 'base64').toString('utf8')), sha: r.json.sha };
}

const stable = v => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
  : JSON.stringify(v === undefined ? null : v);

// Write a JSON file. With expectSha (a string, or null for "must not exist yet") the write only
// lands if the file has not changed since it was read; otherwise it reports a conflict.
async function writeJson(p, data, message, expectSha) {
  let sha;
  if (expectSha === undefined) {
    const cur = await readJson(p);
    if (cur.data !== null && stable(cur.data) === stable(data)) return { path: p, status: 'unchanged' };
    sha = cur.sha;
  } else sha = expectSha;
  const body = { message, content: Buffer.from(JSON.stringify(data, null, 2) + '\n', 'utf8').toString('base64') };
  if (sha) body.sha = sha;
  const r = await gh('PUT', p, body);
  if (r.status === 200 || r.status === 201) return { path: p, status: 'written', sha: r.json.content.sha };
  if (r.status === 409 || r.status === 422) return { path: p, status: 'conflict' };
  throw new Error(`GitHub ${r.status} writing ${p}` + (r.json && r.json.message ? ': ' + r.json.message : ''));
}

const TOOLS = [
  {
    name: 'get_remote',
    description: "Read one day's plan, the day's ticks/notes and the projects list from the today-widget repo.",
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['date'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
    async run({ date }) {
      if (!DATE_RE.test(date || '')) throw new Error('date must be YYYY-MM-DD');
      const [day, checks, projects] = await Promise.all([readJson(`data/days/${date}.json`), readJson(`data/checks/${date}.json`), readJson('data/projects.json')]);
      return { date, day: day.data, checks: checks.data, checksSha: checks.sha, projects: projects.data };
    }
  },
  {
    name: 'put_remote',
    description: "Write the planner's day plan, merged ticks/notes and projects list to the today-widget repo, so the widgets see them. Files that did not change are not rewritten.",
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        day: { type: 'object', description: 'The day plan (tasks, brief, evening).' },
        checks: { type: 'object', description: 'Ticks, extra tasks, notes and closedAt for the day.' },
        checksSha: { type: ['string', 'null'], description: 'The checks sha from get_remote; the write is refused as a conflict if the file changed since.' },
        projects: { type: 'object', description: '{ projects: [...] }' }
      },
      required: ['date'], additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run({ date, day, checks, checksSha, projects }) {
      if (!DATE_RE.test(date || '')) throw new Error('date must be YYYY-MM-DD');
      const out = [];
      if (checks) out.push(await writeJson(`data/checks/${date}.json`, checks, `planner: update ${date}`, checksSha === undefined ? undefined : checksSha));
      if (day) out.push(await writeJson(`data/days/${date}.json`, day, `planner: day plan ${date}`));
      if (projects) out.push(await writeJson('data/projects.json', projects, 'planner: projects'));
      return { results: out, conflict: out.some(x => x.status === 'conflict') };
    }
  }
];

/* ---------- minimal MCP over stdio (newline-delimited JSON-RPC 2.0) ---------- */
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
async function handle(msg) {
  const { id, method, params } = msg;
  const reply = result => id !== undefined && send({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => id !== undefined && send({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') return reply({ protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'today-sync', version: '1.0.0' } });
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
    if (method === 'tools/call') {
      const t = TOOLS.find(x => x.name === (params && params.name));
      if (!t) return fail(-32602, 'Unknown tool');
      try {
        const out = await t.run((params && params.arguments) || {});
        return reply({ content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: String(e.message || e) }], isError: true });
      }
    }
    if (method && method.startsWith('notifications/')) return;
    fail(-32601, 'Method not found');
  } catch (e) { fail(-32603, String(e.message || e)); }
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    handle(msg);
  }
});
process.stdin.on('end', () => process.exit(0));
