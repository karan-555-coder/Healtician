# Database schema

MongoDB 8, through Prisma 6. The source is `apps/api/prisma/schema.prisma`. After changing it, run `npm run db:generate -w @glocal-health/api` and `npm run db:setup`, which creates new collections, indexes and rules and can be run again at any time. It does not change stored rows or remove old indexes.

Prisma 7 cannot use MongoDB, so **do not update Prisma past version 6**.

Each table below is a collection, and each row a document. `id` is stored as `_id`.

## How the main tables connect

```mermaid
erDiagram
  users ||--o{ family_members : "owns"
  users ||--o{ bookings : "places"
  family_members ||--o{ booking_items : "is tested"
  bookings ||--|{ booking_items : "has"
  bookings ||--o{ samples : "needs"
  bookings ||--o{ collector_assignments : "goes to"
  sample_collectors ||--o{ collector_assignments : "receives"
  bookings ||--o{ lab_reports : "produces"
  lab_reports ||--|{ report_parameters : "has"
  bookings ||--o{ payments : "is paid by"
  payments ||--o{ refunds : "returns"
  users ||--o{ consultations : "books"
  doctors ||--o{ consultations : "gives"
```

## Rules the database itself enforces

- A slot cannot hold more bookings than its capacity.
- A booking item is one test or one package, never both.
- A payment belongs to exactly one booking, consultation or subscription. Refunds cannot exceed it.
- A selling price cannot be above the full price.
- One active collector per booking. One appointment per doctor and time. One "self" member per account.

These are set in `apps/api/prisma/setup.ts`.

## Rules the API enforces

MongoDB has no equivalent, so `apps/api/src/database.ts` does these. Anyone who signs in to the database directly can get around them.

- The audit log accepts new rows only.
- Tests, packages and payments that are in use cannot be deleted. Deleting a parent deletes its children where the table below says "cascade".
- A change that first checks something runs in a transaction. When two collide, one is tried again.


Report rows keep their own copy of the name, unit and range, so later catalogue changes never alter an old report. Bookings keep a copy of the address for the same reason.

## Retention

Set in `apps/api/src/jobs.ts`: collector locations 7 days, sign-in codes 2 days, ended sessions 30 days, finished jobs 14 days. Account deletion is in the same file.

## Tables

`?` marks an optional column, `[]` a list.

