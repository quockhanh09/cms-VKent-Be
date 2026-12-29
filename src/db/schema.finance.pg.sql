-- ==================== TÀI CHÍNH (VKent) ====================
-- Schema tách riêng cho phân hệ Tài chính, đặt riêng để tránh nhầm lẫn với schema cốt lõi.
-- Tất cả bảng có tiền tố VKent.

-- Kỳ kế toán (Tháng / Quý / Năm), trạng thái open/closed
CREATE TABLE IF NOT EXISTS VKentFinancePeriods (
  id SERIAL PRIMARY KEY,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  period_type TEXT NOT NULL DEFAULT 'month', -- month | quarter | year
  period_label TEXT NOT NULL, -- ví dụ 'Tháng 1 - 2027', 'Quý 1 - 2026'
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', -- open | closed
  closed_at TIMESTAMPTZ,
  closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinancePeriods_branch ON VKentFinancePeriods(branch_id);
CREATE INDEX IF NOT EXISTS idx_VKentFinancePeriods_status ON VKentFinancePeriods(status);

-- Danh mục chủ dữ liệu dùng chung (8 nhóm)
CREATE TABLE IF NOT EXISTS VKentMasterCategories (
  id SERIAL PRIMARY KEY,
  group_code TEXT NOT NULL, -- khach_hang | khoan_thu | khoan_chi | duan_hopdong | phong_ban | tai_khoan_tien | loai_chung_tu | trang_thai
  object_type TEXT, -- đối tượng: khách hàng / đối tác / nhà cung cấp (dùng cho nhóm khach_hang)
  code TEXT,
  name TEXT NOT NULL,
  description TEXT,
  parent_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(group_code, code)
);
CREATE INDEX IF NOT EXISTS idx_VKentMasterCategories_group ON VKentMasterCategories(group_code);
CREATE INDEX IF NOT EXISTS idx_VKentMasterCategories_parent ON VKentMasterCategories(parent_id);

-- Phiếu dự toán
CREATE TABLE IF NOT EXISTS VKentFinanceBudgets (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL, -- DT-2027-001
  title TEXT NOT NULL,
  type TEXT NOT NULL, -- Thu | Chi
  period_id INTEGER REFERENCES VKentFinancePeriods(id) ON DELETE SET NULL,
  department TEXT,
  amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  planned_payment_date DATE,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | overdue
  proposed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  linked_transaction_id INTEGER, -- liên kết sang phiếu thu/chi sau khi duyệt & hoàn tất
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgets_code ON VKentFinanceBudgets(code);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgets_period ON VKentFinanceBudgets(period_id);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgets_status ON VKentFinanceBudgets(status);

-- Đính kèm dự toán (mảng { docTypeId, driveUrl, fileName })
CREATE TABLE IF NOT EXISTS VKentFinanceBudgetAttachments (
  id SERIAL PRIMARY KEY,
  budget_id INTEGER NOT NULL REFERENCES VKentFinanceBudgets(id) ON DELETE CASCADE,
  doc_type_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  drive_url TEXT,
  file_name TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgetAttachments_budget ON VKentFinanceBudgetAttachments(budget_id);

-- Snapshot trước/sau khi sửa dự toán
CREATE TABLE IF NOT EXISTS VKentFinanceBudgetSnapshots (
  id SERIAL PRIMARY KEY,
  budget_id INTEGER NOT NULL REFERENCES VKentFinanceBudgets(id) ON DELETE CASCADE,
  action TEXT NOT NULL, -- create | update | delete | approve
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgetSnapshots_budget ON VKentFinanceBudgetSnapshots(budget_id);

-- Phiếu thu / Phiếu chi
CREATE TABLE IF NOT EXISTS VKentFinanceTransactions (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL, -- PT-2027-001 / PC-2027-010
  title TEXT NOT NULL,
  type TEXT NOT NULL, -- Thu | Chi
  category_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  department TEXT,
  amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  payment_date DATE NOT NULL,
  account_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL, -- tài khoản nhận/chi tiền
  method TEXT NOT NULL DEFAULT 'cash', -- transfer | cash
  linked_budget_id INTEGER REFERENCES VKentFinanceBudgets(id) ON DELETE SET NULL,
  contact_name TEXT, -- người nộp/nhận tiền
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactions_code ON VKentFinanceTransactions(code);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactions_period ON VKentFinanceTransactions(payment_date);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactions_type ON VKentFinanceTransactions(type);

-- Đính kèm phiếu thu/chi
CREATE TABLE IF NOT EXISTS VKentFinanceTransactionAttachments (
  id SERIAL PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES VKentFinanceTransactions(id) ON DELETE CASCADE,
  doc_type_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  drive_url TEXT,
  file_name TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactionAttachments_tx ON VKentFinanceTransactionAttachments(transaction_id);

-- Snapshot trước/sau khi sửa phiếu thu/chi
CREATE TABLE IF NOT EXISTS VKentFinanceTransactionSnapshots (
  id SERIAL PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES VKentFinanceTransactions(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactionSnapshots_tx ON VKentFinanceTransactionSnapshots(transaction_id);

-- Số dư đầu kỳ theo tài khoản tiền
CREATE TABLE IF NOT EXISTS VKentFinanceOpeningBalances (
  id SERIAL PRIMARY KEY,
  period_id INTEGER NOT NULL REFERENCES VKentFinancePeriods(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES VKentMasterCategories(id) ON DELETE CASCADE,
  opening_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  set_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  set_at TIMESTAMPTZ DEFAULT NOW(),
  locked BOOLEAN DEFAULT false,
  UNIQUE(period_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceOpeningBalances_period ON VKentFinanceOpeningBalances(period_id);

-- Tổng hợp số dư theo tài khoản trong kỳ
CREATE TABLE IF NOT EXISTS VKentFinanceAccountBalances (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES VKentMasterCategories(id) ON DELETE CASCADE,
  period_id INTEGER NOT NULL REFERENCES VKentFinancePeriods(id) ON DELETE CASCADE,
  opening_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
  total_in NUMERIC(18,2) NOT NULL DEFAULT 0,
  total_out NUMERIC(18,2) NOT NULL DEFAULT 0,
  closing_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(account_id, period_id)
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceAccountBalances_period ON VKentFinanceAccountBalances(period_id);

-- Nhật ký sửa đổi tài chính (trước/sau + lý do)
CREATE TABLE IF NOT EXISTS VKentFinanceAuditEntries (
  id SERIAL PRIMARY KEY,
  resource TEXT NOT NULL, -- budget | transaction | opening_balance
  resource_id TEXT NOT NULL,
  action TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceAuditEntries_resource ON VKentFinanceAuditEntries(resource, resource_id);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceAuditEntries_changed_at ON VKentFinanceAuditEntries(changed_at);

-- ==================== KHOẢN VAY ====================
CREATE TABLE IF NOT EXISTS VKentLoans (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  bank_name TEXT NOT NULL,
  total_limit NUMERIC(18,2) NOT NULL DEFAULT 0,
  purpose TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  maturity_date DATE NOT NULL,
  disbursement_type TEXT NOT NULL DEFAULT 'normal', -- normal | overdraft
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentLoans_bank ON VKentLoans(bank_name);
CREATE INDEX IF NOT EXISTS idx_VKentLoans_maturity ON VKentLoans(maturity_date);

-- Các lần giải ngân (nhiều lần/gói vay)
CREATE TABLE IF NOT EXISTS VKentLoanDisbursements (
  id SERIAL PRIMARY KEY,
  loan_id INTEGER NOT NULL REFERENCES VKentLoans(id) ON DELETE CASCADE,
  disbursement_date DATE NOT NULL,
  amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  disbursement_type TEXT NOT NULL DEFAULT 'invoice_request', -- invoice_request | overdraft
  note TEXT,
  transaction_id INTEGER REFERENCES VKentFinanceTransactions(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentLoanDisbursements_loan ON VKentLoanDisbursements(loan_id);
CREATE INDEX IF NOT EXISTS idx_VKentLoanDisbursements_date ON VKentLoanDisbursements(disbursement_date);

-- Lịch sử trả nợ gốc / lãi / phí
CREATE TABLE IF NOT EXISTS VKentLoanRepayments (
  id SERIAL PRIMARY KEY,
  loan_id INTEGER NOT NULL REFERENCES VKentLoans(id) ON DELETE CASCADE,
  repayment_date DATE NOT NULL,
  type TEXT NOT NULL, -- principal | interest | fee
  amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  note TEXT,
  transaction_id INTEGER REFERENCES VKentFinanceTransactions(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentLoanRepayments_loan ON VKentLoanRepayments(loan_id);
CREATE INDEX IF NOT EXISTS idx_VKentLoanRepayments_date ON VKentLoanRepayments(repayment_date);

-- ==================== TÀI SẢN CỐ ĐỊNH ====================
CREATE TABLE IF NOT EXISTS VKentFixedAssets (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  value NUMERIC(18,2) NOT NULL DEFAULT 0,
  document_type_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'owned', -- owned | mortgaged
  location TEXT,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFixedAssets_document_type ON VKentFixedAssets(document_type_id);
CREATE INDEX IF NOT EXISTS idx_VKentFixedAssets_status ON VKentFixedAssets(status);

-- ==================== QUYỀN KHOẢN VAY / TÀI SẢN CỐ ĐỊNH ====================
INSERT INTO permissions (name, resource, action, description) VALUES
  ('loan.read', 'loan', 'read', 'Xem khoản vay'),
  ('loan.create', 'loan', 'create', 'Thêm khoản vay'),
  ('loan.update', 'loan', 'update', 'Sửa khoản vay'),
  ('loan.delete', 'loan', 'delete', 'Xóa khoản vay'),
  ('asset.read', 'asset', 'read', 'Xem tài sản cố định'),
  ('asset.create', 'asset', 'create', 'Thêm tài sản cố định'),
  ('asset.update', 'asset', 'update', 'Sửa tài sản cố định'),
  ('asset.delete', 'asset', 'delete', 'Xóa tài sản cố định')
ON CONFLICT (name) DO NOTHING;

-- Gán quyền cho Quản trị viên / Admin hệ thống / Quản lý / Kế toán
INSERT INTO role_permissions (role_id, permission_id, branch_id, granted_at)
SELECT r.id, p.id, NULL, NOW()
FROM roles r
JOIN permissions p ON p.name IN (
  'finance.view',
  'loan.read', 'loan.create', 'loan.update', 'loan.delete',
  'asset.read', 'asset.create', 'asset.update', 'asset.delete'
)
WHERE (r.name IN ('super_admin', 'it_admin', 'manager', 'accountant', 'ke_toan', 'ketoan', 'accounting')
   OR r.display_name ILIKE '%kế toán%')
  AND NOT EXISTS (
    SELECT 1 FROM role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id AND rp.branch_id IS NULL
  );
