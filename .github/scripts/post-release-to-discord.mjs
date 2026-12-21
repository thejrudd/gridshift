// Posts the notes of one GitHub release to Discord through a webhook.
// Input comes from environment variables only. The webhook URL is never printed.
//   DISCORD_WEBHOOK_URL  required, from the repository secret
//   DISCORD_THREAD_ID    optional, posts into this thread or forum post
//   RELEASE_NAME         release title, for example "v9.8.1 - Dialog Press Feedback"
//   RELEASE_TAG          release tag, used when the title is empty
//   RELEASE_BODY         release notes (Markdown)
//   RELEASE_URL          optional GitHub Release URL appended at the end
//   DRY_RUN              "true" prints the messages and posts nothing

const LIMIT = 1900; // Discord allows 2000 characters in one message.

const SECTION_LABELS = new Map([
  ['new', 'New'],
  ['new features', 'New'],
  ['added', 'New'],
  ['features', 'New'],
  ['improved', 'Improved'],
  ['improvements', 'Improved'],
  ['changed', 'Improved'],
  ['changes', 'Improved'],
  ['updates', 'Improved'],
  ['enhancements', 'Improved'],
  ['fixed', 'Fixed'],
  ['bug fixes', 'Fixed'],
  ['fixes', 'Fixed'],
  ['bugs fixed', 'Fixed'],
  ['removed', 'Removed'],
]);

function extractVersion(name, tag) {
  const rawTag = (tag || '').trim();
  const rawName = (name || '').trim();
  const match = rawTag.match(/^v?\d+\.\d+\.\d+(?:[-+][^\s]+)?$/i)
    || rawName.match(/\bv?\d+\.\d+\.\d+(?:[-+][^\s]+)?\b/i);
  if (!match) return '';
  return `v${match[0].replace(/^v/i, '')}`;
}

function formatHeading({ name, tag }) {
  const rawTag = (tag || '').trim();
  const rawName = (name || '').trim();
  const version = extractVersion(rawName, rawTag);
  let title = rawName;
  if (version && title) {
    const escaped = version.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    title = title.replace(new RegExp(`^(?:GridShift\\s+)?v?${escaped}\\s*(?:[-–—:]\\s*)?`, 'i'), '').trim();
  }
  if (version && title) return `**GridShift ${version} – ${title}**`;
  if (version) return `**GridShift ${version}**`;
  return `**GridShift ${title || rawTag || 'New release'}**`;
}

function isReleaseTitleHeading(level, text, version) {
  const lower = text.toLowerCase();
  if (SECTION_LABELS.has(lower)) return false;
  if (level === 1) return true;
  if (/^gridshift\b/i.test(text)) return true;
  if (version && lower.includes(version.toLowerCase())) return true;
  return false;
}

function normalizeHeading(text) {
  const clean = text.replace(/^\*\*|\*\*$/g, '').trim();
  return SECTION_LABELS.get(clean.toLowerCase()) || clean;
}

function bulletLeadIn(line) {
  const m = line.match(/^\s*•\s+\*\*([^*]+)\*\*/);
  return m ? m[1].trim().toLowerCase() : '';
}

