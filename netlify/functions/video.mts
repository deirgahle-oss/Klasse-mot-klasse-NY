import { randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import type { Context } from '@netlify/functions';
import { confirmedOrganizerId } from '../../lib/organizer-auth.mjs';
import { VIDEO_MAX_SIZE, VIDEO_PART_SIZE, VIDEO_TYPES, videoRange } from '../../lib/video.mjs';

type Upload = { owner: string; size: number; type: string };
const store = () => getStore({ name: 'competition-video', consistency: 'strong' });
const partKey = (id: string, part: number) => `${id}/parts/${part}`;

export default async function video(req: Request, context: Context) {
  const blobs = store();
  const params = new URL(req.url).searchParams;
  const id = params.get('id');
  const part = params.get('part');
  try {
    if (id && !/^[a-f0-9-]{36}$/.test(id)) return new Response(null, { status: 404 });

    if (id && !part && ['GET', 'HEAD'].includes(req.method)) {
      const video = await blobs.get(`${id}/complete`, { type: 'json' }) as Upload | null;
      if (!video) return new Response(null, { status: 404 });
      const headers = new Headers({
        'Accept-Ranges': 'bytes',
        'Content-Type': video.type,
        'Cache-Control': 'public, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') {
        headers.set('Content-Length', String(video.size));
        return new Response(null, { headers });
      }
      const range = videoRange(req.headers.get('Range'), video.size);
      if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${video.size}` } });
      const { start, end } = range;
      const first = Math.floor(start / VIDEO_PART_SIZE);
      const last = Math.floor(end / VIDEO_PART_SIZE);
      const payload = new Uint8Array(end - start + 1);
      let offset = 0;
      for (let index = first; index <= last; index++) {
        const chunk = await blobs.get(partKey(id, index), { type: 'arrayBuffer' });
        if (!chunk) return new Response(null, { status: 503 });
        const base = index * VIDEO_PART_SIZE;
        const bytes = new Uint8Array(chunk).subarray(Math.max(0, start - base), end - base + 1);
        payload.set(bytes, offset);
        offset += bytes.length;
      }
      headers.set('Content-Length', String(payload.length));
      if (!req.headers.has('Range') && payload.length === video.size) return new Response(payload, { headers });
      headers.set('Content-Range', `bytes ${start}-${end}/${video.size}`);
      return new Response(payload, { status: 206, headers });
    }

    if (req.method !== 'POST' && req.method !== 'PUT') return new Response(null, { status: 405 });
    const owner = await confirmedOrganizerId(context);
    if (!owner) return new Response('Logg inn med en bekreftet e-postadresse.', { status: 401 });
    if (!id && req.method === 'POST') {
      const { size, type } = await req.json();
      if (!Number.isSafeInteger(size) || size < 1 || size > VIDEO_MAX_SIZE || !VIDEO_TYPES.includes(type)) {
        return new Response('Velg en MP4- eller WebM-fil på maks 500 MB.', { status: 400 });
      }
      const id = randomUUID();
      await blobs.setJSON(`${id}/upload`, { owner, size, type });
      return Response.json({ id });
    }
    const upload = id && await blobs.get(`${id}/upload`, { type: 'json' }) as Upload | null;
    if (!upload || upload.owner !== owner) return new Response(null, { status: 404 });
    const count = Math.ceil(upload.size / VIDEO_PART_SIZE);
    if (part && req.method === 'PUT') {
      const index = Number(part);
      if (!/^\d+$/.test(part) || !Number.isSafeInteger(index) || index >= count) return new Response(null, { status: 400 });
      const expected = Math.min(VIDEO_PART_SIZE, upload.size - index * VIDEO_PART_SIZE);
      const bytes = await req.arrayBuffer();
      if (bytes.byteLength !== expected) return new Response('Ufullstendig videodel.', { status: 400 });
      await blobs.set(partKey(id, index), bytes, { onlyIfNew: true });
      return new Response(null, { status: 204 });
    }
    if (!part && req.method === 'POST') {
      const { blobs: parts } = await blobs.list({ prefix: `${id}/parts/` });
      if (parts.length !== count) return new Response('Noen videodeler mangler.', { status: 409 });
      await blobs.setJSON(`${id}/complete`, upload, { onlyIfNew: true });
      return Response.json({ url: `/api/video?id=${id}` });
    }
    return new Response(null, { status: 405 });
  } catch {
    return new Response('Kunne ikke behandle videoen.', { status: 500 });
  }
}

export const config = { path: '/api/video' };
