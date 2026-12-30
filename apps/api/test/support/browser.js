import assert from 'node:assert/strict';

export const APP = 'http://localhost:3001';
let visitor = 0;

/** Someone's browser: it keeps cookies. Every request has its own address, so only the test about limits meets them. */
export function browser(server, cookies = new Map()) {
  const go = async (method, path, body, headers = {}, to = server()) => {
    const response = await fetch(to + path, {
      method,
      redirect: 'manual',
      headers: {
        origin: APP,
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        'x-forwarded-for': `10.0.${visitor >> 8}.${visitor++ & 255}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...headers
      },
      body: body instanceof Uint8Array ? body : body && JSON.stringify(body)
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split(/=(.*)/s);
      if (/max-age=0/i.test(cookie)) cookies.delete(name);
      else cookies.set(name, value);
    }
    const text = await response.text();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, json, headers: response.headers };
  };
  return {
    cookies,
    go,
    get: (path) => go('GET', path),
    auth: (path, body = {}, headers) => go('POST', `/api/auth${path}`, body, headers),
    org: (path, body = {}, headers) => go('POST', `/api/auth/organization/${path}`, body, headers)
  };
}

export const ok = (result, status = 200) => { assert.equal(result.status, status, JSON.stringify(result.json)); return result.json; };
export const refused = (result, status, code) => {
  assert.equal(result.status, status, JSON.stringify(result.json));
  if (code) assert.equal(result.json.code, code);
  return result.json;
};
