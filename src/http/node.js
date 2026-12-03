function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function requestHeaders(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers || {})) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, String(item));
    } else {
      headers.set(name, String(value));
    }
  }
  return headers;
}

/**
 * Convert a Node IncomingMessage into a Web Request.
 */
export async function toWebRequest(req, { maxBodyBytes = 1_000_000 } = {}) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const protocol = forwardedProto || (req.socket?.encrypted ? 'https' : 'http');
  const host = req.headers.host || 'localhost';
  const url = new URL(req.url || '/', `${protocol}://${host}`);
  const method = String(req.method || 'GET').toUpperCase();
  const headers = requestHeaders(req);
  let body;
  if (method !== 'GET' && method !== 'HEAD') {
    const buffer = await readBody(req, maxBodyBytes);
    body = buffer.length ? buffer : undefined;
  }
  return new Request(url, { method, headers, body });
}

/**
 * Write a Web Response to a Node ServerResponse.
 */
export async function sendWebResponse(res, response) {
  res.statusCode = response.status;
  for (const [name, value] of response.headers.entries()) {
    if (name.toLowerCase() === 'set-cookie') continue;
    res.setHeader(name, value);
  }
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  if (cookies.length) res.setHeader('Set-Cookie', cookies);
  const body = Buffer.from(await response.arrayBuffer());
  res.end(body);
}

/**
 * Minimal adapter for a plain node:http server:
 *
 *   http.createServer(createNodeHandler(handler)).listen(3000);
 */
export function createNodeHandler(handler, options = {}) {
  return async function nodeHandler(req, res) {
    try {
      const request = await toWebRequest(req, options);
      const response = await handler(request);
      await sendWebResponse(res, response);
    } catch (error) {
      res.statusCode = error.message === 'Request body is too large.' ? 413 : 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({
        error: {
          code: res.statusCode === 413 ? 'PAYLOAD_TOO_LARGE' : 'INTERNAL_ERROR',
          message: res.statusCode === 413 ? 'Request body is too large.' : 'The request could not be completed.'
        }
      }));
    }
  };
}
