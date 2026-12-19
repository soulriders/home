'use strict';

const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const prefix = '/api/cesium-ion';
const google = 'https://tile.googleapis.com';
const root = '/v1/3dtiles/root.json';
const endpoint = 'https://api.cesium.com/v1/assets/2275207/endpoint';
const capped = { error: { code: 'monthly_cap_reached' } };
let cached, local;

function sameOrigin(headers) {
  const site = headers['sec-fetch-site'];
  const expected = 'https://' + headers.host;
  if (site && site !== 'same-origin') return false;
  if (headers.origin && headers.origin !== expected) return false;
  if (headers.referer) {
    try {
      if (new URL(headers.referer).origin !== expected) return false;
    } catch { return false; }
  }
  return !!(site || headers.origin || headers.referer);
}

function validChild(path) {
  return /^\/v1\/3dtiles\/(?:[A-Za-z0-9_~=+-][A-Za-z0-9_~.=+-]*\/)*[A-Za-z0-9_~=+-][A-Za-z0-9_~.=+-]*$/.test(path)
    && !path.includes('..') && !/^\/v1\/3dtiles\/root\.json/i.test(path);
}

// Count root requests, not streamed tiles. Reserve atomically across Vercel instances.
const reserve = [
  "local used = tonumber(redis.call('HGET', KEYS[1], 'used') or '0')",
  "if used >= tonumber(ARGV[1]) or redis.call('HEXISTS', KEYS[1], 'blocked') == 1 then return 0 end",
  "redis.call('HINCRBY', KEYS[1], 'used', 1)",
  "redis.call('EXPIRE', KEYS[1], 5356800)",
  "return 1"
].join('\n');

function quota(month, cap) {
  const env = process.env;
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const auth = env.UPSTASH_REDIS_REST_URL ? env.UPSTASH_REDIS_REST_TOKEN : env.KV_REST_API_TOKEN;
  const bucket = 'rcv:cesium-ion:' + month;
  if (local?.month !== month) local = { month, used: 0, blocked: false };
  const counter = local;
  async function command(...args) {
    if (!auth || new URL(url).protocol !== 'https:') throw Error('quota configuration');
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3500),
      headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(args)
    });
    if (!response.ok) throw Error('quota unavailable');
    const data = await response.json();
    if (data.error || data.result == null) throw Error('quota unavailable');
    return data.result;
  }
  return {
    async read() {
      if (!url) return counter;
      const [used, blocked] = await command('HMGET', bucket, 'used', 'blocked');
      return { used: Number(used || 0), blocked: !!blocked || counter.blocked };
    },
    async take() {
      if (counter.blocked || !cap) return false;
      if (url) return Number(await command('EVAL', reserve, 1, bucket, cap)) === 1;
      if (counter.used >= cap) return false;
      counter.used++;
      return true;
    },
    async block() {
      counter.blocked = true;
      if (url) await command('EVAL', "redis.call('HSET',KEYS[1],'blocked',1); return redis.call('EXPIRE',KEYS[1],5356800)", 1, bucket);
    },
    get blocked() { return counter.blocked; }
  };
}

async function upstream(url, headers) {
  const response = await fetch(url, {
    headers, cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(12000)
  });
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(Error('provider'), { status: response.status });
  }
  return response;
}

async function resolveKey(token) {
  const response = await upstream(endpoint, { Authorization: 'Bearer ' + token });
  const data = await response.json();
  const address = new URL(data.options?.url || data.url);
  const key = address.searchParams.get('key') || data.options?.key;
  if (address.origin !== google || address.pathname !== root || !key || typeof key !== 'string') {
    throw Error('unexpected endpoint');
  }
  return key;
}

function googleKey(token) {
  if (cached?.token !== token || cached.until <= Date.now()) {
    const result = resolveKey(token);
    cached = { token, result, until: Date.now() + 300000 };
    result.catch(() => { if (cached?.result === result) cached = null; });
  }
  return cached.result;
}

