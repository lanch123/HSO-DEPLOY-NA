require('dotenv').config();

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

// =====================================
// CONFIGURATION
// =====================================

const PORT = process.env.PORT || 3000;

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY;

const TABLE = 'entries';
const FRONTEND_DIR = __dirname;

const LOGIN_USERNAME = process.env.HSO_USERNAME;
const LOGIN_PASSWORD = process.env.HSO_PASSWORD;
const SESSION_SECRET = process.env.HSO_SESSION_SECRET;

const SESSION_DURATION = 8 * 60 * 60 * 1000; // 8 hours

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const COOKIE_NAME = 'hso_session';

// =====================================
// CHECK ENVIRONMENT VARIABLES
// =====================================

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('ERROR: Missing Supabase environment variables.');
  process.exit(1);
}

if (!LOGIN_USERNAME || !LOGIN_PASSWORD || !SESSION_SECRET) {
  console.error(
    'ERROR: Set HSO_USERNAME, HSO_PASSWORD, and HSO_SESSION_SECRET in .env'
  );
  process.exit(1);
}

if (SESSION_SECRET.length < 32) {
  console.error('ERROR: HSO_SESSION_SECRET must be at least 32 characters.');
  process.exit(1);
}

// =====================================
// CONNECT TO SUPABASE
// =====================================

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

// =====================================
// RESPONSE FUNCTION
// =====================================

function send(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;

  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });

  res.end(JSON.stringify(payload));
}

// =====================================
// COOKIE FUNCTIONS
// =====================================

function createSessionToken(username) {
  const payload = {
    username,
    expires: Date.now() + SESSION_DURATION
  };

  const encoded = Buffer
    .from(JSON.stringify(payload))
    .toString('base64url');

  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  return `${encoded}.${signature}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') {
    return false;
  }

  const parts = token.split('.');

  if (parts.length !== 2) {
    return false;
  }

  const [encoded, receivedSignature] = parts;

  const expectedSignature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest();

  let receivedBuffer;

  try {
    receivedBuffer = Buffer.from(receivedSignature, 'base64url');
  } catch {
    return false;
  }

  if (
    receivedBuffer.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(receivedBuffer, expectedSignature)
  ) {
    return false;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    );

    return (
      payload.username === LOGIN_USERNAME &&
      Number.isFinite(payload.expires) &&
      payload.expires > Date.now()
    );
  } catch {
    return false;
  }
}

function getCookie(req, name) {
  const cookieHeader = req.headers.cookie || '';

  const cookies = cookieHeader.split(';');

  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');

    if (separator === -1) continue;

    const key = cookie.slice(0, separator).trim();
    const value = cookie.slice(separator + 1).trim();

    if (key === name) {
      return decodeURIComponent(value);
    }
  }

  return null;
}

function isAuthenticated(req) {
  const token = getCookie(req, COOKIE_NAME);
  return verifySessionToken(token);
}

function createSessionCookie(token) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_DURATION / 1000)}`
  ];

  if (IS_PRODUCTION) {
    parts.push('Secure');
  }

  return parts.join('; ');
}

function clearSessionCookie() {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];

  if (IS_PRODUCTION) {
    parts.push('Secure');
  }

  return parts.join('; ');
}

// =====================================
// LOGIN RATE LIMIT
// =====================================

const loginAttempts = new Map();

function isLoginBlocked(ip) {
  const now = Date.now();
  const record = loginAttempts.get(ip);

  if (!record) return false;

  if (now - record.firstAttempt > 15 * 60 * 1000) {
    loginAttempts.delete(ip);
    return false;
  }

  return record.count >= 10;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  let record = loginAttempts.get(ip);

  if (!record || now - record.firstAttempt > 15 * 60 * 1000) {
    record = {
      count: 0,
      firstAttempt: now
    };
  }

  record.count += 1;
  loginAttempts.set(ip, record);
}

// =====================================
// READ REQUEST BODY
// =====================================

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    let finished = false;

    req.on('data', chunk => {
      if (finished) return;

      size += chunk.length;

      if (size > 1000000) {
        finished = true;
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }

      body += chunk.toString();
    });

    req.on('end', () => {
      if (finished) return;

      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error('Invalid JSON request.'));
      }
    });

    req.on('error', error => {
      if (!finished) reject(error);
    });
  });
}

// =====================================
// AMOUNT CONVERSION
// =====================================

function getAmount(value) {
  if (value === undefined || value === null || value === '') {
    return 0;
  }

  return Number(value);
}

// =====================================
// PREPARE ENTRY DATA
// =====================================

