/**
 * Lets the unchanged Vercel functions in /api run on Cloudflare Workers.
 * Turns a Fetch Request into the (req, res) pair they expect, and what they send into a Response.
 */

const NO_BODY = new Set([101, 204, 205, 304]);

/** Vercel's rules: JSON is parsed, forms become an object, text stays text. */
async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type === 'application/json') {
    const text = await request.text();
    return text ? JSON.parse(text) : {};
  }
  if (type === 'application/x-www-form-urlencoded') {
    return Object.fromEntries(new URLSearchParams(await request.text()));
  }
  if (type === 'text/plain') return request.text();
  return undefined;
}

/** A name used more than once becomes a list, as on Vercel. */
function readQuery(searchParams) {
  const query = {};
  for (const key of new Set(searchParams.keys())) {
    const all = searchParams.getAll(key);
    query[key] = all.length > 1 ? all : all[0];
  }
  return query;
}

export async function runVercelHandler(handler, request, url) {
  let body;
  try {
    body = await readBody(request);
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers: { ...Object.fromEntries(request.headers), host: url.host },
    query: readQuery(url.searchParams),
    body,
  };

  const headers = new Headers();
  let status = 200;
  let payload = null;
  let sent = false;

  const finish = (value) => {
    if (!sent) {
      sent = true;
      payload = value ?? null;
    }
    return res;
  };
  const res = {
    get headersSent() {
      return sent;
    },
    get statusCode() {
      return status;
    },
    set statusCode(code) {
      status = code;
    },
    status(code) {
      status = code;
      return res;
    },
    setHeader(name, value) {
      headers.delete(name);
      for (const v of [value].flat()) headers.append(name, String(v));
      return res;
    },
    getHeader: (name) => headers.get(name) ?? undefined,
    json(value) {
      if (!headers.has('content-type')) headers.set('content-type', 'application/json; charset=utf-8');
      return finish(JSON.stringify(value));
    },
    send(value) {
      const isObject = value && typeof value === 'object' && !ArrayBuffer.isView(value);
      return isObject ? res.json(value) : finish(value);
    },
    end: finish,
  };

  try {
    await handler(req, res);
  } catch (err) {
    console.error(`${url.pathname} failed:`, err);
    if (!sent) {
      return Response.json(
        { error: err?.message || 'An unexpected server error occurred.' },
        { status: Number(err?.statusCode) || 500 },
      );
    }
  }
  if (!sent) return Response.json({ error: 'The server sent no answer.' }, { status: 500 });
  return new Response(NO_BODY.has(status) ? null : payload, { status, headers });
}
