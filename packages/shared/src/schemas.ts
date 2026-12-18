import { z } from 'zod'
import { BLOOD_GROUPS, METRICS, RELATIONS, istDateKey, type MetricType } from './domain'

/** Request contracts shared by the API (validation) and the apps (forms). */

const text = (max: number, min = 1) => z.string().trim().min(min).max(max)
export const uuid = z.uuid()
export const phoneSchema = z
  .string()
  .transform((s) => s.replace(/[\s-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'))
export const otpSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code')
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email'))
export const pincodeSchema = z.string().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit pincode')
export const dateKey = z.iso.date()
const pastDate = dateKey.refine((d) => d <= istDateKey() && d >= '1900-01-01', 'Enter a date in the past')
const gender = z.enum(['MALE', 'FEMALE', 'OTHER'])

export const requestOtpSchema = z.object({ phone: phoneSchema })
export const verifyOtpSchema = z.object({ phone: phoneSchema, code: otpSchema })
/** Signing in with a code sent by email instead of by text message. */
export const requestEmailOtpSchema = z.object({ email: emailSchema })
export const verifyEmailOtpSchema = z.object({ email: emailSchema, code: otpSchema })
export const staffLoginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(200) })
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) })
export const registerSchema = z.object({
  fullName: text(80, 2),
  email: emailSchema.optional(),
  gender,
  dateOfBirth: pastDate,
  referralCode: z.string().trim().toUpperCase().max(16).optional(),
  consents: z.object({ HEALTH_DATA: z.literal(true, 'This consent is needed to use the app'), AI_ANALYSIS: z.boolean(), MARKETING: z.boolean() }),
})
export const recoverStartSchema = z.object({ email: emailSchema })
export const recoverVerifySchema = z.object({ email: emailSchema, code: otpSchema })
export const recoverPhoneSchema = z.object({ recoveryToken: z.string().min(20), phone: phoneSchema })
export const recoverCompleteSchema = recoverPhoneSchema.extend({ code: otpSchema })

export const profileSchema = z.object({
  fullName: text(80, 2),
  email: emailSchema.nullable(),
  gender,
  dateOfBirth: pastDate,
  city: text(80).nullable(),
  pushEnabled: z.boolean(),
  healthTipsEnabled: z.boolean(),
}).partial()
export const consentSchema = z.object({ purpose: z.enum(['HEALTH_DATA', 'AI_ANALYSIS', 'MARKETING']), granted: z.boolean() })

export const familyMemberSchema = z.object({
  relation: z.enum(RELATIONS).exclude(['SELF']),
  fullName: text(80, 2),
  gender,
  dateOfBirth: pastDate,
  bloodGroup: z.enum(BLOOD_GROUPS).nullish(),
  heightCm: z.number().min(30).max(250).nullish(),
  conditions: z.array(text(60)).max(20).default([]),
  allergies: z.array(text(60)).max(20).default([]),
})
export const familyGrantSchema = z.object({
  phone: phoneSchema,
  canViewReports: z.boolean(),
  canBook: z.boolean(),
  canManageHealth: z.boolean(),
}).refine((v) => v.canViewReports || v.canBook || v.canManageHealth, 'Choose at least one permission')

export const addressSchema = z.object({
  label: text(30),
  line1: text(160, 3),
  line2: text(160).nullish(),
  landmark: text(120).nullish(),
  city: text(80),
  state: text(80),
  pincode: pincodeSchema,
  lat: z.number().min(6).max(38),
  lng: z.number().min(68).max(98),
  isDefault: z.boolean().default(false),
})