function prepareEntry(body) {
  const amountLGU = getAmount(
    body.amountLGU ?? body.amount_lgu
  );

  const amountAsenso = getAmount(
    body.amountAsenso ?? body.amount_asenso
  );

  const amountDSWD = getAmount(
    body.amountDSWD ?? body.amount_dswd
  );

  const amountPCSO = getAmount(
    body.amountPCSO ?? body.amount_pcso
  );

  const totalAmount =
    amountLGU +
    amountAsenso +
    amountDSWD +
    amountPCSO;

  return {
    date: body.date || body.entry_date || null,

    entry_date: body.entry_date || body.date || null,

    type: body.type || '',

    name: body.name || '',

    patient_name:
      body.patientName ||
      body.patient_name ||
      '',

    address: body.address || '',

    endorsed_by:
      body.endorsedBy ||
      body.endorsed_by ||
      '',

    hospital: body.hospital || '',

    amount_lgu: amountLGU,

    amount_asenso: amountAsenso,

    amount_dswd: amountDSWD,

    amount_pcso: amountPCSO,

    amount: totalAmount,

    remarks: body.remarks || '',

    pay: body.pay || ''
  };
}

// =====================================
// VALIDATE ENTRY
// =====================================

function validateEntry(entry) {
  if (!entry.date) {
    return 'Date is required.';
  }

  if (!entry.type) {
    return 'Type of Assistance is required.';
  }

  const amounts = [
    entry.amount_lgu,
    entry.amount_asenso,
    entry.amount_dswd,
    entry.amount_pcso
  ];

  if (amounts.some(amount => !Number.isFinite(amount))) {
    return 'Invalid amount. Please check all amount fields.';
  }

  if (amounts.some(amount => amount < 0)) {
    return 'Amounts cannot be negative.';
  }

  return null;
}

// =====================================
// STATIC FILE SERVER
// =====================================

function serveStatic(req, res, pathname) {
  let requested;

  try {
    requested = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    res.end('Invalid URL');
    return;
  }

  if (requested === '/') {
    res.writeHead(302, {
      Location: '/login.html',
      'Cache-Control': 'no-store'
    });
    res.end();
    return;
  }

  requested = requested.replace(/^\/+/, '');

  const filePath = path.resolve(
    FRONTEND_DIR,
    requested
  );

  if (
    filePath !== FRONTEND_DIR &&
    !filePath.startsWith(FRONTEND_DIR + path.sep)
  ) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();

  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.json': 'application/json'
  };

  fs.readFile(filePath, (error, file) => {
    if (error) {
      res.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store'
      });

      res.end('File not found');
      return;
    }

    res.writeHead(200, {
      'Content-Type':
        types[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'no-cache'
    });

    res.end(file);
  });
}

// =====================================
// MAIN SERVER
// =====================================

