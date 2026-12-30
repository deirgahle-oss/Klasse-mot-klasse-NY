export const VIDEO_PART_SIZE = 2 * 1024 * 1024;
export const VIDEO_MAX_SIZE = 500_000_000;
export const VIDEO_TYPES = ['video/mp4', 'video/webm'];
export const VIDEO_PATH = /^\/api\/video\?id=([a-f0-9-]{36})$/;

export function videoRange(header, size) {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (header && (!match || (!match[1] && !match[2]))) return null;
  const suffix = match && !match[1];
  const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match?.[1] || 0);
  const requestedEnd = !suffix && match?.[2] ? Number(match[2]) : size - 1;
  if (start >= size || requestedEnd < start) return null;
  return { start, end: Math.min(requestedEnd, size - 1, start + VIDEO_PART_SIZE - 1) };
}
