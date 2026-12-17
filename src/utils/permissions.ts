/**
 * Admin permission catalog.
 *
 * Roles store permission keys in `AdminRole.permissions`. Keys are
 * `<module>.<action>`. Two kinds of older keys stay valid so existing roles
 * keep working:
 *  - `all` grants everything (super admin);
 *  - a bare module key (`catalog`, `orders`, ...) grants every action in
 *    that module, plus the modules listed in LEGACY_MODULE_GRANTS.
 */

export interface PermissionDefinition {
  key: string;
  group: string;
  label: string;
}

export const SUPER_PERMISSION = 'all';

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  { key: 'catalog.read', group: 'Catalog', label: 'View products and categories' },
  { key: 'catalog.write', group: 'Catalog', label: 'Create, edit and delete products and categories' },
  { key: 'inventory.read', group: 'Catalog', label: 'View inventory and stock movements' },
  { key: 'inventory.adjust', group: 'Catalog', label: 'Adjust stock' },
  { key: 'reviews.moderate', group: 'Catalog', label: 'Moderate reviews' },
  { key: 'orders.read', group: 'Sales', label: 'View orders' },
  { key: 'orders.update', group: 'Sales', label: 'Update and cancel orders' },
  { key: 'orders.refund', group: 'Sales', label: 'Create and process refunds' },
  { key: 'customers.read', group: 'Sales', label: 'View customers' },
  { key: 'customers.write', group: 'Sales', label: 'Edit customers' },
  { key: 'marketing.read', group: 'Marketing', label: 'View coupons, banners, deals and flash sales' },
  { key: 'marketing.write', group: 'Marketing', label: 'Manage coupons, banners, deals and flash sales' },
  { key: 'influencers.read', group: 'Influencers', label: 'View influencers, referrals, commissions and payouts' },
  { key: 'influencers.write', group: 'Influencers', label: 'Manage influencers, their coupons and commissions' },
  { key: 'affiliate.payouts', group: 'Influencers', label: 'Create and settle influencer payouts' },
  { key: 'influencers.applications.review', group: 'Influencers', label: 'Review partner applications, request information and add notes' },
  { key: 'influencers.applications.decide', group: 'Influencers', label: 'Approve or reject partner applications' },
  { key: 'settings.write', group: 'Configuration', label: 'Change store settings' },
  { key: 'admins.manage', group: 'Configuration', label: 'Manage admin users and roles' },
  { key: 'audit.read', group: 'Configuration', label: 'View audit log and login history' },
];

/** Older module keys and the extra modules they covered before the catalog. */
const LEGACY_MODULE_GRANTS: Record<string, readonly string[]> = {
  catalog: ['catalog', 'inventory'],
  orders: ['orders'],
  customers: ['customers'],
  marketing: ['marketing'],
  reviews_moderate: ['reviews'],
  influencers: ['influencers', 'affiliate'],
};

const CATALOG_KEYS = new Set(PERMISSION_CATALOG.map((p) => p.key));

/** Keys a role may be saved with: catalog keys, legacy keys and `all`. */
export function isKnownPermission(key: string): boolean {
  return (
    key === SUPER_PERMISSION ||
    CATALOG_KEYS.has(key) ||
    Object.prototype.hasOwnProperty.call(LEGACY_MODULE_GRANTS, key)
  );
}

export function hasPermission(
  granted: readonly string[],
  required: string,
): boolean {
  if (granted.includes(SUPER_PERMISSION) || granted.includes(required)) {
    return true;
  }
  const requiredModule = required.split('.')[0];
  return granted.some((key) =>
    (LEGACY_MODULE_GRANTS[key] ?? []).includes(requiredModule),
  );
}

/** Every catalog key the given role permissions grant (for the admin UI). */
export function effectivePermissions(granted: readonly string[]): string[] {
  return PERMISSION_CATALOG.map((p) => p.key).filter((key) =>
    hasPermission(granted, key),
  );
}
