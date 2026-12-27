export const MODULES = ['dashboard', 'products', 'inventory', 'goldRate', 'sales', 'purchases', 'customers', 'suppliers', 'pawn', 'accounting', 'expenses', 'reports', 'employees', 'settings'];
export const ROLES = ['owner', 'admin', 'manager', 'accountant', 'sales', 'inventory', 'pawn'];

const view = (...m) => m.map((x) => `${x}:view`);
const manage = (...m) => m.flatMap((x) => [`${x}:view`, `${x}:manage`]);
// Categories use finer actions than view/manage, in the same permission list.
const category = (...actions) => actions.map((a) => `categories:${a}`);
const product = (...actions) => actions.map((a) => `products:${a}`);
// Sales use finer actions too. sales:manage stays in the list only so permissions already saved on users remain valid.
const sales = (...actions) => actions.map((a) => `sales:${a}`);
const employees = (...actions) => actions.map((a) => `employees:${a}`);
export const ALL_PERMISSIONS = [...manage(...MODULES), ...category('view', 'create', 'update', 'delete'), ...product('create', 'update', 'delete'), 'products:view', ...sales('view', 'create', 'cancel', 'reports'), 'pawn:editPayment', ...employees('create', 'edit')].filter((p, i, all) => all.indexOf(p) === i);

const rolePermissions = {
  owner: ALL_PERMISSIONS,
  admin: ALL_PERMISSIONS.filter((p) => p !== 'settings:manage'),
  manager: [...product('create', 'update'), ...category('view', 'create', 'update'), ...manage('products', 'inventory', 'sales', 'purchases', 'customers', 'suppliers', 'pawn', 'expenses'), 'pawn:editPayment', ...sales('create', 'cancel', 'reports'), ...view('dashboard', 'goldRate', 'accounting', 'reports', 'employees', 'settings'), ...employees('create', 'edit')],
  accountant: [...manage('accounting', 'expenses'), ...view('dashboard', 'reports', 'sales', 'purchases', 'customers', 'suppliers'), ...sales('reports')],
  sales: [...category('view'), ...manage('customers'), ...sales('view', 'create'), ...view('dashboard', 'products', 'inventory', 'goldRate')],
  inventory: [...product('create', 'update'), ...category('view', 'create', 'update'), ...manage('products', 'inventory'), ...view('dashboard', 'goldRate', 'purchases', 'suppliers')],
  pawn: [...manage('pawn', 'customers'), ...view('dashboard', 'goldRate')],
};

// user.permissions holds extra grants on top of the role.
export const permissionsFor = ({ role, permissions = [] }) => [...new Set([...(rolePermissions[role] ?? []), ...permissions])];