const server = http.createServer(async (req, res) => {
  res.setHeader(
    'Access-Control-Allow-Origin',
    process.env.ALLOWED_ORIGIN || '*'
  );

  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, DELETE, OPTIONS'
  );

  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization'
  );

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(
    req.url,
    `http://${req.headers.host || 'localhost'}`
  );

  try {

    // =================================
    // LOGIN
    // =================================

    if (
      url.pathname === '/api/login' &&
      req.method === 'POST'
    ) {
      const ip = req.socket.remoteAddress || 'unknown';

      if (isLoginBlocked(ip)) {
        return send(res, 429, {
          error: 'Too many login attempts. Try again after 15 minutes.'
        });
      }

      const body = await readBody(req);

      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      const usernameBuffer = Buffer.from(username);
      const expectedUsernameBuffer = Buffer.from(LOGIN_USERNAME);

      const passwordBuffer = Buffer.from(password);
      const expectedPasswordBuffer = Buffer.from(LOGIN_PASSWORD);

      const usernameMatches =
        usernameBuffer.length === expectedUsernameBuffer.length &&
        crypto.timingSafeEqual(
          usernameBuffer,
          expectedUsernameBuffer
        );

      const passwordMatches =
        passwordBuffer.length === expectedPasswordBuffer.length &&
        crypto.timingSafeEqual(
          passwordBuffer,
          expectedPasswordBuffer
        );

      if (!usernameMatches || !passwordMatches) {
        recordFailedLogin(ip);

        return send(res, 401, {
          error: 'Incorrect username or password.'
        });
      }

      loginAttempts.delete(ip);

      const token = createSessionToken(LOGIN_USERNAME);

      console.log('Successful login:', LOGIN_USERNAME);

      return send(
        res,
        200,
        {
          success: true,
          message: 'Login successful.'
        },
        {
          'Set-Cookie': createSessionCookie(token)
        }
      );
    }

    // =================================
    // LOGOUT
    // =================================

    if (
      url.pathname === '/api/logout' &&
      (req.method === 'POST' || req.method === 'GET')
    ) {
      if (req.method === 'GET') {
        res.writeHead(302, {
          Location: '/login.html',
          'Set-Cookie': clearSessionCookie(),
          'Cache-Control': 'no-store'
        });
        res.end();
        return;
      }

      return send(
        res,
        200,
        {
          success: true,
          message: 'Logged out.'
        },
        {
          'Set-Cookie': clearSessionCookie()
        }
      );
    }

    // =================================
    // PROTECT DASHBOARD PAGES
    // =================================

    const isLoginPage =
      url.pathname === '/login.html' ||
      url.pathname === '/login.js';

    const isHtmlPage =
      path.extname(url.pathname).toLowerCase() === '.html';

    if (isHtmlPage && !isLoginPage && !isAuthenticated(req)) {
      res.writeHead(302, {
        Location: '/login.html',
        'Cache-Control': 'no-store'
      });
      res.end();
      return;
    }

    // =================================
    // PROTECT ALL OTHER API ROUTES
    // =================================

    if (
      url.pathname.startsWith('/api/') &&
      !isAuthenticated(req)
    ) {
      return send(res, 401, {
        error: 'Unauthorized. Please log in first.'
      });
    }

    // =================================
    // GET ALL ENTRIES
    // =================================

    if (
      url.pathname === '/api/entries' &&
      req.method === 'GET'
    ) {
      const { data, error } = await supabase
        .from(TABLE)
        .select('*')
        .order('id', { ascending: false });

      if (error) throw error;

      console.log('Entries loaded:', data.length);

      return send(res, 200, data || []);
    }

    // =================================
    // SAVE NEW ENTRY
    // =================================

    if (
      url.pathname === '/api/entries' &&
      req.method === 'POST'
    ) {
      const body = await readBody(req);
      const entry = prepareEntry(body);

      const validationError = validateEntry(entry);

      if (validationError) {
        return send(res, 400, {
          error: validationError
        });
      }

      console.log('SAVING ENTRY:', {
        name: entry.name,
        amount_lgu: entry.amount_lgu,
        amount_asenso: entry.amount_asenso,
        amount_dswd: entry.amount_dswd,
        amount_pcso: entry.amount_pcso,
        total: entry.amount
      });

      const { data, error } = await supabase
        .from(TABLE)
        .insert(entry)
        .select()
        .single();

      if (error) throw error;

      console.log('NEW ENTRY SAVED:', data.id);
      console.log('PCSO SAVED:', data.amount_pcso);

      return send(res, 201, data);
    }

    // =================================
    // FIND ENTRY ID
    // =================================

    const match = url.pathname.match(
      /^\/api\/entries\/(\d+)$/
    );

    // =================================
    // UPDATE ENTRY
    // =================================

    if (match && req.method === 'PUT') {
      const id = Number(match[1]);

      const body = await readBody(req);
      const updates = prepareEntry(body);

      const validationError = validateEntry(updates);

      if (validationError) {
        return send(res, 400, {
          error: validationError
        });
      }

      console.log('UPDATING ENTRY:', id);
      console.log('PCSO UPDATE VALUE:', updates.amount_pcso);

      const { data, error } = await supabase
        .from(TABLE)
        .update(updates)
        .eq('id', id)
        .select()
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        return send(res, 404, {
          error: 'Entry not found.'
        });
      }

      console.log('ENTRY UPDATED:', id);
      console.log('PCSO UPDATED:', data.amount_pcso);

      return send(res, 200, data);
    }

    // =================================
    // DELETE ENTRY
    // =================================

    if (match && req.method === 'DELETE') {
      const id = Number(match[1]);

      const { data, error } = await supabase
        .from(TABLE)
        .delete()
        .eq('id', id)
        .select('id')
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        return send(res, 404, {
          error: 'Entry not found.'
        });
      }

      console.log('ENTRY DELETED:', id);

      return send(res, 200, {
        success: true,
        message: 'Entry successfully deleted.'
      });
    }

    // =================================
    // API NOT FOUND
    // =================================

    if (url.pathname.startsWith('/api/')) {
      return send(res, 404, {
        error: 'API endpoint not found.'
      });
    }

    // =================================
    // SERVE FRONTEND
    // =================================

    return serveStatic(req, res, url.pathname);

  } catch (error) {
    console.error('SERVER / SUPABASE ERROR:', error);

    return send(res, 500, {
      error: error.message || 'Internal server error'
    });
  }
});

// =====================================
// SERVER START
// =====================================

server.listen(PORT, '0.0.0.0', () => {
  console.log('=================================');
  console.log('HSO SERVER RUNNING');
  console.log('=================================');
  console.log(`Local URL: http://localhost:${PORT}`);
  console.log('Database: Supabase PostgreSQL');
  console.log(`Table: ${TABLE}`);
  console.log('PCSO amount support: ENABLED');
  console.log('Server-side login: ENABLED');
  console.log('Session protection: ENABLED');
  console.log('=================================');
});