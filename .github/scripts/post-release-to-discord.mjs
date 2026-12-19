// Posts the notes of one GitHub release to Discord through a webhook.
// Input comes from environment variables only. The webhook URL is never printed.
//   DISCORD_WEBHOOK_URL  required, from the repository secret
//   DISCORD_THREAD_ID    optional, posts into this thread or forum post
//   RELEASE_NAME         release title, for example "v9.7.0 - Display Options and GridShift Lite"
//   RELEASE_TAG          release tag, used when the title is empty
//   RELEASE_BODY         release notes (Markdown)
//   DRY_RUN              "true" prints the messages and posts nothing

const LIMIT = 1900; // Discord allows 2000 characters in one message.

export function buildText({ name, tag, body }) {
  const title = (name || tag || 'New release').trim();
  let text = (body || '').replace(/\r\n/g, '\n').trim();
  // Issue numbers mean nothing in a Discord post, so they are noise.
  text = text.replace(/ ?\((?:`?#\d+`?(?:,\s*)?)+\)/g, '');
  // Use the title as a heading unless the notes already start with one.
  if (!/^#{1,3} /.test(text)) text = `## GridShift ${title}\n\n${text}`;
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
  const text = buildText({ name: process.env.RELEASE_NAME, tag: process.env.RELEASE_TAG, body: process.env.RELEASE_BODY });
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
