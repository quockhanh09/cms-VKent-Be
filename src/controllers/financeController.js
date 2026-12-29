const { pool } = require('../db/db');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const config = require('../config');

const uploadDir = config.UPLOAD_DIR;
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const categoryUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      const ext = path.extname(file.originalname);
      cb(null, `${unique}${ext}`);
    },
  }),
  limits: { fileSize: config.MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = ['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.jpg', '.jpeg', '.png', '.gif', '.webp'];
    if (!allowed.includes(ext)) {
      return cb(new Error('Chỉ cho phép tải lên file Word, Excel, PDF, ảnh'), false);
    }
    cb(null, true);
  },
});

const CODE_PREFIX = { budget: 'DT', transactionThu: 'PT', transactionChi: 'PC' };

async function nextCode(kind) {
  const year = new Date().getFullYear();
  const table = kind === 'budget' ? 'VKentFinanceBudgets' : 'VKentFinanceTransactions';
  const { rows } = await pool.query(
    `SELECT code FROM ${table} WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
    [`${CODE_PREFIX[kind] || CODE_PREFIX.budget}-${year}-%`]
  );
  let seq = 1;
  if (rows[0] && rows[0].code) {
    const m = rows[0].code.match(/-(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  return `${CODE_PREFIX[kind] || CODE_PREFIX.budget}-${year}-${String(seq).padStart(3, '0')}`;
}

async function getPeriodForDate(date) {
  if (!date) return null;
  const { rows } = await pool.query(
    `SELECT * FROM VKentFinancePeriods WHERE $1::date BETWEEN start_date AND end_date ORDER BY id DESC LIMIT 1`,
    [date]
  );
  return rows[0] || null;
}

async function loadTransactionAttachments(ids) {
  const list = (ids || []).filter(Boolean);
  if (list.length === 0) return {};
  const { rows } = await pool.query(
    `SELECT * FROM VKentFinanceTransactionAttachments WHERE transaction_id = ANY($1::int[]) ORDER BY created_at ASC`,
    [list]
  );
  const map = {};
  for (const r of rows) (map[r.transaction_id] = map[r.transaction_id] || []).push(r);
  return map;
}

async function syncTransactionAttachments(transactionId, attachments) {
  await pool.query('DELETE FROM VKentFinanceTransactionAttachments WHERE transaction_id = $1', [transactionId]);
  if (!Array.isArray(attachments)) return;
  for (const a of attachments) {
    if (!a || (!a.doc_type && !a.drive_url && !a.file_name)) continue;
    await pool.query(
      `INSERT INTO VKentFinanceTransactionAttachments (transaction_id, doc_type, drive_url, file_name, file_size)
       VALUES ($1,$2,$3,$4,$5)`,
      [transactionId, a.doc_type || null, a.drive_url || null, a.file_name || null, a.file_size || null]
    );
  }
}

async function requireOpenPeriod(period, res, adjustAllowed) {
  if (!period) {
    return res.status(400).json({ success: false, message: 'Không tìm thấy kỳ kế toán phù hợp' });
  }
  if (period.status === 'closed' && !adjustAllowed) {
    return res.status(403).json({ success: false, message: 'Kỳ đã chốt, chặn sửa/xóa trực tiếp' });
  }
  return true;
}

async function insertSnapshot(table, resourceId, action, beforeData, afterData, reason, changedBy) {
  const idCol = table.includes('Budget') ? 'budget_id' : 'transaction_id';
  await pool.query(
    `INSERT INTO ${table} (${idCol}, action, before_data, after_data, reason, changed_by, changed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [resourceId, action, beforeData ? JSON.stringify(beforeData) : null, afterData ? JSON.stringify(afterData) : null, reason || null, changedBy, new Date().toISOString()]
  );
}

async function insertAuditEntry(resource, resourceId, action, beforeData, afterData, reason, changedBy) {
  await pool.query(
    `INSERT INTO VKentFinanceAuditEntries (resource, resource_id, action, before_data, after_data, reason, changed_by, changed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [resource, String(resourceId), action, beforeData ? JSON.stringify(beforeData) : null, afterData ? JSON.stringify(afterData) : null, reason || null, changedBy, new Date().toISOString()]
  );
}

function requireReason(req, res) {
  if (!req.body.reason) {
    return res.status(400).json({ success: false, message: 'Bắt buộc nhập lý do sửa đổi (reason)' });
  }
  return true;
}

function buildCsv(rows) {
  if (!rows || rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [headers.join(','), ...rows.map(r => headers.map(h => esc(r[h])).join(','))].join('\n');
}

async function recalcAccountBalance(accountId, periodId) {
  if (!accountId || !periodId) return;
  const { rows: ob } = await pool.query(
    'SELECT opening_amount FROM VKentFinanceOpeningBalances WHERE period_id = $1 AND account_id = $2',
    [periodId, accountId]
  );
  const opening = ob.length ? Number(ob[0].opening_amount || 0) : 0;
  const { rows: agg } = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN type = 'Thu' THEN amount ELSE 0 END),0) AS total_in,
                  COALESCE(SUM(CASE WHEN type = 'Chi' THEN amount ELSE 0 END),0) AS total_out
             FROM VKentFinanceTransactions
             WHERE account_id = $1 AND payment_date >= (SELECT start_date FROM VKentFinancePeriods WHERE id = $2)
               AND payment_date <= (SELECT end_date FROM VKentFinancePeriods WHERE id = $2)`,
    [accountId, periodId]
  );
  const totalIn = Number(agg[0].total_in || 0);
  const totalOut = Number(agg[0].total_out || 0);
  const closing = opening + totalIn - totalOut;
  await pool.query(
    `INSERT INTO VKentFinanceAccountBalances (account_id, period_id, opening_balance, total_in, total_out, closing_balance, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (account_id, period_id)
     DO UPDATE SET opening_balance = $3, total_in = $4, total_out = $5, closing_balance = $6, updated_at = $7`,
    [accountId, periodId, opening, totalIn, totalOut, closing, new Date().toISOString()]
  );
}

async function listBudgets(req, res, next) {
  try {
    const { period_id, status, search } = req.query;
    let sql = `SELECT b.*, u.full_name AS proposed_by_name, a.full_name AS approved_by_name
               FROM VKentFinanceBudgets b
               LEFT JOIN users u ON u.id = b.proposed_by
               LEFT JOIN users a ON a.id = b.approved_by
               WHERE 1=1`;
    const params = [];
    if (period_id) { params.push(period_id); sql += ` AND b.period_id = $${params.length}`; }
    if (status) { params.push(status); sql += ` AND b.status = $${params.length}`; }
    if (search) { params.push(`%${search}%`); sql += ` AND (b.code ILIKE $${params.length} OR b.title ILIKE $${params.length})`; }
    sql += ` ORDER BY b.created_at DESC`;
    const { rows } = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function getBudget(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT b.*, u.full_name AS proposed_by_name, a.full_name AS approved_by_name
       FROM VKentFinanceBudgets b
       LEFT JOIN users u ON u.id = b.proposed_by
       LEFT JOIN users a ON a.id = b.approved_by
       WHERE b.id = $1`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu dự toán' });
    const [atts, snaps] = await Promise.all([
      pool.query('SELECT * FROM VKentFinanceBudgetAttachments WHERE budget_id = $1 ORDER BY created_at DESC', [req.params.id]),
      pool.query('SELECT s.*, u.full_name AS changed_by_name FROM VKentFinanceBudgetSnapshots s LEFT JOIN users u ON u.id = s.changed_by WHERE s.budget_id = $1 ORDER BY s.changed_at DESC', [req.params.id]),
    ]);
    res.json({ success: true, data: { ...rows[0], attachments: atts.rows, snapshots: snaps.rows } });
  } catch (err) { next(err); }
}

async function createBudget(req, res, next) {
  try {
    const { title, type, period_id, department, amount, planned_payment_date, reason, proposed_by } = req.body;
    if (!title || !type) return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc' });
    if (period_id) {
      const period = await pool.query('SELECT status FROM VKentFinancePeriods WHERE id = $1', [period_id]);
      if (!period.rows[0]) return res.status(400).json({ success: false, message: 'Kỳ không hợp lệ' });
      if (period.rows[0].status === 'closed') return res.status(403).json({ success: false, message: 'Kỳ đã chốt, không thể tạo dự toán' });
    }

    const code = await nextCode('budget');
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VKentFinanceBudgets (code, title, type, period_id, department, amount, planned_payment_date, status, proposed_by, reason, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,$11) RETURNING *`,
      [code, title, type, period_id ? parseInt(period_id, 10) : null, department || null, Number(amount) || 0, planned_payment_date || null, (proposed_by && !isNaN(parseInt(proposed_by, 10))) ? parseInt(proposed_by, 10) : req.user.id, reason || null, now, now]
    );
    await insertSnapshot('VKentFinanceBudgetSnapshots', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    await insertAuditEntry('budget', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

async function listPeriods(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT p.id, p.period_label AS name, p.status, p.start_date, p.end_date
       FROM VKentFinancePeriods p
       ORDER BY p.start_date DESC`
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function updateBudget(req, res, next) {
  try {
    if (!requireReason(req, res)) return;
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentFinanceBudgets WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu dự toán' });
    const period = await pool.query('SELECT status FROM VKentFinancePeriods WHERE id = $1', [rows[0].period_id]);
    const ok = await requireOpenPeriod(period.rows[0] || null, res, req.user.isSystemUser);
    if (ok !== true) return ok;

    const before = rows[0];
    const fields = {};
    ['title','type','department','amount','planned_payment_date','status','reason'].forEach(k => { if (req.body[k] !== undefined) fields[k] = req.body[k]; });
    fields.updated_at = new Date().toISOString();
    const setClause = Object.keys(fields).map((k, idx) => `${k} = $${idx + 1}`).join(', ');
    const setValues = [...Object.values(fields), id];
    const { rows: updated } = await pool.query(`UPDATE VKentFinanceBudgets SET ${setClause} WHERE id = $${setValues.length} RETURNING *`, setValues);
    await insertSnapshot('VKentFinanceBudgetSnapshots', id, 'update', before, updated[0], req.body.reason, req.user.id);
    await insertAuditEntry('budget', id, 'update', before, updated[0], req.body.reason, req.user.id);
    res.json({ success: true, data: updated[0] });
  } catch (err) { next(err); }
}

async function approveBudget(req, res, next) {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const { rows } = await pool.query('SELECT * FROM VKentFinanceBudgets WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu dự toán' });
    if (rows[0].status === 'approved') return res.status(400).json({ success: false, message: 'Phiếu đã được duyệt' });
    const before = rows[0];
    const now = new Date().toISOString();
    const { rows: updated } = await pool.query(
      `UPDATE VKentFinanceBudgets SET status = 'approved', approved_by = $1, approved_at = $2, updated_at = $2 WHERE id = $3 RETURNING *`,
      [req.user.id, now, id]
    );
    await insertSnapshot('VKentFinanceBudgetSnapshots', id, 'approve', before, updated[0], reason, req.user.id);
    await insertAuditEntry('budget', id, 'approve', before, updated[0], reason, req.user.id);
    res.json({ success: true, data: updated[0] });
  } catch (err) { next(err); }
}

async function deleteBudget(req, res, next) {
  try {
    if (!requireReason(req, res)) return;
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentFinanceBudgets WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu dự toán' });
    const period = await pool.query('SELECT status FROM VKentFinancePeriods WHERE id = $1', [rows[0].period_id]);
    const ok = await requireOpenPeriod(period.rows[0] || null, res, req.user.isSystemUser);
    if (ok !== true) return ok;
    const before = rows[0];
    await pool.query('DELETE FROM VKentFinanceBudgetAttachments WHERE budget_id = $1', [id]);
    await pool.query('DELETE FROM VKentFinanceBudgetSnapshots WHERE budget_id = $1', [id]);
    await pool.query('DELETE FROM VKentFinanceBudgets WHERE id = $1', [id]);
    await insertAuditEntry('budget', id, 'delete', before, null, req.body.reason, req.user.id);
    res.json({ success: true, message: 'Đã xóa phiếu dự toán' });
  } catch (err) { next(err); }
}

async function exportBudgets(req, res, next) {
  try {
    const { status } = req.query;
    let sql = `SELECT code AS "Mã dự toán", title AS "Tên khoản dự toán", type AS "Loại", department AS "Phòng ban",
                      amount AS "Số tiền", status AS "Trạng thái", approved_by AS "Người duyệt", created_at AS "Ngày lập"
               FROM VKentFinanceBudgets WHERE 1=1`;
    const params = [];
    if (status) { params.push(status); sql += ` AND status = $${params.length}`; }
    sql += ` ORDER BY code`;
    const { rows } = await pool.query(sql, params);
    const csv = buildCsv(rows);
    res.setHeader('Content-Disposition', 'attachment; filename="danh-sach-du-toan-can-duyet.csv"');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.send(csv);
  } catch (err) { next(err); }
}

async function listTransactions(req, res, next) {
  try {
    const { period_id, type, search, from, to } = req.query;
    let sql = `SELECT t.*, u.full_name AS created_by_name
               FROM VKentFinanceTransactions t
               LEFT JOIN users u ON u.id = t.created_by
               WHERE 1=1`;
    const params = [];
    if (period_id) { params.push(period_id); sql += ` AND t.period_id = $${params.length}`; }
    if (type) { params.push(type); sql += ` AND t.type = $${params.length}`; }
    if (from) { params.push(from); sql += ` AND t.payment_date >= $${params.length}`; }
    if (to) { params.push(to); sql += ` AND t.payment_date <= $${params.length}`; }
    if (search) { params.push(`%${search}%`); sql += ` AND (t.code ILIKE $${params.length} OR t.title ILIKE $${params.length})`; }
    sql += ` ORDER BY t.created_at DESC`;
    const { rows } = await pool.query(sql, params);
    const attMap = await loadTransactionAttachments(rows.map(r => r.id));
    for (const r of rows) r.attachments = attMap[r.id] || [];
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function createTransaction(req, res, next) {
  try {
    let { title, type, category_id, department, amount, payment_date, account_id, method, linked_budget_id, contact_name, reason, created_by, attachments } = req.body;
    if (category_id && isNaN(parseInt(category_id, 10))) { const cr = await pool.query('SELECT id FROM VKentMasterCategories WHERE name = $1 OR code = $2', [category_id, category_id]); category_id = cr.rows[0]?.id || null; } else if (category_id) { category_id = parseInt(category_id, 10); }
    if (!title || !type || !payment_date) return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc' });
    const period = await getPeriodForDate(payment_date);

    if (account_id && !isNaN(parseInt(account_id,10))) { const ar = await pool.query('SELECT id FROM VKentMasterCategories WHERE id = ', [parseInt(account_id,10)]); if (!ar.rows[0]) account_id = null; }
    const code = await nextCode(type === 'Thu' ? 'transactionThu' : 'transactionChi');
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VKentFinanceTransactions (code, title, type, category_id, department, amount, payment_date, account_id, method, linked_budget_id, contact_name, created_by, reason, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'completed',$14,$15) RETURNING *`,
       [code, title, type, (category_id && !isNaN(parseInt(category_id,10))) ? parseInt(category_id,10) : null, department || null, Number(amount) || 0, payment_date, null, method || 'cash', (linked_budget_id && !isNaN(parseInt(linked_budget_id,10))) ? parseInt(linked_budget_id,10) : null, contact_name || null, (created_by && !isNaN(parseInt(created_by,10))) ? parseInt(created_by,10) : req.user.id, reason || null, now, now]
    );
    await insertSnapshot('VKentFinanceTransactionSnapshots', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    await insertAuditEntry('transaction', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    await syncTransactionAttachments(rows[0].id, attachments);
    if (period) await recalcAccountBalance(account_id, period.id);
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

async function updateTransaction(req, res, next) {
  try {
    if (!requireReason(req, res)) return;
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentFinanceTransactions WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu thu/chi' });
    const { attachments } = req.body;
    const period = await getPeriodForDate(req.body.payment_date || rows[0].payment_date);
    const ok = await requireOpenPeriod(period, res, req.user.isSystemUser);
    if (ok !== true) return ok;

    const before = rows[0];
    const fields = {};
    ['title','type','category_id','department','amount','payment_date','account_id','method','linked_budget_id','contact_name','status','reason'].forEach(k => { if (req.body[k] !== undefined) fields[k] = req.body[k]; });
    fields.updated_at = new Date().toISOString();
    const setClause = Object.keys(fields).map((k, idx) => `${k} = $${idx + 1}`).join(', ');
    const setValues = [...Object.values(fields), id];
    const { rows: updated } = await pool.query(`UPDATE VKentFinanceTransactions SET ${setClause} WHERE id = $${setValues.length} RETURNING *`, setValues);
    await insertSnapshot('VKentFinanceTransactionSnapshots', id, 'update', before, updated[0], req.body.reason, req.user.id);
    await insertAuditEntry('transaction', id, 'update', before, updated[0], req.body.reason, req.user.id);
    if (attachments !== undefined) await syncTransactionAttachments(id, attachments);
    const periodForRecalc = await getPeriodForDate(updated[0].payment_date);
    if (updated[0].account_id && periodForRecalc) await recalcAccountBalance(updated[0].account_id, periodForRecalc.id);
    res.json({ success: true, data: updated[0] });
  } catch (err) { next(err); }
}

async function deleteTransaction(req, res, next) {
  try {
    if (!requireReason(req, res)) return;
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentFinanceTransactions WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu thu/chi' });
    const period = await getPeriodForDate(rows[0].payment_date);
    const ok = await requireOpenPeriod(period, res, req.user.isSystemUser);
    if (ok !== true) return ok;
    const before = rows[0];
    const accountId = before.account_id;
    const periodId = period ? period.id : null;
    await pool.query('DELETE FROM VKentFinanceTransactionAttachments WHERE transaction_id = $1', [id]);
    await pool.query('DELETE FROM VKentFinanceTransactionSnapshots WHERE transaction_id = $1', [id]);
    await pool.query('DELETE FROM VKentFinanceTransactions WHERE id = $1', [id]);
    await insertAuditEntry('transaction', id, 'delete', before, null, req.body.reason, req.user.id);
    if (accountId && periodId) await recalcAccountBalance(accountId, periodId);
    res.json({ success: true, message: 'Đã xóa phiếu thu/chi' });
  } catch (err) { next(err); }
}

async function listOpeningBalances(req, res, next) {
  try {
    const { period_id } = req.query;
    let sql = `SELECT ob.*, mc.name AS account_name, u.full_name AS set_by_name
               FROM VKentFinanceOpeningBalances ob
               JOIN VKentMasterCategories mc ON mc.id = ob.account_id
               LEFT JOIN users u ON u.id = ob.set_by
               WHERE 1=1`;
    const params = [];
    if (period_id) { params.push(period_id); sql += ` AND ob.period_id = $${params.length}`; }
    sql += ` ORDER BY mc.name`;
    const { rows } = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function setOpeningBalance(req, res, next) {
  try {
    if (!requireReason(req, res)) return;
    const { period_id, account_id, opening_amount, set_by } = req.body;
    if (!period_id || !account_id) return res.status(400).json({ success: false, message: 'Thiếu kỳ hoặc tài khoản' });
    const period = await pool.query('SELECT status FROM VKentFinancePeriods WHERE id = $1', [period_id]);
    if (!period.rows[0]) return res.status(400).json({ success: false, message: 'Kỳ không hợp lệ' });
    if (period.rows[0].status === 'closed') return res.status(403).json({ success: false, message: 'Kỳ đã chốt, không thể thiết lập số dư' });

    const before = await pool.query('SELECT * FROM VKentFinanceOpeningBalances WHERE period_id = $1 AND account_id = $2', [period_id, account_id]);
    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO VKentFinanceOpeningBalances (period_id, account_id, opening_amount, set_by, set_at, locked)
       VALUES ($1,$2,$3,$4,$5,false)
       ON CONFLICT (period_id, account_id)
       DO UPDATE SET opening_amount = $3, set_by = $4, set_at = $5, locked = false`,
      [period_id, account_id, opening_amount || 0, set_by || req.user.id, now]
    );
    const after = await pool.query('SELECT * FROM VKentFinanceOpeningBalances WHERE period_id = $1 AND account_id = $2', [period_id, account_id]);
    await insertAuditEntry('opening_balance', `${period_id}:${account_id}`, 'update', before.rows[0] || null, after.rows[0], req.body.reason, req.user.id);
    await recalcAccountBalance(account_id, period_id);
    res.json({ success: true, data: after.rows[0] });
  } catch (err) { next(err); }
}

async function closePeriod(req, res, next) {
  try {
    if (!requireReason(req, res)) return;
    const { id } = req.params;
    const { reason } = req.body;
    const { rows } = await pool.query('SELECT * FROM VKentFinancePeriods WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy kỳ' });
    if (rows[0].status === 'closed') return res.status(400).json({ success: false, message: 'Kỳ đã chốt' });
    const now = new Date().toISOString();
    const { rows: updated } = await pool.query(
      `UPDATE VKentFinancePeriods SET status = 'closed', closed_at = $1, closed_by = $2, updated_at = $1 WHERE id = $3 RETURNING *`,
      [now, req.user.id, id]
    );
    await insertAuditEntry('period', id, 'close', rows[0], updated[0], reason, req.user.id);
    res.json({ success: true, data: updated[0] });
  } catch (err) { next(err); }
}

async function listAudit(req, res, next) {
  try {
    const { resource, from, to, limit = 100 } = req.query;
    let sql = `SELECT fae.*, u.full_name AS changed_by_name
               FROM VKentFinanceAuditEntries fae
               LEFT JOIN users u ON u.id = fae.changed_by
               WHERE 1=1`;
    const params = [];
    if (resource) { params.push(resource); sql += ` AND fae.resource = $${params.length}`; }
    if (from) { params.push(from); sql += ` AND fae.changed_at >= $${params.length}`; }
    if (to) { params.push(to); sql += ` AND fae.changed_at <= $${params.length}`; }
    sql += ` ORDER BY fae.changed_at DESC LIMIT $${params.length + 1}`;
    params.push(parseInt(limit, 10));
    const { rows } = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function downloadCategory(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT file_name, file_path FROM VKentMasterCategories WHERE id = ', [req.params.id]);
    if (!rows[0] || !rows[0].file_path) return res.status(404).json({ success: false, message: 'Không tìm thấy file' });
    const filePath = path.join(config.uploadDir || 'uploads', rows[0].file_path);
    if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, message: 'File không tồn tại' });
    res.download(filePath, rows[0].file_name);
  } catch (err) { next(err); }
}

async function listCategories(req, res, next) {
  try {
    const { group_code } = req.query;
    let sql = `SELECT * FROM VKentMasterCategories WHERE 1=1`;
    const params = [];
    if (group_code) { params.push(group_code); sql += ` AND group_code = $${params.length}`; }
    sql += ` ORDER BY group_code, sort_order, name`;
    const { rows } = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function createCategory(req, res, next) {
  try {
    const { group_code, object_type, code, name, description, parent_id, sort_order, is_active } = req.body;
    if (!group_code || !name) return res.status(400).json({ success: false, message: 'Thiếu nhóm hoặc tên danh mục' });
    let finalCode = code;
    if (!finalCode) {
      finalCode = await nextCategoryCode(group_code, req.body.sub_type || null);
    }
    const file = req.file;
    const ext = file ? path.extname(file.originalname).toLowerCase() : '';
    const fileTypeMap = { '.pdf': 'pdf', '.docx': 'word', '.doc': 'word', '.xlsx': 'excel', '.xls': 'excel', '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.gif': 'image', '.webp': 'image' };
    const fileType = file ? (fileTypeMap[ext] || 'other') : null;
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VKentMasterCategories (group_code, object_type, code, name, description, parent_id, sort_order, is_active, file_name, file_path, file_size, mime_type, file_type, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14) RETURNING *`,
      [group_code, object_type || null, finalCode || null, name, description || null, parent_id || null, sort_order || 0, is_active !== false, file ? file.originalname : null, file ? file.filename : null, file ? file.size : null, file ? file.mimetype : null, fileType, now]
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

const CATEGORY_PREFIX = {
  khach_hang: 'DT',
  khoan_thu: 'THU',
  khoan_chi: 'CHI',
  duan_hopdong: 'DA',
  phong_ban: 'PB',
  tai_khoan_tien: 'TK',
  loai_chung_tu: 'CT',
  trang_thai: 'CFG',
  trang_thai_tai_san: 'TS',
};

async function nextCategoryCode(group_code, subType) {
  const prefix = CATEGORY_PREFIX[group_code] || 'CAT';
  const fullPrefix = subType ? `${prefix}-${subType}` : prefix;
  const { rows } = await pool.query(
    `SELECT code FROM VKentMasterCategories WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
    [`${fullPrefix}-%`]
  );
  let seq = 1;
  if (rows[0] && rows[0].code) {
    const m = rows[0].code.match(/-(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  const pad = group_code === 'khach_hang' ? 4 : 3;
  return `${fullPrefix}-${String(seq).padStart(pad, '0')}`;
}

async function updateCategory(req, res, next) {
  try {
    const fields = {};
    ['group_code','object_type','code','name','description','parent_id','sort_order','is_active'].forEach(k => { if (req.body[k] !== undefined) fields[k] = req.body[k]; });
    const file = req.file;
    if (file) {
      const ext = path.extname(file.originalname).toLowerCase();
      const fileTypeMap = { '.pdf': 'pdf', '.docx': 'word', '.doc': 'word', '.xlsx': 'excel', '.xls': 'excel', '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.gif': 'image', '.webp': 'image' };
      fields.file_name = file.originalname;
      fields.file_path = file.filename;
      fields.file_size = file.size;
      fields.mime_type = file.mimetype;
      fields.file_type = fileTypeMap[ext] || 'other';
    } else if (req.body.remove_file === 'true') {
      fields.file_name = null;
      fields.file_path = null;
      fields.file_size = null;
      fields.mime_type = null;
      fields.file_type = null;
    }
    fields.updated_at = new Date().toISOString();
    const setClause = Object.keys(fields).map((k, idx) => `${k} = $${idx + 1}`).join(', ');
    const setValues = [...Object.values(fields), req.params.id];
    const { rows } = await pool.query(`UPDATE VKentMasterCategories SET ${setClause} WHERE id = $${setValues.length} RETURNING *`, setValues);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục' });
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

async function deleteCategory(req, res, next) {
  try {
    const { rows } = await pool.query('DELETE FROM VKentMasterCategories WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục' });
    res.json({ success: true, message: 'Đã xóa danh mục' });
  } catch (err) { next(err); }
}

async function listCategories(req, res, next) {
  try {
    const { group_code } = req.query;
    let sql = `SELECT * FROM VKentMasterCategories WHERE 1=1`;
    const params = [];
    if (group_code) { params.push(group_code); sql += ` AND group_code = $${params.length}`; }
    sql += ` ORDER BY group_code, sort_order, name`;
    const { rows } = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

const LOAN_CODE_PREFIX = 'KV';
const ASSET_CODE_PREFIX = 'TS';

async function nextLoanCode() {
  const year = new Date().getFullYear();
  const { rows } = await pool.query(
    `SELECT code FROM VKentLoans WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
    [`${LOAN_CODE_PREFIX}-${year}-%`]
  );
  let seq = 1;
  if (rows[0] && rows[0].code) {
    const m = rows[0].code.match(/-(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  return `${LOAN_CODE_PREFIX}-${year}-${String(seq).padStart(3, '0')}`;
}

async function nextAssetCode() {
  const year = new Date().getFullYear();
  const { rows } = await pool.query(
    `SELECT code FROM VKentFixedAssets WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
    [`${ASSET_CODE_PREFIX}-${year}-%`]
  );
  let seq = 1;
  if (rows[0] && rows[0].code) {
    const m = rows[0].code.match(/-(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  return `${ASSET_CODE_PREFIX}-${year}-${String(seq).padStart(3, '0')}`;
}

function loanStatus(row) {
  const remaining = Number(row.total_limit) - Number(row.disbursed_amount || 0);
  if (remaining <= 0.01) return 'completed';
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const maturity = new Date(`${row.maturity_date}T00:00:00Z`);
  if (Number.isNaN(maturity.getTime())) return 'active';
  const days = Math.floor((maturity - today) / 86400000);
  if (days < 0) return 'matured';
  if (days <= 30) return 'due_soon';
  return 'active';
}

async function loadLoanWithSummary(loanId) {
  const { rows } = await pool.query(
    `SELECT l.*, u.full_name AS created_by_name,
       COALESCE((SELECT SUM(d.amount) FROM VKentLoanDisbursements d WHERE d.loan_id = l.id), 0) AS disbursed_amount,
       (SELECT COUNT(*) FROM VKentLoanDisbursements d WHERE d.loan_id = l.id)::int AS disbursement_count
     FROM VKentLoans l
     LEFT JOIN users u ON u.id = l.created_by
     WHERE l.id = $1`,
    [loanId]
  );
  if (!rows[0]) return null;
  const loan = rows[0];
  loan.total_limit = Number(loan.total_limit);
  loan.disbursed_amount = Number(loan.disbursed_amount || 0);
  loan.remaining_amount = Number((loan.total_limit - loan.disbursed_amount).toFixed(2));
  loan.status = loanStatus(loan);
  const { rows: disbursements } = await pool.query(
    `SELECT d.*, t.code AS transaction_code, t.title AS transaction_title, t.type AS transaction_type
     FROM VKentLoanDisbursements d
     LEFT JOIN VKentFinanceTransactions t ON t.id = d.transaction_id
     WHERE d.loan_id = $1
     ORDER BY d.disbursement_date DESC, d.id DESC`,
    [loanId]
  );
  loan.disbursements = disbursements;
  return loan;
}

async function insertLoanTransaction({
  title, type, amount, paymentDate, categoryId, accountId, method, contactName, reason, createdBy,
}) {
  const period = await getPeriodForDate(paymentDate);
  if (!period) throw new Error('Không tìm thấy kỳ kế toán cho ngày thanh toán');
  if (period.status === 'closed') throw new Error('Kỳ đã đóng, không được tạo phiếu thu/chi');
  const code = await nextCode(type === 'Thu' ? 'transactionThu' : 'transactionChi');
  const now = new Date().toISOString();
  const { rows } = await pool.query(
    `INSERT INTO VKentFinanceTransactions (code, title, type, category_id, department, amount, payment_date, account_id, method, linked_budget_id, contact_name, created_by, reason, status, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'completed',$14,$14) RETURNING *`,
    [code, title, type, categoryId || null, null, amount, paymentDate, accountId || null, method || 'transfer', null, contactName || null, createdBy, reason || null, now]
  );
  await insertSnapshot('VKentFinanceTransactionSnapshots', rows[0].id, 'create', null, rows[0], reason, createdBy);
  await insertAuditEntry('transaction', rows[0].id, 'create', null, rows[0], reason, createdBy);
  await recalcAccountBalance(accountId, period.id);
  return rows[0];
}

async function listLoans(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT l.*, u.full_name AS created_by_name,
         COALESCE((SELECT SUM(d.amount) FROM VKentLoanDisbursements d WHERE d.loan_id = l.id), 0) AS disbursed_amount,
         (SELECT COUNT(*) FROM VKentLoanDisbursements d WHERE d.loan_id = l.id)::int AS disbursement_count
       FROM VKentLoans l
       LEFT JOIN users u ON u.id = l.created_by
       ORDER BY l.created_at DESC`
    );
    const data = rows.map((row) => {
      const loan = { ...row };
      loan.total_limit = Number(loan.total_limit);
      loan.disbursed_amount = Number(loan.disbursed_amount || 0);
      loan.remaining_amount = Number((loan.total_limit - loan.disbursed_amount).toFixed(2));
      loan.status = loanStatus(loan);
      return loan;
    });
    const summary = data.reduce((acc, l) => {
      acc.total_limit += l.total_limit;
      acc.disbursed += l.disbursed_amount;
      acc.remaining += l.remaining_amount;
      if (l.status === 'active' || l.status === 'due_soon') acc.active += 1;
      return acc;
    }, { total_limit: 0, disbursed: 0, remaining: 0, active: 0 });
    res.json({ success: true, data, summary });
  } catch (err) { next(err); }
}

async function createLoan(req, res, next) {
  try {
    const {
      bank_name, total_limit, purpose, start_date, end_date, maturity_date,
      disbursement_type = 'normal', note, disbursements = [], created_by,
    } = req.body;
    if (!bank_name || !start_date || !end_date || !maturity_date) {
      return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc của khoản vay' });
    }
    const totalLimit = Number(total_limit);
    if (!Number.isFinite(totalLimit) || totalLimit <= 0) {
      return res.status(400).json({ success: false, message: 'Tổng hạn mức vay phải lớn hơn 0' });
    }
    if (new Date(end_date) < new Date(start_date) || new Date(maturity_date) < new Date(end_date)) {
      return res.status(400).json({ success: false, message: 'Kỳ hạn và ngày đáo hạn không hợp lệ' });
    }
    if (!['normal', 'overdraft'].includes(disbursement_type)) {
      return res.status(400).json({ success: false, message: 'Loại giải ngân không hợp lệ' });
    }
    const list = Array.isArray(disbursements) ? disbursements : [];
    let disbursed = 0;
    for (const d of list) {
      const amount = Number(d.amount);
      if (!d.date || !Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Mỗi lần giải ngân cần ngày và số tiền lớn hơn 0' });
      }
      disbursed += amount;
      if (disbursed > totalLimit + 0.01) {
        return res.status(400).json({ success: false, message: 'Tổng giải ngân vượt hạn mức vay' });
      }
    }
    for (const d of list) {
      const period = await getPeriodForDate(d.date);
      if (!period) {
        return res.status(400).json({ success: false, message: `Không tìm thấy kỳ kế toán cho ngày giải ngân ${d.date}` });
      }
      if (period.status === 'closed') {
        return res.status(400).json({ success: false, message: `Kỳ kế toán của ngày ${d.date} đã đóng` });
      }
    }

    const code = await nextLoanCode();
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VKentLoans (code, bank_name, total_limit, purpose, start_date, end_date, maturity_date, disbursement_type, note, created_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING *`,
      [code, bank_name, totalLimit, purpose || null, start_date, end_date, maturity_date, disbursement_type, note || null, (created_by && !isNaN(parseInt(created_by,10))) ? parseInt(created_by,10) : req.user.id, now]
    );
    const loan = rows[0];

    for (const d of list) {
      const amount = Number(d.amount);
      const { rows: dRows } = await pool.query(
        `INSERT INTO VKentLoanDisbursements (loan_id, disbursement_date, amount, disbursement_type, note, created_by)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [loan.id, d.date, amount, d.disbursement_type || (disbursement_type === 'overdraft' ? 'overdraft' : 'invoice_request'), d.note || null, req.user.id]
      );
      const disbursement = dRows[0];
      const tx = await insertLoanTransaction({
        title: `Giải ngân khoản vay ${loan.code}`,
        type: 'Thu',
        amount,
        paymentDate: d.date,
        categoryId: d.category_id || null,
        accountId: d.account_id || null,
        method: d.method || 'transfer',
        contactName: loan.bank_name,
        reason: d.note || `Giải ngân khoản vay ${loan.code}`,
        createdBy: req.user.id,
      });
      await pool.query('UPDATE VKentLoanDisbursements SET transaction_id = $1 WHERE id = $2', [tx.id, disbursement.id]);
      disbursement.transaction_id = tx.id;
    }

    await insertAuditEntry('loan', loan.id, 'create', null, loan, note || null, req.user.id);
    res.status(201).json({ success: true, data: await loadLoanWithSummary(loan.id) });
  } catch (err) { next(err); }
}

async function updateLoan(req, res, next) {
  try {
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentLoans WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy khoản vay' });
    const { bank_name, total_limit, purpose, start_date, end_date, maturity_date, disbursement_type, note } = req.body;
    if (!bank_name || !start_date || !end_date || !maturity_date) {
      return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc của khoản vay' });
    }
    const totalLimit = Number(total_limit ?? rows[0].total_limit);
    if (!Number.isFinite(totalLimit) || totalLimit <= 0) {
      return res.status(400).json({ success: false, message: 'Tổng hạn mức vay phải lớn hơn 0' });
    }
    if (new Date(end_date) < new Date(start_date) || new Date(maturity_date) < new Date(end_date)) {
      return res.status(400).json({ success: false, message: 'Kỳ hạn và ngày đáo hạn không hợp lệ' });
    }
    const { rows: agg } = await pool.query('SELECT COALESCE(SUM(amount),0) AS total FROM VKentLoanDisbursements WHERE loan_id = $1', [id]);
    const disbursed = Number(agg[0].total || 0);
    if (totalLimit < disbursed - 0.01) {
      return res.status(400).json({ success: false, message: 'Hạn mức không nhỏ hơn tổng tiền đã giải ngân' });
    }
    if (disbursement_type && !['normal', 'overdraft'].includes(disbursement_type)) {
      return res.status(400).json({ success: false, message: 'Loại giải ngân không hợp lệ' });
    }
    await pool.query(
      `UPDATE VKentLoans
       SET bank_name=$1, total_limit=$2, purpose=$3, start_date=$4, end_date=$5, maturity_date=$6, disbursement_type=$7, note=$8, updated_at=NOW()
       WHERE id=$9`,
      [bank_name, totalLimit, purpose || null, start_date, end_date, maturity_date, disbursement_type || rows[0].disbursement_type, note || null, id]
    );
    await insertAuditEntry('loan', id, 'update', rows[0], (await pool.query('SELECT * FROM VKentLoans WHERE id = $1', [id])).rows[0], req.body.reason || null, req.user.id);
    res.json({ success: true, data: await loadLoanWithSummary(id) });
  } catch (err) { next(err); }
}

async function deleteLoan(req, res, next) {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      `SELECT l.*, (SELECT COUNT(*) FROM VKentLoanDisbursements d WHERE d.loan_id = l.id)::int AS disbursement_count
       FROM VKentLoans l WHERE l.id = $1`,
      [id]
    );
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy khoản vay' });
    if (rows[0].disbursement_count > 0) {
      return res.status(400).json({ success: false, message: 'Không thể xóa khoản vay đã có lịch sử giải ngân' });
    }
    await insertAuditEntry('loan', id, 'delete', rows[0], null, req.body.reason || null, req.user.id);
    await pool.query('DELETE FROM VKentLoans WHERE id = $1', [id]);
    res.json({ success: true, message: 'Đã xóa khoản vay' });
  } catch (err) { next(err); }
}

async function addLoanDisbursement(req, res, next) {
  try {
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentLoans WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy khoản vay' });
    const loan = rows[0];
    const { date, amount, disbursement_type, note, account_id, category_id, method } = req.body;
    const value = Number(amount);
    if (!date || !Number.isFinite(value) || value <= 0) {
      return res.status(400).json({ success: false, message: 'Ngày giải ngân và số tiền hợp lệ là bắt buộc' });
    }
    const { rows: agg } = await pool.query('SELECT COALESCE(SUM(amount),0) AS total FROM VKentLoanDisbursements WHERE loan_id = $1', [id]);
    if (Number(agg[0].total || 0) + value > Number(loan.total_limit) + 0.01) {
      return res.status(400).json({ success: false, message: 'Tổng giải ngân vượt hạn mức vay' });
    }
    const period = await getPeriodForDate(date);
    if (!period) {
      return res.status(400).json({ success: false, message: `Không tìm thấy kỳ kế toán cho ngày ${date}` });
    }
    if (period.status === 'closed') {
      return res.status(400).json({ success: false, message: `Kỳ kế toán của ngày ${date} đã đóng` });
    }
    const { rows: dRows } = await pool.query(
      `INSERT INTO VKentLoanDisbursements (loan_id, disbursement_date, amount, disbursement_type, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [id, date, value, disbursement_type || (loan.disbursement_type === 'overdraft' ? 'overdraft' : 'invoice_request'), note || null, req.user.id]
    );
    const disbursement = dRows[0];
    const tx = await insertLoanTransaction({
      title: `Giải ngân khoản vay ${loan.code}`,
      type: 'Thu',
      amount: value,
      paymentDate: date,
      categoryId: category_id || null,
      accountId: account_id || null,
      method: method || 'transfer',
      contactName: loan.bank_name,
      reason: note || `Giải ngân khoản vay ${loan.code}`,
      createdBy: req.user.id,
    });
    await pool.query('UPDATE VKentLoanDisbursements SET transaction_id = $1 WHERE id = $2', [tx.id, disbursement.id]);
    disbursement.transaction_id = tx.id;
    res.status(201).json({ success: true, data: await loadLoanWithSummary(id) });
  } catch (err) { next(err); }
}

async function addLoanRepayment(req, res, next) {
  try {
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentLoans WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy khoản vay' });
    const loan = rows[0];
    const { date, type, amount, note, account_id, category_id, method } = req.body;
    const value = Number(amount);
    if (!date || !['principal', 'interest', 'fee'].includes(type) || !Number.isFinite(value) || value <= 0) {
      return res.status(400).json({ success: false, message: 'Ngày, loại trả nợ và số tiền hợp lệ là bắt buộc' });
    }
    const labels = { principal: 'Trả nợ gốc', interest: 'Trả lãi', fee: 'Trả phí vay' };
    const period = await getPeriodForDate(date);
    if (!period) {
      return res.status(400).json({ success: false, message: `Không tìm thấy kỳ kế toán cho ngày ${date}` });
    }
    if (period.status === 'closed') {
      return res.status(400).json({ success: false, message: `Kỳ kế toán của ngày ${date} đã đóng` });
    }
    const { rows: rRows } = await pool.query(
      `INSERT INTO VKentLoanRepayments (loan_id, repayment_date, type, amount, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [id, date, type, value, note || null, req.user.id]
    );
    const repayment = rRows[0];
    const tx = await insertLoanTransaction({
      title: `${labels[type]} khoản vay ${loan.code}`,
      type: 'Chi',
      amount: value,
      paymentDate: date,
      categoryId: category_id || null,
      accountId: account_id || null,
      method: method || 'transfer',
      contactName: loan.bank_name,
      reason: note || `${labels[type]} khoản vay ${loan.code}`,
      createdBy: req.user.id,
    });
    await pool.query('UPDATE VKentLoanRepayments SET transaction_id = $1 WHERE id = $2', [tx.id, repayment.id]);
    repayment.transaction_id = tx.id;
    res.status(201).json({ success: true, data: await loadLoanWithSummary(id) });
  } catch (err) { next(err); }
}

async function getLoanHistory(req, res, next) {
  try {
    const { id } = req.params;
    const loan = await loadLoanWithSummary(id);
    if (!loan) return res.status(404).json({ success: false, message: 'Không tìm thấy khoản vay' });
    const { rows } = await pool.query(
      `SELECT 'disbursement' AS entry_type, d.id AS entry_id, d.disbursement_date AS entry_date, d.amount,
              d.disbursement_type AS subtype, d.note, d.transaction_id, t.code AS transaction_code,
              t.title AS transaction_title, 'Thu' AS direction
       FROM VKentLoanDisbursements d
       LEFT JOIN VKentFinanceTransactions t ON t.id = d.transaction_id
       WHERE d.loan_id = $1
       UNION ALL
       SELECT 'repayment', r.id, r.repayment_date, r.amount, r.type, r.note, r.transaction_id,
              t.code, t.title, 'Chi'
       FROM VKentLoanRepayments r
       LEFT JOIN VKentFinanceTransactions t ON t.id = r.transaction_id
       WHERE r.loan_id = $1`,
      [id]
    );
    const entries = rows.map((r) => ({ ...r, amount: Number(r.amount) }));
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const maturity = new Date(`${loan.maturity_date}T00:00:00Z`);
    if (!Number.isNaN(maturity.getTime())) {
      const days = Math.floor((maturity - today) / 86400000);
      if (days <= 0) {
        entries.unshift({
          entry_type: 'maturity', entry_id: null, entry_date: loan.maturity_date, amount: 0,
          subtype: 'maturity', note: 'Khoản vay đã đến ngày đáo hạn', transaction_id: null,
          transaction_code: null, transaction_title: null, direction: null, title: 'Đáo hạn khoản vay',
        });
      } else if (days <= 30) {
        entries.unshift({
          entry_type: 'due', entry_id: null, entry_date: loan.maturity_date, amount: 0,
          subtype: 'due', note: 'Khoản vay sắp đến hạn', transaction_id: null,
          transaction_code: null, transaction_title: null, direction: null, title: 'Khoản vay đến hạn',
        });
      }
    }
    entries.sort((a, b) => String(b.entry_date || '').localeCompare(String(a.entry_date || '')) || (b.entry_id || 0) - (a.entry_id || 0));
    res.json({
      success: true,
      data: {
        loan,
        entries,
        summary: {
          total_limit: loan.total_limit,
          disbursed: loan.disbursed_amount,
          remaining: loan.remaining_amount,
          status: loan.status,
        },
      },
    });
  } catch (err) { next(err); }
}

async function listAssets(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT a.*, mc.name AS document_type_name, u.full_name AS created_by_name
       FROM VKentFixedAssets a
       LEFT JOIN VKentMasterCategories mc ON mc.id = a.document_type_id
       LEFT JOIN users u ON u.id = a.created_by
       ORDER BY a.created_at DESC`
    );
    const summary = rows.reduce((acc, a) => {
      const value = Number(a.value || 0);
      acc.total_value += value;
      acc.count += 1;
      if (a.status === 'mortgaged') acc.mortgaged_value += value;
      return acc;
    }, { total_value: 0, mortgaged_value: 0, count: 0 });
    res.json({ success: true, data: rows, summary });
  } catch (err) { next(err); }
}

async function createAsset(req, res, next) {
  try {
    const { name, value, document_type_id, status = 'owned', location, note } = req.body;
    if (!name || value === undefined || value === null) {
      return res.status(400).json({ success: false, message: 'Thiếu tên tài sản hoặc giá trị tài sản' });
    }
    const assetValue = Number(value);
    if (!Number.isFinite(assetValue) || assetValue < 0) {
      return res.status(400).json({ success: false, message: 'Giá trị tài sản không hợp lệ' });
    }
    if (!['owned', 'mortgaged'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Trạng thái tài sản không hợp lệ' });
    }
    const code = await nextAssetCode();
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VKentFixedAssets (code, name, value, document_type_id, status, location, note, created_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING *`,
      [code, name, assetValue, document_type_id || null, status, location || null, note || null, req.user.id, now]
    );
    await insertAuditEntry('asset', rows[0].id, 'create', null, rows[0], note || null, req.user.id);
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

async function updateAsset(req, res, next) {
  try {
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentFixedAssets WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy tài sản' });
    const { name, value, document_type_id, status, location, note } = req.body;
    const assetValue = Number(value ?? rows[0].value);
    if (!name || !Number.isFinite(assetValue) || assetValue < 0) {
      return res.status(400).json({ success: false, message: 'Thông tin tài sản không hợp lệ' });
    }
    if (status && !['owned', 'mortgaged'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Trạng thái tài sản không hợp lệ' });
    }
    const { rows: updated } = await pool.query(
      `UPDATE VKentFixedAssets
       SET name=$1, value=$2, document_type_id=$3, status=$4, location=$5, note=$6, updated_at=NOW()
       WHERE id=$7 RETURNING *`,
      [name, assetValue, document_type_id !== undefined ? document_type_id : rows[0].document_type_id, status || rows[0].status, location !== undefined ? location : rows[0].location, note !== undefined ? note : rows[0].note, id]
    );
    await insertAuditEntry('asset', id, 'update', rows[0], updated[0], req.body.reason || null, req.user.id);
    res.json({ success: true, data: updated[0] });
  } catch (err) { next(err); }
}

async function deleteAsset(req, res, next) {
  try {
    const { rows: before } = await pool.query('SELECT * FROM VKentFixedAssets WHERE id = $1', [req.params.id]);
    if (!before[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy tài sản' });
    await insertAuditEntry('asset', req.params.id, 'delete', before[0], null, req.body.reason || null, req.user.id);
    const { rows } = await pool.query('DELETE FROM VKentFixedAssets WHERE id = $1 RETURNING id', [req.params.id]);
    res.json({ success: true, message: 'Đã xóa tài sản' });
  } catch (err) { next(err); }
}

module.exports = {
  listBudgets, listPeriods, getBudget, createBudget, updateBudget, approveBudget, deleteBudget, exportBudgets,
  listTransactions, createTransaction, updateTransaction, deleteTransaction,
  listOpeningBalances, setOpeningBalance, closePeriod,
  listCategories, createCategory, updateCategory, deleteCategory, downloadCategory,
  categoryUpload,
  listAudit,
  listLoans, createLoan, updateLoan, deleteLoan, addLoanDisbursement, addLoanRepayment, getLoanHistory,
  listAssets, createAsset, updateAsset, deleteAsset,
};
