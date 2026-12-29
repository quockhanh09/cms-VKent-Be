const { pool } = require('../db/db');

const MODULE_GROUPS = {
  PH1: { label: 'Tài chính', modules: ['budget', 'transaction', 'balance', 'loan', 'asset', 'category', 'audit'] },
  PH2: { label: 'Nhân sự', modules: ['hr_staff', 'hr_contract', 'hr_attendance', 'hr_leave', 'hr_asset', 'hr_document'] },
  PH3: { label: 'Vận hành / Nhân viên', modules: ['ops_inventory', 'ops_warehouse', 'ops_report', 'ops_dashboard'] },
};

const ALLOWED_MODULES = Object.values(MODULE_GROUPS).flatMap((g) => g.modules);

function getModuleLevel(module_key) {
  for (const [level, g] of Object.entries(MODULE_GROUPS)) {
    if (g.modules.includes(module_key)) return level;
  }
  return null;
}

async function getUserModulePermissions(req, res, next) {
  try {
    const userId = parseInt(req.params.userId, 10);
    const { rows } = await pool.query(
      `SELECT module_key, permission_level FROM user_finance_module_permissions WHERE user_id = $1`,
      [userId]
    );
    const map = {};
    for (const r of rows) map[r.module_key] = r.permission_level;
    const data = ALLOWED_MODULES.map((m) => ({ module_key: m, permission_level: map[m] || 'none' }));
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

async function setUserModulePermission(req, res, next) {
  try {
    const userId = parseInt(req.params.userId, 10);
    const { module_key, permission_level } = req.body;
    if (!ALLOWED_MODULES.includes(module_key)) {
      return res.status(400).json({ success: false, message: 'Chức năng không hợp lệ' });
    }
    if (!['none', 'view', 'edit', 'approve'].includes(permission_level)) {
      return res.status(400).json({ success: false, message: 'Cấp quyền không hợp lệ' });
    }
    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO user_finance_module_permissions (user_id, module_key, permission_level, granted_at, granted_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, module_key)
       DO UPDATE SET permission_level = $3, granted_at = $4, granted_by = $5`,
      [userId, module_key, permission_level, now, req.user.id]
    );
    res.json({ success: true, message: 'Cập nhật quyền thành công' });
  } catch (err) { next(err); }
}

async function getUserModuleMatrix(req, res, next) {
  try {
    const { rows: users } = await pool.query(
      `SELECT id, username, full_name, is_system, is_immutable FROM users ORDER BY username ASC`
    );
    const { rows: perms } = await pool.query(
      `SELECT user_id, module_key, permission_level FROM user_finance_module_permissions`
    );
    const permMap = {};
    for (const p of perms) permMap[`${p.user_id}:${p.module_key}`] = p.permission_level;
    const matrix = users.map((u) => {
      const isSystem = u.is_system === true || u.is_immutable === true;
      const modulePerms = ALLOWED_MODULES.map((m) => ({
        module_key: m,
        permission_level: isSystem ? 'edit' : permMap[`${u.id}:${m}`] || 'none',
      }));
      return { ...u, is_system: isSystem, user_module_permissions: modulePerms };
    });
    res.json({ success: true, data: { users: matrix, moduleGroups: MODULE_GROUPS, modules: ALLOWED_MODULES } });
  } catch (err) { next(err); }
}

module.exports = { getUserModulePermissions, setUserModulePermission, getUserModuleMatrix, MODULE_GROUPS, ALLOWED_MODULES, getModuleLevel };