| Table | Columns | Belongs to (on delete) |
|---|---|---|
| `roles` | id, key, name, description |  |
| `permissions` | id, key, description |  |
| `role_permissions` | roleId, permissionId | roleId → Role (cascade)<br>permissionId → Permission (cascade) |
| `users` | id, phone?, email?, emailVerifiedAt?, passwordHash?, status, roleId, referralCode, referredById?, lastLoginAt?, deletedAt?, createdAt, updatedAt | roleId → Role<br>referredById → User |
| `user_profiles` | userId, fullName, gender?, dateOfBirth?, city?, lat?, lng?, pushEnabled, healthTipsEnabled | userId → User (cascade) |
| `otp_challenges` | id, identifier, purpose, codeHash, attempts, expiresAt, consumedAt?, createdAt |  |
| `sessions` | id, userId, tokenHash, previousHash?, userAgent?, ip?, expiresAt, revokedAt?, lastUsedAt, createdAt | userId → User (cascade) |
| `consents` | id, userId, purpose, version, granted, createdAt | userId → User (cascade) |
| `data_requests` | id, userId, type, status, scheduledFor, completedAt?, createdAt | userId → User (cascade) |
| `family_members` | id, ownerId, relation, fullName, gender, dateOfBirth, bloodGroup?, heightCm?, conditions[], allergies[], deletedAt?, createdAt | ownerId → User (cascade) |
| `family_access_grants` | id, memberId, granteeId, canViewReports, canBook, canManageHealth, acceptedAt?, createdAt | memberId → FamilyMember (cascade)<br>granteeId → User (cascade) |
| `addresses` | id, userId, label, line1, line2?, landmark?, city, state, pincode, lat, lng, isDefault, deletedAt?, createdAt | userId → User (cascade) |
| `test_categories` | id, slug, name, description, icon, color, kind, sortOrder, active |  |
| `parameters` | id, code, name, group, unit, decimals, description |  |
| `reference_ranges` | id, parameterId, gender?, ageMin, ageMax, low?, high? | parameterId → Parameter (cascade) |
| `diagnostic_tests` | id, slug, name, aliases[], description, categoryId, modality?, price, discountedPrice, sampleType, preparation, fastingHours, turnaroundHours, requiresPrescription, popular, active, createdAt, updatedAt | categoryId → TestCategory |
| `test_parameters` | testId, parameterId | testId → DiagnosticTest (cascade)<br>parameterId → Parameter (cascade) |
| `test_packages` | id, slug, name, tagline, description, categoryId, price, discountedPrice, sampleType, preparation, fastingHours, turnaroundHours, idealFor, badge?, popular, active, createdAt, updatedAt | categoryId → TestCategory |
| `package_parameters` | packageId, parameterId | packageId → TestPackage (cascade)<br>parameterId → Parameter (cascade) |
| `laboratories` | id, name, kind, address, city, pincode, phone, lat, lng, accreditation?, openingHours, active |  |
| `service_areas` | pincode, city (the district), laboratoryId | laboratoryId → Laboratory (cascade) |
| `collector_areas` | collectorId, pincode | collectorId → SampleCollector (cascade)<br>pincode → ServiceArea (cascade) |
| `centre_services` | laboratoryId, testId, price | laboratoryId → Laboratory (cascade)<br>testId → DiagnosticTest (cascade) |
| `collection_slots` | id, laboratoryId, startAt, endAt, capacity, booked, active | laboratoryId → Laboratory (cascade) |
| `bookings` | id, code, userId, type, status, laboratoryId, slotId, scheduledStart, scheduledEnd, addressId?, addressSnapshot?, destLat?, destLng?, subtotal, itemDiscount, couponDiscount, planDiscount, collectionFee, tax, total, couponId?, paymentMethod, paymentStatus, collectionAttempts, collectionCode, prescriptionId?, notes?, cancelReason?, idempotencyKey, rating?, ratingComment?, holdExpiresAt?, reportDueAt?, boxId?, boxTempCollected?, boxTempReceived?, boxNote?, printFee, printSentAt?, printTracking?, createdAt, updatedAt | userId → User<br>laboratoryId → Laboratory<br>slotId → CollectionSlot<br>addressId → Address<br>couponId → Coupon<br>prescriptionId → Prescription |
| `booking_items` | id, bookingId, memberId, testId?, packageId?, name, mrp, price, cancelledAt? | bookingId → Booking (cascade)<br>memberId → FamilyMember<br>testId → DiagnosticTest (restrict)<br>packageId → TestPackage (restrict) |
| `booking_status_history` | id, bookingId, status, actorId?, note?, createdAt | bookingId → Booking (cascade) |
| `sample_collectors` | id, userId, employeeCode, laboratoryId, vehicle?, certification?, rating, ratingCount, online, active | userId → User (cascade)<br>laboratoryId → Laboratory |
| `collector_assignments` | id, bookingId, collectorId, status, assignedAt, acceptedAt?, endedAt? | bookingId → Booking (cascade)<br>collectorId → SampleCollector |
| `collector_locations` | id, collectorId, bookingId, lat, lng, accuracy?, heading?, speed?, simulated, recordedAt | collectorId → SampleCollector (cascade)<br>bookingId → Booking (cascade) |
| `samples` | id, bookingId, memberId, laboratoryId, sampleType, barcode?, status, rejectionReason?, collectedAt?, receivedAt? | bookingId → Booking (cascade)<br>memberId → FamilyMember<br>laboratoryId → Laboratory |
| `prescriptions` | id, userId, memberId?, fileKey, fileName, mimeType, size, status, reviewNote?, suggestedTestIds[], createdAt | userId → User (cascade)<br>memberId → FamilyMember |
| `lab_reports` | id, code, bookingId?, memberId, laboratoryId, title, status, isDemo, collectedAt, publishedAt?, signedBy?, enteredById?, submittedById?, submittedAt?, verifiedById?, reviewNote?, urgent, remarks?, fileKey?, contentHash?, verificationCode, aiSummary?, createdAt | bookingId → Booking<br>memberId → FamilyMember<br>laboratoryId → Laboratory |
| `report_parameters` | id, reportId, parameterId, name, group, value?, textValue?, unit, refLow?, refHigh?, flag, sortOrder | reportId → LabReport (cascade)<br>parameterId → Parameter |
| `report_shares` | id, reportId, tokenHash, expiresAt, maxViews, views, revokedAt?, createdAt | reportId → LabReport (cascade) |
| `health_metrics` | id, memberId, type, value, value2?, note?, source, measuredAt, createdAt | memberId → FamilyMember (cascade) |
| `health_goals` | id, memberId, type, startValue?, target, targetDate?, createdAt, updatedAt | memberId → FamilyMember (cascade) |
| `daily_activities` | id, memberId, date, steps, distanceM, calories, source, updatedAt | memberId → FamilyMember (cascade) |
| `lifestyle_logs` | id, memberId, date, sleepHours?, waterGlasses?, fruitVegServings?, tobaccoFree?, stressLevel?, source, updatedAt | memberId → FamilyMember (cascade) |
| `health_scores` | id, memberId, date, score, coverage, components, rulesVersion | memberId → FamilyMember (cascade) |
| `doctors` | id, userId?, kind, name, specialization, qualification, registrationNo, experienceYears, languages[], fee, bio, rating, ratingCount, isDemo, active | userId → User |
| `doctor_availability` | id, doctorId, weekday, startMinute, endMinute, slotMinutes | doctorId → Doctor (cascade) |
| `consultations` | id, code, userId, memberId, doctorId, startAt, endAt, status, reason, fee, paymentStatus, shareReports, doctorNotes?, followUpOn?, followUpOfId?, freeForReportId?, cancelReason?, roomName?, holdExpiresAt?, createdAt | userId → User<br>memberId → FamilyMember<br>doctorId → Doctor<br>followUpOfId → Consultation |
| `diet_plans` | id, memberId, doctorId, consultationId?, title, goal, dailyCalories, meals, guidelines[], startDate, endDate, isDemo, createdAt | memberId → FamilyMember (cascade)<br>doctorId → Doctor<br>consultationId → Consultation |
| `payments` | id, userId, bookingId?, consultationId?, subscriptionId?, provider, providerOrderId?, providerPaymentId?, amount, refundedAmount, status, failureReason?, paidAt?, createdAt | userId → User<br>bookingId → Booking (restrict)<br>consultationId → Consultation (restrict)<br>subscriptionId → Subscription (restrict) |
| `refunds` | id, paymentId, amount, reason, status, providerRefundId?, failureReason?, createdById?, createdAt | paymentId → Payment |
| `webhook_events` | id, provider, receivedAt |  |
| `coupons` | id, code, title, description, type, value, maxDiscount?, minOrder, startsAt, endsAt, usageLimit?, usedCount, perUserLimit, firstBookingOnly, subscriberOnly, listed, active, userId? | userId → User (cascade) |
| `coupon_redemptions` | id, couponId, userId, bookingId, createdAt | couponId → Coupon (cascade)<br>userId → User (cascade)<br>bookingId → Booking (cascade) |
| `offers` | id, title, subtitle, ctaLabel, link, couponCode?, theme, sortOrder, startsAt, endsAt, active |  |
| `subscription_plans` | id, slug, name, description, price, months, discountPercent, benefits[], active |  |
| `subscriptions` | id, userId, planId, status, startsAt?, endsAt?, createdAt | userId → User<br>planId → SubscriptionPlan |
| `notifications` | id, userId, type, title, body, link?, readAt?, createdAt | userId → User (cascade) |
| `push_tokens` | token, userId, platform, createdAt | userId → User (cascade) |
| `reminders` | id, userId, title, minuteOfDay, weekdays[], active, lastSentOn?, createdAt | userId → User (cascade) |
| `article_categories` | id, slug, name |  |
| `articles` | id, slug, title, summary, body, categoryId, author, theme, icon, readMinutes, status, publishedAt?, createdAt, updatedAt | categoryId → ArticleCategory |
| `article_bookmarks` | userId, articleId, createdAt | userId → User (cascade)<br>articleId → Article (cascade) |
| `article_reads` | userId, articleId, readAt | userId → User (cascade)<br>articleId → Article (cascade) |
| `chatbot_conversations` | id, userId, memberId?, title, createdAt, updatedAt | userId → User (cascade)<br>memberId → FamilyMember |
| `chatbot_messages` | id, conversationId, role, content, actions?, engine?, createdAt | conversationId → ChatbotConversation (cascade) |
| `support_tickets` | id, code, userId, subject, category, bookingId?, status, createdAt, updatedAt | userId → User (cascade) |
| `ticket_messages` | id, ticketId, authorId?, fromStaff, body, createdAt | ticketId → SupportTicket (cascade) |
| `audit_logs` | id, actorId?, actorRole?, action, entity, entityId?, ip?, meta?, createdAt |  |
| `jobs` | id, type, payload, status, runAt, attempts, maxAttempts, lockedAt?, lastError?, dedupeKey?, createdAt |  |
