// GreenCart — persistent LOCAL Google-auth test backend bootstrap.
//
// Purpose: run an ISOLATED backend on 127.0.0.1:4001 backed by an in-memory
// MongoDB (mongodb-memory-server) so the Clerk DEVELOPMENT instance can be used
// for manual browser testing of Google login WITHOUT ever touching MongoDB Atlas
// or the production Clerk instance.
//
// Safety guarantees:
//   * Prompts for the Clerk DEVELOPMENT secret key (sk_test_) with hidden input.
//   * The key is held only in memory for the process lifetime — never written to disk.
//   * Aborts before starting MongoDB or HTTP if the key is missing/invalid.
//   * Forces NODE_ENV=test so server/configs/db.js uses MONGODB_TEST_URI only and
//     refuses to fall back to the production MONGODB_URI (Atlas).
//   * Verifies the connected database name and host BEFORE calling app.listen().
//   * Binds only to 127.0.0.1:4001.
//   * Clean shutdown of HTTP server, Mongoose connection and the in-memory MongoDB.
//
// Run: node server/tests/localGoogleBootstrap.mjs
// The existing backend on :4000 (Atlas) is never used or modified.

const EXPECTED_DB_NAME = 'greencart_test';
const BIND_HOST = '127.0.0.1';
const BIND_PORT = 4001;
const LOCAL_FRONTEND_ORIGIN = 'http://localhost:5173';

// --- in-memory process state (for clean teardown) ---------------------------
let httpServer = null;
let mongod = null;
let mongooseRef = null;
let shuttingDown = false;

function log(msg) {
    process.stdout.write(`[local-google] ${msg}\n`);
}

function fail(msg) {
    process.stderr.write(`[local-google] ERROR: ${msg}\n`);
}

async function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    log('shutting down…');

    try {
        if (httpServer && typeof httpServer.close === 'function') {
            await new Promise((resolve) => httpServer.close(() => resolve()));
            log('HTTP server closed.');
        }
    } catch (err) {
        fail(`error closing HTTP server: ${err?.message}`);
    }

    try {
        if (mongooseRef && mongooseRef.connection) {
            await mongooseRef.disconnect();
            log('Mongoose connection closed.');
        }
    } catch (err) {
        fail(`error disconnecting mongoose: ${err?.message}`);
    }

    try {
        if (mongod && typeof mongod.stop === 'function') {
            await mongod.stop();
            log('in-memory MongoDB stopped.');
        }
    } catch (err) {
        fail(`error stopping in-memory MongoDB: ${err?.message}`);
    }

    process.exit(code);
}

for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
        log(`received ${sig}.`);
        shutdown(0);
    });
}
process.on('uncaughtException', (err) => {
    fail(`uncaught exception: ${err?.message}`);
    shutdown(1);
});
process.on('unhandledRejection', (err) => {
    fail(`unhandled rejection: ${err?.message ?? err}`);
    shutdown(1);
});

// --- hidden terminal input (no dependencies) --------------------------------
function promptHiddenSecret(query) {
    return new Promise((resolve, reject) => {
        const stdin = process.stdin;
        const stdout = process.stdout;
        let settled = false;
        const done = (fn, value) => {
            if (settled) return;
            settled = true;
            fn(value);
        };

        stdout.write(query);

        // Non-interactive stdin (e.g. piped): read a single line as-is.
        if (!stdin.isTTY) {
            let buf = '';
            const onData = (chunk) => {
                buf += chunk.toString('utf8');
                const nl = buf.search(/\r?\n/);
                if (nl !== -1) {
                    stdin.removeListener('data', onData);
                    stdin.removeListener('end', onEnd);
                    stdin.pause();
                    done(resolve, buf.slice(0, nl));
                }
            };
            const onEnd = () => done(resolve, buf.replace(/\r?\n[\s\S]*$/, ''));
            stdin.resume();
            stdin.on('data', onData);
            stdin.once('end', onEnd);
            return;
        }

        // Interactive TTY: raw mode, echo nothing.
        let input = '';
        const onData = (chunk) => {
            const str = chunk.toString('utf8');
            for (const ch of str) {
                const code = ch.codePointAt(0);
                if (ch === '\n' || ch === '\r' || code === 4) {
                    stdin.removeListener('data', onData);
                    stdin.setRawMode(false);
                    stdin.pause();
                    stdout.write('\n');
                    done(resolve, input);
                    return;
                }
                if (code === 3) { // Ctrl-C
                    stdin.setRawMode(false);
                    stdout.write('\n');
                    done(reject, new Error('aborted'));
                    return;
                }
                if (code === 127 || code === 8) { // backspace
                    input = input.slice(0, -1);
                    continue;
                }
                if (code >= 32) {
                    input += ch;
                }
            }
        };
        stdin.setRawMode(true);
        stdin.resume();
        stdin.on('data', onData);
    });
}

