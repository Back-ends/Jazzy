const express = require('express');
const fetch = require('node-fetch');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static('Public'));

// Proxy endpoint
app.get('/proxy', async (req, res) => {
  const url = req.query.url;
  if (!url) {
    return res.status(400).send('Missing url parameter');
  }
  try {
    // Only allow http/https URLs
    if (!/^https?:\/\//i.test(url)) {
      return res.status(400).send('Invalid URL');
    }
    const response = await fetch(url, { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0' } });
    const contentType = response.headers.get('content-type') || 'text/html';
    res.set('Content-Type', contentType);
    response.body.pipe(res);
  } catch (err) {
    res.status(500).send('Error fetching URL');
  }
});

app.listen(PORT, () => {
  console.log(`Proxy server running on port ${PORT}`);
});
