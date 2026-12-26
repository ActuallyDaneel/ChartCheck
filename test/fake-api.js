// A local stand-in for the Claude API and OpenRouter, which also serves the pretend page and its images.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

/** `replies` maps a piece of post text to the canned review for it. */
export function fakeApi({ page, replies }) {
  const images = {};
  const seen = { triage: 0, critique: 0, badAuth: 0, models: new Set() };
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (images[pathname]) return res.writeHead(200, { 'content-type': 'image/png' }).end(images[pathname]);
    if (pathname === '/feed') return res.writeHead(200, { 'content-type': 'text/html' }).end(await readFile(page));
    const viaOpenRouter = pathname === '/openrouter/v1/messages';
    if (!viaOpenRouter && pathname !== '/claude/v1/messages') return res.writeHead(404).end();

    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (req.headers.authorization !== (viaOpenRouter ? 'Bearer sk-or-test' : 'Bearer sk-ant-test')) { seen.badAuth++; return res.writeHead(401, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"authentication_error","message":"no"}}'); }
    seen.models.add(body.model);
    // Like the real services: each rejects the other's model names and extras.
    if (viaOpenRouter ? !body.model.startsWith('anthropic/') || body.fallbacks : body.model.includes('/') || body.provider) {
      return res.writeHead(400, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"invalid_request_error","message":"wrong service"}}');
    }
    const [image, text] = body.messages[0].content;

    if (!body.stream) {
      seen.triage++;
      const [w, h] = jpegSize(Buffer.from(image.source.data, 'base64'));
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message(body.model, JSON.stringify({ kind: w === h ? 'not_chart' : 'chart' }))));
    }
    seen.critique++;
    seen.lastReview = { png: Buffer.from(image.source.data, 'base64'), text: text.text };
    const reply = Object.entries(replies).find(([post]) => text.text.includes(post))[1];
    await new Promise((r) => setTimeout(r, 600));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (data) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
    send({ type: 'message_start', message: { ...message(body.model, ''), content: [], stop_reason: null } });
    send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify(reply) } });
    send({ type: 'content_block_stop', index: 0 });
    send({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
    send({ type: 'message_stop' });
    res.end();
  });
  return { server, images, seen };
}

const message = (model, text) => ({ id: 'msg_test', type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });

function jpegSize(b) {
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  }
}
