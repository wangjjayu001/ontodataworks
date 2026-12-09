// Keep the requested public name; never accept a random fallback as success.
const localtunnel = require('localtunnel');
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2];
if (!root || !fs.existsSync(path.join(root, 'local', 'public-domain.enabled'))) {
  throw new Error('This deployment has not enabled its public domain.');
}
const expected = 'https://ontodataworks.loca.lt';
let active;
let pending;
let stopping = false;
const stateFile = path.join(root, 'local', 'public-domain-state.json');
function state(status) {
  fs.writeFileSync(stateFile, JSON.stringify({ url: expected, status, updated_at: new Date().toISOString() }) + '\n');
}
function retry() {
  if (stopping || pending) return;
  state('retrying');
  pending = setTimeout(() => { pending = null; connect(); }, 15000);
}
async function connect() {
  try {
    const tunnel = await localtunnel({
      port: 443, subdomain: 'ontodataworks', local_host: '127.0.0.1', local_https: true,
      local_cert: path.join(root, 'local', 'tls', 'server', 'localhost.crt'),
      local_key: path.join(root, 'local', 'tls', 'server', 'localhost.key'),
      local_ca: path.join(root, 'local', 'tls', 'root-ca.crt'),
    });
    if (stopping) { tunnel.close(); return; }
    active = tunnel;
    tunnel.on('error', () => {
      console.error('Public tunnel connection failed; retrying requested domain.');
      tunnel.close();
    });
    tunnel.on('close', () => { if (active === tunnel) active = null; retry(); });
    if (tunnel.url !== expected) {
      console.error('Requested domain is not yet available; rejected fallback and retrying.');
      tunnel.close();
      return;
    }
    state('connected');
    console.log('Public domain assigned: ' + expected);
  } catch {
    console.error('Public domain could not be assigned; retrying.');
    retry();
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  stopping = true;
  if (pending) clearTimeout(pending);
  if (active) active.close();
  state('stopped');
  process.exit(0);
});
state('connecting');
connect();
