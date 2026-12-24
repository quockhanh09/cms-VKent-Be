const { pool } = require('../db/db');
const bcrypt = require('bcryptjs');
const { getUserBranches, getUserRolesWithBranches, getUserPermissions } = require('../middleware/rbac');

async function listUsers(req, res, next) {
  try {
    const { page = 1, limit = 20, search, is_active, role_id, branch_id } = req.query;

    let where = 'WHERE 1=1';
    const params = [];
    let idx = 1;

    if (search) {
      where += ` AND (u.full_name ILIKE $${idx} OR u.username ILIKE $${idx + 1} OR u.email ILIKE $${idx + 2})`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      idx += 3;
    }

    if (is_active !== undefined) {
      where += ` AND u.is_active = $${idx}`;
      params.push(is_active === 'true');
      idx++;
    }

    if (role_id) {
      where += ` AND ur.role_id = $${idx}`;
      params.push(role_id);
      idx++;
    }

    if (branch_id) {
      where += ` AND ub.branch_id = $${idx}`;
      params.push(branch_id);
      idx++;
    }

    const query = `
      SELECT u.id, u.username, u.email, u.full_name, u.avatar, u.phone, u.is_active, u.is_locked,
             u.is_system, u.is_immutable, u.is_deletable, u.last_login_at, u.created_at,
             STRING_AGG(DISTINCT r.name, ',') AS roles,
             STRING_AGG(DISTINCT b.name, ',') AS branches
      FROM users u
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      LEFT JOIN user_branches ub ON ub.user_id = u.id
      LEFT JOIN branches b ON b.id = ub.branch_id
      ${where}
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `;

    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const countQuery = `SELECT COUNT(*) AS cnt FROM (${query}) AS sub`;
    const { rows: countRows } = await pool.query(countQuery, params);
    const total = parseInt(countRows[0].cnt, 10);

    const { rows: users } = await pool.query(query + ` LIMIT $${idx} OFFSET $${idx + 1}`, [...params, parseInt(limit, 10), offset]);

    const mapped = users.map((u) => ({
      ...u,
      is_system: u.is_system === true,
      is_immutable: u.is_immutable === true,
      is_deletable: u.is_deletable === true,
      is_active: u.is_active === true,
      is_locked: u.is_locked === true,
      roles: u.roles ? u.roles.split(',') : [],
      branches: u.branches ? u.branches.split(',') : [],
    }));

    res.json({
      success: true,
      data: mapped,
      pagination: { page: parseInt(page, 10), limit: parseInt(limit, 10), total, totalPages: Math.ceil(total / parseInt(limit, 10)) },
    });
  } catch (err) {
    next(err);
  }
}

