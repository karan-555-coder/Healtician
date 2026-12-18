import type { BookingStatus, BookingType, ConsentPurpose, MetricType, ResultFlag, RoleKey } from '@glocal-health/shared'

export interface Me {
  id: string; phone: string | null; email: string | null; emailVerified: boolean; role: RoleKey; referralCode: string; selfMemberId: string | null; unread: number
  profile: { fullName: string; gender: Gender | null; dateOfBirth: string | null; city: string | null; lat: number | null; lng: number | null; pushEnabled: boolean; healthTipsEnabled: boolean } | null
  consents: Record<ConsentPurpose, boolean>; plan: { name: string; discountPercent: number; endsAt: string } | null; deletion: { scheduledFor: string } | null
}
export type Gender = 'MALE' | 'FEMALE' | 'OTHER'
export interface Access { canViewReports: boolean; canBook: boolean; canManageHealth: boolean }
export interface Member {
  id: string; relation: string; fullName: string; gender: Gender; dateOfBirth: string; bloodGroup: string | null; heightCm: number | null; conditions: string[]; allergies: string[]
  isOwner: boolean; sharedBy: string | null; access: Access; grants: ({ id: string; name: string; phone?: string; accepted: boolean } & Access)[]
}
export interface Family { members: Member[]; invites: ({ id: string; memberName: string; from: string } & Access)[] }
export interface Item {
  kind: 'TEST' | 'PACKAGE'; id: string; slug: string; name: string; tagline?: string; description: string; modality?: string | null; price: number; discountedPrice: number; sampleType: string
  preparation: string; fastingHours: number; turnaroundHours: number; requiresPrescription?: boolean; idealFor?: string; badge?: string | null; popular: boolean; parameterCount: number
  category: { slug: string; name: string; color: string; icon: string }
}
export interface ItemDetail extends Item { parameters: { id: string; name: string; group: string }[]; related: Item[]; packages: Item[] }
export interface Category { id: string; slug: string; name: string; description: string; icon: string; color: string; kind: string }
export interface Offer { id: string; title: string; subtitle: string; ctaLabel: string; link: string; couponCode: string | null; theme: string }
export interface ArticleCard { id: string; slug: string; title: string; summary: string; author: string; theme: string; icon: string; readMinutes: number; publishedAt: string; category: { slug: string; name: string } }
export interface Doctor { id: string; kind: 'DOCTOR' | 'DIETITIAN'; name: string; specialization: string; qualification: string; registrationNo: string; experienceYears: number; languages: string[]; fee: number; bio: string; rating: number; ratingCount: number; isDemo: boolean }
export interface Address { id: string; label: string; line1: string; line2: string | null; landmark: string | null; city: string; state: string; pincode: string; lat: number; lng: number; isDefault: boolean }
export interface Slot { id: string; startAt: string; endAt: string; available: boolean; left: number }
export interface Quote {
  lines: { kind: string; itemId: string; memberId: string; memberName: string; name: string; mrp: number; price: number }[]
  subtotal: number; itemDiscount: number; planDiscount: number; couponDiscount: number; collectionFee: number; printFee: number; tax: number; total: number
  planName: string | null; coupon: { code: string; title: string } | null; couponError: string | null; fastingHours: number; turnaroundHours: number; requiresPrescription: boolean
}
export interface Coupon { id: string; code: string; title: string; description: string; minOrder: number; endsAt: string; personal: boolean; problem: string | null }
export interface BookingRow {
  id: string; code: string; type: BookingType; status: BookingStatus; scheduledStart: string; scheduledEnd: string; total: number; paymentStatus: string; paymentMethod: 'ONLINE' | 'CASH'
  laboratory: { name: string; city: string }; items: { name: string; member: { fullName: string } }[]
}
export interface Payment { id: string; provider: string; amount: number; status: string; failureReason: string | null; refundedAmount: number; createdAt: string; refunds: { id: string; amount: number; status: string; reason: string }[] }
export interface Booking extends Omit<BookingRow, 'items' | 'laboratory'> {
  laboratoryId: string; addressSnapshot: Address | null; subtotal: number; itemDiscount: number; couponDiscount: number; planDiscount: number; collectionFee: number; printFee: number; tax: number
  reportDueAt: string | null; boxId: string | null; boxTempCollected: number | null; boxTempReceived: number | null; printSentAt: string | null; printTracking: string | null
  collectionCode: string; notes: string | null; cancelReason: string | null; rating: number | null; ratingComment: string | null; holdExpiresAt: string | null; coupon: { code: string } | null
  laboratory: { id: string; name: string; address: string; city: string; phone: string; lat: number; lng: number }
  items: { id: string; name: string; price: number; testId: string | null; packageId: string | null; cancelledAt: string | null; member: { id: string; fullName: string }; test: Prep | null; package: Prep | null }[]
  history: { id: string; status: BookingStatus; note: string | null; createdAt: string }[]
  samples: { id: string; sampleType: string; status: string; barcode: string | null; rejectionReason: string | null }[]
  payments: Payment[]; reports: { id: string; code: string; title: string }[]
  collector: { name: string; phone: string | null; employeeCode: string; vehicle: string | null; certification: string | null; rating: number; ratingCount: number } | null
}
interface Prep { slug: string; fastingHours: number; preparation: string; turnaroundHours: number }
export interface Live { lat: number; lng: number; heading: number | null; simulated: boolean; at: string }
export interface Tracking { status: BookingStatus; destination: { lat: number; lng: number } | null; location: Live | null; eta: { km: number; minutes: number; source: string } | null }
export interface ReportRow { id: string; code: string; title: string; isDemo: boolean; collectedAt: string; publishedAt: string; member: { id: string; fullName: string; relation: string }; laboratory: { name: string }; counts: { total: number; low: number; high: number } }
export interface ReportParam { id: string; parameterId: string; name: string; group: string; value: number | null; textValue: string | null; unit: string; refLow: number | null; refHigh: number | null; flag: ResultFlag; description: string; previous: { value: number; date: string } | null; code: string }
export interface Report { id: string; code: string; title: string; isDemo: boolean; collectedAt: string; publishedAt: string; signedBy: string | null; remarks: string | null; member: { id: string; fullName: string; relation: string; gender: string; age: number }; laboratory: { name: string; city: string; accreditation: string | null }; parameters: ReportParam[]; verifyUrl: string; booking: { id: string; code: string } | null; urgent: boolean; freeCall: { until: string; consultationId: string | null } | null }
export interface Explanation { engine: 'ai' | 'rules'; summary: string; findings: { code: string; explanation: string }[]; trends: string[]; habits: string[]; questions: string[]; aiConsent?: boolean }
export interface Trend { parameterId: string; name: string; group: string; unit: string; refLow: number | null; refHigh: number | null; isDemo: boolean; points: { reportId: string; date: string; value: number; flag: ResultFlag }[] }
export interface Metric { id: string; type: MetricType; value: number; value2: number | null; note: string | null; source: string; measuredAt: string }
export interface Goal { type: 'WEIGHT' | 'STEPS' | 'SLEEP' | 'WATER'; target: number; startValue: number | null }
export interface Lifestyle { sleepHours: number | null; waterGlasses: number | null; fruitVegServings: number | null; tobaccoFree: boolean | null; stressLevel: number | null }
export interface Summary { member: { id: string; fullName: string; heightCm: number | null }; metrics: Metric[]; bmi: number | null; goals: Goal[]; today: { date: string; activity: { steps: number; distanceM: number; calories: number } | null; lifestyle: Lifestyle | null } }
export interface Score { score: number | null; coverage: number; minCoverage: number; isDemo: boolean; note: string; components: { key: string; label: string; weight: number; score: number | null; detail: string; tip: string }[]; history: { date: string; score: number }[]; tips: { key: string; title: string; body: string }[] }
export interface Consultation {
  id: string; code: string; startAt: string; endAt: string; status: string; fee: number; reason: string; shareReports: boolean; doctorNotes: string | null; followUpOn: string | null; cancelReason: string | null; holdExpiresAt: string | null
  doctor: { id: string; name: string; kind: string; specialization: string; qualification: string; isDemo: boolean }; member: { id: string; fullName: string }; dietPlan?: DietPlan | null; videoAvailable?: boolean; payments?: Payment[]
}
export interface DietPlan { id: string; title: string; goal: string; dailyCalories: number; meals: { time: string; name: string; items: string[]; calories: number }[]; guidelines: string[]; startDate: string; endDate: string; doctor?: { name: string; qualification: string } }
export interface Prescription { id: string; fileName: string; mimeType: string; status: string; reviewNote: string | null; createdAt: string; suggestedTests: { id: string; slug: string; name: string; discountedPrice: number }[] }
export interface Ticket { id: string; code: string; subject: string; category: string; status: string; updatedAt: string; messages: { id: string; body: string; isStaff?: boolean; fromStaff?: boolean; createdAt: string }[] }
export interface Job extends Omit<Booking, 'collectionCode' | 'items'> {
  destLat: number | null; destLng: number | null; assignmentStatus: string; customer: { name: string; phone: string | null }; cashDue: number
  items: { id: string; name: string; member: { id: string; fullName: string; gender: string; dateOfBirth: string }; test: { fastingHours: number } | null; package: { fastingHours: number } | null }[]
}
