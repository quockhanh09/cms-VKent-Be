const { pool } = require('../db/db');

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
  const { rows } = await pool.query(
    `SELECT * FROM VKentFinancePeriods WHERE start_date <= $1 AND end_date >= $1 ORDER BY id DESC LIMIT 1`,
    [date]
  );
  return rows[0] || null;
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
  await pool.query(
    `INSERT INTO ${table} (resource_id, action, before_data, after_data, reason, changed_by, changed_at)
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
    if (!title || !type || !period_id) return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc' });
    const period = await pool.query('SELECT status FROM VKentFinancePeriods WHERE id = $1', [period_id]);
    if (!period.rows[0]) return res.status(400).json({ success: false, message: 'Kỳ không hợp lệ' });
    if (period.rows[0].status === 'closed') return res.status(403).json({ success: false, message: 'Kỳ đã chốt, không thể tạo dự toán' });

    const code = await nextCode('budget');
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VKentFinanceBudgets (code, title, type, period_id, department, amount, planned_payment_date, status, proposed_by, reason, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,$10) RETURNING *`,
      [code, title, type, period_id, department || null, amount || 0, planned_payment_date || null, proposed_by || req.user.id, reason || null, now]
    );
    await insertSnapshot('VKentFinanceBudgetSnapshots', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    await insertAuditEntry('budget', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    res.status(201).json({ success: true, data: rows[0] });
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
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

async function createTransaction(req, res, next) {
  try {
    const { title, type, category_id, department, amount, payment_date, account_id, method, linked_budget_id, contact_name, reason, created_by } = req.body;
    if (!title || !type || !payment_date) return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc' });
    const period = await getPeriodForDate(payment_date);
    if (!period) return res.status(400).json({ success: false, message: 'Không tìm thấy kỳ kế toán cho ngày thanh toán' });
    if (period.status === 'closed') return res.status(403).json({ success: false, message: 'Kỳ đã chốt, không thể tạo phiếu thu/chi' });

    const code = await nextCode(type === 'Thu' ? 'transactionThu' : 'transactionChi');
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VKentFinanceTransactions (code, title, type, category_id, department, amount, payment_date, account_id, method, linked_budget_id, contact_name, created_by, reason, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'completed',$14,$14) RETURNING *`,
      [code, title, type, category_id || null, department || null, amount || 0, payment_date, account_id || null, method || 'cash', linked_budget_id || null, contact_name || null, created_by || req.user.id, reason || null, now]
    );
    await insertSnapshot('VKentFinanceTransactionSnapshots', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    await insertAuditEntry('transaction', rows[0].id, 'create', null, rows[0], reason, req.user.id);
    await recalcAccountBalance(account_id, period.id);
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

async function updateTransaction(req, res, next) {
  try {
    if (!requireReason(req, res)) return;
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM VKentFinanceTransactions WHERE id = $1', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu thu/chi' });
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
    const { rows } = await pool.query(
      `INSERT INTO VKentMasterCategories (group_code, object_type, code, name, description, parent_id, sort_order, is_active, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING *`,
      [group_code, object_type || null, code || null, name, description || null, parent_id || null, sort_order || 0, is_active !== false, new Date().toISOString()]
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

async function updateCategory(req, res, next) {
  try {
    const fields = {};
    ['group_code','object_type','code','name','description','parent_id','sort_order','is_active'].forEach(k => { if (req.body[k] !== undefined) fields[k] = req.body[k]; });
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

module.exports = {
  listBudgets, getBudget, createBudget, updateBudget, approveBudget, deleteBudget, exportBudgets,
  listTransactions, createTransaction, updateTransaction, deleteTransaction,
  listOpeningBalances, setOpeningBalance, closePeriod,
  listCategories, createCategory, updateCategory, deleteCategory,
  listAudit,
};
