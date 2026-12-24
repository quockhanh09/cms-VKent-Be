const { Pool } = require('pg');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const config = require('../config');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase') ? { rejectUnauthorized: false } : false,
});

async function runSchema() {
  const coreSchemaPath = path.join(__dirname, 'schema.pg.sql');
  const hrSchemaPath = path.join(__dirname, 'schema.hr.pg.sql');
  const stripBom = (s) => s.replace(/^\uFEFF/, '');
  const coreSchema = stripBom(fs.readFileSync(coreSchemaPath, 'utf8'));
  await pool.query(coreSchema);
  if (fs.existsSync(hrSchemaPath)) {
    const hrSchema = stripBom(fs.readFileSync(hrSchemaPath, 'utf8'));
    await pool.query(hrSchema);
  }
}

async function seedDefaultData() {
  const client = await pool.connect();
  try {
    const { rows } = await client.query('SELECT COUNT(*) AS cnt FROM users');
    if (parseInt(rows[0].cnt, 10) > 0) return;

    const saltRounds = 10;
    const now = new Date().toISOString();
    const hash = (pw) => bcrypt.hashSync(pw, saltRounds);

    const superAdminRes = await client.query(
      `INSERT INTO users (username, email, password_hash, full_name, is_active, is_locked, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, $4, true, false, true, true, false, $5, $6) RETURNING id`,
      ['superadmin', 'superadmin@vkent.vn', hash('Admin@123'), 'Quản trị viên Tổng', now, now]
    );
    const superAdminId = superAdminRes.rows[0].id;

    const itAdminRes = await client.query(
      `INSERT INTO users (username, email, password_hash, full_name, is_active, is_locked, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, $4, true, false, true, true, false, $5, $6) RETURNING id`,
      ['admin', 'admin@vkent.vn', hash('Admin@123'), 'Admin Hệ thống', now, now]
    );
    const itAdminId = itAdminRes.rows[0].id;

    const ph1Res = await client.query(
      `INSERT INTO branches (name, code, type, description, is_active, created_at)
       VALUES ($1, $2, 'system', $3, true, $4) RETURNING id`,
      ['Phân hệ 1 (Tài chính)', 'PH1', 'Phân hệ quản lý tài chính & kế toán', now]
    );
    const ph1Id = ph1Res.rows[0].id;

    const ph2Res = await client.query(
      `INSERT INTO branches (name, code, type, description, is_active, created_at)
       VALUES ($1, $2, 'system', $3, true, $4) RETURNING id`,
      ['Phân hệ 2 (Nhân sự)', 'PH2', 'Phân hệ quản lý nhân sự & lương', now]
    );
    const ph2Id = ph2Res.rows[0].id;

    const ph3Res = await client.query(
      `INSERT INTO branches (name, code, type, description, is_active, created_at)
       VALUES ($1, $2, 'system', $3, true, $4) RETURNING id`,
      ['Phân hệ 3 (Vận hành / Nhân viên)', 'PH3', 'Phân hệ vận hành & nhân viên', now]
    );
    const ph3Id = ph3Res.rows[0].id;

    const roleSuperAdminRes = await client.query(
      `INSERT INTO roles (name, display_name, description, level, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, 1, true, true, false, $4, $5) RETURNING id`,
      ['super_admin', 'Quản trị viên Tổng', 'Toàn quyền hệ thống, bất khả xâm phạm', now, now]
    );
    const roleSuperAdmin = roleSuperAdminRes.rows[0].id;

    const roleItAdminRes = await client.query(
      `INSERT INTO roles (name, display_name, description, level, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, 1, true, true, false, $4, $5) RETURNING id`,
      ['it_admin', 'Admin Hệ thống (IT)', 'Toàn quyền kỹ thuật, cấu hình, tài khoản, vận hành, bất khả xâm phạm', now, now]
    );
    const roleItAdmin = roleItAdminRes.rows[0].id;

    const roleCeoRes = await client.query(
      `INSERT INTO roles (name, display_name, description, level, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, 1, false, true, true, $4, $5) RETURNING id`,
      ['ceo', 'Giám đốc (GĐ)', 'Toàn quyền theo phân hệ được chỉ định', now, now]
    );
    const roleCeo = roleCeoRes.rows[0].id;

    const roleManagerRes = await client.query(
      `INSERT INTO roles (name, display_name, description, level, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, 2, false, true, true, $4, $5) RETURNING id`,
      ['manager', 'Quản lý / Trưởng phòng', 'Toàn quyền theo nghiệp vụ phân hệ', now, now]
    );
    const roleManager = roleManagerRes.rows[0].id;

    const roleStaffRes = await client.query(
      `INSERT INTO roles (name, display_name, description, level, is_system, is_immutable, is_deletable, created_at, updated_at)
       VALUES ($1, $2, $3, 3, false, true, true, $4, $5) RETURNING id`,
      ['staff', 'Nhân viên', 'Theo quyền cấp phân hệ', now, now]
    );
    const roleStaff = roleStaffRes.rows[0].id;

    const perms = [
      ['users.read', 'users', 'read', 'Xem danh sách người dùng'],
      ['users.create', 'users', 'create', 'Tạo người dùng mới'],
      ['users.update', 'users', 'update', 'Cập nhật thông tin người dùng'],
      ['users.delete', 'users', 'delete', 'Xóa người dùng'],
      ['users.lock', 'users', 'lock', 'Khóa / mở khóa tài khoản'],
      ['users.suspend', 'users', 'suspend', 'Tạm ngừng / khôi phục đăng nhập'],
      ['roles.read', 'roles', 'read', 'Xem danh sách vai trò'],
      ['roles.create', 'roles', 'create', 'Tạo vai trò mới'],
      ['roles.update', 'roles', 'update', 'Cập nhật vai trò'],
      ['roles.delete', 'roles', 'delete', 'Xóa vai trò'],
      ['permissions.read', 'permissions', 'read', 'Xem danh sách quyền hạn'],
      ['permissions.assign', 'permissions', 'assign', 'Gán quyền hạn cho vai trò'],
      ['branches.read', 'branches', 'read', 'Xem danh sách phân hệ / phòng ban'],
      ['branches.create', 'branches', 'create', 'Tạo phân hệ / phòng ban mới'],
      ['branches.update', 'branches', 'update', 'Cập nhật phân hệ / phòng ban'],
      ['notifications.read', 'notifications', 'read', 'Xem thông báo'],
      ['notifications.create', 'notifications', 'create', 'Tạo / gửi thông báo'],
      ['notifications.update', 'notifications', 'update', 'Đánh dấu đã đọc thông báo'],
      ['documents.read', 'documents', 'read', 'Xem & tải xuống tài liệu'],
      ['documents.create', 'documents', 'create', 'Tải lên tài liệu mới'],
      ['documents.delete', 'documents', 'delete', 'Xóa tài liệu'],
      ['audit.read', 'audit', 'read', 'Xem nhật ký kiểm tra'],
      ['profile.read', 'profile', 'read', 'Xem thông tin cá nhân'],
      ['profile.update', 'profile', 'update', 'Cập nhật thông tin cá nhân'],
      ['password.change', 'password', 'change', 'Đổi mật khẩu'],
    ];

    const permIds = {};
    for (const [name, resource, action, desc] of perms) {
      const res = await client.query(
        `INSERT INTO permissions (name, resource, action, description, created_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [name, resource, action, desc, now]
      );
      permIds[name] = res.rows[0].id;
    }

    await client.query(
      `INSERT INTO user_roles (user_id, role_id, branch_id, assigned_at, assigned_by)
       VALUES ($1, $2, NULL, $3, $4)`,
      [superAdminId, roleSuperAdmin, now, superAdminId]
    );
    await client.query(
      `INSERT INTO user_roles (user_id, role_id, branch_id, assigned_at, assigned_by)
       VALUES ($1, $2, NULL, $3, $4)`,
      [itAdminId, roleItAdmin, now, itAdminId]
    );

    for (const pName of Object.keys(permIds)) {
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id, branch_id, granted_at)
         VALUES ($1, $2, NULL, $3)`,
        [roleSuperAdmin, permIds[pName], now]
      );
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id, branch_id, granted_at)
         VALUES ($1, $2, NULL, $3)`,
        [roleItAdmin, permIds[pName], now]
      );
    }

    await client.query(
      `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by)
       VALUES ($1, $2, true, $3, $4)`,
      [superAdminId, ph1Id, now, superAdminId]
    );
    await client.query(
      `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by)
       VALUES ($1, $2, true, $3, $4)`,
      [superAdminId, ph2Id, now, superAdminId]
    );
    await client.query(
      `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by)
       VALUES ($1, $2, true, $3, $4)`,
      [superAdminId, ph3Id, now, superAdminId]
    );
    await client.query(
      `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by)
       VALUES ($1, $2, true, $3, $4)`,
      [itAdminId, ph1Id, now, itAdminId]
    );
    await client.query(
      `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by)
       VALUES ($1, $2, true, $3, $4)`,
      [itAdminId, ph2Id, now, itAdminId]
    );
    await client.query(
      `INSERT INTO user_branches (user_id, branch_id, is_default, assigned_at, assigned_by)
       VALUES ($1, $2, true, $3, $4)`,
      [itAdminId, ph3Id, now, itAdminId]
    );

    console.log('Database seeded with default system accounts and roles.');
  } finally {
    client.release();
  }
}

async function init() {
  await runSchema();
  await seedDefaultData();
  return pool;
}

module.exports = { init, pool };
