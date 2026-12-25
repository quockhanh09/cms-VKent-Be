const { createClient } = require('@supabase/supabase-js');
const config = require('../config');

if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
}

const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TOKEN_PREFIX = '##VKENT_Q';

function tokenize(sql) {
  let index = 0;
  return String(sql).replace(/\$(\d+)/g, () => `${TOKEN_PREFIX}${index++}##`);
}

async function query(sql, params = []) {
  const { data, error } = await supabase.rpc('vkent_exec_sql', {
    p_sql: tokenize(sql),
    p_params: params,
  });

  if (error) {
    throw new Error(error.message || 'Supabase query failed');
  }

  return {
    rows: data && data.data ? data.data : [],
    rowCount: data && data.rowCount ? data.rowCount : 0,
  };
}

const pool = { query };

async function init() {
  await pool.query('SELECT 1 AS ok');
  console.log('Supabase connection established.');
}

module.exports = { init, pool, supabase };