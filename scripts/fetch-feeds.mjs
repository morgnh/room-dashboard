// Reads the podcast feeds listed in feeds.config.json and writes site/data/feeds.json.
// Runs on GitHub every 30 minutes. If a feed can't be reached, the last good copy is kept.
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('..', import.meta.url);
const config = JSON.parse(await readFile(new URL('feeds.config.json', root), 'utf8'));
const outFile = new URL('site/data/feeds.json', root);

let previous = { podcasts: [] };
try { previous = JSON.parse(await readFile(outFile, 'utf8')); } catch { /* first run */ }

const decode = (s = '') => s
  .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
};

const seconds = (d) => {
  if (!d) return 0;
  if (/^\d+$/.test(d)) return +d;
  return d.split(':').reduce((acc, part) => acc * 60 + (+part || 0), 0);
};

async function getText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'room-dashboard feed reader (personal use)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.text();
}

// Find a show's feed link through Apple Podcasts, so a host move doesn't break it.
async function feedUrls(p) {
  const urls = p.feed ? [p.feed] : [];
  for (const id of [].concat(p.apple || [])) {
    try {
      const res = await fetch(`https://itunes.apple.com/lookup?id=${id}&entity=podcast`, { signal: AbortSignal.timeout(20000) });
      const j = await res.json();
      const url = j.results?.[0]?.feedUrl;
      if (url && !urls.includes(url)) urls.push(url);
    } catch (err) {
      console.warn(`Apple lookup for ${id} failed: ${err.message}`);
    }
  }
  return urls;
}

async function readFeed(p) {
  let lastErr = new Error('no feed link found');
  for (const url of await feedUrls(p)) {
    try {
      const xml = await getText(url);
      console.log(`${p.name}: reading ${url}`);
      return xml;
    } catch (err) {
      lastErr = new Error(`${url}: ${err.message}`);
    }
  }
  throw lastErr;
}

const podcasts = [];
for (const p of config.podcasts) {
  try {
    const xml = await readFeed(p);
    const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
    const episodes = items.map((it) => ({
      title: tag(it, 'title'),
      date: new Date(tag(it, 'pubDate')).toISOString(),
      duration: seconds(tag(it, 'itunes:duration')),
    }))
      .filter((e) => e.title && !Number.isNaN(Date.parse(e.date)))
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .slice(0, 5);
    if (!episodes.length) throw new Error('no episodes found');
    podcasts.push({ name: p.name, releaseDay: p.releaseDay, episodes });
    console.log(`${p.name}: newest is "${episodes[0].title}" (${episodes[0].date})`);
  } catch (err) {
    const old = previous.podcasts?.find((x) => x.name === p.name);
    console.warn(`${p.name}: could not read feed (${err.message}); ${old ? 'keeping last copy' : 'nothing to keep'}`);
    if (old) podcasts.push(old);
  }
}

await writeFile(outFile, JSON.stringify({ podcasts }, null, 2) + '\n');
