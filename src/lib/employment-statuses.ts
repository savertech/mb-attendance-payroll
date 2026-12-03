// Employment status choices (safe to import from client components).
export const EMPLOYMENT_STATUSES = ["Regular", "Probationary", "Contractual", "Part-time"] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];
export const isEmploymentStatus = (s: string): s is EmploymentStatus => (EMPLOYMENT_STATUSES as readonly string[]).includes(s);