// --- main -------------------------------------------------------------------
async function main() {
    log('GreenCart local Google-auth test backend (ISOLATED).');
    log('This process uses an IN-MEMORY database and the Clerk DEVELOPMENT instance.');
    log('The production backend on :4000 and MongoDB Atlas are untouched.');
    process.stdout.write('\n');

    let secretKey;
    try {
        secretKey = await promptHiddenSecret('Clerk DEVELOPMENT secret key (sk_test_…) [input hidden]: ');
    } catch {
        fail('input aborted.');
        process.exit(1);
    }

    secretKey = (secretKey || '').trim();
    if (!secretKey.startsWith('sk_test_')) {
        fail('the provided key is missing or does not start with "sk_test_". Aborting before any startup.');
        process.exit(1);
    }
    log('development secret key accepted (class sk_test_).');

    // --- configure environment BEFORE importing the app ----------------------
    // Pre-set values win over anything in server/.env (dotenv does not override).
    process.env.NODE_ENV = 'test';
    process.env.PORT = String(BIND_PORT);
    process.env.VERCEL = '1'; // stop server.js from auto-listening
    process.env.CLERK_SECRET_KEY = secretKey;
    process.env.CLERK_AUTHORIZED_PARTIES = LOCAL_FRONTEND_ORIGIN;
    process.env.MONGODB_DB_NAME = EXPECTED_DB_NAME;
    // Ensure no stray production keys/issuers leak in from the ambient env.
    delete process.env.CLERK_JWT_KEY;
    delete process.env.CLERK_ISSUER;
    // A local-only JWT secret so we do not depend on the production one.
    if (!process.env.JWT_SECRET) {
        process.env.JWT_SECRET = 'local_google_test_jwt_secret_do_not_use_in_prod';
    }

    // --- start in-memory MongoDB (pinned 6.0.27 inside startTestMongo) --------
    let startTestMongo;
    try {
        ({ startTestMongo } = await import('./support/memoryMongo.js'));
    } catch (err) {
        fail(`could not load the in-memory MongoDB helper: ${err?.message}`);
        process.exit(1);
    }

    try {
        mongod = await startTestMongo();
    } catch (err) {
        fail(`could not start in-memory MongoDB: ${err?.message}`);
        process.exit(1);
    }

    if (!process.env.MONGODB_TEST_URI) {
        fail('MONGODB_TEST_URI was not set by the in-memory MongoDB helper. Aborting.');
        await shutdown(1);
    }
    log('in-memory MongoDB started; MONGODB_TEST_URI injected.');

    // --- import the app only now that the environment is safely configured ----
    try {
        const dbModule = await import('../configs/db.js');
        mongooseRef = (await import('mongoose')).default;
        await dbModule.default(); // idempotent; server.js also connects on import
        await import('../server.js');
    } catch (err) {
        fail(`failed to initialize the backend: ${err?.message}`);
        await shutdown(1);
    }

    // --- safety verification BEFORE listening --------------------------------
    const conn = mongooseRef.connection;
    const connectedName = conn?.name;
    const connectedHost = conn?.host;
    const readyState = conn?.readyState;

    if (readyState !== 1) {
        fail('database is not connected. Aborting without listening.');
        await shutdown(1);
    }
    if (connectedName !== EXPECTED_DB_NAME) {
        fail(`connected database "${connectedName}" is not "${EXPECTED_DB_NAME}". Aborting.`);
        await shutdown(1);
    }
    if (connectedHost !== '127.0.0.1' && connectedHost !== 'localhost') {
        fail(`connected database host "${connectedHost}" is not local. Aborting.`);
        await shutdown(1);
    }
    log(`database verified: name=${connectedName}, host=${connectedHost} (isolated).`);

    // --- listen --------------------------------------------------------------
    const { default: app } = await import('../server.js');

    await new Promise((resolve, reject) => {
        httpServer = app.listen(BIND_PORT, BIND_HOST, () => resolve());
        httpServer.once('error', reject);
    }).catch(async (err) => {
        fail(`could not bind ${BIND_HOST}:${BIND_PORT}: ${err?.message}`);
        await shutdown(1);
    });

    process.stdout.write('\n');
    log(`READY — backend listening on http://${BIND_HOST}:${BIND_PORT} (loopback only).`);
    log('Use with the frontend on http://localhost:5173 (Clerk DEVELOPMENT instance).');
    log('Press Ctrl-C to stop.');
}

main().catch(async (err) => {
    fail(err?.message ?? String(err));
    await shutdown(1);
});
