import assert from 'node:assert/strict';
import test from 'node:test';
import {handleRequest} from '../worker/server.mjs';

const assets = {'/index.html': {type:'text/html; charset=utf-8', body:'퇴비 비교실'}};
const request = (path, method = 'GET') =>
  handleRequest(new Request(new URL(path, 'https://example.invalid'), {method}), assets);

test('GET and HEAD serve the same static page headers', async () => {
  for (const path of ['/', '/index.html']) {
    const get = request(path);
    const head = request(path, 'HEAD');
    assert.equal(get.status, 200);
    assert.equal(head.status, 200);
    assert.deepEqual([...head.headers], [...get.headers]);
    assert.equal(await get.text(), '퇴비 비교실');
    assert.equal(await head.text(), '');
  }
});

test('the former administrative pages and APIs no longer exist', () => {
  for (const path of ['/admin', '/admin/', '/admin.html', '/admin.js', '/admin.css',
    '/api/settings', '/api/admin/settings']) {
    for (const method of ['GET', 'HEAD', 'PUT']) {
      assert.equal(request(path, method).status, 404);
    }
  }
});

test('the site accepts only read operations on published assets', () => {
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const response = request('/', method);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('Allow'), 'GET, HEAD');
  }
});
