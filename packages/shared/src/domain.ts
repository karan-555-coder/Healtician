/** Single source of truth for product naming. Change it here and every app follows. */
export const BRAND = {
  name: 'Glocal Health',
  tagline: 'Lab tests at home. Answers you understand.',
  assistant: 'Wellio',
  wellnessScore: 'Health Karma',
  supportPhone: '+911800000000',
  supportEmail: 'care@glocalhealth.example',
  scheme: 'glocalhealth',
} as const

// ───────────── Roles & permissions ─────────────

export const ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'OPS_MANAGER',
  'LAB_MANAGER',
  'PATHOLOGIST',
  'COLLECTOR',
  'DOCTOR',
  'CUSTOMER',
] as const
export type RoleKey = (typeof ROLES)[number]

export const PERMISSIONS = {
  'dashboard.view': 'See dashboard analytics',
  'customers.read': 'View customers and their family members',
  'customers.manage': 'Suspend and restore customers',
  'catalog.manage': 'Manage tests, packages, categories and parameters',
  'bookings.read': 'View bookings and live tracking',
  'bookings.manage': 'Assign collectors, reschedule and cancel bookings',
  'collectors.manage': 'Manage sample collectors',
  'labs.manage': 'Manage laboratories, slots and service areas',
  'samples.manage': 'Receive and reject samples',
  'reports.read': 'View laboratory reports',
  'reports.manage': 'Enter results and send reports for checking',
  'reports.verify': 'Check and sign reports (qualified pathologists only)',
  'doctors.manage': 'Manage doctors and their availability',
  'consultations.read': 'View appointments',
  'consultations.manage': 'Manage appointments',
  'marketing.manage': 'Manage coupons, offers and plans',
  'payments.read': 'View payments',
  'payments.refund': 'Issue refunds and confirm cash',
  'content.manage': 'Manage health articles',
  'support.manage': 'Answer support tickets and review prescriptions',
  'notifications.send': 'Send broadcast notifications',
  'audit.read': 'View audit logs',
  'roles.manage': 'Manage roles, permissions and staff',
  'collector.work': 'Use the collector app',
  'doctor.work': 'Use the doctor workspace',
} as const
export type PermissionKey = keyof typeof PERMISSIONS

const all = Object.keys(PERMISSIONS) as PermissionKey[]
export const DEFAULT_ROLE_PERMISSIONS: Record<RoleKey, PermissionKey[]> = {
  SUPER_ADMIN: all.filter((p) => !['reports.verify', 'collector.work', 'doctor.work'].includes(p)),
  ADMIN: all.filter((p) => !['roles.manage', 'reports.verify', 'collector.work', 'doctor.work'].includes(p)),
  OPS_MANAGER: [
    'dashboard.view', 'customers.read', 'bookings.read', 'bookings.manage', 'collectors.manage',
    'labs.manage', 'support.manage', 'payments.read', 'consultations.read', 'notifications.send',
  ],
  LAB_MANAGER: ['dashboard.view', 'bookings.read', 'samples.manage', 'reports.read', 'reports.manage'],
  PATHOLOGIST: ['dashboard.view', 'reports.read', 'reports.verify'],
  COLLECTOR: ['collector.work'],
  DOCTOR: ['doctor.work'],
  CUSTOMER: [],
}

export const ROLE_LABELS: Record<RoleKey, string> = {
  SUPER_ADMIN: 'Super admin',
  ADMIN: 'Admin',
  OPS_MANAGER: 'Operations manager',
  LAB_MANAGER: 'Laboratory manager',
  PATHOLOGIST: 'Pathologist',
  COLLECTOR: 'Sample collector',
  DOCTOR: 'Doctor / dietitian',
  CUSTOMER: 'Customer',
}

// ───────────── Booking lifecycle ─────────────

export const BOOKING_STATUSES = [
  'PENDING_PAYMENT', 'CONFIRMED', 'COLLECTOR_ASSIGNED', 'COLLECTOR_EN_ROUTE', 'COLLECTOR_ARRIVED',
  'SAMPLE_COLLECTED', 'SAMPLE_RECEIVED', 'CHECKED_IN', 'TESTING', 'REPORT_READY', 'CANCELLED',
] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]
export type BookingType = 'HOME_COLLECTION' | 'CENTRE_VISIT'