async function getUser(req, res, next) {
  try {
    const userId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
    const user = rows[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    }

    const branches = await getUserBranches(userId);
    const roles = await getUserRolesWithBranches(userId);
    const permissions = await getUserPermissions(userId);

    res.json({
      success: true,
      data: {
        ...user,
        is_system: user.is_system === true,
        is_immutable: user.is_immutable === true,
        is_deletable: user.is_deletable === true,
        is_active: user.is_active === true,
        is_locked: user.is_locked === true,
        branches,
        roles,
        permissions,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function createUser(req, res, next) {
  try {
    const { username, email, password, full_name, phone, role_ids, branch_ids } = req.body;

    if (!username || !email || !password || !full_name) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ thông tin bắt buộc' });
    }

    const { rows: existing } = await pool.query('SELECT id FROM users WHERE username = $1 OR email = $2', [username, email]);
    if (existing.length > 0) {
      return res.status(409).json({ success: false, message: 'Tên đăng nhập hoặc email đã tồn tại' });
    }

    const saltRounds = 10;
    const hash = bcrypt.hashSync(password, saltRounds);
    const now = new Date().toISOString();

    const { rows } = await pool.query(
      `INSERT INTO users (username, email, password_hash, full_name, phone, is_active, is_locked, is_system, is_immutable, is_deletable, created_at, updated_at, created_by)
       VALUES ($1, $2, $3, $4, $5, true, false, false, false, true, $6, $7, $8) RETURNING id`,
      [username, email, hash, full_name, phone || null, now, now, req.user.id]
    );
    const userId = rows[0].id;

    if (role_ids && role_ids.length > 0) {
      for (const roleId of role_ids) {
        await pool.query(
          `INSERT INTO user_roles (user_id, role_id, branch_id, assigned_at, assigned_by) VALUES ($1, $2, NULL, $3, $4)`,
          [userId, roleId, now, req.user.id]
        );
      }
    }

    if (branch_ids && branch_ids.length > 0) {
      let first = true;
      for (const branchId of branch_ids) {
        await pool.query(
          `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by) VALUES ($1, $2, $3, $4, $5)`,
          [userId, branchId, first, now, req.user.id]
        );
        first = false;
      }
    }

    res.status(201).json({ success: true, message: 'Tạo người dùng thành công', data: { id: userId } });
  } catch (err) {
    next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const userId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT is_system, is_immutable FROM users WHERE id = $1', [userId]);
    const target = rows[0];
    if (!target) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    }

    if (target.is_system === true && target.is_immutable === true) {
      return res.status(403).json({ success: false, message: 'Tài khoản hệ thống bất biến, không thể sửa' });
    }

    const { email, full_name, phone, is_active, role_ids, branch_ids } = req.body;

    const updateFields = [];
    const params = [];
    let idx = 1;
    if (email !== undefined) { updateFields.push(`email = $${idx++}`); params.push(email); }
    if (full_name !== undefined) { updateFields.push(`full_name = $${idx++}`); params.push(full_name); }
    if (phone !== undefined) { updateFields.push(`phone = $${idx++}`); params.push(phone); }
    if (is_active !== undefined) { updateFields.push(`is_active = $${idx++}`); params.push(is_active === true || is_active === 1); }
    updateFields.push(`updated_at = $${idx++}`);
    params.push(new Date().toISOString());
    params.push(userId);

    if (updateFields.length > 1) {
      await pool.query(`UPDATE users SET ${updateFields.join(', ')} WHERE id = $${idx}`, params);
    }

    if (role_ids) {
      await pool.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
      const now = new Date().toISOString();
      for (const roleId of role_ids) {
        await pool.query(
          `INSERT INTO user_roles (user_id, role_id, branch_id, assigned_at, assigned_by) VALUES ($1, $2, NULL, $3, $4)`,
          [userId, roleId, now, req.user.id]
        );
      }
    }

    if (branch_ids) {
      await pool.query('DELETE FROM user_branches WHERE user_id = $1', [userId]);
      const now = new Date().toISOString();
      let first = true;
      for (const branchId of branch_ids) {
        await pool.query(
          `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by) VALUES ($1, $2, $3, $4, $5)`,
          [userId, branchId, first, now, req.user.id]
        );
        first = false;
      }
    }

    res.json({ success: true, message: 'Cập nhật người dùng thành công' });
  } catch (err) {
    next(err);
  }
}

async function deleteUser(req, res, next) {
  try {
    const userId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT is_system, is_immutable, is_deletable, username FROM users WHERE id = $1', [userId]);
    const target = rows[0];
    if (!target) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    }

    if (target.is_system === true && target.is_immutable === true) {
      return res.status(403).json({ success: false, message: `Tài khoản ${target.username} là hệ thống bất biến, không thể xóa` });
    }

    if (target.is_deletable === false) {
      return res.status(403).json({ success: false, message: `Tài khoản ${target.username} không thể xóa` });
    }

    const { rows: logRows } = await pool.query('SELECT COUNT(*) AS cnt FROM audit_logs WHERE user_id = $1', [userId]);
    if (parseInt(logRows[0].cnt, 10) > 0) {
      return res.status(400).json({ success: false, message: 'Tài khoản đã có lịch sử thao tác, vui lòng khóa/tạm ngừng thay vì xóa' });
    }

    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    res.json({ success: true, message: 'Xóa người dùng thành công' });
  } catch (err) {
    next(err);
  }
}

async function lockUser(req, res, next) {
  try {
    const userId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT is_system, is_immutable, username FROM users WHERE id = $1', [userId]);
    const target = rows[0];
    if (!target) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    }

    if (target.is_system === true && target.is_immutable === true) {
      return res.status(403).json({ success: false, message: `Tài khoản ${target.username} là hệ thống bất biến, không thể khóa` });
    }

    await pool.query('UPDATE users SET is_locked = true, updated_at = $1 WHERE id = $2', [new Date().toISOString(), userId]);
    res.json({ success: true, message: 'Khóa tài khoản thành công' });
  } catch (err) {
    next(err);
  }
}

async function unlockUser(req, res, next) {
  try {
    const userId = parseInt(req.params.id, 10);
    await pool.query('UPDATE users SET is_locked = false, updated_at = $1 WHERE id = $2', [new Date().toISOString(), userId]);
    res.json({ success: true, message: 'Mở khóa tài khoản thành công' });
  } catch (err) {
    next(err);
  }
}

async function suspendUser(req, res, next) {
  try {
    const userId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT is_system, is_immutable, username FROM users WHERE id = $1', [userId]);
    const target = rows[0];
    if (!target) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    }

    if (target.is_system === true && target.is_immutable === true) {
      return res.status(403).json({ success: false, message: `Tài khoản ${target.username} là hệ thống bất biến, không thể tạm ngừng` });
    }

    await pool.query('UPDATE users SET is_active = false, updated_at = $1 WHERE id = $2', [new Date().toISOString(), userId]);
    res.json({ success: true, message: 'Tạm ngừng tài khoản thành công' });
  } catch (err) {
    next(err);
  }
}

