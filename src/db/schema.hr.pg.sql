-- HR extension tables (separate from core schema)
-- Run after schema.pg.sql if using incremental updates.

CREATE TABLE IF NOT EXISTS job_positions (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  dept TEXT,
  level INTEGER DEFAULT 1,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS contracts (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES VkStaff(id) ON DELETE CASCADE,
  contract_type TEXT DEFAULT 'full_time',
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contracts_staff ON contracts(staff_id);

CREATE TABLE IF NOT EXISTS attendance (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES VkStaff(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  check_in TIMESTAMPTZ,
  check_out TIMESTAMPTZ,
  status TEXT DEFAULT 'present',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(staff_id, work_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_staff ON attendance(staff_id);

CREATE TABLE IF NOT EXISTS leave_requests (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES VkStaff(id) ON DELETE CASCADE,
  leave_type TEXT DEFAULT 'annual',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  days NUMERIC(4,1) DEFAULT 0,
  reason TEXT,
  status TEXT DEFAULT 'pending',
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_leave_staff ON leave_requests(staff_id);

CREATE TABLE IF NOT EXISTS employee_documents (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES VkStaff(id) ON DELETE CASCADE,
  document_name TEXT NOT NULL,
  file_path TEXT,
  file_size INTEGER,
  doc_type TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_empdocs_staff ON employee_documents(staff_id);

CREATE TABLE IF NOT EXISTS employee_assets (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES VkStaff(id) ON DELETE CASCADE,
  asset_name TEXT NOT NULL,
  asset_code TEXT,
  handover_date DATE,
  return_date DATE,
  status TEXT DEFAULT 'handed_over',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_assets_staff ON employee_assets(staff_id);