const HOME: Partial<Record<BookingStatus, BookingStatus[]>> = {
  PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COLLECTOR_ASSIGNED', 'CANCELLED'],
  // Back to CONFIRMED when a collector declines or is unassigned.
  COLLECTOR_ASSIGNED: ['COLLECTOR_EN_ROUTE', 'CONFIRMED', 'CANCELLED'],
  COLLECTOR_EN_ROUTE: ['COLLECTOR_ARRIVED', 'CONFIRMED', 'CANCELLED'],
  COLLECTOR_ARRIVED: ['SAMPLE_COLLECTED', 'CANCELLED'],
  SAMPLE_COLLECTED: ['SAMPLE_RECEIVED', 'CANCELLED'],
  // Back to CONFIRMED when the lab rejects a sample and needs a fresh one.
  SAMPLE_RECEIVED: ['TESTING', 'CONFIRMED', 'CANCELLED'],
  TESTING: ['REPORT_READY'],
}
const CENTRE: Partial<Record<BookingStatus, BookingStatus[]>> = {
  PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['CHECKED_IN', 'CANCELLED'],
  CHECKED_IN: ['TESTING', 'CANCELLED'],
  TESTING: ['REPORT_READY'],
}

export const nextStatuses = (type: BookingType, from: BookingStatus): BookingStatus[] =>
  (type === 'HOME_COLLECTION' ? HOME : CENTRE)[from] ?? []
export const canTransition = (type: BookingType, from: BookingStatus, to: BookingStatus) =>
  nextStatuses(type, from).includes(to)

/** Happy path, for timelines. */
export const timelineFor = (type: BookingType): BookingStatus[] =>
  type === 'HOME_COLLECTION'
    ? ['CONFIRMED', 'COLLECTOR_ASSIGNED', 'COLLECTOR_EN_ROUTE', 'COLLECTOR_ARRIVED', 'SAMPLE_COLLECTED', 'SAMPLE_RECEIVED', 'TESTING', 'REPORT_READY']
    : ['CONFIRMED', 'CHECKED_IN', 'TESTING', 'REPORT_READY']

/** A customer can cancel until the laboratory starts testing. */
export const CUSTOMER_CANCELLABLE: BookingStatus[] = [
  'PENDING_PAYMENT', 'CONFIRMED', 'COLLECTOR_ASSIGNED', 'COLLECTOR_EN_ROUTE', 'COLLECTOR_ARRIVED', 'SAMPLE_COLLECTED', 'SAMPLE_RECEIVED', 'CHECKED_IN',
]
export const RESCHEDULABLE: BookingStatus[] = ['CONFIRMED', 'COLLECTOR_ASSIGNED']
export const ACTIVE_STATUSES: BookingStatus[] = BOOKING_STATUSES.filter((s) => s !== 'REPORT_READY' && s !== 'CANCELLED')

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  PENDING_PAYMENT: 'Payment pending',
  CONFIRMED: 'Booking confirmed',
  COLLECTOR_ASSIGNED: 'Collector assigned',
  COLLECTOR_EN_ROUTE: 'Collector on the way',
  COLLECTOR_ARRIVED: 'Collector has arrived',
  SAMPLE_COLLECTED: 'Sample collected',
  SAMPLE_RECEIVED: 'Sample at the lab',
  CHECKED_IN: 'Checked in at centre',
  TESTING: 'Testing in progress',
  REPORT_READY: 'Report ready',
  CANCELLED: 'Cancelled',
}

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'
export const BOOKING_STATUS_TONE: Record<BookingStatus, Tone> = {
  PENDING_PAYMENT: 'warning',
  CONFIRMED: 'info',
  COLLECTOR_ASSIGNED: 'info',
  COLLECTOR_EN_ROUTE: 'info',
  COLLECTOR_ARRIVED: 'info',
  SAMPLE_COLLECTED: 'info',
  SAMPLE_RECEIVED: 'info',
  CHECKED_IN: 'info',
  TESTING: 'info',
  REPORT_READY: 'success',
  CANCELLED: 'danger',
}

// ───────────── Pricing ─────────────

export const PRICING = {
  /** Home collection is free from this order value, in paise. */
  freeCollectionFrom: 49900,
  collectionFee: 10000,
  /** Printed report by post. */
  printedCopyFee: 10000,
  /**
   * Diagnostic services by a clinical establishment are generally GST-exempt in
   * India, so the default is 0. Override with TAX_RATE_PERCENT after tax advice.
   */
  defaultTaxPercent: 0,
} as const

