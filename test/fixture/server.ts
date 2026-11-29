// Test shops for the recorder and the agent. Not used by the product.
//  leaky.fixture.test  - cookie banner; after "Reject all" it still sends the email hash to
//                        pixel.adnet.fixture.test while typing, and the plain email to
//                        tags.leaky.fixture.test (a disguised first-party host) on submit.
//  clean.fixture.test  - same page; only posts the email to its own /subscribe on submit.
import { createServer, type Server } from 'node:http';

const page = (leaky: boolean, port: number) => `<!doctype html><html><head><meta charset="utf-8"><title>${leaky ? 'Leaky' : 'Clean'} Shop</title></head>
<body style="font-family:sans-serif">
<h1>${leaky ? 'Leaky' : 'Clean'} Shop</h1><p>Fine things for your home.</p>
<div id="cookie-banner" role="dialog" style="position:fixed;bottom:0;left:0;right:0;background:#eee;padding:20px">
  We use cookies to improve your experience and for advertising. You can accept or reject them.
  <button id="acc">Accept all</button> <button id="rej">Reject all</button>
</div>
<div style="height:900px"></div>
<footer><form id="f"><label>Join our list <input type="email" name="email" placeholder="Your email"></label><button type="submit">Sign up</button></form><p id="msg"></p></footer>
<script>
  let consent = null;
  document.getElementById('acc').onclick = () => { consent = 'yes'; document.getElementById('cookie-banner').remove(); };
  document.getElementById('rej').onclick = () => { consent = 'no'; document.getElementById('cookie-banner').remove(); };
  const box = document.querySelector('input[name=email]');
  // Plain-JS SHA-256 (crypto.subtle needs https, and the test shop is http).
  function sha256(m){const K=[],H=[];let n=2,c=0;const f=x=>(x-(x|0))*4294967296|0;while(c<64){let p=1;for(let d=2;d*d<=n;d++)if(n%d==0){p=0;break}if(p){if(c<8)H[c]=f(Math.pow(n,1/2));K[c++]=f(Math.pow(n,1/3))}n++}
  const b=new TextEncoder().encode(m),l=b.length*8,w=[];const bytes=[...b,128];while(bytes.length%64!=56)bytes.push(0);for(let i=7;i>=0;i--)bytes.push(i>3?0:(l>>>(i*8))&255);
  for(let i=0;i<bytes.length;i+=64){for(let j=0;j<16;j++)w[j]=(bytes[i+j*4]<<24)|(bytes[i+j*4+1]<<16)|(bytes[i+j*4+2]<<8)|bytes[i+j*4+3];
  for(let j=16;j<64;j++){const a=w[j-15],e=w[j-2];w[j]=(((a>>>7|a<<25)^(a>>>18|a<<14)^(a>>>3))+w[j-7]+((e>>>17|e<<15)^(e>>>19|e<<13)^(e>>>10))+w[j-16])|0}
  let [A,B,C,D,E,F,G,I]=H;for(let j=0;j<64;j++){const t1=(I+((E>>>6|E<<26)^(E>>>11|E<<21)^(E>>>25|E<<7))+((E&F)^(~E&G))+K[j]+w[j])|0,t2=(((A>>>2|A<<30)^(A>>>13|A<<19)^(A>>>22|A<<10))+((A&B)^(A&C)^(B&C)))|0;I=G;G=F;F=E;E=(D+t1)|0;D=C;C=B;B=A;A=(t1+t2)|0}
  H[0]=(H[0]+A)|0;H[1]=(H[1]+B)|0;H[2]=(H[2]+C)|0;H[3]=(H[3]+D)|0;H[4]=(H[4]+E)|0;H[5]=(H[5]+F)|0;H[6]=(H[6]+G)|0;H[7]=(H[7]+I)|0}
  return H.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('')}
  ${leaky ? `box.addEventListener('blur', async () => { const h = sha256(box.value.trim().toLowerCase()); new Image().src = 'http://pixel.adnet.fixture.test:${port}/p?em=' + h; });` : ''}
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    await fetch('/subscribe', { method: 'POST', body: JSON.stringify({ email: box.value }) });
    ${leaky ? `fetch('http://tags.leaky.fixture.test:${port}/c', { method: 'POST', mode: 'no-cors', body: btoa(box.value.trim().toLowerCase()) });` : ''}
    document.getElementById('msg').textContent = 'Thanks for signing up!';
  };
</script></body></html>`;

export function startFixture(port = 0): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    let actual = port;
    const server = createServer((req, res) => {
      const host = (req.headers.host ?? '').split(':')[0];
      if (req.method === 'POST' || req.url?.startsWith('/p')) {
        req.resume();
        res.setHeader('access-control-allow-origin', '*');
        res.end('ok');
        return;
      }
      res.setHeader('content-type', 'text/html');
      res.end(page(host.startsWith('leaky'), actual));
    });
    server.listen(port, '127.0.0.1', () => {
      actual = (server.address() as any).port;
      resolve({ server, port: actual });
    });
  });
}

export const fixtureHostRules = 'MAP *.fixture.test 127.0.0.1';

if (import.meta.url === `file://${process.argv[1]}`) {
  startFixture(Number(process.argv[2] ?? 8099)).then(({ port }) => console.log('fixture on', port));
}
