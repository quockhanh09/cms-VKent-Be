const { pool } = require('../db/db');

async function listStaff(req, res, next) {
  try {
    const { search, dept, status } = req.query;
    let params = [];
    let sql = `SELECT v.*, u.username AS linked_username FROM VkStaff v LEFT JOIN users u ON u.id = v.user_id WHERE 1=1`;
    let idx = 1;
    if (search) {
      sql += ` AND (v.full_name ILIKE $${idx} OR v.role ILIKE $${idx} OR v.dept ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }
    if (dept) {
      sql += ` AND v.dept = $${idx}`;
      params.push(dept);
      idx++;
    }
    if (status) {
      sql += ` AND v.status = $${idx}`;
      params.push(status);
      idx++;
    }
    sql += ` ORDER BY v.created_at DESC`;
    const { rows } = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
}

async function getStaff(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM VkStaff WHERE id = $1', [id]);
    const s = rows[0];
    if (!s) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự' });
    }
    res.json({ success: true, data: s });
  } catch (err) {
    next(err);
  }
}

async function createStaff(req, res, next) {
  try {
    const { full_name, role, dept, email, phone, status } = req.body;
    if (!full_name || !String(full_name).trim()) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập họ tên' });
    }
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO VkStaff (full_name, role, dept, email, phone, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
      [
        String(full_name).trim(),
        role || null,
        dept || null,
        email || null,
        phone || null,
        status || 'Thử việc',
        now,
      ]
    );
    if (!rows || rows.length === 0) {
      return res.status(500).json({ success: false, message: 'Thêm nhân sự thất bại' });
    }
    res.status(201).json({ success: true, message: 'Thêm nhân sự thành công', data: { id: rows[0].id } });
  } catch (err) {
    console.error('createStaff error:', err.message);
    return res.status(500).json({ success: false, message: 'Thêm nhân sự thất bại: ' + err.message });
  }
}

async function updateStaff(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { full_name, role, dept, email, phone, status, user_id } = req.body;
    const updateFields = [];
    const params = [];
    let idx = 1;
    if (full_name !== undefined) { updateFields.push(`full_name = $${idx++}`); params.push(String(full_name).trim()); }
    if (role !== undefined) { updateFields.push(`role = $${idx++}`); params.push(role || null); }
    if (dept !== undefined) { updateFields.push(`dept = $${idx++}`); params.push(dept || null); }
    if (email !== undefined) { updateFields.push(`email = $${idx++}`); params.push(email || null); }
    if (phone !== undefined) { updateFields.push(`phone = $${idx++}`); params.push(phone || null); }
    if (status !== undefined) { updateFields.push(`status = $${idx++}`); params.push(status || null); }
    if (user_id !== undefined) { updateFields.push(`user_id = $${idx++}`); params.push(user_id || null); }
    if (updateFields.length === 0) {
      return res.status(400).json({ success: false, message: 'Không có dữ liệu để cập nhật' });
    }
    updateFields.push(`updated_at = $${idx++}`);
    params.push(new Date().toISOString());
    params.push(id);
    const { rows } = await pool.query(
      `UPDATE VkStaff SET ${updateFields.join(', ')} WHERE id = $${idx} RETURNING id`,
      params
    );
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự' });
    }
    res.json({ success: true, message: 'Cập nhật nhân sự thành công' });
  } catch (err) {
    console.error('updateStaff error:', err.message);
    next(err);
  }
}

async function deleteStaff(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query('DELETE FROM VkStaff WHERE id = $1 RETURNING id', [id]);
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự' });
    }
    res.json({ success: true, message: 'Xóa nhân sự thành công' });
  } catch (err) {
    next(err);
  }
}

async function linkUser(req, res, next) {
  try {
    const staffId = parseInt(req.params.id, 10);
    const { user_id } = req.body;
    const { rows } = await pool.query(
      'UPDATE VkStaff SET user_id = $1, updated_at = $2 WHERE id = $3 RETURNING id',
      [user_id || null, new Date().toISOString(), staffId]
    );
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự' });
    }
    res.json({ success: true, message: 'Liên kết tài khoản thành công' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listStaff,
  getStaff,
  createStaff,
  updateStaff,
  deleteStaff,
  linkUser,
};