function formatBody(body, version) {
  let text = (body || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  // Issue numbers mean nothing in a Discord post, so they are noise.
  text = text.replace(/ ?\((?:`?#\d+`?(?:,\s*)?)+\)/g, '');

  const rawLines = text.split('\n');
  let start = 0;
  while (start < rawLines.length && !rawLines[start].trim()) start += 1;
  if (start < rawLines.length) {
    const firstHeading = rawLines[start].match(/^(#{1,3})\s+(.+)$/);
    if (firstHeading && isReleaseTitleHeading(firstHeading[1].length, firstHeading[2].trim(), version)) {
      start += 1;
      while (start < rawLines.length && !rawLines[start].trim()) start += 1;
    }
  }

  const tokens = [];
  for (let i = start; i < rawLines.length; i += 1) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      tokens.push({ kind: 'blank', text: '' });
      continue;
    }
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const rawLabel = heading[2].trim();
      const label = normalizeHeading(rawLabel);
      const isSection = SECTION_LABELS.has(rawLabel.replace(/^\*\*|\*\*$/g, '').trim().toLowerCase());
      tokens.push({ kind: 'heading', level, label, isSection, text: `**${label}**` });
      continue;
    }
    const bullet = raw.match(/^(\s*)[-*]\s+(.*)$/);
    if (bullet) {
      tokens.push({ kind: 'bullet', text: `${bullet[1]}• ${bullet[2]}` });
      continue;
    }
    tokens.push({ kind: 'text', text: raw });
  }

  // Drop redundant grouping headings.
  const kept = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.kind === 'heading') {
      // Find the next non-blank token.
      let nextIdx = i + 1;
      while (nextIdx < tokens.length && tokens[nextIdx].kind === 'blank') nextIdx += 1;
      const next = tokens[nextIdx];
      // Drop if the next heading repeats the same normalized label.
      if (next && next.kind === 'heading' && next.label.toLowerCase() === tok.label.toLowerCase()) {
        continue;
      }
      // Drop a sub-heading that only repeats the label of the single bullet under it.
      if (!tok.isSection && tok.level >= 3 && next && next.kind === 'bullet') {
        let count = 0;
        for (let j = nextIdx; j < tokens.length && tokens[j].kind !== 'heading'; j += 1) {
          if (tokens[j].kind === 'bullet' || tokens[j].kind === 'text') count += 1;
        }
        const lead = bulletLeadIn(next.text);
        const labelLower = tok.label.toLowerCase();
        if (count === 1 && lead && (lead.includes(labelLower) || labelLower.includes(lead))) {
          continue;
        }
      }
    }
    kept.push(tok);
  }

  const out = [];
  for (const tok of kept) {
    if (tok.kind === 'blank') {
      if (out.length === 0) continue;
      const prev = out[out.length - 1];
      if (prev.kind === 'blank' || prev.kind === 'heading') continue;
      out.push(tok);
      continue;
    }
    if (tok.kind === 'heading') {
      if (out.length > 0 && out[out.length - 1].kind !== 'blank') {
        if (tok.isSection || out[out.length - 1].kind !== 'heading') {
          out.push({ kind: 'blank', text: '' });
        }
      }
      out.push(tok);
      continue;
    }
    out.push(tok);
  }

  while (out.length > 0 && out[out.length - 1].kind === 'blank') out.pop();
  return out.map((t) => t.text).join('\n');
}

export function buildText({ name, tag, body, url }) {
  const version = extractVersion(name, tag);
  const heading = formatHeading({ name, tag });
  const formattedBody = formatBody(body, version);
  const releaseUrl = (url || '').trim();

  const parts = [heading];
  if (formattedBody) parts.push(formattedBody);
  let text = parts.join('\n\n').trim();
  if (releaseUrl && !text.includes(releaseUrl)) {
    text = `${text}\n\n${releaseUrl}`;
  }
  return text.trim();
}

export function splitText(text, limit = LIMIT) {
  const chunks = [];
  let current = '';
  const push = () => { if (current.trim()) chunks.push(current.trimEnd()); current = ''; };
  for (const line of text.split('\n')) {
    let rest = line;
    while (rest.length > limit) {
      push();
      const cut = rest.lastIndexOf(' ', limit) > 0 ? rest.lastIndexOf(' ', limit) : limit;
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    if (current.length + rest.length + 1 > limit) push();
    current += (current ? '\n' : '') + rest;
  }
  push();
  return chunks;
}

async function main() {
  const text = buildText({
    name: process.env.RELEASE_NAME,
    tag: process.env.RELEASE_TAG,
    body: process.env.RELEASE_BODY,
    url: process.env.RELEASE_URL,
  });
  const chunks = splitText(text);
  if (process.env.DRY_RUN === 'true') {
    chunks.forEach((chunk, i) => console.log(`--- message ${i + 1} of ${chunks.length} (${chunk.length} chars)\n${chunk}`));
    return;
  }
  const hook = process.env.DISCORD_WEBHOOK_URL;
  if (!hook) {
    console.error('::error::The DISCORD_WEBHOOK_URL secret is not set. Add it in Settings > Secrets and variables > Actions.');
    process.exit(1);
  }
  const url = new URL(hook);
  url.searchParams.set('wait', 'true');
  const thread = (process.env.DISCORD_THREAD_ID || '').trim();
  if (thread) {
    if (!/^\d+$/.test(thread)) { console.error('::error::DISCORD_THREAD_ID must be a number.'); process.exit(1); }
    url.searchParams.set('thread_id', thread);
  }
  for (const [i, content] of chunks.entries()) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // No pings: release notes must never mention @everyone, roles or users.
      body: JSON.stringify({ content, username: 'GridShift Bot', allowed_mentions: { parse: [] } }),
    });
    if (!res.ok) {
      console.error(`::error::Discord refused message ${i + 1} of ${chunks.length}: HTTP ${res.status}`);
      process.exit(1);
    }
    console.log(`Posted message ${i + 1} of ${chunks.length} (${content.length} chars).`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
