require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env first.');
  process.exit(1);
}
const file = path.join(__dirname, 'data.json');
if (!fs.existsSync(file)) {
  console.error('data.json not found. Nothing to migrate.');
  process.exit(1);
}
const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
const supabase = createClient(url, key, { auth: { persistSession: false } });
(async () => {
  if (!Array.isArray(rows) || rows.length === 0) {
    console.log('data.json is empty. No records to migrate.');
    return;
  }
  const cleaned = rows.map(r => ({
    id: Number(r.id), date: r.date || r.entry_date || null,
    entry_date: r.entry_date || r.date || null, type: r.type || '',
    name: r.name || '', address: r.address || '', amount: Number(r.amount || 0),
    remarks: r.remarks || '', pay: r.pay || ''
  }));
  const { data, error } = await supabase.from('entries').upsert(cleaned, { onConflict: 'id' }).select('id');
  if (error) throw error;
  console.log(`Successfully migrated/upserted ${data.length} entries to Supabase.`);
})().catch(err => { console.error('Migration failed:', err.message || err); process.exit(1); });
