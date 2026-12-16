// Cloudflare Worker in front of GitHub Pages for sightlinemac.com.
// GitHub Pages can't negotiate content or set headers, so this adds these and passes everything else through:
// 1. Accept: text/markdown on the home page returns llms.txt as text/markdown, with Vary: Accept.
// 2. A missing page requested as Markdown gets a 404 with a short Markdown body.
// 3. A missing page or file requested as JSON, or any missing path under /api/, gets a 404 with an
//    RFC 9457 problem+json body. Other methods than GET and HEAD get a 405 problem+json body.
// 4. JSON files and JSON errors carry RateLimit headers.
// 5. /.well-known/api-catalog is served as application/linkset+json (GitHub Pages sends octet-stream).
// See cloudflare/README.md for setup.

const SITE = 'https://sightlinemac.com';
const HOME_MARKDOWN = '/llms.txt';
const API_CATALOG = '/.well-known/api-catalog';

// The files are static and public. The limit is a courtesy figure well above normal agent use.
const RATE_LIMIT = {
  'RateLimit-Policy': '"sightline-static";q=1000;w=60',
  'RateLimit': '"sightline-static";r=999;t=60',
  'RateLimit-Limit': '1000',
  'RateLimit-Remaining': '999',
  'RateLimit-Reset': '60',
};

const NOT_FOUND_MARKDOWN = [
  '# Page not found',
  '',
  'There is no page at this address on sightlinemac.com. It may have moved.',
  '',
  '- [Home](' + SITE + '/)',
  '- [Docs](' + SITE + '/docs/)',
  '- [llms.txt](' + SITE + '/llms.txt): a summary of Sightline with links to every page',
  '- [Sitemap](' + SITE + '/sitemap.xml)',
  '',
].join('\n');

// Quality of a media type in the Accept header, 0 when it isn't listed. Wildcards don't count.
function quality(accept, type) {
  for (const part of accept.split(',')) {
    const [media, ...params] = part.trim().toLowerCase().split(';').map((s) => s.trim());
    if (media !== type) continue;
    const q = params.find((p) => p.startsWith('q='));
    return q ? Number.parseFloat(q.slice(2)) || 0 : 1;
  }
  return 0;
}

function prefers(request, type) {
  const accept = request.headers.get('Accept') || '';
  const q = quality(accept, type);
  return q > 0 && q >= quality(accept, 'text/html');
}

function withVary(headers) {
  const vary = headers.get('Vary');
  if (!vary) headers.set('Vary', 'Accept');
  else if (!vary.split(',').some((v) => v.trim().toLowerCase() === 'accept')) headers.set('Vary', vary + ', Accept');
  return headers;
}

function reply(request, body, status, type, extra = {}) {
  const headers = withVary(new Headers({ 'Content-Type': type, 'Cache-Control': 'max-age=600', ...extra }));
  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}

function problem(request, status, code, title, detail, pathname, resolution) {
  const body = { type: 'about:blank', title, status, detail, instance: pathname, code, resolution };
  return reply(request, JSON.stringify(body, null, 2) + '\n', status, 'application/problem+json', RATE_LIMIT);
}

const isJsonType = (type) => /^application\/(json|problem\+json|linkset\+json|.*\+json)/.test(type);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const markdown = prefers(request, 'text/markdown');
    const json = !markdown && (prefers(request, 'application/json') || prefers(request, 'application/problem+json'));
    const apiPath = pathname === '/api' || pathname.startsWith('/api/');
    const home = pathname === '/' || pathname === '/index.html';
    const readable = request.method === 'GET' || request.method === 'HEAD';

    if (!readable && (json || apiPath)) {
      return problem(request, 405, 'method_not_allowed', 'Method Not Allowed',
        request.method + ' is not supported. The files on sightlinemac.com are read-only.', pathname,
        'Use GET or HEAD. See ' + SITE + '/openapi.json for the files agents can fetch.');
    }

    if (markdown && home && readable) {
      const source = await fetch(new URL(HOME_MARKDOWN, url), { cf: { cacheTtl: 600 } });
      if (source.ok) {
        return reply(request, await source.text(), 200, 'text/markdown; charset=utf-8', { Link: '<' + SITE + '/>; rel="canonical"' });
      }
    }

    const response = await fetch(request);

    if (response.status === 404 && markdown) {
      return reply(request, NOT_FOUND_MARKDOWN, 404, 'text/markdown; charset=utf-8');
    }
    if (response.status === 404 && (json || apiPath)) {
      return problem(request, 404, 'not_found', 'Not Found',
        'There is no page or file at ' + pathname + ' on sightlinemac.com.', pathname,
        'Check the path. See ' + SITE + '/openapi.json for the files agents can fetch, or ' + SITE + '/llms.txt for every page.');
    }

    const contentType = response.headers.get('Content-Type') || '';
    if (pathname === API_CATALOG && response.ok) {
      const out = new Response(response.body, response);
      out.headers.set('Content-Type', 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"');
      for (const [k, v] of Object.entries(RATE_LIMIT)) out.headers.set(k, v);
      return out;
    }
    if (response.ok && (isJsonType(contentType) || apiPath)) {
      const out = new Response(response.body, response);
      for (const [k, v] of Object.entries(RATE_LIMIT)) out.headers.set(k, v);
      return out;
    }
    if (!contentType.startsWith('text/html')) return response;
    const out = new Response(response.body, response);
    withVary(out.headers);
    return out;
  },
};
