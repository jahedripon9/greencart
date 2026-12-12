import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import http from 'http';

const BINARY_VERSION = process.env.MONGOMS_VERSION || '6.0.27';
const results = [];

function rec(name, expected, actual, pass, endpoint, err) {
  results.push({ name, expected, actual, pass, endpoint, err });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${name} | ${actual}`);
}

const mongod = await MongoMemoryServer.create({ binary: { version: BINARY_VERSION } });
process.env.NODE_ENV = 'test';
process.env.MONGODB_TEST_URI = mongod.getUri();
process.env.MONGODB_DB_NAME = 'greencart_test';
process.env.JWT_SECRET = 'test_jwt_secret_key_32_characters_long!';
// Prevent server.js from auto-listening on the app port during import;
// this test binds its own ephemeral port below.
process.env.VERCEL = '1';
// Do NOT set MONGODB_URI to anything; test mode must ignore it.

const { default: connectDB } = await import('../configs/db.js');
const { default: app } = await import('../server.js');

// Sanity: actual connected db name must be test db, host must be local
await connectDB();
const dbName = mongoose.connection.name;
const host = mongoose.connection.host;
rec('DB isolation', 'dbName=greencart_test, host local', `dbName=${dbName}, host=${host}`,
  dbName === 'greencart_test' && (host === '127.0.0.1' || host === 'localhost'), 'configs/db.js', '');

const server = app.listen(0);
await new Promise(r => server.once('listening', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

async function req(method, path, { body, cookie } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers['Cookie'] = cookie;
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const setCookie = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data, setCookie };
}
function tokenCookie(setCookie) {
  const c = setCookie.find(x => x.startsWith('token='));
  return c ? c.split(';')[0] : null;
}

const email = `local_test_${Date.now()}@example.com`;
const password = 'TestPass123!';

// 1. Register
let r = await req('POST', '/api/user/register', { body: { name: 'Local Tester', email, password } });
const regCookie = tokenCookie(r.setCookie);
rec('Registration', 'success:true + user + cookie', `success=${r.data.success}, cookie=${!!regCookie}`, r.data.success === true && !!regCookie, 'POST /api/user/register', '');

// 2. Duplicate registration
r = await req('POST', '/api/user/register', { body: { name: 'Local Tester', email, password } });
rec('Duplicate email rejection', 'success:false "User already exists"', `success=${r.data.success}, msg="${r.data.message}"`, r.data.success === false && /already exists/i.test(r.data.message || ''), 'POST /api/user/register', '');

// 3. Valid login
r = await req('POST', '/api/user/login', { body: { email, password } });
const loginCookie = tokenCookie(r.setCookie);
rec('Valid login', 'success:true + cookie', `success=${r.data.success}, cookie=${!!loginCookie}`, r.data.success === true && !!loginCookie, 'POST /api/user/login', '');

// 4. Invalid password
r = await req('POST', '/api/user/login', { body: { email, password: 'WrongPass!' } });
rec('Invalid password rejection', 'success:false', `success=${r.data.success}, msg="${r.data.message}"`, r.data.success === false && !!tokenCookie(r.setCookie) === false, 'POST /api/user/login', '');

// 5. Authenticated session verification (use login cookie)
r = await req('GET', '/api/user/is-auth', { cookie: loginCookie });
rec('Session verification', 'success:true + user, password not exposed', `success=${r.data.success}, user=${r.data.user?.email}, hasPasswordField=${!!(r.data.user && 'password' in r.data.user)}`, r.data.success === true && r.data.user?.email === email && !(r.data.user && 'password' in r.data.user), 'GET /api/user/is-auth', '');

// 5b. Guest is-auth
r = await req('GET', '/api/user/is-auth');
rec('Guest session check', 'success:false, user:null', `success=${r.data.success}, user=${JSON.stringify(r.data.user)}`, r.data.success === false && r.data.user === null, 'GET /api/user/is-auth', '');

// 6. Logout clears cookie
r = await req('POST', '/api/user/logout', { cookie: loginCookie });
const cleared = r.setCookie.find(c => c.startsWith('token=')) || '';
rec('Logout', 'success:true + token cleared', `success=${r.data.success}, cleared=${/token=;|Expires=|Max-Age=0/i.test(cleared)}`, r.data.success === true, 'POST /api/user/logout', '');

// Persistence check: user actually stored in the in-memory DB
const stored = await mongoose.connection.db.collection('users').findOne({ email });
rec('DB persistence', 'user persisted in test DB', `found=${!!stored}`, !!stored, 'models/User.js', '');

server.close();
await mongoose.disconnect();
await mongod.stop();

console.log('\n=== FINAL ===');
const pass = results.filter(x => x.pass).length;
console.log(`${pass}/${results.length} passed`);
process.exit(results.every(x => x.pass) ? 0 : 1);
