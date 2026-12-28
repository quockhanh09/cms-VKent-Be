const { pool } = require('../db/db');

const SYSTEM_ROLE_NAMES = ['super_admin', 'it_admin'];

function hasPermission(permissionName) {
  return async function (req, res, next) {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, message: 'Chưa xác thực' });
    }

    const userId = req.user.id;

    try {
      const { rows: userRoles } = await pool.query(
        `SELECT r.name AS role_name, r.is_system, r.is_immutable
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = $1`,
        [userId]
      );

      const roleNames = userRoles.map((r) => r.role_name);
      const isSystemUser = userRoles.some((r) => r.is_system === true);

      const { rows: userPermissions } = await pool.query(
        `SELECT DISTINCT p.name AS perm_name
         FROM user_roles ur
         JOIN role_permissions rp ON rp.role_id = ur.role_id
         JOIN permissions p ON p.id = rp.permission_id
         WHERE ur.user_id = $1`,
        [userId]
      );

      const hasPerm = userPermissions.some((p) => p.perm_name === permissionName);

      // Tài khoản hệ thống (super_admin / it_admin) có quyền thực hiện mọi thao tác
      if (!hasPerm && !isSystemUser) {
        return res.status(403).json({ success: false, message: 'Không có quyền thực hiện thao tác này' });
      }

      req.userRoles = userRoles;
      req.roleNames = roleNames;
      req.isSystemUser = isSystemUser;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function protectImmutableRoles() {
  return async function (req, res, next) {
    const targetUserId = parseInt(req.params.id || req.body.user_id || '0', 10);
    if (!targetUserId) return next();

    try {
      const { rows } = await pool.query('SELECT is_system, is_immutable, is_deletable, username FROM users WHERE id = $1', [targetUserId]);
      const target = rows[0];
      if (!target) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      }

      if (target.is_system === true && target.is_immutable === true) {
        const method = req.method;

        if (method === 'DELETE') {
          return res.status(403).json({
            success: false,
            message: `Tài khoản ${target.username} là hệ thống bất biến, không thể xóa`,
          });
        }

        if ((method === 'PATCH' || method === 'PUT') && (req.body.is_system !== undefined || req.body.is_immutable !== undefined || req.body.is_deletable !== undefined || req.body.role_id !== undefined)) {
          return res.status(403).json({
            success: false,
            message: `Tài khoản ${target.username} là hệ thống bất biến, không thể thay đổi quyền/vai trò`,
          });
        }

        if (method === 'PATCH' && req.body.is_locked !== undefined) {
          return res.status(403).json({
            success: false,
            message: `Tài khoản ${target.username} là hệ thống bất biến, không thể khóa/vô hiệu hóa`,
          });
        }
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

function requireBranchAccess(branchIdParam = 'branch_id') {
  return async function (req, res, next) {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, message: 'Chưa xác thực' });
    }

    const userId = req.user.id;
    const branchId = parseInt(req.params[branchIdParam] || req.body[branchIdParam] || '0', 10);

    if (req.isSystemUser) return next();

    try {
      const { rows } = await pool.query(
        `SELECT 1 FROM user_branches WHERE user_id = $1 AND branch_id = $2`,
        [userId, branchId]
      );

      if (rows.length === 0) {
        return res.status(403).json({ success: false, message: 'Không có quyền truy cập phân hệ này' });
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

async function getUserBranches(userId) {
  const { rows } = await pool.query(
    `SELECT b.id, b.name, b.code, b.type, ub.is_default
     FROM user_branches ub
     JOIN branches b ON b.id = ub.branch_id
     WHERE ub.user_id = $1`,
    [userId]
  );
  return rows;
}

async function getUserPermissions(userId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT p.name AS perm_name, p.resource, p.action
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = $1`,
    [userId]
  );
  return rows;
}

async function getUserRolesWithBranches(userId) {
  const { rows } = await pool.query(
    `SELECT r.id, r.name, r.display_name, r.level, r.is_system, r.is_immutable,
            b.id AS branch_id, b.name AS branch_name, b.code AS branch_code
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     LEFT JOIN branches b ON b.id = ur.branch_id
     WHERE ur.user_id = $1`,
    [userId]
  );
  return rows;
}

module.exports = {
  hasPermission,
  protectImmutableRoles,
  requireBranchAccess,
  getUserBranches,
  getUserPermissions,
  getUserRolesWithBranches,
  SYSTEM_ROLE_NAMES,
};
