export const MODULES = ['dashboard', 'products', 'inventory', 'goldRate', 'sales', 'purchases', 'customers', 'suppliers', 'pawn', 'accounting', 'expenses', 'reports', 'employees', 'settings'];
export const ROLES = ['owner', 'admin', 'manager', 'accountant', 'sales', 'inventory', 'pawn'];

const view = (...m) => m.map((x) => `${x}:view`);
const manage = (...m) => m.flatMap((x) => [`${x}:view`, `${x}:manage`]);
export const ALL_PERMISSIONS = manage(...MODULES);

const rolePermissions = {
  owner: ALL_PERMISSIONS,
  admin: ALL_PERMISSIONS.filter((p) => p !== 'settings:manage'),
  manager: [...manage('products', 'inventory', 'sales', 'purchases', 'customers', 'suppliers', 'pawn', 'expenses'), ...view('dashboard', 'goldRate', 'accounting', 'reports', 'employees')],
  accountant: [...manage('accounting', 'expenses'), ...view('dashboard', 'reports', 'sales', 'purchases', 'customers', 'suppliers')],
  sales: [...manage('sales', 'customers'), ...view('dashboard', 'products', 'inventory', 'goldRate')],
  inventory: [...manage('products', 'inventory'), ...view('dashboard', 'goldRate', 'purchases', 'suppliers')],
  pawn: [...manage('pawn', 'customers'), ...view('dashboard', 'goldRate')],
};

// user.permissions holds extra grants on top of the role.
export const permissionsFor = ({ role, permissions = [] }) => [...new Set([...(rolePermissions[role] ?? []), ...permissions])];