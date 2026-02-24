const express = require('express');
const fetch = require('node-fetch');
const cheerio = require('cheerio');
const urlModule = require('url');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(cors());
app.use(express.static('Public'));
// Support all HTTP methods and forward headers/cookies
app.all('/proxy', async (req, res) => {
  const url = req.query.url;
  if (!url) {
    return res.status(400).send('Missing url parameter');
  }
  try {
    if (!/^https?:\/\//i.test(url)) {
      return res.status(400).send('Invalid URL');
    }
    // Forward headers (except host, referer, origin)
    const headers = { ...req.headers };
    delete headers.host;
    delete headers.referer;
    delete headers.origin;
    headers['user-agent'] = headers['user-agent'] || 'Mozilla/5.0';

    // Forward cookies
    if (req.headers.cookie) {
      headers.cookie = req.headers.cookie;
    }

    // Prepare fetch options
    const fetchOptions = {
      method: req.method,
      headers,
      redirect: 'manual',
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      fetchOptions.body = req;
    }

    const response = await fetch(url, fetchOptions);

    // Forward response headers (except some hop-by-hop headers)
    for (const [key, value] of response.headers.entries()) {
      if (!['transfer-encoding', 'content-encoding', 'content-length', 'connection'].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    }

    const contentType = response.headers.get('content-type') || 'text/html';
    res.set('Content-Type', contentType);

    if (contentType.includes('text/html')) {
      const html = await response.text();
      const $ = cheerio.load(html);
      const baseUrl = url;
      // Helper to rewrite URLs
      function rewrite(src) {
        if (!src) return src;
        // Absolute URLs
        if (/^https?:\/\//i.test(src)) {
          return `/proxy?url=${encodeURIComponent(src)}`;
        }
        // Protocol-relative URLs
        if (/^\/\//.test(src)) {
          return `/proxy?url=${encodeURIComponent('http:' + src)}`;
        }
        // Root-relative URLs
        if (src[0] === '/') {
          const parsed = urlModule.parse(baseUrl);
          return `/proxy?url=${encodeURIComponent(parsed.protocol + '//' + parsed.host + src)}`;
        }
        // Relative URLs
        return `/proxy?url=${encodeURIComponent(urlModule.resolve(baseUrl, src))}`;
      }

      // Rewrite src/href for common tags and more
      const tagsAndAttrs = [
        ['img', 'src'],
        ['script', 'src'],
        ['iframe', 'src'],
        ['audio', 'src'],
        ['video', 'src'],
        ['source', 'src'],
        ['embed', 'src'],
        ['track', 'src'],
        ['link', 'href'],
        ['a', 'href'],
        ['form', 'action']
      ];
      tagsAndAttrs.forEach(([tag, attr]) => {
        $(tag).each((_, el) => {
          const val = $(el).attr(attr);
          if (val && (attr !== 'href' || !val.startsWith('#'))) {
            $(el).attr(attr, rewrite(val));
          }
        });
      });

      // Rewrite URLs in inline style attributes
      $('[style]').each((_, el) => {
        let style = $(el).attr('style');
        if (style) {
          style = style.replace(/url\(([^)]+)\)/g, (match, urlStr) => {
            const cleanUrl = urlStr.replace(/["']/g, '');
            return `url(${rewrite(cleanUrl)})`;
          });
          $(el).attr('style', style);
        }
      });

      // Rewrite URLs in <style> tags
      $('style').each((_, el) => {
        let style = $(el).html();
        if (style) {
          style = style.replace(/url\(([^)]+)\)/g, (match, urlStr) => {
            const cleanUrl = urlStr.replace(/["']/g, '');
            return `url(${rewrite(cleanUrl)})`;
          });
          $(el).html(style);
        }
      });

      res.send($.html());
    } else if (contentType.includes('text/css')) {
      // For CSS, rewrite url() references
      let css = await response.text();
      css = css.replace(/url\(([^)]+)\)/g, (match, urlStr) => {
        const cleanUrl = urlStr.replace(/["']/g, '');
        return `url(${rewrite(cleanUrl)})`;
      });
      res.set('Content-Type', 'text/css');
      res.send(css);
    } else {
      // For non-HTML, just stream
      response.body.pipe(res);
    }
  } catch (err) {
    res.status(500).send('Error fetching URL');
  }
});

app.listen(PORT, () => {
  console.log(`Proxy server running on port ${PORT}`);
});
