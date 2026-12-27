import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIcs, COLOURS, validate } from './ics.mjs';

const MAX_BODY = 1_000_000;
const PAGE = readFileSync(new URL('./index.html', import.meta.url));

const sha = (s) => createHash('sha256').update(s).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

function openStore(dir) {
  const file = join(dir, 'birthdays.json');
  mkdirSync(dir, { recursive: true });
  const save = (state) => {
    writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2), {
      mode: 0o600,
    });
    renameSync(`${file}.tmp`, file);
    return state;
  };
  let state;
  try {
    state = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    // Only a missing file means "first run"; never overwrite a damaged one.
    if (error.code !== 'ENOENT') throw error;
    state = save({
      token: randomBytes(24).toString('hex'),
      revision: 0,
      groups: [
        { id: 'family', name: 'Family', colour: 'tomato' },
        { id: 'friends', name: 'Friends', colour: 'dodgerblue' },
      ],
      people: [],
    });
  }
  return {
    get: () => state,
    set: (data) => {
      state = save({
        token: state.token,
        revision: state.revision + 1,
        ...data,
      });
    },
  };
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('Too much data');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createApp({ dir, password }) {
  const store = openStore(dir);

  const allowed = (req) => {
    const [scheme, value = ''] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Basic') return false;
    const login = Buffer.from(value, 'base64').toString('utf8');
    return same(login.slice(login.indexOf(':') + 1), password);
  };

  return createServer(async (req, res) => {
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, {
        'Content-Type': `${type}; charset=utf-8`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        ...headers,
      });
      res.end(body);
    };
    const json = (status, body) =>
      send(status, 'application/json', JSON.stringify(body));

    try {
      const path = req.url.split('?')[0];
      const reading = req.method === 'GET' || req.method === 'HEAD';

      // Calendar apps cannot log in, so the secret in the link is the key.
      const feed = path.match(/^\/feed\/([^/]+)\/([a-z0-9-]+)\.ics$/);
      if (feed && reading) {
        const state = store.get();
        const [, token, name] = feed;
        const known = name === 'all' || state.groups.some((g) => g.id === name);
        if (!same(token, state.token) || !known)
          return send(404, 'text/plain', 'Not found');
        const ics = buildIcs(state, name === 'all' ? null : name);
        return send(200, 'text/calendar', ics, {
          'Content-Disposition': `inline; filename="birthdays-${name}.ics"`,
        });
      }

      if (!allowed(req))
        return send(401, 'text/plain', 'Password needed', {
          'WWW-Authenticate': 'Basic realm="Birthdays", charset="UTF-8"',
        });

      if (path === '/' && reading) return send(200, 'text/html', PAGE);

      if (path === '/api/data' && reading)
        return json(200, { ...store.get(), colours: COLOURS });

      if (path === '/api/data' && req.method === 'PUT') {
        // Requiring JSON stops other websites posting forms with your login.
        if (!req.headers['content-type']?.startsWith('application/json'))
          return json(415, { error: 'Expected JSON' });
        let data, revision;
        try {
          const body = await readJson(req);
          data = validate(body);
          revision = body.revision;
        } catch (error) {
          return json(400, { error: error.message });
        }
        if (revision !== store.get().revision)
          return json(409, {
            error: 'Someone else changed the list. Reload and try again.',
          });
        store.set(data);
        return json(200, { ...store.get(), colours: COLOURS });
      }

      return send(404, 'text/plain', 'Not found');
    } catch (error) {
      console.error(error);
      if (!res.headersSent) send(500, 'text/plain', 'Something went wrong');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { PASSWORD, PORT = '8090', DATA_DIR } = process.env;
  if (!PASSWORD) {
    console.error(
      'Set PASSWORD first, e.g. PASSWORD=something node server.mjs',
    );
    process.exit(1);
  }
  const dir = DATA_DIR ?? fileURLToPath(new URL('./data', import.meta.url));
  createApp({ dir, password: PASSWORD }).listen(Number(PORT), () =>
    console.log(`Birthday calendar on http://localhost:${PORT}`),
  );
}
