-- ==================== T√ÄI CH√çNH (VKent) ====================
-- Schema t√°ch ri√™ng cho ph√¢n h·ªá T√†i ch√≠nh, ƒë·∫∑t ri√™ng ƒë·ªÉ tr√°nh nh·∫ßm l·∫´n v·ªõi schema c·ªët l√µi.
-- T·∫•t c·∫£ b·∫£ng c√≥ ti·ªÅn t·ªë VKent.

-- K·ª≥ k·∫ø to√°n (Th√°ng / Qu√Ω / NƒÉm), tr·∫°ng th√°i open/closed
CREATE TABLE IF NOT EXISTS VKentFinancePeriods (
  id SERIAL PRIMARY KEY,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  period_type TEXT NOT NULL DEFAULT 'month', -- month | quarter | year
  period_label TEXT NOT NULL, -- v√≠ d·ª• 'Th√°ng 1 - 2027', 'Qu√Ω 1 - 2026'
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

-- Danh m·ª•c ch·ªß d·ªØ li·ªáu d√πng chung (8 nh√≥m)
CREATE TABLE IF NOT EXISTS VKentMasterCategories (
  id SERIAL PRIMARY KEY,
  group_code TEXT NOT NULL, -- khach_hang | khoan_thu | khoan_chi | duan_hopdong | phong_ban | tai_khoan_tien | loai_chung_tu | trang_thai
  object_type TEXT, -- ƒë·ªëi t∆∞·ª£ng: kh√°ch h√†ng / ƒë·ªëi t√°c / nh√† cung c·∫•p (d√πng cho nh√≥m khach_hang)
  code TEXT,
  name TEXT NOT NULL,
  description TEXT,
  parent_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  file_name TEXT,
  file_path TEXT,
  file_size BIGINT,
  mime_type TEXT,
  file_type TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentMasterCategories_group ON VKentMasterCategories(group_code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_VKentMasterCategories_code ON VKentMasterCategories(code) WHERE code IS NOT NULL;

-- Phi·∫øu d·ª± to√°n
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
  linked_transaction_id INTEGER, -- li√™n k·∫øt sang phi·∫øu thu/chi sau khi duy·ªát & ho√†n t·∫•t
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgets_code ON VKentFinanceBudgets(code);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgets_period ON VKentFinanceBudgets(period_id);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceBudgets_status ON VKentFinanceBudgets(status);

-- ƒê√≠nh k√®m d·ª± to√°n (m·∫£ng { docTypeId, driveUrl, fileName })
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

-- Snapshot tr∆∞·ªõc/sau khi s·ª≠a d·ª± to√°n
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

-- Phi·∫øu thu / Phi·∫øu chi
CREATE TABLE IF NOT EXISTS VKentFinanceTransactions (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL, -- PT-2027-001 / PC-2027-010
  title TEXT NOT NULL,
  type TEXT NOT NULL, -- Thu | Chi
  category_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  department TEXT,
  amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  payment_date DATE NOT NULL,
  account_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL, -- t√†i kho·∫£n nh·∫≠n/chi ti·ªÅn
  method TEXT NOT NULL DEFAULT 'cash', -- transfer | cash
  linked_budget_id INTEGER REFERENCES VKentFinanceBudgets(id) ON DELETE SET NULL,
  contact_name TEXT, -- ng∆∞·ªùi n·ªôp/nh·∫≠n ti·ªÅn
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactions_code ON VKentFinanceTransactions(code);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactions_period ON VKentFinanceTransactions(payment_date);
CREATE INDEX IF NOT EXISTS idx_VKentFinanceTransactions_type ON VKentFinanceTransactions(type);

-- ƒê√≠nh k√®m phi·∫øu thu/chi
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

-- Snapshot tr∆∞·ªõc/sau khi s·ª≠a phi·∫øu thu/chi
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

-- S·ªë d∆∞ ƒë·∫ßu k·ª≥ theo t√†i kho·∫£n ti·ªÅn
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

-- T·ªïng h·ª£p s·ªë d∆∞ theo t√†i kho·∫£n trong k·ª≥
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

-- Nh·∫≠t k√Ω s·ª≠a ƒë·ªïi t√†i ch√≠nh (tr∆∞·ªõc/sau + l√Ω do)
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

-- ==================== KHO·∫¢N VAY ====================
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

-- C√°c l·∫ßn gi·∫£i ng√¢n (nhi·ªÅu l·∫ßn/g√≥i vay)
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

-- L·ªãch s·ª≠ tr·∫£ n·ª£ g·ªëc / l√£i / ph√≠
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

-- ==================== T√ÄI S·∫¢N C·ªê ƒê·ªäNH ====================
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

-- ==================== QUY·ªÄN KHO·∫¢N VAY / T√ÄI S·∫¢N C·ªê ƒê·ªäNH ====================
INSERT INTO permissions (name, resource, action, description) VALUES
  ('loan.read', 'loan', 'read', 'Xem kho·∫£n vay'),
  ('loan.create', 'loan', 'create', 'Th√™m kho·∫£n vay'),
  ('loan.update', 'loan', 'update', 'S·ª≠a kho·∫£n vay'),
  ('loan.delete', 'loan', 'delete', 'X√≥a kho·∫£n vay'),
  ('asset.read', 'asset', 'read', 'Xem t√†i s·∫£n c·ªë ƒë·ªãnh'),
  ('asset.create', 'asset', 'create', 'Th√™m t√†i s·∫£n c·ªë ƒë·ªãnh'),
  ('asset.update', 'asset', 'update', 'S·ª≠a t√†i s·∫£n c·ªë ƒë·ªãnh'),
  ('asset.delete', 'asset', 'delete', 'X√≥a t√†i s·∫£n c·ªë ƒë·ªãnh')
ON CONFLICT (name) DO NOTHING;

-- G√°n quy·ªÅn cho Qu·∫£n tr·ªã vi√™n / Admin h·ªá th·ªëng / Qu·∫£n l√Ω / K·∫ø to√°n
INSERT INTO role_permissions (role_id, permission_id, branch_id, granted_at)
SELECT r.id, p.id, NULL, NOW()
FROM roles r
JOIN permissions p ON p.name IN (
  'finance.view',
  'loan.read', 'loan.create', 'loan.update', 'loan.delete',
  'asset.read', 'asset.create', 'asset.update', 'asset.delete'
)
WHERE (r.name IN ('super_admin', 'it_admin', 'manager', 'accountant', 'ke_toan', 'ketoan', 'accounting')
   OR r.display_name ILIKE '%k·∫ø to√°n%')
  AND NOT EXISTS (
    SELECT 1 FROM role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id AND rp.branch_id IS NULL
  );

-- Seed: Lo?i ch?ng t? / H? so
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('loai_chung_tu','CT-01','H?p d?ng',1),
  ('loai_chung_tu','CT-02','HÛa don',2),
  ('loai_chung_tu','CT-03','B·o gi·',3),
  ('loai_chung_tu','CT-04','BiÍn b?n nghi?m thu',4),
  ('loai_chung_tu','CT-05','–? ngh? thanh to·n',5),
  ('loai_chung_tu','CT-06','Gi?y b·o CÛ',6),
  ('loai_chung_tu','CT-07','Gi?y b·o N?',7),
  ('loai_chung_tu','CT-08','?y nhi?m chi',8),
  ('loai_chung_tu','CT-09','BiÍn nh?n',9),
  ('loai_chung_tu','CT-10','Gi?y ch?ng nh?n',10),
  ('loai_chung_tu','CT-11','H?p d?ng mua b·n',11),
  ('loai_chung_tu','CT-12','H?p d?ng chuy?n nhu?ng',12),
  ('loai_chung_tu','CT-98','Ch?ng t? kh·c',98),
  ('loai_chung_tu','CT-99','KhÙng cÛ ch?ng t?/hÛa don',99)
ON CONFLICT DO NOTHING;

-- Seed: Tr?ng th·i t‡i s?n
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','TS-OWN','–ang s? h?u',1),
  ('trang_thai','TS-MTG','Th? ch?p',2)
ON CONFLICT DO NOTHING;

-- Seed: Tr?ng th·i d? to·n (CFG-EST-*)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','CFG-EST-DRF','Nh·p',1),
  ('trang_thai','CFG-EST-PND','Ch? duy?t',2),
  ('trang_thai','CFG-EST-APR','–„ duy?t',3),
  ('trang_thai','CFG-EST-REJ','KhÙng duy?t',4),
  ('trang_thai','CFG-EST-CNL','–„ h?y',5)
ON CONFLICT DO NOTHING;

-- Seed: Lo?i giao d?ch (CFG-TX-*)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','CFG-TX-IN','Thu',6),
  ('trang_thai','CFG-TX-OUT','Chi',7)
ON CONFLICT DO NOTHING;

-- Seed: –on v? ti?n t? (CFG-CUR-*)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','CFG-CUR-VND','VND',8)
ON CONFLICT DO NOTHING;

-- Seed: Danh m?c kho?n thu (nhÛm chÌnh)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('khoan_thu','THU-KD','Thu t? ho?t d?ng kinh doanh',1),
  ('khoan_thu','THU-DA','Thu t? ho?t d?ng d? ·n',2),
  ('khoan_thu','THU-TC','Thu t? ho?t d?ng t‡i chÌnh',3),
  ('khoan_thu','THU-TL','Thu t? thanh l˝, nhu?ng b·n',4),
  ('khoan_thu','THU-HT','Thu ho‡n nh?p / Ho‡n tr?',5),
  ('khoan_thu','THU-KH','Thu kh·c',6)
ON CONFLICT DO NOTHING;

-- Seed: Danh m?c kho?n chi (nhÛm chÌnh)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('khoan_chi','CHI-NS','Chi phÌ nh‚n s?',1),
  ('khoan_chi','CHI-VP','Chi phÌ van phÚng',2),
  ('khoan_chi','CHI-QL','Chi phÌ qu?n l˝ doanh nghi?p',3),
  ('khoan_chi','CHI-MKT','Chi phÌ b·n h‡ng v‡ marketing',4),
  ('khoan_chi','CHI-DA','Chi phÌ d? ·n',5),
  ('khoan_chi','CHI-TN','Chi phÌ thuÍ ngo‡i',6),
  ('khoan_chi','CHI-CN','Chi phÌ cÙng ngh?',7),
  ('khoan_chi','CHI-TS','Chi phÌ t‡i s?n v‡ thi?t b?',8),
  ('khoan_chi','CHI-TC','Chi phÌ t‡i chÌnh',9),
  ('khoan_chi','CHI-TP','Thu?, phÌ v‡ l? phÌ',10),
  ('khoan_chi','CHI-KH','Chi phÌ kh?u hao v‡ ph‚n b?',11),
  ('khoan_chi','CHI-K','Chi phÌ kh·c',12)
ON CONFLICT DO NOTHING;

-- Seed: PhÚng ban (vÌ d?)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('phong_ban','PB-KH','PhÚng k? ho?ch',1),
  ('phong_ban','PB-HC','PhÚng h‡nh chÌnh',2),
  ('phong_ban','PB-KT','PhÚng k? to·n',3)
ON CONFLICT DO NOTHING;

-- Seed: T‡i kho?n ti?n (vÌ d?)
INSERT INTO VKentMasterCategories (group_code, code, name, object_type, sort_order) VALUES
  ('tai_khoan_tien','TK-TM-01','Qu? ti?n m?t', 'Ti?n m?t',1),
  ('tai_khoan_tien','TK-CK-MB01','MB Bank - T‡i kho?n cÙng ty','Chuy?n kho?n',2),
  ('tai_khoan_tien','TK-CK-VCB01','Vietcombank - T‡i kho?n cÙng ty','Chuy?n kho?n',3)
ON CONFLICT DO NOTHING;

-- Seed: Kh·ch h‡ng / –?i t·c / Nh‡ cung c?p (vÌ d?)
INSERT INTO VKentMasterCategories (group_code, object_type, code, name, sort_order) VALUES
  ('khach_hang','Kh·ch h‡ng','DT-KH-0001','Nguy?n Van B',1),
  ('khach_hang','Nh‡ cung c?p','DT-NCC-0002','CÙng ty A',2)
ON CONFLICT DO NOTHING;

-- Seed: D? ·n / H?p d?ng (vÌ d?)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('duan_hopdong','DA-26-001','D? ·n s? 1',1),
  ('duan_hopdong','HD-26-014','H?p d?ng s? 14',2)
ON CONFLICT DO NOTHING;

-- Quy?n theo ch?c nang t‡i chÌnh
CREATE TABLE IF NOT EXISTS user_finance_module_permissions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL,
  permission_level TEXT NOT NULL DEFAULT 'none',
  granted_at TIMESTAMPTZ DEFAULT NOW(),
  granted_by INTEGER REFERENCES users(id),
  UNIQUE (user_id, module_key)
);
CREATE INDEX IF NOT EXISTS idx_ufmp_user ON user_finance_module_permissions(user_id);