function rewrite(text, target, secrets) {
  const tile = JSON.parse(text, (field, value) => {
    if (/^(?:key|token|access[_-]?token|api[_-]?key|authorization)$/i.test(field)) return undefined;
    if (typeof value !== 'string') return value;
    if (/^(?:uri|url)$/i.test(field) && !value.startsWith('data:')) {
      if (value.split('?')[0].includes('..') || value.includes('\\')) throw Error('invalid path');
      const child = new URL(value, target);
      if (child.origin !== google || !validChild(child.pathname)) throw Error('invalid tile');
      const session = child.searchParams.get('session') || target.searchParams.get('session');
      return prefix + '/tile' + child.pathname + (session ? '?session=' + encodeURIComponent(session) : '');
    }
    return value.replace(/[?&](?:key|access_token|token|api_key)=[^&#\s]*/gi, '');
  });
  let json = JSON.stringify(tile);
  for (const secret of secrets) json = json.replaceAll(secret, '[redacted]');
  return json;
}

// Preserve tile size and mask credentials even when a match crosses network chunks.
function maskStream(secrets) {
  const patterns = secrets.map(s => Buffer.from(s));
  const overlap = Math.max(...patterns.map(p => p.length)) - 1;
  let tail = Buffer.alloc(0);
  return new Transform({
    transform(chunk, encoding, done) {
      const buf = Buffer.concat([tail, chunk]);
      const end = Math.max(0, buf.length - overlap);
      for (const p of patterns) {
        for (let i = buf.indexOf(p); i >= 0 && i < end; i = buf.indexOf(p, i + p.length)) {
          buf.fill(0, i, i + p.length);
        }
      }
      tail = Buffer.from(buf.subarray(end));
      done(null, buf.subarray(0, end));
    },
    flush(done) { done(null, tail); }
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const send = (status, data) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(typeof data === 'string' ? data : JSON.stringify(data));
  };
  const fail = (status, code) => send(status, { error: { code } });
  if (req.method !== 'GET') return fail(405, 'method_not_allowed');

  const [path] = req.url.split('?');
  const params = new URLSearchParams(req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '');
  const route = path.startsWith(prefix + '/') ? path.slice(prefix.length + 1) : params.get('route') || req.query?.route;
  const status = route === 'status', isRoot = route === 'root';
  const tile = typeof route === 'string' && route.startsWith('tile/') ? route.slice(4) : '';
  if ((!isRoot && !status && !validChild(tile)) || params.getAll('route').length > 1 ||
      params.getAll('session').length > 1 || [...params.keys()].some(k => k !== 'route' && !(tile && k === 'session'))) {
    return fail(400, 'invalid_tile');
  }
  if (!status && !sameOrigin(req.headers)) return fail(403, 'invalid_origin');
  const token = process.env.CESIUM_ION_TOKEN?.trim();
  const month = new Date().toISOString().slice(0, 7);
  const limit = Number(process.env.CESIUM_ION_MONTHLY_CAP || 900);
  const monthlyCap = Number.isSafeInteger(limit) && limit >= 0 ? limit : 0;
  const budget = quota(month, monthlyCap);
  try {
    if (status) {
      const { used, blocked } = token ? await budget.read() : { used: 0, blocked: false };
      const remaining = blocked ? 0 : Math.max(0, monthlyCap - used);
      return send(200, { configured: !!token, active: !!token && remaining > 0,
        monthlyUsed: used, monthlyCap, remaining, month });
    }
    if (!token) return fail(503, 'not_configured');
    if (budget.blocked || !monthlyCap || (isRoot && !await budget.take())) return send(429, capped);
    const key = await googleKey(token);
    const target = new URL(isRoot ? root : tile, google);
    target.searchParams.set('key', key);
    if (params.has('session')) target.searchParams.set('session', params.get('session'));
    const response = await upstream(target);
    const secrets = [...new Set([token, key].flatMap(v => [v, encodeURIComponent(v), new URLSearchParams({v}).toString().slice(2)]))]
      .sort((a, b) => b.length - a.length);
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (isRoot || tile.endsWith('.json') || type === 'application/json') {
      return send(200, rewrite(await response.text(), target, secrets));
    }
    res.setHeader('Content-Type', type === 'model/gltf-binary' ? type : 'application/octet-stream');
    await pipeline(Readable.fromWeb(response.body), maskStream(secrets), res);
  } catch (err) {
    if (res.headersSent || res.destroyed) return;
    if ([402, 403, 429].includes(err.status)) {
      await budget.block().catch(() => {});
      return send(429, capped);
    }
    if (err.status === 401) cached = null;
    return fail(err.status === 404 ? 404 : 502, 'tile_service_failed');
  }
};