async function reactivateUser(req, res, next) {
  try {
    const userId = parseInt(req.params.id, 10);
    await pool.query('UPDATE users SET is_active = true, is_locked = false, updated_at = $1 WHERE id = $2', [new Date().toISOString(), userId]);
    res.json({ success: true, message: 'Khôi phục tài khoản thành công' });
  } catch (err) {
    next(err);
  }
}

async function bulkCreateUsers(req, res, next) {
  try {
    const { users } = req.body;
    if (!Array.isArray(users) || users.length === 0) {
      return res.status(400).json({ success: false, message: 'Danh sách người dùng không hợp lệ' });
    }

    const saltRounds = 10;
    const now = new Date().toISOString();
    const results = [];

    for (const u of users) {
      if (!u.username || !u.email || !u.password || !u.full_name) {
        results.push({ username: u.username, success: false, error: 'Thiếu thông tin bắt buộc' });
        continue;
      }
      const { rows: existing } = await pool.query('SELECT id FROM users WHERE username = $1 OR email = $2', [u.username, u.email]);
      if (existing.length > 0) {
        results.push({ username: u.username, success: false, error: 'Tên đăng nhập hoặc email đã tồn tại' });
        continue;
      }
      const hash = bcrypt.hashSync(u.password, saltRounds);
      const { rows } = await pool.query(
        `INSERT INTO users (username, email, password_hash, full_name, phone, is_active, is_locked, is_system, is_immutable, is_deletable, created_at, updated_at, created_by)
         VALUES ($1, $2, $3, $4, $5, true, false, false, false, true, $6, $7, $8) RETURNING id`,
        [u.username, u.email, hash, u.full_name, u.phone || null, now, now, req.user.id]
      );
      const userId = rows[0].id;
      if (u.role_id) {
        await pool.query(
          `INSERT INTO user_roles (user_id, role_id, branch_id, assigned_at, assigned_by) VALUES ($1, $2, NULL, $3, $4)`,
          [userId, u.role_id, now, req.user.id]
        );
      }
      if (u.branch_id) {
        await pool.query(
          `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by) VALUES ($1, $2, true, $3, $4)`,
          [userId, u.branch_id, now, req.user.id]
        );
      }
      results.push({ username: u.username, success: true, id: userId });
    }

    res.json({ success: true, message: 'Tạo hàng loạt người dùng hoàn tất', data: results });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  lockUser,
  unlockUser,
  suspendUser,
  reactivateUser,
  bulkCreateUsers,
};
