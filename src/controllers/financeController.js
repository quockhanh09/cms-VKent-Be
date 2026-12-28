const { pool } = require('../db/db');

async function listFinance(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT * FROM finance_transactions ORDER BY created_at DESC LIMIT 100');
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function createFinance(req, res, next) {
  try {
    const { title, type, amount, date, status } = req.body;
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO finance_transactions (title, type, amount, date, status, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [title, type, amount, date, status || 'Hoàn tất', now]
    );
    res.status(201).json({ success: true, data: { id: rows[0].id } });
  } catch (err) { next(err); }
}

module.exports = { listFinance, createFinance };
