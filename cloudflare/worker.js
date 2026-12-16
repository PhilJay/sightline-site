// Cloudflare Worker in front of GitHub Pages for sightlinemac.com.
// GitHub Pages can't negotiate content or set headers, so this adds three things and passes everything else through:
// 1. Accept: text/markdown on the home page returns llms.txt as text/markdown, with Vary: Accept.
// 2. A missing page requested as Markdown gets a 404 with a short Markdown body.
// 3. A missing page requested as JSON gets a 404 with an RFC 9457 problem+json body.
// See cloudflare/README.md for setup.

const SITE = 'https://sightlinemac.com';
const HOME_MARKDOWN = '/llms.txt';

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

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const markdown = prefers(request, 'text/markdown');
    const json = !markdown && (prefers(request, 'application/json') || prefers(request, 'application/problem+json'));
    const home = url.pathname === '/' || url.pathname === '/index.html';

    if (markdown && home && (request.method === 'GET' || request.method === 'HEAD')) {
      const source = await fetch(new URL(HOME_MARKDOWN, url), { cf: { cacheTtl: 600 } });
      if (source.ok) {
        return reply(request, await source.text(), 200, 'text/markdown; charset=utf-8', { Link: '<' + SITE + '/>; rel="canonical"' });
      }
    }

    const response = await fetch(request);

    if (response.status === 404 && markdown) {
      return reply(request, NOT_FOUND_MARKDOWN, 404, 'text/markdown; charset=utf-8');
    }
    if (response.status === 404 && json) {
      const problem = {
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        code: 'not_found',
        detail: 'There is no page or file at ' + url.pathname + ' on sightlinemac.com.',
        instance: url.pathname,
        hint: 'See ' + SITE + '/llms.txt for every page, or ' + SITE + '/openapi.json for the files agents can fetch.',
      };
      return reply(request, JSON.stringify(problem, null, 2) + '\n', 404, 'application/problem+json');
    }

    const contentType = response.headers.get('Content-Type') || '';
    if (!contentType.startsWith('text/html')) return response;
    const out = new Response(response.body, response);
    withVary(out.headers);
    return out;
  },
};
