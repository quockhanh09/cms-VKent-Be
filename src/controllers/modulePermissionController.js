const { pool } = require('../db/db');

const SYSTEM_USER_IDS = [1, 2];

async function getModulePermissions(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT ump.id, ump.user_id, ump.branch_id, b.name AS branch_name, b.code AS branch_code,
              ump.permission_level, ump.granted_at
       FROM user_module_permissions ump
       JOIN branches b ON b.id = ump.branch_id
       ORDER BY b.code ASC`
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
}

async function getUserModulePermissions(req, res, next) {
  try {
    const userId = parseInt(req.params.userId, 10);
    const { rows } = await pool.query(
      `SELECT ump.branch_id, b.name AS branch_name, b.code AS branch_code, ump.permission_level
       FROM user_module_permissions ump
       JOIN branches b ON b.id = ump.branch_id
       WHERE ump.user_id = $1
       ORDER BY b.code ASC`,
      [userId]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
}

async function setModulePermission(req, res, next) {
  try {
    const userId = parseInt(req.params.userId, 10);
    const { branch_id, permission_level } = req.body;

    if (!branch_id || !permission_level) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn phân hệ và cấp quyền' });
    }

    if (!['none', 'view', 'edit'].includes(permission_level)) {
      return res.status(400).json({ success: false, message: 'Cấp quyền không hợp lệ' });
    }

    const isSystemUser = SYSTEM_USER_IDS.includes(userId);
    if (isSystemUser) {
      return res.status(403).json({ success: false, message: 'Tài khoản hệ thống không thể thay đổi quyền phân hệ' });
    }

    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO user_module_permissions (user_id, branch_id, permission_level, granted_at, granted_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, branch_id)
       DO UPDATE SET permission_level = $3, granted_at = $4, granted_by = $5`,
      [userId, branch_id, permission_level, now, req.user.id]
    );

    res.json({ success: true, message: 'Cập nhật quyền phân hệ thành công' });
  } catch (err) {
    next(err);
  }
}

async function deleteModulePermission(req, res, next) {
  try {
    const userId = parseInt(req.params.userId, 10);
    const branchId = parseInt(req.params.branchId, 10);

    const isSystemUser = SYSTEM_USER_IDS.includes(userId);
    if (isSystemUser) {
      return res.status(403).json({ success: false, message: 'Tài khoản hệ thống không thể xóa quyền phân hệ' });
    }

    await pool.query(
      'DELETE FROM user_module_permissions WHERE user_id = $1 AND branch_id = $2',
      [userId, branchId]
    );

    res.json({ success: true, message: 'Xóa quyền phân hệ thành công' });
  } catch (err) {
    next(err);
  }
}

async function getAllModulePermissionsMatrix(req, res, next) {
  try {
    const { rows: users } = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.is_system, u.is_immutable
       FROM users u
       WHERE u.is_system = false OR u.is_immutable = false
       ORDER BY u.username ASC`
    );

    const { rows: branches } = await pool.query(
      `SELECT id, name, code FROM branches ORDER BY code ASC`
    );

    const { rows: perms } = await pool.query(
      `SELECT user_id, branch_id, permission_level FROM user_module_permissions`
    );

    const permMap = {};
    for (const p of perms) {
      permMap[`${p.user_id}:${p.branch_id}`] = p.permission_level;
    }

    const matrix = users.map((u) => {
      const isSystem = u.is_system === true || u.is_immutable === true;
      const modulePerms = branches.map((b) => ({
        branch_id: b.id,
        branch_name: b.name,
        branch_code: b.code,
        permission_level: isSystem ? 'edit' : permMap[`${u.id}:${b.id}`] || 'none',
      }));
      return { ...u, is_system: isSystem, module_permissions: modulePerms };
    });

    res.json({ success: true, data: { users: matrix, branches } });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getModulePermissions,
  getUserModulePermissions,
  setModulePermission,
  deleteModulePermission,
  getAllModulePermissionsMatrix,
};
