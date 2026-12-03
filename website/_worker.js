const GITHUB_REPO = 'zhangxq0606-ctrl/PostInX';
const ALLOWED_PATH =
  /^\/dl\/(v\d+\.\d+\.\d+)\/(postinx-(?:win-x64|macos-arm64)\.zip|SHA256SUMS\.txt)$/;

function contentTypeFor(file) {
  if (file === 'SHA256SUMS.txt') return 'text/plain; charset=utf-8';
  return 'application/zip';
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/dl/')) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    const match = url.pathname.match(ALLOWED_PATH);
    if (!match) {
      return new Response('Not Found', { status: 404 });
    }

    const [, tag, file] = match;
    const upstreamUrl = `https://github.com/${GITHUB_REPO}/releases/download/${tag}/${file}`;
    const headers = new Headers({ 'User-Agent': 'PostInX-Pages-Download/1.0' });
    const range = request.headers.get('range');
    if (range) headers.set('Range', range);

    let upstream;
    try {
      upstream = await fetch(upstreamUrl, {
        method: request.method,
        headers,
        redirect: 'follow',
        cf: {
          cacheEverything: !range,
          cacheTtlByStatus: { '200-299': 86400, '404': 60 },
        },
      });
    } catch {
      return new Response('Upstream download unavailable', {
        status: 502,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (!upstream.ok && upstream.status !== 206) {
      return new Response(
        upstream.status === 404 ? 'Release asset not found' : 'Upstream error',
        {
          status: upstream.status === 404 ? 404 : 502,
          headers: { 'Cache-Control': 'no-store' },
        },
      );
    }

    const resHeaders = new Headers();
    for (const key of ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
      const value = upstream.headers.get(key);
      if (value) resHeaders.set(key, value);
    }
    resHeaders.set('Content-Type', contentTypeFor(file));
    resHeaders.set('Content-Disposition', `attachment; filename="${file}"`);
    resHeaders.set('Cache-Control', 'public, max-age=86400');

    return new Response(request.method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      headers: resHeaders,
    });
  },
};
