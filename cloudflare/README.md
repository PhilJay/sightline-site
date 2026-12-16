# Cloudflare Worker for sightlinemac.com

GitHub Pages serves the site as static files and can't change response headers. A few agent readiness checks (is-agentic.com) need the server to negotiate content, so this Worker sits in front of GitHub Pages and adds:

- **Markdown on the home page:** a request with `Accept: text/markdown` for `/` gets `/llms.txt` with `Content-Type: text/markdown` and `Vary: Accept`. Browsers still get the HTML page.
- **Markdown 404s:** a missing page requested as Markdown gets status 404 with a short Markdown body that links to the docs, llms.txt and the sitemap.
- **JSON 404s:** a missing page requested as JSON gets status 404 with an RFC 9457 `application/problem+json` body.
- `Vary: Accept` on every HTML response.

Everything else passes through unchanged. The folder is not deployed with the site.

## Setup (Cloudflare free plan)

1. Create a Cloudflare account and add the site `sightlinemac.com` on the Free plan. Check that the imported DNS records match the current ones at Namecheap: the four GitHub Pages A records 185.199.108.153, 185.199.109.153, 185.199.110.153 and 185.199.111.153, plus any www, MX or TXT records. Set the A records to Proxied.
2. At Namecheap, under Domain > Nameservers, choose Custom DNS and enter the two nameservers Cloudflare shows. Wait until Cloudflare says the site is active.
3. In Cloudflare, SSL/TLS > Overview: set the mode to **Full**. Keep Enforce HTTPS on in the GitHub Pages settings.
4. Workers & Pages > Create > Worker: name it `sightline-site`, replace the code with `worker.js` and deploy.
5. In the Worker, Settings > Domains & Routes > Add route: `sightlinemac.com/*` with the zone sightlinemac.com.

The Workers free plan allows 100,000 requests a day.

## Check it

```sh
curl -sS -i -H 'Accept: text/markdown' https://sightlinemac.com/          # 200, text/markdown, Vary: Accept
curl -sS -i -H 'Accept: text/html' https://sightlinemac.com/ | head -20    # 200, text/html, Vary: Accept
curl -sS -i -H 'Accept: text/markdown' https://sightlinemac.com/nothing-here  # 404, text/markdown body
curl -sS -i -H 'Accept: application/json' https://sightlinemac.com/nothing-here  # 404, application/problem+json
```

Then rescan at https://is-agentic.com/scan/sightlinemac.com.
