
require('dotenv').config();

const http = require('http');
const fs = require('fs');
const path = require('path');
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

// Check environment variables
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('ERROR: Missing Supabase environment variables.');
  process.exit(1);
}

// Connect to Supabase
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

function send(res, status, payload) {
  if (res.writableEnded) return;

  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });

  res.end(JSON.stringify(payload));
}

// =====================================
// READ REQUEST BODY
// =====================================

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;

    req.on('data', chunk => {
      size += chunk.length;

      if (size > 1000000) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }

      body += chunk.toString();
    });

    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error('Invalid JSON request.'));
      }
    });

    req.on('error', reject);
  });
}

// =====================================
// PREPARE ENTRY DATA
// =====================================

function prepareEntry(body) {

  const amountLGU = Number(
    body.amountLGU ?? body.amount_lgu ?? 0
  );

  const amountAsenso = Number(
    body.amountAsenso ?? body.amount_asenso ?? 0
  );

  const amountDSWD = Number(
    body.amountDSWD ?? body.amount_dswd ?? 0
  );

  const totalAmount =
    amountLGU + amountAsenso + amountDSWD;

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

    amount: body.amount !== undefined
      ? Number(body.amount)
      : totalAmount,

    remarks: body.remarks || '',

    pay: body.pay || ''

  };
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

    const indexFile = path.join(FRONTEND_DIR, 'index.html');
    const hsoFile = path.join(FRONTEND_DIR, 'hso.html');

    requested = fs.existsSync(indexFile)
      ? 'index.html'
      : 'hso.html';

  } else {

    requested = requested.replace(/^\/+/, '');

  }

  const filePath = path.resolve(
    FRONTEND_DIR,
    requested
  );

  // Prevent directory traversal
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
        'Content-Type': 'text/plain; charset=utf-8'
      });

      res.end('File not found');

      return;
    }

    res.writeHead(200, {
      'Content-Type':
        types[ext] || 'application/octet-stream'
    });

    res.end(file);

  });
}

// =====================================
// MAIN SERVER
// =====================================

const server = http.createServer(async (req, res) => {

  // CORS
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

  // OPTIONS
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

      if (!entry.name || !entry.date || !entry.type) {

        return send(res, 400, {
          error: 'Date, Name and Type of Assistance are required.'
        });

      }

      if (
        entry.amount_lgu < 0 ||
        entry.amount_asenso < 0 ||
        entry.amount_dswd < 0
      ) {

        return send(res, 400, {
          error: 'Amounts cannot be negative.'
        });

      }

      if (entry.amount <= 0) {

        return send(res, 400, {
          error: 'At least one valid amount is required.'
        });

      }

      // Let Supabase generate the primary key ID.
      const { data, error } = await supabase
        .from(TABLE)
        .insert(entry)
        .select()
        .single();

      if (error) throw error;

      console.log('NEW ENTRY SAVED:', data.id);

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

      if (
        !updates.name ||
        !updates.date ||
        !updates.type
      ) {

        return send(res, 400, {
          error: 'Date, Name and Type of Assistance are required.'
        });

      }

      if (
        updates.amount_lgu < 0 ||
        updates.amount_asenso < 0 ||
        updates.amount_dswd < 0
      ) {

        return send(res, 400, {
          error: 'Amounts cannot be negative.'
        });

      }

      if (updates.amount <= 0) {

        return send(res, 400, {
          error: 'At least one valid amount is required.'
        });

      }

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

  console.log('=================================');

});