const cartItem = z.object({
  kind: z.enum(['TEST', 'PACKAGE']),
  id: uuid,
  memberIds: z.array(uuid).min(1).max(10),
})
export const quoteSchema = z.object({
  type: z.enum(['HOME_COLLECTION', 'CENTRE_VISIT']),
  items: z.array(cartItem).min(1, 'Your cart is empty').max(20),
  laboratoryId: uuid.optional(),
  couponCode: z.string().trim().toUpperCase().max(24).optional(),
  printedCopy: z.boolean().default(false),
})
export type QuoteInput = z.infer<typeof quoteSchema>
export const createBookingSchema = quoteSchema.extend({
  slotId: uuid,
  addressId: uuid.optional(),
  paymentMethod: z.enum(['ONLINE', 'CASH']),
  prescriptionId: uuid.optional(),
  notes: text(300).optional(),
  idempotencyKey: z.string().min(8).max(64),
  /** The total the customer saw. The server rejects the order if the price changed. */
  expectedTotal: z.number().int().min(0),
}).refine((v) => v.type !== 'HOME_COLLECTION' || v.addressId, { path: ['addressId'], message: 'Choose a collection address' })
  .refine((v) => v.type !== 'CENTRE_VISIT' || v.laboratoryId, { path: ['laboratoryId'], message: 'Choose a centre' })
  .refine((v) => !v.printedCopy || v.type === 'HOME_COLLECTION', { path: ['printedCopy'], message: 'Printed copies are posted for home collections only' })
export type CreateBookingInput = z.infer<typeof createBookingSchema>
export const cancelSchema = z.object({ reason: text(200, 3) })
export const cancelMemberSchema = cancelSchema.extend({ memberId: uuid })
export const rescheduleSchema = z.object({ slotId: uuid })
export const ratingSchema = z.object({ rating: z.number().int().min(1).max(5), comment: text(400).optional() })

export const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).nullish(),
  heading: z.number().nullish(),
  speed: z.number().nullish(),
})
const boxTemp = z.number('Enter the temperature on the box display').min(-30, 'Check this temperature').max(60, 'Check this temperature')
export const collectSchema = z.object({
  code: z.string().regex(/^\d{4}$/, 'Enter the 4-digit code the customer sees'),
  samples: z.array(z.object({ sampleId: uuid, barcode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{6,24}$/, 'Barcodes have 6–24 letters or digits') })).min(1),
  cashReceived: z.boolean().default(false),
  boxId: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/, 'Enter the number printed on the cold box'),
  boxTempC: boxTemp,
})
export const receiveSchema = z.object({ boxTempC: boxTemp, note: z.string().trim().max(200).optional() })
export const verifySchema = z.object({ urgent: z.boolean().default(false) })
export const printSentSchema = z.object({ tracking: text(60, 3) })

export const metricSchema = z.object({
  type: z.enum(Object.keys(METRICS) as [MetricType, ...MetricType[]]),
  value: z.number(),
  value2: z.number().nullish(),
  note: text(200).nullish(),
  measuredAt: z.iso.datetime({ offset: true }).optional(),
}).superRefine((v, ctx) => {
  const { min, max, label } = METRICS[v.type]
  if (v.value < min || v.value > max) ctx.addIssue({ code: 'custom', path: ['value'], message: `${label} should be between ${min} and ${max}` })
  if (v.type === 'BLOOD_PRESSURE') {
    if (v.value2 == null) ctx.addIssue({ code: 'custom', path: ['value2'], message: 'Enter the lower number too' })
    else if (v.value2 < 30 || v.value2 >= v.value) ctx.addIssue({ code: 'custom', path: ['value2'], message: 'The lower number must be below the upper one' })
  }
})
export const goalSchema = z.object({
  type: z.enum(['WEIGHT', 'STEPS', 'SLEEP', 'WATER']),
  target: z.number().positive().max(100000),
  targetDate: dateKey.nullish(),
})
export const activitySchema = z.object({
  date: dateKey,
  steps: z.number().int().min(0).max(150000),
  source: z.enum(['MANUAL', 'HEALTHKIT', 'HEALTH_CONNECT', 'PEDOMETER']).default('MANUAL'),
})
export const lifestyleSchema = z.object({
  date: dateKey,
  sleepHours: z.number().min(0).max(24).nullish(),
  waterGlasses: z.number().int().min(0).max(40).nullish(),
  fruitVegServings: z.number().int().min(0).max(20).nullish(),
  tobaccoFree: z.boolean().nullish(),
  stressLevel: z.number().int().min(1).max(5).nullish(),
})

