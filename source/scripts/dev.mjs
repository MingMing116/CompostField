import http from 'node:http';
import app from '../dist/server/index.js';

const arg = process.argv.indexOf('--port');
const port = Number(arg >= 0 ? process.argv[arg+1] : process.env.PORT || 4173);
http.createServer(async (incoming,outgoing) => {
  try {
    const request = new Request(new URL(incoming.url, 'http://localhost:'+port), {
      method:incoming.method,headers:incoming.headers
    });
    const response = await app.fetch(request);
    outgoing.writeHead(response.status,Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500,{'Content-Type':'text/plain; charset=utf-8'});
    outgoing.end('페이지를 열 수 없습니다.');
  }
}).listen(port,'0.0.0.0',()=>console.log('Preview on port '+port));
