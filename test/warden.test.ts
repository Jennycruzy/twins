import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowed } from '../src/warden/warden.ts';
const u = (p: string) => new URL(p, 'http://w');
test('warden allows only room operations', () => {
  assert.ok(allowed('POST', u('/v1/sprites/twins-room/checkpoints/v12/restore')).ok);
  assert.ok(allowed('POST', u('/v1/sprites/twins-room-2/policy/network')).ok);
  assert.ok(allowed('POST', u('/v1/sprites/twins-room/exec?cmd=curl&cmd=-s&cmd=http://127.0.0.1:7070/look')).ok);
  assert.ok(allowed('GET', u('/v1/sprites/twins-room/fs/read?path=/tmp/twins-room/x/capture.jsonl')).ok);
  assert.equal(allowed('POST', u('/v1/sprites/twins-home/exec?cmd=curl&cmd=http://127.0.0.1:7070/x')).ok, false);
  assert.equal(allowed('POST', u('/v1/sprites/twins-room/exec?cmd=sh&cmd=-c&cmd=id')).ok, false);
  assert.equal(allowed('POST', u('/v1/sprites/twins-room/exec?cmd=curl&cmd=https://evil.example/')).ok, false);
  assert.equal(allowed('POST', u('/v1/sprites/twins-room/exec?cmd=curl&cmd=-o&cmd=/x&cmd=http://127.0.0.1:7070/x')).ok, false);
  assert.equal(allowed('GET', u('/v1/sprites/twins-room/fs/read?path=/home/sprite/.ssh/id')).ok, false);
  assert.equal(allowed('GET', u('/v1/sprites/twins-room/fs/read?path=/tmp/twins-room/../../etc/passwd')).ok, false);
  assert.equal(allowed('DELETE', u('/v1/sprites/twins-room')).ok, false);
  assert.equal(allowed('POST', u('/v1/sprites')).ok, false);
  assert.equal(allowed('GET', u('/v1/oauth/connections')).ok, false);
});
