const { pool } = require('../db/db');

async function listRoles(req, res, next) {
  try {
    const { search } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (search) {
      where += ` AND (r.name ILIKE $1 OR r.display_name ILIKE $2)`;
      params.push(`%${search}%`, `%${search}%`);
    }
    const { rows: roles } = await pool.query(
      `SELECT r.id, r.name, r.display_name, r.description, r.level,
              r.is_system, r.is_immutable, r.is_deletable, r.created_at, r.updated_at,
              COUNT(ur.user_id) AS user_count
       FROM roles r
       LEFT JOIN user_roles ur ON ur.role_id = r.id
       ${where}
       GROUP BY r.id
       ORDER BY r.level ASC, r.name ASC`,
      params
    );
    const mapped = roles.map((r) => ({
      ...r,
      is_system: r.is_system === true,
      is_immutable: r.is_immutable === true,
      is_deletable: r.is_deletable === true,
      user_count: parseInt(r.user_count, 10),
    }));
    res.json({ success: true, data: mapped });
  } catch (err) {
    next(err);
  }
}

async function getRole(req, res, next) {
  try {
    const roleId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM roles WHERE id = $1', [roleId]);
    const role = rows[0];
    if (!role) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy vai trò' });
    }

    const { rows: permissions } = await pool.query(
      `SELECT p.id, p.name, p.resource, p.action, p.description, rp.branch_id
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = $1`,
      [roleId]
    );

    const { rows: branches } = await pool.query(
      `SELECT DISTINCT b.id, b.name, b.code
       FROM role_permissions rp
       JOIN branches b ON b.id = rp.branch_id
       WHERE rp.role_id = $1 AND rp.branch_id IS NOT NULL`,
      [roleId]
    );

    res.json({
      success: true,
      data: {
        ...role,
        is_system: role.is_system === true,
        is_immutable: role.is_immutable === true,
        is_deletable: role.is_deletable === true,
        permissions,
        branches,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function createRole(req, res, next) {
  try {
    const { name, display_name, description, level, permission_ids, branch_ids } = req.body;

    if (!name || !display_name) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tên và tên hiển thị vai trò' });
    }

    const { rows: existing } = await pool.query('SELECT id FROM roles WHERE name = $1', [name]);
    if (existing.length > 0) {
      return res.status(409).json({ success: false, message: 'Mã vai trò đã tồn tại' });
    }

    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO roles (name, display_name, description, level, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, $4, false, false, true, $5, $6) RETURNING id`,
      [name, display_name, description || null, level || 3, now, now]
    );
    const roleId = rows[0].id;

    if (permission_ids && permission_ids.length > 0) {
      for (const permId of permission_ids) {
        await pool.query(
          `INSERT INTO role_permissions (role_id, permission_id, branch_id, granted_at) VALUES ($1, $2, NULL, $3)`,
          [roleId, permId, now]
        );
      }
    }

    res.status(201).json({ success: true, message: 'Tạo vai trò thành công', data: { id: roleId } });
  } catch (err) {
    next(err);
  }
}

async function updateRole(req, res, next) {
  try {
    const roleId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT is_system, is_immutable FROM roles WHERE id = $1', [roleId]);
    const role = rows[0];
    if (!role) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy vai trò' });
    }

    if (role.is_system === true && role.is_immutable === true) {
      return res.status(403).json({ success: false, message: 'Vai trò hệ thống bất biến, không thể sửa' });
    }

    const { display_name, description, level } = req.body;
    const updateFields = [];
    const params = [];
    let idx = 1;
    if (display_name !== undefined) { updateFields.push(`display_name = $${idx++}`); params.push(display_name); }
    if (description !== undefined) { updateFields.push(`description = $${idx++}`); params.push(description); }
    if (level !== undefined) { updateFields.push(`level = $${idx++}`); params.push(level); }
    updateFields.push(`updated_at = $${idx++}`);
    params.push(new Date().toISOString());
    params.push(roleId);

    if (updateFields.length > 1) {
      await pool.query(`UPDATE roles SET ${updateFields.join(', ')} WHERE id = $${idx}`, params);
    }

    res.json({ success: true, message: 'Cập nhật vai trò thành công' });
  } catch (err) {
    next(err);
  }
}

async function deleteRole(req, res, next) {
  try {
    const roleId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT is_system, is_immutable, is_deletable, name FROM roles WHERE id = $1', [roleId]);
    const role = rows[0];
    if (!role) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy vai trò' });
    }

    if (role.is_system === true && role.is_immutable === true) {
      return res.status(403).json({ success: false, message: `Vai trò ${role.name} là hệ thống bất biến, không thể xóa` });
    }

    const { rows: countRows } = await pool.query('SELECT COUNT(*) AS cnt FROM user_roles WHERE role_id = $1', [roleId]);
    if (parseInt(countRows[0].cnt, 10) > 0) {
      return res.status(400).json({ success: false, message: 'Vai trò đang được gán cho người dùng, không thể xóa' });
    }

    await pool.query('DELETE FROM roles WHERE id = $1', [roleId]);
    res.json({ success: true, message: 'Xóa vai trò thành công' });
  } catch (err) {
    next(err);
  }
}

async function assignPermissions(req, res, next) {
  try {
    const roleId = parseInt(req.params.id, 10);
    const { permission_ids, branch_id } = req.body;

    const { rows } = await pool.query('SELECT is_system, is_immutable FROM roles WHERE id = $1', [roleId]);
    const role = rows[0];
    if (!role) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy vai trò' });
    }

    if (role.is_system === true && role.is_immutable === true) {
      return res.status(403).json({ success: false, message: 'Vai trò hệ thống bất biến, không thể gán quyền' });
    }

    if (!Array.isArray(permission_ids)) {
      return res.status(400).json({ success: false, message: 'Danh sách quyền không hợp lệ' });
    }

    await pool.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);

    const now = new Date().toISOString();
    for (const permId of permission_ids) {
      await pool.query(
        `INSERT INTO role_permissions (role_id, permission_id, branch_id, granted_at) VALUES ($1, $2, $3, $4)`,
        [roleId, permId, branch_id || null, now]
      );
    }

    res.json({ success: true, message: 'Gán quyền hạn cho vai trò thành công' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  assignPermissions,
};
