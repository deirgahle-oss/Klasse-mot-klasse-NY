import assert from 'node:assert/strict';
import test from 'node:test';
import { VIDEO_MAX_SIZE, VIDEO_PART_SIZE, videoRange } from '../lib/video.mjs';

test('store videoer leveres i avgrensede byteintervaller', () => {
 assert.deepEqual(videoRange('bytes=0-',VIDEO_MAX_SIZE),{start:0,end:VIDEO_PART_SIZE-1});
 assert.deepEqual(videoRange('bytes=2097148-2097155',VIDEO_MAX_SIZE),{start:2097148,end:2097155});
 assert.deepEqual(videoRange('bytes=-20',VIDEO_MAX_SIZE),{start:VIDEO_MAX_SIZE-20,end:VIDEO_MAX_SIZE-1});
});

test('ugyldige videoforespørsler avvises', () => {
 assert.equal(videoRange('bytes=500000000-',VIDEO_MAX_SIZE),null);
 assert.equal(videoRange('bytes=4-2',VIDEO_MAX_SIZE),null);
 assert.equal(videoRange('bytes=0-1,10-20',VIDEO_MAX_SIZE),null);
 assert.deepEqual(videoRange(null,20),{start:0,end:19});
});