export const consultationSchema = z.object({
  doctorId: uuid,
  memberId: uuid,
  startAt: z.iso.datetime({ offset: true }),
  reason: text(400, 3),
  shareReports: z.boolean().default(false),
  followUpOfId: uuid.optional(),
  freeForReportId: uuid.optional(),
})
export const consultationNotesSchema = z.object({ doctorNotes: text(4000), followUpOn: dateKey.nullish() })
export const dietPlanSchema = z.object({
  title: text(120, 3),
  goal: text(200),
  dailyCalories: z.number().int().min(800).max(5000),
  meals: z.array(z.object({ time: text(30), name: text(60), items: z.array(text(160)).min(1).max(12), calories: z.number().int().min(0).max(3000) })).min(1).max(10),
  guidelines: z.array(text(240)).max(15),
  startDate: dateKey,
  endDate: dateKey,
}).refine((v) => v.endDate >= v.startDate, { path: ['endDate'], message: 'The end date is before the start date' })

export const reminderSchema = z.object({
  title: text(80),
  minuteOfDay: z.number().int().min(0).max(1439),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').max(7),
  active: z.boolean().default(true),
})
export const ticketSchema = z.object({
  subject: text(120, 3),
  category: z.enum(['BOOKING', 'PAYMENT', 'REPORT', 'CONSULTATION', 'TECHNICAL', 'OTHER']),
  bookingId: uuid.optional(),
  message: text(2000, 3),
})
export const messageSchema = z.object({ message: text(2000) })
export const chatSchema = z.object({ message: text(2000), conversationId: uuid.optional(), memberId: uuid.optional() })
export const shareSchema = z.object({ hours: z.number().int().min(1).max(168).default(48) })

// ───────────── Staff ─────────────

const slug = z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and dashes').max(80)
const paise = z.number().int().min(0).max(100_000_00)
const iso = z.iso.datetime({ offset: true })

const priced = <T extends { price?: number; discountedPrice?: number }>(v: T) =>
  v.price === undefined || v.discountedPrice === undefined || v.discountedPrice <= v.price
const pricedMsg = { path: ['discountedPrice'], message: 'The discounted price is above the full price' }

