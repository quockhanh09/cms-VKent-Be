const { pool } = require('../db/db');

async function listBranches(req, res, next) {
  try {
    const { type, is_active } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    let idx = 1;
    if (type) { where += ` AND type = $${idx++}`; params.push(type); }
    if (is_active !== undefined) { where += ` AND is_active = $${idx++}`; params.push(is_active === 'true'); }
    const { rows: branches } = await pool.query(`SELECT * FROM branches ${where} ORDER BY name ASC`, params);
    res.json({ success: true, data: branches });
  } catch (err) {
    next(err);
  }
}

async function getBranch(req, res, next) {
  try {
    const branchId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM branches WHERE id = $1', [branchId]);
    const branch = rows[0];
    if (!branch) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phân hệ / phòng ban' });
    }
    const { rows: users } = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.email, ub.is_default
       FROM user_branches ub
       JOIN users u ON u.id = ub.user_id
       WHERE ub.branch_id = $1`,
      [branchId]
    );
    res.json({ success: true, data: { ...branch, users } });
  } catch (err) {
    next(err);
  }
}

async function createBranch(req, res, next) {
  try {
    const { name, code, type, parent_id, description } = req.body;
    if (!name || !code) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tên và mã phân hệ' });
    }
    const { rows: existing } = await pool.query('SELECT id FROM branches WHERE code = $1', [code]);
    if (existing.length > 0) {
      return res.status(409).json({ success: false, message: 'Mã phân hệ đã tồn tại' });
    }
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO branches (name, code, type, parent_id, description, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, true, $6) RETURNING id`,
      [name, code, type || 'branch', parent_id || null, description || null, now]
    );
    res.status(201).json({ success: true, message: 'Tạo phân hệ thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function updateBranch(req, res, next) {
  try {
    const branchId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM branches WHERE id = $1', [branchId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phân hệ / phòng ban' });
    }
    const { name, code, type, parent_id, description, is_active } = req.body;
    const updateFields = [];
    const params = [];
    let idx = 1;
    if (name !== undefined) { updateFields.push(`name = $${idx++}`); params.push(name); }
    if (code !== undefined) { updateFields.push(`code = $${idx++}`); params.push(code); }
    if (type !== undefined) { updateFields.push(`type = $${idx++}`); params.push(type); }
    if (parent_id !== undefined) { updateFields.push(`parent_id = $${idx++}`); params.push(parent_id); }
    if (description !== undefined) { updateFields.push(`description = $${idx++}`); params.push(description); }
    if (is_active !== undefined) { updateFields.push(`is_active = $${idx++}`); params.push(is_active === true || is_active === 1); }
    params.push(branchId);
    if (updateFields.length > 0) {
      await pool.query(`UPDATE branches SET ${updateFields.join(', ')} WHERE id = $${idx}`, params);
    }
    res.json({ success: true, message: 'Cập nhật phân hệ thành công' });
  } catch (err) {
    next(err);
  }
}

async function deleteBranch(req, res, next) {
  try {
    const branchId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM branches WHERE id = $1', [branchId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phân hệ / phòng ban' });
    }
    const { rows: countRows } = await pool.query('SELECT COUNT(*) AS cnt FROM user_branches WHERE branch_id = $1', [branchId]);
    if (parseInt(countRows[0].cnt, 10) > 0) {
      return res.status(400).json({ success: false, message: 'Phân hệ đang có người dùng gán, không thể xóa' });
    }
    await pool.query('DELETE FROM branches WHERE id = $1', [branchId]);
    res.json({ success: true, message: 'Xóa phân hệ thành công' });
  } catch (err) {
    next(err);
  }
}

async function switchBranch(req, res, next) {
  try {
    const { branch_id } = req.body;
    if (!branch_id) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn phân hệ' });
    }
    const userId = req.user.id;
    const { rows: branchRows } = await pool.query('SELECT * FROM branches WHERE id = $1', [branch_id]);
    const branch = branchRows[0];
    if (!branch) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phân hệ' });
    }
    const { rows: accessRows } = await pool.query('SELECT 1 FROM user_branches WHERE user_id = $1 AND branch_id = $2', [userId, branch_id]);
    if (accessRows.length === 0) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập phân hệ này' });
    }
    await pool.query('UPDATE user_branches SET is_default = false WHERE user_id = $1', [userId]);
    await pool.query('UPDATE user_branches SET is_default = true WHERE user_id = $1 AND branch_id = $2', [userId, branch_id]);
    res.json({ success: true, message: `Đã chuyển sang phân hệ ${branch.name}`, data: { branch } });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listBranches,
  getBranch,
  createBranch,
  updateBranch,
  deleteBranch,
  switchBranch,
};