export const formatMoney = (paise: number) => {
  const rupees = paise / 100
  const fixed = Number.isInteger(rupees) ? String(Math.abs(rupees)) : Math.abs(rupees).toFixed(2)
  const [int = '0', dec] = fixed.split('.')
  // Indian grouping: last three digits, then pairs. Hermes lacks full Intl support on some devices.
  const last3 = int.slice(-3)
  const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${rupees < 0 ? '-' : ''}₹${rest ? `${rest},` : ''}${last3}${dec ? `.${dec}` : ''}`
}
export const discountPercent = (mrp: number, price: number) =>
  mrp > price && mrp > 0 ? Math.round(((mrp - price) / mrp) * 100) : 0

// ───────────── Sample transport and aftercare ─────────────

/** Refrigerated transport range in °C. Have your laboratory director confirm it for your sample types. */
export const COLD_BOX = { min: 2, max: 8 } as const
export const coldBoxOk = (tempC: number) => tempC >= COLD_BOX.min && tempC <= COLD_BOX.max
/** Days after publication in which the free call about a report can be booked. */
export const FREE_CALL_DAYS = 14

// ───────────── Clinical helpers ─────────────

export type ResultFlag = 'LOW' | 'NORMAL' | 'HIGH' | 'NONE'
export const flagFor = (value: number | null | undefined, low?: number | null, high?: number | null): ResultFlag => {
  if (value == null || (low == null && high == null)) return 'NONE'
  if (low != null && value < low) return 'LOW'
  if (high != null && value > high) return 'HIGH'
  return 'NORMAL'
}
export const FLAG_LABELS: Record<ResultFlag, string> = {
  LOW: 'Below range',
  NORMAL: 'In range',
  HIGH: 'Above range',
  NONE: 'No range',
}
export const rangeText = (low?: number | null, high?: number | null, unit = '') => {
  const u = unit ? ` ${unit}` : ''
  if (low != null && high != null) return `${low} – ${high}${u}`
  if (high != null) return `Up to ${high}${u}`
  if (low != null) return `${low} or more${u}`
  return 'Not defined'
}

export const bmi = (weightKg: number, heightCm: number) => Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10
/** Cut-offs recommended for Asian Indian adults (Misra et al., 2009). */
export const bmiBand = (value: number): { label: string; tone: Tone } =>
  value < 18.5 ? { label: 'Underweight', tone: 'warning' }
  : value < 23 ? { label: 'Healthy range', tone: 'success' }
  : value < 25 ? { label: 'Overweight', tone: 'warning' }
  : { label: 'Obese range', tone: 'danger' }

export const METRICS = {
  WEIGHT: { label: 'Weight', unit: 'kg', min: 2, max: 350 },
  BLOOD_PRESSURE: { label: 'Blood pressure', unit: 'mmHg', min: 50, max: 260 },
  BLOOD_SUGAR_FASTING: { label: 'Fasting sugar', unit: 'mg/dL', min: 20, max: 700 },
  BLOOD_SUGAR_RANDOM: { label: 'Random sugar', unit: 'mg/dL', min: 20, max: 700 },
  HEART_RATE: { label: 'Heart rate', unit: 'bpm', min: 25, max: 240 },
} as const
export type MetricType = keyof typeof METRICS

export const RELATIONS = ['SELF', 'SPOUSE', 'FATHER', 'MOTHER', 'SON', 'DAUGHTER', 'BROTHER', 'SISTER', 'GRANDPARENT', 'OTHER'] as const
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const
export const MODALITIES = { XRAY: 'X-ray', MRI: 'MRI', CT: 'CT scan', ULTRASOUND: 'Ultrasound' } as const
export type ModalityKey = keyof typeof MODALITIES

export const CONSENT_VERSION = '2026-01'
export const CONSENTS = {
  HEALTH_DATA: { required: true, title: 'Process my health data', body: 'Needed to book tests, share samples with the lab and show reports.' },
  AI_ANALYSIS: { required: false, title: 'AI explanations', body: 'Send report values, without your name or phone, to our AI provider to explain them.' },
  MARKETING: { required: false, title: 'Offers and health tips', body: 'Receive promotional notifications.' },
} as const
export type ConsentPurpose = keyof typeof CONSENTS

export const MEDICAL_DISCLAIMER =
  'General information only. It is not a diagnosis or a prescription. Please discuss your results with a qualified doctor.'
export const DEMO_DATA_LABEL = 'Demo data. Not a real clinical result.'

// ───────────── Geography & time ─────────────

export const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

/** India has one time zone and no DST, so a fixed offset is exact. */
export const IST_OFFSET_MS = 5.5 * 3600_000
export const istDateKey = (d: Date = new Date()) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10)
/** Midnight IST for a `YYYY-MM-DD` key, as a UTC instant. */
export const istDayStart = (key: string) => new Date(Date.parse(`${key}T00:00:00.000Z`) - IST_OFFSET_MS)
export const ageFrom = (dob: string | Date, at = new Date()) => {
  const d = new Date(dob)
  const years = at.getUTCFullYear() - d.getUTCFullYear()
  const before = at.getUTCMonth() < d.getUTCMonth() || (at.getUTCMonth() === d.getUTCMonth() && at.getUTCDate() < d.getUTCDate())
  return before ? years - 1 : years
}