export const adminSchemas = {
  categories: z.object({ slug, name: text(80), description: z.string().max(400), icon: text(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), kind: z.enum(['PATHOLOGY', 'RADIOLOGY']), sortOrder: z.number().int(), active: z.boolean() }),
  tests: z.object({
    slug, name: text(120), aliases: z.array(text(60)), description: text(2000), categoryId: uuid,
    modality: z.enum(['XRAY', 'MRI', 'CT', 'ULTRASOUND']).nullable(), price: paise, discountedPrice: paise,
    sampleType: text(80), preparation: text(1000), fastingHours: z.number().int().min(0).max(24), turnaroundHours: z.number().int().min(1).max(720),
    requiresPrescription: z.boolean(), popular: z.boolean(), active: z.boolean(), parameterIds: z.array(uuid),
  }),
  packages: z.object({
    slug, name: text(120), tagline: z.string().max(160), description: text(2000), categoryId: uuid, price: paise, discountedPrice: paise,
    sampleType: text(80), preparation: text(1000), fastingHours: z.number().int().min(0).max(24), turnaroundHours: z.number().int().min(1).max(720),
    idealFor: text(80), badge: z.string().max(30).nullable(), popular: z.boolean(), active: z.boolean(), parameterIds: z.array(uuid).min(1),
  }),
  parameters: z.object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,24}$/), name: text(80), group: text(60), unit: z.string().max(24), decimals: z.number().int().min(0).max(4), description: z.string().max(600),
    ranges: z.array(z.object({ gender: gender.nullable(), ageMin: z.number().int().min(0), ageMax: z.number().int().max(150), low: z.number().nullable(), high: z.number().nullable() })),
  }),
  laboratories: z.object({ name: text(120), kind: z.enum(['LAB', 'IMAGING']), address: text(240), city: text(80), pincode: pincodeSchema, phone: text(20), lat: z.number(), lng: z.number(), accreditation: z.string().max(80).nullable(), openingHours: text(80), active: z.boolean(), pincodes: z.array(pincodeSchema) }),
  coupons: z.object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,24}$/), title: text(120), description: z.string().max(400), type: z.enum(['PERCENT', 'FLAT']), value: z.number().int().positive(),
    maxDiscount: paise.nullable(), minOrder: paise, startsAt: iso, endsAt: iso, usageLimit: z.number().int().positive().nullable(), perUserLimit: z.number().int().positive(),
    firstBookingOnly: z.boolean(), subscriberOnly: z.boolean(), listed: z.boolean(), active: z.boolean(),
  }),
  offers: z.object({ title: text(120), subtitle: text(200), ctaLabel: text(30), link: z.string().regex(/^\/(?!\/)[\w\-/?=&]*$/, 'Use an in-app path such as /packages'), couponCode: z.string().max(24).nullable(), theme: z.enum(['teal', 'coral', 'indigo', 'amber']), sortOrder: z.number().int(), startsAt: iso, endsAt: iso, active: z.boolean() }),
  plans: z.object({ slug, name: text(80), description: text(400), price: paise, months: z.number().int().min(1).max(36), discountPercent: z.number().int().min(0).max(60), benefits: z.array(text(160)), active: z.boolean() }),
  articles: z.object({ slug, title: text(160), summary: text(400), body: text(40000), categoryId: uuid, author: text(80), theme: z.enum(['teal', 'coral', 'indigo', 'amber']), icon: text(40), readMinutes: z.number().int().min(1).max(60), status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']) }),
  articleCategories: z.object({ slug, name: text(80) }),
  doctors: z.object({
    kind: z.enum(['DOCTOR', 'DIETITIAN']), name: text(80), specialization: text(80), qualification: text(120), registrationNo: text(60), experienceYears: z.number().int().min(0).max(70),
    languages: z.array(text(30)).min(1), fee: paise, bio: text(1500), active: z.boolean(),
    availability: z.array(z.object({ weekday: z.number().int().min(0).max(6), startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(1440), slotMinutes: z.number().int().min(5).max(120) })),
  }),
} as const
export type AdminResource = keyof typeof adminSchemas
export const adminRefinements: Partial<Record<AdminResource, { check: (v: any) => boolean; path: string[]; message: string }>> = {
  tests: { check: priced, ...pricedMsg },
  packages: { check: priced, ...pricedMsg },
  coupons: { check: (v) => (v.type !== 'PERCENT' || v.value === undefined || v.value <= 100) && (!v.startsAt || !v.endsAt || v.endsAt > v.startsAt), path: ['value'], message: 'Check the percentage (up to 100) and the dates' },
}

export const staffSchema = z.object({
  fullName: text(80, 2), email: emailSchema, phone: phoneSchema, password: z.string().min(12, 'Use at least 12 characters').max(200),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'OPS_MANAGER', 'LAB_MANAGER', 'PATHOLOGIST', 'COLLECTOR', 'DOCTOR']),
  laboratoryId: uuid.optional(), doctorId: uuid.optional(), vehicle: text(60).optional(), pincodes: z.array(pincodeSchema).max(100).optional(),
}).refine((v) => v.role !== 'COLLECTOR' || v.laboratoryId, { path: ['laboratoryId'], message: 'A collector needs a laboratory' })
  .refine((v) => v.role !== 'DOCTOR' || v.doctorId, { path: ['doctorId'], message: 'Choose the doctor profile to link' })
export const resultsSchema = z.object({
  remarks: z.string().max(2000).nullish(),
  results: z.array(z.object({ parameterId: uuid, value: z.number().nullable(), textValue: z.string().max(200).nullish() })),
})
export const refundSchema = z.object({ amount: z.number().int().positive(), reason: text(200, 3) })
export const broadcastSchema = z.object({ title: text(80), body: text(240), link: z.string().regex(/^\/(?!\/)[\w\-/?=&]*$/, 'Use an in-app path such as /packages').max(120).optional(), audience: z.enum(['ALL', 'SUBSCRIBERS']) })
export const prescriptionReviewSchema = z.object({ status: z.enum(['REVIEWED', 'REJECTED']), reviewNote: text(500), suggestedTestIds: z.array(uuid).max(20).default([]) })
