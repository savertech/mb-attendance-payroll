// Settings sub-tabs. Add new ones here; adminOnly tabs are hidden from other roles.
export const SETTINGS_TABS = [
  { href: "/settings/stores-shifts", label: "Stores & shifts" },
  { href: "/settings/holidays", label: "Holidays" },
  { href: "/settings/deduction-types", label: "Deduction Type" },
  { href: "/settings/employment-status", label: "Employment Status" },
  { href: "/settings/rates", label: "Rates" },
  { href: "/settings/payroll-cutoff", label: "Pay Groups & Cut-off", adminOnly: true },
  { href: "/settings/accounts", label: "Accounts", adminOnly: true },
  { href: "/settings/backup", label: "Back-up", adminOnly: true },
];
