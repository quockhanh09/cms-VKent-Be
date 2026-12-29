-- PostgreSQL schema for Supabase
-- Run this in Supabase SQL Editor

CREATE TABLE IF NOT EXISTS branches (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  type TEXT DEFAULT 'branch',
  parent_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  description TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  avatar TEXT,
  phone TEXT,
  is_active BOOLEAN DEFAULT true,
  is_locked BOOLEAN DEFAULT false,
  is_system BOOLEAN DEFAULT false,
  is_immutable BOOLEAN DEFAULT false,
  is_deletable BOOLEAN DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  description TEXT,
  level INTEGER DEFAULT 1,
  is_system BOOLEAN DEFAULT false,
  is_immutable BOOLEAN DEFAULT false,
  is_deletable BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  resource TEXT NOT NULL,
  action TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_roles (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ DEFAULT NOW(),
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(user_id, role_id, branch_id)
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id SERIAL PRIMARY KEY,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(role_id, permission_id, branch_id)
);

CREATE TABLE IF NOT EXISTS user_branches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  is_default BOOLEAN DEFAULT false,
  assigned_at TIMESTAMPTZ DEFAULT NOW(),
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(user_id, branch_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT,
  type TEXT DEFAULT 'info',
  sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  recipient_type TEXT DEFAULT 'all',
  recipient_value TEXT,
  branch_scope TEXT,
  deep_link TEXT,
  is_read_by_all BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notification_reads (
  id SERIAL PRIMARY KEY,
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(notification_id, user_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT,
  file_name TEXT,
  file_path TEXT,
  file_size BIGINT,
  mime_type TEXT,
  file_type TEXT,
  drive_link TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  is_public BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource TEXT,
  resource_id TEXT,
  details TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role_id);
CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON role_permissions(role_id);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_type);
CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON notification_reads(user_id);
CREATE INDEX IF NOT EXISTS idx_documents_uploaded ON documents(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS user_attendance (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  check_in TIMESTAMPTZ,
  check_out TIMESTAMPTZ,
  status TEXT DEFAULT 'present',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, work_date)
);
CREATE INDEX IF NOT EXISTS idx_user_attendance_user_date ON user_attendance(user_id, work_date DESC);

CREATE TABLE IF NOT EXISTS VkStaff (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  role TEXT,
  dept TEXT,
  email TEXT,
  phone TEXT,
  status TEXT DEFAULT 'Thử việc',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vkstaff_user ON VkStaff(user_id);

CREATE TABLE IF NOT EXISTS user_module_permissions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  permission_level TEXT DEFAULT 'none',
  granted_at TIMESTAMPTZ DEFAULT NOW(),
  granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(user_id, branch_id)
);
CREATE INDEX IF NOT EXISTS idx_user_module_permissions_user ON user_module_permissions(user_id);

-- ==================== BIỂU MẪU / FORMS TEMPLATES ====================
CREATE TABLE IF NOT EXISTS forms_templates (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE, -- Mã biểu mẫu (mã định danh riêng)
  name TEXT NOT NULL, -- Tên biểu mẫu
  group_name TEXT NOT NULL, -- Nhóm biểu mẫu: Tài chính, nhân sự, hành chính...
  description TEXT, -- Mô tả / mục đích và trường hợp sử dụng
  file_name TEXT, -- Tên văn bản hoặc file mẫu
  file_path TEXT, -- Đường dẫn file trên server
  file_size BIGINT,
  mime_type TEXT,
  file_type TEXT, -- word | excel | pdf | other
  version TEXT NOT NULL DEFAULT '1.0', -- Phiên bản hiện tại
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active | inactive (Đang sử dụng / Ngừng sử dụng)
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_forms_templates_code ON forms_templates(code);
CREATE INDEX IF NOT EXISTS idx_forms_templates_group ON forms_templates(group_name);
CREATE INDEX IF NOT EXISTS idx_forms_templates_status ON forms_templates(status);
CREATE INDEX IF NOT EXISTS idx_forms_templates_uploaded ON forms_templates(uploaded_by);

-- Quyền quản lý biểu mẫu
INSERT INTO permissions (name, resource, action, description) VALUES
  ('forms.read', 'forms', 'read', 'Xem biểu mẫu'),
  ('forms.create', 'forms', 'create', 'Thêm biểu mẫu mới'),
  ('forms.update', 'forms', 'update', 'Chỉnh sửa thông tin biểu mẫu'),
  ('forms.delete', 'forms', 'delete', 'Xóa / ngừng sử dụng biểu mẫu')
ON CONFLICT (name) DO NOTHING;

-- Gán quyền cho Quản trị viên / Admin hệ thống / Quản lý / Kế toán / Nhân sự
INSERT INTO role_permissions (role_id, permission_id, branch_id, granted_at)
SELECT r.id, p.id, NULL, NOW()
FROM roles r
JOIN permissions p ON p.name IN (
  'forms.read', 'forms.create', 'forms.update', 'forms.delete'
)
WHERE r.name IN ('super_admin', 'it_admin', 'manager', 'accountant', 'ke_toan', 'ketoan', 'accounting', 'hr', 'nhan_su')
   OR r.display_name ILIKE '%kế toán%'
   OR r.display_name ILIKE '%nhân sự%'
   OR r.display_name ILIKE '%quản lý%'
ON CONFLICT (role_id, permission_id, branch_id) DO NOTHING;
