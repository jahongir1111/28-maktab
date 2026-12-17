import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Account roles. `super_admin` — the platform owner: manages the platform (applications, monitoring), never
 * a school's data; it is not one of the school roles below (ROLES) and has no role bot.
 */
export const roleEnum = pgEnum('user_role', ['admin', 'teacher', 'student', 'parent', 'super_admin']);
export const attendanceStatusEnum = pgEnum('attendance_status', ['present', 'absent', 'late', 'excused', 'left_early']);
/** A lesson grade, or a final one for a term (chorak), semester or the year. */
export const gradeKindEnum = pgEnum('grade_kind', ['lesson', 'term', 'semester', 'year']);
export const examStatusEnum = pgEnum('exam_status', ['draft', 'published', 'closed']);
export const examQuestionTypeEnum = pgEnum('exam_question_type', ['single', 'multiple', 'true_false', 'short']);
export const examAttemptStatusEnum = pgEnum('exam_attempt_status', ['in_progress', 'submitted', 'graded']);
export const libraryKindEnum = pgEnum('library_kind', ['book', 'textbook', 'guide', 'file']);
export const schoolApplicationStatusEnum = pgEnum('school_application_status', ['pending', 'under_review', 'needs_info', 'approved', 'rejected']);
/**
 * Card-transfer orders. Bot orders (@super_adminuz_bot): created → waiting_for_receipt → receipt_submitted →
 * under_review → approved | rejected; also cancelled, expired. «pending» is the older «receipt sent» state
 * (orders made on the website before the bot) and is shown as RECEIPT_SUBMITTED.
 */
export const paymentRequestStatusEnum = pgEnum('payment_request_status', [
  'pending',
  'under_review',
  'approved',
  'rejected',
  'cancelled',
  'created',
  'waiting_for_receipt',
  'receipt_submitted',
  'expired',
]);
export const linkRequestStatusEnum = pgEnum('link_request_status', ['pending', 'approved', 'rejected', 'cancelled']);
export const onlineLessonStatusEnum = pgEnum('online_lesson_status', ['scheduled', 'live', 'ended', 'cancelled']);
export const audienceEnum = pgEnum('announcement_audience', ['all', 'students', 'parents', 'teachers', 'class']);
export const aiRoleEnum = pgEnum('ai_message_role', ['user', 'assistant']);
export const fileKindEnum = pgEnum('file_kind', [
  'material',
  'submission',
  'certificate',
  'library',
  'receipt',
  'lesson_video',
  'lesson_material',
  'exam_image',
  'live_recording',
  'support',
  'chat',
  'avatar',
  'security_photo',
]);
export const submissionStatusEnum = pgEnum('submission_status', ['submitted', 'reviewed', 'returned']);
export const certificateStatusEnum = pgEnum('certificate_status', ['pending', 'verified', 'rejected']);
export const importKindEnum = pgEnum('import_kind', ['students', 'teachers', 'parents', 'timetable', 'topics']);
export const importStatusEnum = pgEnum('import_status', ['processing', 'ready', 'committing', 'failed', 'committed', 'cancelled', 'expired', 'rolled_back']);
/** `manual` — a card transfer the school's administrator checked against the bank and approved. */
/**
 * New payments are only `manual` + `card`: a card transfer approved by an administrator in the
 * Premium bot. The gateway values stay in the enums only so that older rows keep reading correctly.
 */
export const paymentProviderEnum = pgEnum('payment_provider', ['payme', 'click', 'manual']);
export const paymentMethodEnum = pgEnum('payment_method', ['payme', 'click', 'uzcard', 'humo', 'card']);
export const paymentStatusEnum = pgEnum('payment_status', ['created', 'pending', 'paid', 'cancelled', 'refunded', 'expired']);
/** A parent's request to see their child's live location, and the child's answer. */
export const locationConsentStatusEnum = pgEnum('location_consent_status', ['requested', 'active', 'declined', 'revoked']);
export const locationSourceEnum = pgEnum('location_source', ['telegram', 'app', 'web']);
/** What a live video room belongs to: a teacher's online lesson or a parents' meeting. */
export const liveKindEnum = pgEnum('live_kind', ['lesson', 'meeting', 'broadcast']);
export const parentMeetingStatusEnum = pgEnum('parent_meeting_status', ['scheduled', 'live', 'ended', 'cancelled']);
/** A parent's answer to a meeting invitation: «Qatnashaman» (going) or «Bandman» (busy). */
export const meetingRsvpEnum = pgEnum('meeting_rsvp', ['pending', 'going', 'busy']);
export const liveRecordingStatusEnum = pgEnum('live_recording_status', ['recording', 'processing', 'ready', 'failed', 'deleted']);

/** The school's roles (each has its own bot, cabinet and permissions). */
export const ROLES = ['admin', 'teacher', 'student', 'parent'] as const;
export type Role = (typeof ROLES)[number];
const ts = (name: string) => timestamp(name, { withTimezone: true });

/**
 * Ko‘p maktabli tizim (docs/MULTI_SCHOOL.md): har maktab — alohida tenant. Mavjud ma’lumot — standart maktab.
 */
export const DEFAULT_SCHOOL_ID = '00000000-0000-4000-8000-000000000028';
export const schoolStatusEnum = pgEnum('school_status', ['pending', 'under_review', 'approved', 'active', 'suspended', 'rejected', 'archived']);
export type SchoolStatus = (typeof schoolStatusEnum.enumValues)[number];
/** Short school codes for people («MK1001»); the platform's own school is MK0028 (migration 0043). */
export const schoolCodeSeq = pgSequence('school_code_seq', { startWith: 1001 });

export const schools = pgTable(
  'schools',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    region: text('region'),
    district: text('district'),
    address: text('address'),
    contactName: text('contact_name'),
    contactPhone: text('contact_phone'),
    contactEmail: text('contact_email'),
    status: schoolStatusEnum('status').notNull().default('pending'),
    /** Why it was suspended or rejected (shown to the school's administration). */
    statusReason: text('status_reason'),
    /** The application it was created from (school_applications.id). */
    applicationId: uuid('application_id'),
    /** The school's short code for people and papers («MK1001»), unique across the platform. */
    code: text('code').notNull().default(sql`('MK' || nextval('school_code_seq')::text)`),
    country: text('country'),
    /** The school's own number («28»), as the state registry writes it. */
    schoolNumber: text('school_number'),
    /** The director: one of the school's administrators (ADMIN), chosen by the platform owner or by an invite. */
    directorUserId: uuid('director_user_id').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
    activatedAt: ts('activated_at'),
    suspendedAt: ts('suspended_at'),
    /** Archived: closed for good by the platform owner; every record is kept (retention), nobody signs in. */
    archivedAt: ts('archived_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('schools_status_idx').on(t.status), uniqueIndex('schools_code_uq').on(t.code)],
);

/**
 * The school a row belongs to: the connection's school (`app.school_id`, set per request, bot update or
 * background job — db/tenant.ts). The application never sets it; row level security keeps schools apart.
 */
const tenantId = () =>
  uuid('school_id')
    .notNull()
    .default(sql`(nullif(current_setting('app.school_id', true), ''))::uuid`)
    .references(() => schools.id, { onDelete: 'restrict' });
/**
 * Same, but empty for platform-level rows: the platform owner (SUPER_ADMIN) and what is only theirs — their
 * Telegram link and codes, notifications, notification settings — and platform audit events. Under row level
 * security such rows are visible only in platform mode.
 */
const tenantIdOrPlatform = () =>
  uuid('school_id')
    .default(sql`(nullif(current_setting('app.school_id', true), ''))::uuid`)
    .references(() => schools.id, { onDelete: 'restrict' });

/** Every account role, the platform owner included. */
export type UserRole = (typeof roleEnum.enumValues)[number];
export const isSchoolRole = (r: UserRole): r is Role => (ROLES as readonly string[]).includes(r);
export type AttendanceStatus = (typeof attendanceStatusEnum.enumValues)[number];
export type GradeKind = (typeof gradeKindEnum.enumValues)[number];
export type ExamStatus = (typeof examStatusEnum.enumValues)[number];
export type ExamQuestionType = (typeof examQuestionTypeEnum.enumValues)[number];
export type LibraryKind = (typeof libraryKindEnum.enumValues)[number];
export type SchoolApplicationStatus = (typeof schoolApplicationStatusEnum.enumValues)[number];
export type PaymentRequestStatus = (typeof paymentRequestStatusEnum.enumValues)[number];
export type OnlineLessonStatus = (typeof onlineLessonStatusEnum.enumValues)[number];
export type Audience = (typeof audienceEnum.enumValues)[number];
export type FileKind = (typeof fileKindEnum.enumValues)[number];
export type SubmissionStatus = (typeof submissionStatusEnum.enumValues)[number];
export type CertificateStatus = (typeof certificateStatusEnum.enumValues)[number];
export type ImportKind = (typeof importKindEnum.enumValues)[number];
export type ImportStatus = (typeof importStatusEnum.enumValues)[number];
export type PaymentProvider = (typeof paymentProviderEnum.enumValues)[number];
export type PaymentMethod = (typeof paymentMethodEnum.enumValues)[number];
export type PaymentStatus = (typeof paymentStatusEnum.enumValues)[number];

export const users = pgTable(
  'users',
  {
    schoolId: tenantIdOrPlatform(),
    id: uuid('id').primaryKey().defaultRandom(),
    role: roleEnum('role').notNull(),
    /** Lower-cased login, unique. */
    login: text('login').notNull(),
    passwordHash: text('password_hash').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    /**
     * Verified account: the person proved by an SMS code that this phone is theirs. Cleared when the
     * phone changes or the director revokes it. Unverified accounts have limited capabilities.
     */
    phoneVerifiedAt: ts('phone_verified_at'),
    /** The phone the code was sent to (12 digits, "998901234567"). */
    verifiedPhone: text('verified_phone'),
    /**
     * Verified account, the other way: the person linked their own Telegram through the account bot
     * (@user28_cod_bot) — deep link from the signed-in page, code from the bot typed back there
     * (telegram_identities). Cleared on unlink and when the director revokes the verification.
     */
    telegramVerifiedAt: ts('telegram_verified_at'),
    isActive: boolean('is_active').notNull().default(true),
    mustChangePassword: boolean('must_change_password').notNull().default(true),
    lastLoginAt: ts('last_login_at'),
    /**
     * Until when the temporary password (from an import, the admin or a reset) works. Set with
     * mustChangePassword; cleared when the user sets their own password. Null = no limit (older accounts).
     */
    tempPasswordExpiresAt: ts('temp_password_expires_at'),
    /**
     * Two-step sign-in (TOTP, lib/totp.ts): the authenticator key, encrypted (lib/secret-box.ts); null — off.
     * The pending key is the one being set up until the first code confirms it.
     */
    totpSecret: text('totp_secret'),
    totpPendingSecret: text('totp_pending_secret'),
    totpEnabledAt: ts('totp_enabled_at'),
    /** The last time step whose code was accepted: a code works once. */
    totpLastStep: integer('totp_last_step'),
    /** One-time recovery codes for a lost phone — only their sha256 hashes; used ones are removed. */
    recoveryCodes: text('recovery_codes').array(),
    /**
     * Interface language the person chose in their profile (lib/languages.ts). Used while their school offers
     * it; null or a language the school turned off → O‘zbekcha (lotin).
     */
    language: text('language'),
    /**
     * Chat profile (services/chat-profile.ts): an optional @username (lower-case, unique on the platform), a short
     * bio and a photo (a stored `avatar` file of this person). The photo is readable by people of the same school.
     */
    username: text('username'),
    bio: text('bio'),
    avatarFileId: uuid('avatar_file_id'),
    /** When the person's last open page or app closed (realtime.ts): «oxirgi marta … da edi». Null — never/unknown. */
    lastSeenAt: ts('last_seen_at'),
    /** Chat privacy settings (services/chat.ts `ChatSettings`): who sees «onlayn / oxirgi marta», the private folder's auto-lock. */
    chatSettings: jsonb('chat_settings').$type<{ lastSeen?: 'all' | 'nobody'; autoLockMin?: number }>(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_login_uq').on(t.login),
    uniqueIndex('users_username_uq').on(t.username),
    check('users_username_chk', sql`${t.username} is null or ${t.username} ~ '^[a-z][a-z0-9_]{3,31}$'`),
    check('users_bio_chk', sql`${t.bio} is null or char_length(${t.bio}) between 1 and 140`),
    index('users_role_idx').on(t.role),
    index('users_school_idx').on(t.schoolId),
    // The platform owner belongs to no school; everyone else to exactly one. (Compared as text: a fresh
    // database adds the enum value in the same migration transaction, where the value itself cannot be used.)
    check('users_school_role_chk', sql`(${t.role}::text = 'super_admin') = (${t.schoolId} is null)`),
    // A BCP 47 tag from the language catalog (lib/languages.ts checks it is in the catalog).
    check('users_language_chk', sql`${t.language} is null or ${t.language} ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$'`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 hash of the session token; the raw token only lives in the httpOnly cookie. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: ts('expires_at').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const classes = pgTable(
  'classes',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    /** e.g. "7-A" */
    name: text('name').notNull(),
    gradeLevel: smallint('grade_level').notNull(),
    room: text('room'),
    homeroomTeacherId: uuid('homeroom_teacher_id').references(() => users.id, { onDelete: 'set null' }),
    /** School shift ("smena"): lesson times come from the bell schedule of this shift. */
    shift: smallint('shift').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('classes_name_uq').on(t.schoolId, t.name), check('classes_grade_chk', sql`${t.gradeLevel} between 1 and 11`), check('classes_shift_chk', sql`${t.shift} in (1, 2)`)],
);

/** Bell schedule: when lesson N starts and ends in each shift. */
export const lessonTimes = pgTable(
  'lesson_times',
  {
    schoolId: tenantId(),
    shift: smallint('shift').notNull(),
    lessonNumber: smallint('lesson_number').notNull(),
    startsAt: time('starts_at').notNull(),
    endsAt: time('ends_at').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.schoolId, t.shift, t.lessonNumber] }),
    check('lesson_times_shift_chk', sql`${t.shift} in (1, 2)`),
    check('lesson_times_lesson_chk', sql`${t.lessonNumber} between 1 and 10`),
    check('lesson_times_order_chk', sql`${t.startsAt} < ${t.endsAt}`),
  ],
);

export const subjects = pgTable(
  'subjects',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('subjects_name_uq').on(t.schoolId, t.name)],
);

export const studentProfiles = pgTable(
  'student_profiles',
  {
    schoolId: tenantId(),
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'set null' }),
  },
  (t) => [index('student_profiles_class_idx').on(t.classId)],
);

/**
 * A part of a class taught separately — foreign language, informatics…: «1-guruh», «2-guruh».
 * A student is in at most one group of their class (class_group_members). Lessons, homework,
 * grades and attendance of a group's assignment concern only its members.
 */
export const classGroups = pgTable(
  'class_groups',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /**
     * The division the group belongs to («Asosiy», «Texnologiya»…): a class can be divided in more
     * than one way (language groups, boys/girls). A student is in at most one group per division,
     * and lessons of groups of different divisions never share a time slot.
     */
    division: text('division').notNull().default('Asosiy'),
    position: smallint('position').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('class_groups_name_uq').on(t.classId, sql`lower(${t.name})`),
    index('class_groups_class_idx').on(t.classId),
    // Target of the members' (group, class, division) foreign key.
    unique('class_groups_scope_uq').on(t.id, t.classId, t.division),
  ],
);

export const classGroupMembers = pgTable(
  'class_group_members',
  {
    schoolId: tenantId(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => classGroups.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The group's class and division (copied from the group, kept equal by the foreign key below). */
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    division: text('division').notNull().default('Asosiy'),
    addedBy: uuid('added_by').references(() => users.id, { onDelete: 'set null' }),
    addedAt: ts('added_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.studentId] }),
    // One group per student per division of the class.
    uniqueIndex('class_group_members_one_uq').on(t.classId, t.division, t.studentId),
    index('class_group_members_student_idx').on(t.studentId),
    foreignKey({ name: 'class_group_members_scope_fk', columns: [t.groupId, t.classId, t.division], foreignColumns: [classGroups.id, classGroups.classId, classGroups.division] })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

/**
 * A teacher teaches a subject to a class — or to one group of it (groupId). Grades, homework and
 * attendance hang off this. A group cannot be deleted while assignments use it.
 */
export const teachingAssignments = pgTable(
  'teaching_assignments',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    teacherId: uuid('teacher_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id').references(() => classGroups.id, { onDelete: 'no action' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ta_uq').on(t.teacherId, t.classId, t.subjectId).where(sql`${t.groupId} is null`),
    uniqueIndex('ta_group_uq').on(t.teacherId, t.classId, t.subjectId, t.groupId).where(sql`${t.groupId} is not null`),
    index('ta_class_idx').on(t.classId),
  ],
);

export const parentLinks = pgTable(
  'parent_links',
  {
    schoolId: tenantId(),
    parentId: uuid('parent_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /**
     * How the link was verified: a one-time code redeemed by the parent, asserted by the school (admin
     * import), or a parent's request the administrator checked and approved (parent_link_requests).
     */
    via: text('via').notNull().default('code'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.parentId, t.studentId] }), index('parent_links_student_idx').on(t.studentId), check('parent_links_via_chk', sql`${t.via} in ('code', 'import', 'request')`)],
);

/** One-time codes the school hands to a parent (on paper / in person) to verify a parent-child link. */
export const parentLinkCodes = pgTable(
  'parent_link_codes',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    usedBy: uuid('used_by').references(() => users.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('parent_link_codes_hash_uq').on(t.codeHash)],
);

export const scheduleEntries = pgTable(
  'schedule_entries',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    /** 1 = Monday … 6 = Saturday */
    weekday: smallint('weekday').notNull(),
    lessonNumber: smallint('lesson_number').notNull(),
    room: text('room'),
    /** The assignment's group (copied from it): two groups of a class may have lessons at the same time. */
    groupId: uuid('group_id').references(() => classGroups.id, { onDelete: 'no action' }),
  },
  (t) => [
    uniqueIndex('schedule_slot_uq').on(t.classId, t.weekday, t.lessonNumber).where(sql`${t.groupId} is null`),
    uniqueIndex('schedule_group_slot_uq').on(t.classId, t.weekday, t.lessonNumber, t.groupId).where(sql`${t.groupId} is not null`),
    check('schedule_weekday_chk', sql`${t.weekday} between 1 and 6`),
    check('schedule_lesson_chk', sql`${t.lessonNumber} between 1 and 10`),
  ],
);

export const homework = pgTable(
  'homework',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    dueDate: date('due_date').notNull(),
    /** Curriculum topic this homework practises (its PDF materials are shown with it). */
    topicId: uuid('topic_id').references(() => topics.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('homework_assignment_due_idx').on(t.assignmentId, t.dueDate), index('homework_topic_idx').on(t.topicId)],
);

export const grades = pgTable(
  'grades',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
    /** Uzbek 5-point scale. */
    value: smallint('value').notNull(),
    comment: text('comment'),
    gradedOn: date('graded_on').notNull(),
    /** A lesson grade (any number per day) or one final grade per term / semester / year. */
    kind: gradeKindEnum('kind').notNull().default('lesson'),
    /** Term 1–4, semester 1–2; 0 for lesson and year grades. */
    term: smallint('term').notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('grades_student_idx').on(t.studentId, t.gradedOn),
    index('grades_assignment_idx').on(t.assignmentId),
    check('grades_value_chk', sql`${t.value} between 1 and 5`),
    check(
      'grades_term_chk',
      sql`(${t.kind} = 'lesson' and ${t.term} = 0) or (${t.kind} = 'term' and ${t.term} between 1 and 4) or (${t.kind} = 'semester' and ${t.term} between 1 and 2) or (${t.kind} = 'year' and ${t.term} = 0)`,
    ),
    uniqueIndex('grades_final_uq').on(t.studentId, t.assignmentId, t.kind, t.term).where(sql`${t.kind} <> 'lesson'`),
  ],
);

export const attendance = pgTable(
  'attendance',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    status: attendanceStatusEnum('status').notNull(),
    /** The teacher's short note (e.g. why late or left early); never shown to other students. */
    note: text('note'),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('attendance_uq').on(t.studentId, t.assignmentId, t.date), index('attendance_student_idx').on(t.studentId, t.date)],
);

export const announcements = pgTable(
  'announcements',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    audience: audienceEnum('audience').notNull(),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'cascade' }),
    /** Also published on the public website (admins only). */
    isPublic: boolean('is_public').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('announcements_created_idx').on(t.createdAt), index('announcements_public_idx').on(t.isPublic, t.createdAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    schoolId: tenantIdOrPlatform(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** Prevents duplicate notifications for the same event and recipient. */
    dedupeKey: text('dedupe_key'),
    /** The page it is about, inside the app ("/app/lessons/<id>"): the website opens it, the bot's button links to it. */
    link: text('link'),
    readAt: ts('read_at'),
    telegramSentAt: ts('telegram_sent_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt), uniqueIndex('notifications_dedupe_uq').on(t.dedupeKey)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    schoolId: tenantIdOrPlatform(),
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    meta: jsonb('meta').$type<Record<string, unknown>>(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('audit_created_idx').on(t.createdAt), index('audit_actor_idx').on(t.actorId, t.createdAt)],
);

export const telegramAccounts = pgTable(
  'telegram_accounts',
  {
    schoolId: tenantIdOrPlatform(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bot: roleEnum('bot').notNull(),
    telegramUserId: bigint('telegram_user_id', { mode: 'number' }).notNull(),
    chatId: bigint('chat_id', { mode: 'number' }).notNull(),
    linkedAt: ts('linked_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('tg_bot_tguser_uq').on(t.bot, t.telegramUserId), uniqueIndex('tg_user_bot_uq').on(t.userId, t.bot)],
);

export const telegramLinkCodes = pgTable(
  'telegram_link_codes',
  {
    schoolId: tenantIdOrPlatform(),
    codeHash: text('code_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bot: roleEnum('bot').notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
  },
  (t) => [index('tg_codes_user_idx').on(t.userId)],
);

export const telegramProcessedUpdates = pgTable(
  'telegram_processed_updates',
  {
    bot: roleEnum('bot').notNull(),
    updateId: bigint('update_id', { mode: 'number' }).notNull(),
    processedAt: ts('processed_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.bot, t.updateId] })],
);

/** Public school profile shown on the website (single row, edited by admins). */
export const schoolSettings = pgTable(
  'school_settings',
  {
    schoolId: tenantId(),
    id: smallint('id').notNull().default(1),
    /** The site's name (header, page titles, the app, the AI assistant); the school's administrator changes it. */
    name: text('name').notNull().default('28-Global maktab'),
    /**
     * The site's own logo (uploaded by the administrator, services/branding.ts): the stored file's key and type.
     * Null — the built-in 3D crest.
     */
    logoKey: text('logo_key'),
    logoMime: text('logo_mime'),
    logoUpdatedAt: ts('logo_updated_at'),
    /** The school's own accent colour («#2563eb»), chosen by its director; null — the platform's colours. */
    brandColor: text('brand_color'),
    /** Official full name, e.g. "… tumani 28-umumiy o‘rta ta’lim maktabi". */
    officialName: text('official_name'),
    address: text('address'),
    phone: text('phone'),
    email: text('email'),
    website: text('website'),
    telegramChannel: text('telegram_channel'),
    workingHours: text('working_hours'),
    about: text('about'),
    /** Card transfers checked by the administrator (payment_requests): off until the school fills these in. */
    manualPaymentsEnabled: boolean('manual_payments_enabled').notNull().default(false),
    paymentCardNumber: text('payment_card_number'),
    paymentCardHolder: text('payment_card_holder'),
    paymentCardBank: text('payment_card_bank'),
    paymentInstructions: text('payment_instructions'),
    /** A test's length when its file does not say (minutes), set by the school's administrator. */
    examDefaultMinutes: smallint('exam_default_minutes').notNull().default(30),
    /** How long recordings of live lessons and of parents' meetings are kept (days). */
    lessonRecordingDays: smallint('lesson_recording_days').notNull().default(90),
    meetingRecordingDays: smallint('meeting_recording_days').notNull().default(60),
    /**
     * How new logins are made from «Familiya Ism»: 'familiya.ism' (esanov.rustam) or 'ism.familiya'
     * (rustam.esanov) — the administrator's choice. Existing logins never change by themselves.
     */
    loginStyle: text('login_style').notNull().default('familiya.ism'),
    /**
     * The school's common first password for students — only its scrypt hash; the password itself is kept
     * nowhere. Given as a temporary password (changed at the first sign-in, valid TEMP_PASSWORD_DAYS days).
     * Null: every new student gets their own random temporary password. Never sent to any client.
     */
    studentPasswordHash: text('student_password_hash'),
    studentPasswordSetAt: ts('student_password_set_at'),
    /**
     * Interface languages the administrator turned on (lib/languages.ts); O‘zbekcha (lotin) always. Each user
     * picks one of these in their profile.
     */
    languages: text('languages').array().notNull().default(sql`ARRAY['uz-Latn']::text[]`),
    /**
     * The school's area (services/school-zone.ts): its centre and radius, set by the school's administrator —
     * the school's own place, never a person's. With a child's consent, a parent who sees the child's location is
     * asked «Ruxsat berasizmi?» when the child leaves it during these hours (school clock) on these weekdays
     * (bit 0 = Monday … bit 6 = Sunday). Null centre: no area.
     */
    zoneLat: doublePrecision('zone_lat'),
    zoneLng: doublePrecision('zone_lng'),
    zoneRadiusM: smallint('zone_radius_m'),
    zoneFromMin: smallint('zone_from_min').notNull().default(480),
    zoneToMin: smallint('zone_to_min').notNull().default(900),
    zoneDays: smallint('zone_days').notNull().default(63),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    primaryKey({ columns: [t.schoolId] }),
    check(
      'school_settings_zone_chk',
      sql`((${t.zoneLat} is null and ${t.zoneLng} is null and ${t.zoneRadiusM} is null) or (${t.zoneLat} between -90 and 90 and ${t.zoneLng} between -180 and 180 and ${t.zoneRadiusM} between 50 and 5000)) and ${t.zoneFromMin} between 0 and 1439 and ${t.zoneToMin} between 1 and 1440 and ${t.zoneFromMin} < ${t.zoneToMin} and ${t.zoneDays} between 1 and 127`,
    ),
    check('school_settings_exam_minutes_chk', sql`${t.examDefaultMinutes} between 5 and 300`),
    check('school_settings_recording_days_chk', sql`${t.lessonRecordingDays} between 1 and 365 and ${t.meetingRecordingDays} between 1 and 365`),
    check('school_settings_login_style_chk', sql`${t.loginStyle} in ('familiya.ism', 'ism.familiya')`),
    check(
      'school_settings_languages_chk',
      sql`'uz-Latn' = any(${t.languages}) and cardinality(${t.languages}) <= 50 and array_to_string(${t.languages}, ',') ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(,[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?)*$'`,
    ),
  ],
);

/** AI assistant conversations — private to their owner. */
export const aiConversations = pgTable(
  'ai_conversations',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('ai_conversations_user_idx').on(t.userId, t.updatedAt)],
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    role: aiRoleEnum('role').notNull(),
    content: text('content').notNull(),
    /** complete | error | interrupted */
    status: text('status').notNull().default('complete'),
    /** The user opted in to sharing their own school records for this message. */
    usedContext: boolean('used_context').notNull().default(false),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('ai_messages_conversation_idx').on(t.conversationId, t.createdAt), check('ai_messages_status_chk', sql`${t.status} in ('complete', 'error', 'interrupted')`)],
);

/** Daily assistant usage per user — survives conversation deletion so quotas cannot be reset. */
export const aiUsage = pgTable(
  'ai_usage',
  {
    schoolId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Day in the school time zone. */
    day: date('day').notNull(),
    replies: integer('replies').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

// ---------------------------------------------------------------------------------------------
// Curriculum topics, stored files, homework submissions, certificates, imports
// ---------------------------------------------------------------------------------------------

/** Curriculum topic of a subject for one grade level (shared by all classes of that grade). */
export const topics = pgTable(
  'topics',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    gradeLevel: smallint('grade_level').notNull(),
    /** Order in the yearly plan (1, 2, 3 …). */
    position: smallint('position').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    /** School quarter ("chorak") 1–4, if known. */
    quarter: smallint('quarter'),
    /** Planned teaching hours, if known. */
    hours: smallint('hours'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('topics_position_uq').on(t.subjectId, t.gradeLevel, t.position),
    check('topics_grade_chk', sql`${t.gradeLevel} between 1 and 11`),
    check('topics_position_chk', sql`${t.position} between 1 and 999`),
    check('topics_quarter_chk', sql`${t.quarter} is null or ${t.quarter} between 1 and 4`),
    check('topics_hours_chk', sql`${t.hours} is null or ${t.hours} between 1 and 200`),
  ],
);

/**
 * Uploaded files (PDF materials, homework submissions, certificates). Bytes live in the upload
 * directory under `storage_key`; who may read a file is decided by the record that references it.
 */
export const files = pgTable(
  'files',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    kind: fileKindEnum('kind').notNull(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    /** Display name only — never used as a path. */
    originalName: text('original_name').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    storageKey: text('storage_key').notNull(),
    pageCount: smallint('page_count'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('files_storage_key_uq').on(t.storageKey),
    index('files_owner_idx').on(t.ownerId),
    // Types are detected from the bytes (lib/filetype.ts); videos only as online-lesson recordings.
    check(
      'files_mime_chk',
      sql`${t.mime} in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')`,
    ),
  ],
);

/** PDF materials of a topic. */
export const topicMaterials = pgTable(
  'topic_materials',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    topicId: uuid('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('topic_materials_topic_idx').on(t.topicId, t.createdAt), uniqueIndex('topic_materials_file_uq').on(t.fileId)],
);

/** A student's answer to a homework: text and/or files, reviewed by the teacher. */
export const homeworkSubmissions = pgTable(
  'homework_submissions',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    homeworkId: uuid('homework_id')
      .notNull()
      .references(() => homework.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    text: text('text').notNull().default(''),
    status: submissionStatusEnum('status').notNull().default('submitted'),
    /** Submitted after the due date (school time zone). */
    isLate: boolean('is_late').notNull().default(false),
    /** Incremented on every resubmission. */
    version: smallint('version').notNull().default(1),
    submittedAt: ts('submitted_at').notNull().defaultNow(),
    feedback: text('feedback'),
    /** Grade given for this submission (also listed with the student's grades). */
    gradeId: uuid('grade_id').references(() => grades.id, { onDelete: 'set null' }),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: ts('reviewed_at'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('submissions_hw_student_uq').on(t.homeworkId, t.studentId), index('submissions_student_idx').on(t.studentId, t.submittedAt)],
);

export const submissionFiles = pgTable(
  'submission_files',
  {
    schoolId: tenantId(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => homeworkSubmissions.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.submissionId, t.fileId] }), uniqueIndex('submission_files_file_uq').on(t.fileId)],
);

/** Certificates and diplomas of students and teachers (image or PDF), verified by the administration. */
export const certificates = pgTable(
  'certificates',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    issuer: text('issuer'),
    issuedOn: date('issued_on'),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    status: certificateStatusEnum('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: ts('reviewed_at'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    /** Number shown on the certificate's verification page (№1001…); existing rows are numbered too. */
    number: integer('number').generatedAlwaysAsIdentity({ startWith: 1001 }),
    /**
     * Public verification code (random, unguessable) — only after the owner, a linked parent or the
     * administration chose to share a verified certificate; null = not shared (services/certificates.ts).
     */
    verifyCode: text('verify_code'),
    sharedAt: ts('shared_at'),
  },
  (t) => [
    index('certificates_owner_idx').on(t.ownerId, t.createdAt),
    index('certificates_status_idx').on(t.status, t.createdAt),
    uniqueIndex('certificates_file_uq').on(t.fileId),
    uniqueIndex('certificates_number_uq').on(t.number),
    uniqueIndex('certificates_verify_code_uq').on(t.verifyCode).where(sql`${t.verifyCode} is not null`),
  ],
);

/**
 * One problem of an import row. Besides the row and the message it carries what the row was about
 * (sheet, class, group, subject — as written in the file) and, when there is one, a suggested fix.
 */
export type ImportIssue = {
  row: number;
  column?: string;
  message: string;
  level: 'error' | 'warning';
  sheet?: string;
  className?: string;
  group?: string;
  subject?: string;
  suggestion?: string;
};

/**
 * Bulk import of school data. The uploaded file itself is NOT kept: only the normalized rows
 * (until the job is committed, cancelled or expires) plus counts and issues for the history.
 */
export const importJobs = pgTable(
  'import_jobs',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    kind: importKindEnum('kind').notNull(),
    status: importStatusEnum('status').notNull(),
    /** xlsx | csv | pdf | image */
    source: text('source').notNull(),
    fileName: text('file_name').notNull(),
    fileSha256: text('file_sha256').notNull(),
    fileSize: integer('file_size').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    rows: jsonb('rows').$type<Record<string, string>[]>(),
    report: jsonb('report').$type<Record<string, unknown>>(),
    result: jsonb('result').$type<Record<string, unknown>>(),
    error: text('error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    committedAt: ts('committed_at'),
    /**
     * Where the one-time login slips of this job were last produced ("web" or "telegram") and until
     * when they can be downloaded there: the passwords live only in that process's memory.
     */
    slipsVia: text('slips_via'),
    slipsExpireAt: ts('slips_expire_at'),
    /**
     * What the commit changed and the values it replaced (the import's undo journal; never sent to
     * clients). Null for imports committed before rollback existed — those cannot be rolled back.
     */
    undo: jsonb('undo').$type<Record<string, unknown>>(),
    rolledBackAt: ts('rolled_back_at'),
    rolledBackBy: uuid('rolled_back_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [index('import_jobs_created_idx').on(t.createdAt), index('import_jobs_sha_idx').on(t.fileSha256), check('import_jobs_source_chk', sql`${t.source} in ('xlsx', 'csv', 'pdf', 'image')`)],
);

/** Telegram file_id of a stored file per bot (file ids are bot-specific), so a file is uploaded once. */
export const telegramFileCache = pgTable(
  'telegram_file_cache',
  {
    bot: roleEnum('bot').notNull(),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    telegramFileId: text('telegram_file_id').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.bot, t.fileId] })],
);

/**
 * State of each role bot, written by the bot process (bot/) and read by the API server for the
 * admin panel and the "link Telegram" buttons. `updatedAt` is a heartbeat: a stale row means the
 * bot process is not running. Tokens are never stored here.
 */
export const botStatus = pgTable('bot_status', {
  bot: roleEnum('bot').primaryKey(),
  configured: boolean('configured').notNull().default(false),
  state: text('state').notNull().default('stopped'),
  mode: text('mode').notNull().default('off'),
  username: text('username'),
  error: text('error'),
  startedAt: ts('started_at'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------------------------
// AI providers: settings chosen in the admin panel, live status, usage log, bot questions queue
// ---------------------------------------------------------------------------------------------

export type AiProviderSetting = {
  name: 'anthropic' | 'openai' | 'gemini' | 'groq';
  enabled: boolean;
  model: string | null;
  /** The administrator's own price, USD per million input / output tokens, for the cost estimate (null: not entered). */
  priceIn?: number | null;
  priceOut?: number | null;
};

/**
 * One row (id = 1): the providers in priority order — the first enabled one with a key answers,
 * the next ones are fallbacks — and optional model overrides. API keys are never stored here: they are
 * in the server's environment (.env) or, entered in the admin panel, encrypted in ai_keys.
 */
export const aiSettings = pgTable(
  'ai_settings',
  {
    id: smallint('id').primaryKey().default(1),
    providers: jsonb('providers').$type<AiProviderSetting[]>().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('ai_settings_single_row', sql`${t.id} = 1`)],
);

/**
 * One row (id = 1): which account the director settings of the server (DIRECTOR_LOGIN,
 * DIRECTOR_PASSWORD in server/.env) were last applied to, and a salted hash of that password — so a
 * password the director later changes in the website is kept until DIRECTOR_PASSWORD itself changes.
 * Never the password itself.
 */
export const directorSettings = pgTable(
  'director_settings',
  {
    id: smallint('id').primaryKey().default(1),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    appliedPasswordHash: text('applied_password_hash').notNull(),
    appliedAt: ts('applied_at').notNull().defaultNow(),
  },
  (t) => [check('director_settings_single_row', sql`${t.id} = 1`)],
);

/** Last known state of each provider: real answers and connection checks (never fabricated). */
export const aiProviderStatus = pgTable('ai_provider_status', {
  provider: text('provider').primaryKey(),
  model: text('model'),
  lastOkAt: ts('last_ok_at'),
  lastErrorAt: ts('last_error_at'),
  lastErrorKind: text('last_error_kind'),
  lastErrorDetail: text('last_error_detail'),
  lastCheckAt: ts('last_check_at'),
  lastCheckOk: boolean('last_check_ok'),
  lastCheckLatencyMs: integer('last_check_latency_ms'),
  lastCheckDetail: text('last_check_detail'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/**
 * Every request to a provider: who (may be empty), from where, which provider/model, outcome,
 * tokens and time. No question or answer text. Kept 180 days.
 */
export const aiRequests = pgTable(
  'ai_requests',
  {
    schoolId: tenantId(),
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    createdAt: ts('created_at').notNull().defaultNow(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    /** web | mobile | bot | check | import */
    channel: text('channel').notNull(),
    provider: text('provider').notNull(),
    model: text('model'),
    ok: boolean('ok').notNull(),
    errorKind: text('error_kind'),
    errorDetail: text('error_detail'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    latencyMs: integer('latency_ms'),
    /** Answered by a fallback provider because an earlier one failed. */
    fallback: boolean('fallback').notNull().default(false),
  },
  (t) => [index('ai_requests_created_idx').on(t.createdAt), index('ai_requests_provider_idx').on(t.provider, t.createdAt)],
);

/**
 * AI keys entered in the admin panel (docs/AI.md): sealed with the server's key (lib/secret-box.ts, AES-256-GCM,
 * SECRETS_KEY outside the database) — the database alone does not give the key. `hint` is the last four
 * characters, for recognising it. Never sent to any page, log or report. A key in .env is used when none is here.
 */
export const aiKeys = pgTable('ai_keys', {
  provider: text('provider').primaryKey(),
  sealed: text('sealed').notNull(),
  hint: text('hint').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/**
 * «Sayt yaratuvchisi» (one row, id = 1): who made the platform — shown at the bottom of every public page.
 * Only the platform owner (SUPER_ADMIN) changes it; a school's administration cannot remove it.
 */
export const siteCredit = pgTable('site_credit', {
  id: integer('id').primaryKey().default(1),
  enabled: boolean('enabled').notNull().default(true),
  name: text('name').notNull().default(''),
  telegram: text('telegram'),
  instagram: text('instagram'),
  phone: text('phone'),
  website: text('website'),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/**
 * The platform's own brand (one row, id = 1): the name and logo of the main site (28-globalmaktab.uz — the home
 * page, the public pages, the sign-in page) — «28-Global Maktab» and the built-in 3D crest until the platform
 * owner changes them. Only SUPER_ADMIN writes it; a school's name and logo are that school's own
 * (school_settings) and never change this.
 */
export const platformBranding = pgTable(
  'platform_branding',
  {
    id: smallint('id').primaryKey().default(1),
    name: text('name').notNull().default('28-Global Maktab'),
    logoKey: text('logo_key'),
    logoMime: text('logo_mime'),
    logoUpdatedAt: ts('logo_updated_at'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('platform_branding_single_row', sql`${t.id} = 1`)],
);

/**
 * The platform's card for Premium transfers — one for every school (migration 0048 moved here the card that was
 * kept in school 28's settings). Only SUPER_ADMIN changes it (website «To‘lovlar» and @super_adminuz_bot read
 * and write this same row); buyers see the full number only in their order. `school_settings.payment_card_*` are
 * no longer read (kept, nothing dropped).
 */
export const platformPaymentSettings = pgTable(
  'platform_payment_settings',
  {
    id: smallint('id').primaryKey().default(1),
    manualPaymentsEnabled: boolean('manual_payments_enabled').notNull().default(false),
    paymentCardNumber: text('payment_card_number'),
    paymentCardHolder: text('payment_card_holder'),
    paymentCardBank: text('payment_card_bank'),
    paymentInstructions: text('payment_instructions'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('platform_payment_settings_single_row', sql`${t.id} = 1`), check('platform_payment_settings_card_chk', sql`${t.paymentCardNumber} IS NULL OR ${t.paymentCardNumber} ~ '^[0-9]{16}$'`)],
);

export type AiRoleRule = { allowed: boolean; dailyLimit: number };
export type AiRoleRules = Record<'student' | 'teacher' | 'parent' | 'admin', AiRoleRule>;

/**
 * A school's AI rules (one row per school; none = everyone, the server's daily limit): on/off, which roles and
 * how many answers a day each, the trial (from–to, optionally only chosen people) and, after it, the
 * administrator's own decision — «all» (A) or «premium_students» (B: students with Premium or an AI permission
 * the administration gave). Never decided by itself; never a charge.
 */
export const aiPolicies = pgTable(
  'ai_policies',
  {
    schoolId: tenantId().primaryKey(),
    enabled: boolean('enabled').notNull().default(true),
    roles: jsonb('roles').$type<AiRoleRules>().notNull(),
    trialStartsAt: ts('trial_starts_at'),
    trialEndsAt: ts('trial_ends_at'),
    trialUserIds: uuid('trial_user_ids').array().notNull().default(sql`'{}'::uuid[]`),
    decision: text('decision'),
    decidedAt: ts('decided_at'),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    /** The monthly price of students' AI permission the administration names (so'm × 100); information only. */
    studentPriceTiyin: integer('student_price_tiyin'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('ai_policies_decision_chk', sql`${t.decision} is null or ${t.decision} in ('all', 'premium_students')`),
    check('ai_policies_price_chk', sql`${t.studentPriceTiyin} is null or ${t.studentPriceTiyin} >= 0`),
    check('ai_policies_trial_chk', sql`${t.trialEndsAt} is null or ${t.trialStartsAt} is null or ${t.trialEndsAt} > ${t.trialStartsAt}`),
  ],
);

/** A student's AI permission given by the administration (decision B) — e.g. after a payment it approved. */
export const aiStudentGrants = pgTable(
  'ai_student_grants',
  {
    schoolId: tenantId(),
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    until: ts('until').notNull(),
    grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('ai_student_grants_school_idx').on(t.schoolId, t.until)],
);

/** 👍 / 👎 (and an optional word) on one of Ziyo's answers — for the trial report; one per person and answer. */
export const aiFeedback = pgTable(
  'ai_feedback',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => aiMessages.id, { onDelete: 'cascade' }),
    rating: smallint('rating').notNull(),
    comment: text('comment'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ai_feedback_user_message_uq').on(t.userId, t.messageId),
    index('ai_feedback_school_idx').on(t.schoolId, t.createdAt),
    check('ai_feedback_rating_chk', sql`${t.rating} in (-1, 1)`),
  ],
);

/**
 * «Ziyo» questions from the Telegram bot. The bot process has no AI keys: it queues the question
 * here (NOTIFY m28_ai_jobs), the website server answers it with the same providers, settings and
 * daily limit as the website and the app, stores the conversation, and signals back (m28_ai_done).
 */
export const aiJobs = pgTable(
  'ai_jobs',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => aiConversations.id, { onDelete: 'set null' }),
    question: text('question').notNull(),
    /** Answer with this student's records (the student themself, or a parent's linked child); null = none. */
    contextStudentId: uuid('context_student_id').references(() => users.id, { onDelete: 'set null' }),
    /** pending | working | done | error | expired */
    status: text('status').notNull().default('pending'),
    answer: text('answer'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    provider: text('provider'),
    createdAt: ts('created_at').notNull().defaultNow(),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [index('ai_jobs_status_idx').on(t.status, t.createdAt), check('ai_jobs_status_chk', sql`${t.status} in ('pending', 'working', 'done', 'error', 'expired')`)],
);

/**
 * SMS codes for account verification. Only a salted hash of the code is kept; a code lives a few
 * minutes and allows a few attempts. Rows also serve the sending limits (per user, phone and address).
 */
export const phoneVerifications = pgTable(
  'phone_verifications',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 12 digits, "998901234567". */
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    salt: text('salt').notNull(),
    attempts: smallint('attempts').notNull().default(0),
    expiresAt: ts('expires_at').notNull(),
    consumedAt: ts('consumed_at'),
    /** The SMS provider's message id (for delivery questions). */
    providerMessageId: text('provider_message_id'),
    ip: text('ip'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('phone_verifications_user_idx').on(t.userId, t.createdAt), index('phone_verifications_phone_idx').on(t.phone, t.createdAt), index('phone_verifications_ip_idx').on(t.ip, t.createdAt)],
);

/**
 * Real state of the external services (SMS) from actual requests and checks — the director's
 * monitoring page shows it. Never "connected" just because a key is set.
 */
export const serviceStatus = pgTable('service_status', {
  /** "sms" (rows named "payme"/"click" may remain from before the gateways were removed). */
  service: text('service').primaryKey(),
  lastOkAt: ts('last_ok_at'),
  lastErrorAt: ts('last_error_at'),
  lastErrorKind: text('last_error_kind'),
  /** The provider's words for the last failure (secrets masked). */
  lastErrorDetail: text('last_error_detail'),
  /** Free-form facts from the last successful check, e.g. the SMS balance. */
  info: jsonb('info').$type<Record<string, unknown>>(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

// ---------------- Premium subscription ----------------

/** Tariffs. Prices in tiyin (1 so‘m = 100 tiyin); seeded by the migration, editable by the director. */
export const subscriptionPlans = pgTable('subscription_plans', {
  /** "1m", "2m", "1y", "3y". */
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  months: smallint('months').notNull(),
  priceTiyin: bigint('price_tiyin', { mode: 'number' }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  sort: smallint('sort').notNull().default(0),
  /** What the tariff gives, as the administration words it (pricing page, Premium screen). */
  features: jsonb('features').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/**
 * A payment. Premium is paid only by card transfer in the Premium bot: the row is created as "paid"
 * when an administrator approves the receipt (payment-requests.ts, together with its
 * payment_requests row) — there is no other way. Kept when the user is deleted (financial records).
 * The payme_* / click_* columns only hold payments made before the gateways were removed.
 */
export const payments = pgTable(
  'payments',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    /** Short payment number for people ("№1001"). */
    number: integer('number').generatedAlwaysAsIdentity({ startWith: 1001 }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    planId: text('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id),
    /** Snapshot of the plan at order time. */
    months: smallint('months').notNull(),
    amountTiyin: bigint('amount_tiyin', { mode: 'number' }).notNull(),
    provider: paymentProviderEnum('provider').notNull(),
    method: paymentMethodEnum('method').notNull(),
    status: paymentStatusEnum('status').notNull().default('created'),
    createdAt: ts('created_at').notNull().defaultNow(),
    paidAt: ts('paid_at'),
    cancelledAt: ts('cancelled_at'),
    cancelReason: text('cancel_reason'),
    subscriptionId: uuid('subscription_id'),
    // Legacy (before the gateways were removed): Payme's transaction and our record of it.
    paymeTransactionId: text('payme_transaction_id'),
    paymeTime: bigint('payme_time', { mode: 'number' }),
    paymeCreateTime: bigint('payme_create_time', { mode: 'number' }),
    paymePerformTime: bigint('payme_perform_time', { mode: 'number' }),
    paymeCancelTime: bigint('payme_cancel_time', { mode: 'number' }),
    paymeState: smallint('payme_state'),
    paymeReason: smallint('payme_reason'),
    // Legacy: Click (SHOP API).
    clickTransId: bigint('click_trans_id', { mode: 'number' }),
    clickPaydocId: bigint('click_paydoc_id', { mode: 'number' }),
    clickPreparedAt: ts('click_prepared_at'),
    clickCompletedAt: ts('click_completed_at'),
  },
  (t) => [
    uniqueIndex('payments_number_uq').on(t.number),
    index('payments_user_idx').on(t.userId, t.createdAt),
    index('payments_status_idx').on(t.status, t.createdAt),
    uniqueIndex('payments_payme_tx_uq').on(t.paymeTransactionId),
    index('payments_payme_time_idx').on(t.paymeTime),
    uniqueIndex('payments_click_tx_uq').on(t.clickTransId),
  ],
);

/**
 * Premium periods. Active while starts_at ≤ now < ends_at and not cancelled. A paid period has its
 * payment (and its tariff); a period the platform owner (SUPER_ADMIN) gave for free has neither —
 * `source` = 'admin_grant', who gave it and why are kept, and it is never counted as income.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The tariff bought — or, for a free period, the tariff of the same length (null: a custom length). */
    planId: text('plan_id').references(() => subscriptionPlans.id),
    /** The payment (null only for a free period given by the platform owner). */
    paymentId: uuid('payment_id').references(() => payments.id),
    /** 'payment' — paid (approved card transfer or an older gateway); 'admin_grant' — free (ADMIN_GRANTED); 'trial' — the one free 3-day trial. */
    source: text('source').notNull().default('payment'),
    grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
    grantReason: text('grant_reason'),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    cancelledAt: ts('cancelled_at'),
    cancelReason: text('cancel_reason'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('subscriptions_payment_uq').on(t.paymentId),
    index('subscriptions_user_idx').on(t.userId, t.endsAt),
    // The free 3-day trial: once per person, ever.
    uniqueIndex('subscriptions_trial_uq').on(t.userId).where(sql`${t.source} = 'trial'`),
  ],
);

/**
 * Premium history: one row per change of a person's Premium — paid (an approved receipt), given free,
 * extended, its end changed, cancelled — with who did it, how the person was found (internal user id
 * or Telegram id), the state before and after, and the reason. Never edited or deleted; payments stay
 * in `payments`. `op_key` makes one confirmation take effect once (a double tap, a redelivered update).
 */
export const premiumEvents = pgTable(
  'premium_events',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    /** PAID · ADMIN_GRANTED · EXTENDED · CHANGED · CANCELLED · REFUNDED */
    action: text('action').notNull(),
    paid: boolean('paid').notNull().default(false),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    /** How the platform owner found the person: 'user_id' or 'telegram_id' (null: not by a search). */
    foundBy: text('found_by'),
    /** The identifier as it was entered (an internal user id or a Telegram id — never a username). */
    lookup: text('lookup'),
    subscriptionId: uuid('subscription_id').references(() => subscriptions.id, { onDelete: 'set null' }),
    paymentRequestId: uuid('payment_request_id').references(() => paymentRequests.id, { onDelete: 'set null' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    months: smallint('months'),
    days: smallint('days'),
    /** Premium's end before and after (null: there was / is no Premium). */
    prevUntil: ts('prev_until'),
    newUntil: ts('new_until'),
    reason: text('reason'),
    opKey: text('op_key'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('premium_events_user_idx').on(t.userId, t.createdAt), index('premium_events_created_idx').on(t.createdAt), uniqueIndex('premium_events_op_uq').on(t.opKey)],
);

// ---------------- Live location (parent profile only, with the child's consent) ----------------

/**
 * Consent per parent–child pair: the parent asks, the child accepts or declines, either revokes.
 * At most one open (requested/active) consent per pair.
 */
export const locationConsents = pgTable(
  'location_consents',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    parentId: uuid('parent_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: locationConsentStatusEnum('status').notNull().default('requested'),
    /** Version of the consent text the child accepted. */
    consentVersion: text('consent_version').notNull(),
    requestedAt: ts('requested_at').notNull().defaultNow(),
    answeredAt: ts('answered_at'),
    revokedAt: ts('revoked_at'),
    revokedBy: uuid('revoked_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('location_consents_open_uq').on(t.parentId, t.studentId).where(sql`${t.status} in ('requested', 'active')`), index('location_consents_student_idx').on(t.studentId, t.status)],
);

/** Only the LATEST position of a child (no history); deleted when nobody may see it. */
export const locationPositions = pgTable('location_positions', {
  schoolId: tenantId(),
  studentId: uuid('student_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  accuracyM: real('accuracy_m'),
  source: locationSourceEnum('source').notNull(),
  recordedAt: ts('recorded_at').notNull(),
  /** Telegram live location: until when the person chose to share. */
  liveUntil: ts('live_until'),
  /** Inside the school's area at this point (null: no area, or not known yet) — only to notice leaving it. */
  zoneInside: boolean('zone_inside'),
  /** Clear outside fixes in a row since the last inside one: two make a reliable exit (services/school-zone.ts). */
  zoneOutsideCount: smallint('zone_outside_count').notNull().default(0),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/**
 * The child's phone battery as the phone itself reported it (Android BatteryManager through expo-battery, or a
 * browser's Battery API) with the moment of the reading — only the latest value, no history; shown only to
 * the parents who may see the child's location. Nothing is estimated: no reading — no row.
 */
export const deviceBatterySnapshots = pgTable(
  'device_battery_snapshots',
  {
    schoolId: tenantId(),
    studentId: uuid('student_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    levelPct: smallint('level_pct').notNull(),
    charging: boolean('charging'),
    source: text('source').notNull(),
    recordedAt: ts('recorded_at').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('device_battery_level_chk', sql`${t.levelPct} between 0 and 100`), check('device_battery_source_chk', sql`${t.source} in ('app', 'web')`)],
);

/**
 * The child's sharing session from the app or the website: started by the child for a chosen time
 * (at most 12 hours) and stopped by them at any time. Positions from the app or the website are
 * accepted only inside it; Telegram live location carries its own period.
 */
export const locationShares = pgTable(
  'location_shares',
  {
    schoolId: tenantId(),
    studentId: uuid('student_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: locationSourceEnum('source').notNull(),
    startedAt: ts('started_at').notNull().defaultNow(),
    until: ts('until').notNull(),
    /**
     * Closed-app sending from the phone (the child turned it on for this session): sha256 of a token that
     * can only send positions, only for this session, only until `until`. Cleared when a new session starts.
     */
    pushTokenHash: text('push_token_hash'),
    /**
     * «O‘zim to‘xtatmagunimcha»: the child chose no end — it goes on until they stop it (or withdraw the
     * consent); `until` then moves forward while the phone keeps sending (services/location.ts).
     */
    persistent: boolean('persistent').notNull().default(false),
    /** A parent paused the sharing (only a linked parent stops or resumes it; the child cannot). */
    pausedAt: ts('paused_at'),
    pausedBy: uuid('paused_by').references(() => users.id, { onDelete: 'set null' }),
    /** The parents were told that nothing has come for a while (cleared by the next position). */
    silentNotifiedAt: ts('silent_notified_at'),
    /**
     * The phone's own report of its location service, as it last sent it: `on` (a fix can be taken), `off` (the GPS
     * switch is off), `denied` (no permission for the app / site), `unavailable` (no fix could be taken). Null — never
     * reported (an older app). Shown to the same parents; never guessed.
     */
    gpsState: text('gps_state'),
    gpsStateAt: ts('gps_state_at'),
    /** The last time the device reached the server for this sharing (a position or a status) — «oxirgi aloqa». */
    lastContactAt: ts('last_contact_at'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('location_shares_push_uq').on(t.pushTokenHash).where(sql`${t.pushTokenHash} is not null`),
    check('location_shares_gps_state_chk', sql`${t.gpsState} is null or ${t.gpsState} in ('on', 'off', 'denied', 'unavailable')`),
  ],
);

/**
 * The child left the school's area during school hours (services/school-zone.ts). A first clear outside fix
 * is `uncertain` (nobody told); a second in a row makes it `pending`: the class's homeroom teacher answers
 * HA (left with permission, going home) or YO‘Q (no permission, to be checked) and the parents who see the
 * child's location are told accordingly. The exit point (for the homeroom teacher's map) is kept with it;
 * rows are deleted after a week.
 */
export const locationZoneExits = pgTable(
  'location_zone_exits',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    exitedAt: ts('exited_at').notNull().defaultNow(),
    /** uncertain → pending (reliable: the homeroom teacher is asked) → allowed (HA) / denied (YO‘Q) → returned (back inside). */
    status: text('status').notNull().default('pending'),
    /** The decision: the homeroom teacher (HA / YO‘Q). */
    answeredBy: uuid('answered_by').references(() => users.id, { onDelete: 'set null' }),
    answeredAt: ts('answered_at'),
    returnedAt: ts('returned_at'),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'set null' }),
    /** The homeroom teacher who was asked (null: the class has none — the parents were told directly). */
    teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'set null' }),
    confirmedAt: ts('confirmed_at'),
    /** Where and how precisely the leaving was seen (the homeroom teacher's map of this exit only). */
    exitLat: doublePrecision('exit_lat'),
    exitLng: doublePrecision('exit_lng'),
    exitAccuracyM: real('exit_accuracy_m'),
    parentsNotifiedAt: ts('parents_notified_at'),
  },
  (t) => [
    index('location_zone_exits_student_idx').on(t.studentId, t.exitedAt),
    index('location_zone_exits_teacher_idx').on(t.teacherId, t.exitedAt),
    check('location_zone_exits_status_chk', sql`${t.status} in ('uncertain', 'pending', 'allowed', 'denied', 'returned')`),
  ],
);

// ---------------- Monitoring ----------------

/**
 * Errors seen by the server, the bot, the website and the app — grouped (same place, same message)
 * with a counter. Messages are cleaned of secrets before they are stored; no request bodies.
 */
export const errorEvents = pgTable(
  'error_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: text('source').notNull(),
    fingerprint: text('fingerprint').notNull(),
    message: text('message').notNull(),
    detail: text('detail'),
    path: text('path'),
    count: integer('count').notNull().default(1),
    firstAt: ts('first_at').notNull().defaultNow(),
    lastAt: ts('last_at').notNull().defaultNow(),
    resolvedAt: ts('resolved_at'),
  },
  (t) => [
    uniqueIndex('error_events_fingerprint_uq').on(t.fingerprint),
    index('error_events_last_idx').on(t.lastAt),
    check('error_events_source_chk', sql`${t.source} in ('server', 'bot', 'web', 'mobile')`),
  ],
);

/**
 * Backups and restore tests (see services/backup.ts). A backup counts as usable only after a
 * restore test of that very file succeeded: the file was restored into a throwaway database and
 * every table had the same number of rows as when it was taken.
 */
export const backupRuns = pgTable(
  'backup_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** 'backup' | 'restore_test' */
    kind: text('kind').notNull(),
    /** 'running' | 'ok' | 'failed' */
    status: text('status').notNull(),
    /** 'scheduled' | 'manual' | 'cli' */
    trigger: text('trigger').notNull(),
    /** File name inside BACKUP_DIR (never a full path in API answers). */
    file: text('file'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    sha256: text('sha256'),
    details: jsonb('details').$type<Record<string, unknown>>(),
    error: text('error'),
    startedBy: uuid('started_by').references(() => users.id, { onDelete: 'set null' }),
    startedAt: ts('started_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    index('backup_runs_kind_idx').on(t.kind, t.startedAt),
    check('backup_runs_kind_chk', sql`${t.kind} in ('backup', 'restore_test')`),
    check('backup_runs_status_chk', sql`${t.status} in ('running', 'ok', 'failed')`),
  ],
);

// ---------------- Exams and tests (the server grades; answers are kept per attempt) ----------------

/** A test for one teaching assignment (class + subject + teacher). Students see it once published. */
export const exams = pgTable(
  'exams',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    /** Topic or chapter shown on the student's card («Mavzu: 1-bob»). */
    topic: text('topic'),
    /** The teacher's file the questions were read from («Fayldan test»), for the record. */
    sourceName: text('source_name'),
    status: examStatusEnum('status').notNull().default('draft'),
    /** Minutes for one attempt (null = no limit). */
    timeLimitMin: smallint('time_limit_min'),
    maxAttempts: smallint('max_attempts').notNull().default(1),
    opensAt: ts('opens_at'),
    closesAt: ts('closes_at'),
    /** After submitting, the student sees which answers were right. */
    showAnswers: boolean('show_answers').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    publishedAt: ts('published_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('exams_assignment_idx').on(t.assignmentId, t.createdAt),
    // The job that closes tests whose time is over.
    index('exams_closing_idx').on(t.status, t.closesAt),
    check('exams_time_chk', sql`${t.timeLimitMin} is null or ${t.timeLimitMin} between 1 and 300`),
    check('exams_attempts_chk', sql`${t.maxAttempts} between 1 and 10`),
    check('exams_window_chk', sql`${t.opensAt} is null or ${t.closesAt} is null or ${t.opensAt} < ${t.closesAt}`),
  ],
);

/**
 * One question. `options` — the choices (single / multiple; true_false has none, its answer is 0 = to‘g‘ri,
 * 1 = noto‘g‘ri). `correct` — indexes of the right choices, or accepted texts for a short answer (empty:
 * the teacher grades it by hand). Never sent to a student before the attempt is submitted.
 */
export const examQuestions = pgTable(
  'exam_questions',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    type: examQuestionTypeEnum('type').notNull(),
    text: text('text').notNull(),
    options: jsonb('options').$type<string[]>().notNull().default([]),
    correct: jsonb('correct').$type<(number | string)[]>().notNull().default([]),
    points: smallint('points').notNull().default(1),
    /** A picture of the question (read from the teacher's Word file). */
    imageFileId: uuid('image_file_id').references(() => files.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('exam_questions_pos_uq').on(t.examId, t.position), index('exam_questions_image_idx').on(t.imageFileId), check('exam_questions_points_chk', sql`${t.points} between 1 and 100`)],
);

/** A student's attempt: answers, the server's score, and the teacher's points for hand-graded answers. */
export const examAttempts = pgTable(
  'exam_attempts',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    attemptNo: smallint('attempt_no').notNull(),
    status: examAttemptStatusEnum('status').notNull().default('in_progress'),
    startedAt: ts('started_at').notNull().defaultNow(),
    /** Answers are accepted until then (time limit or the exam closing). */
    deadlineAt: ts('deadline_at'),
    submittedAt: ts('submitted_at'),
    /** { questionId: number[] (choices) | string (short answer) } */
    answers: jsonb('answers').$type<Record<string, number[] | string>>().notNull().default({}),
    /** Points per question given by the server (choices, matching short answers) and by the teacher. */
    points: jsonb('points').$type<Record<string, number>>().notNull().default({}),
    score: real('score'),
    maxScore: real('max_score').notNull().default(0),
    /** Short answers still waiting for the teacher. */
    pendingManual: smallint('pending_manual').notNull().default(0),
    gradedBy: uuid('graded_by').references(() => users.id, { onDelete: 'set null' }),
    gradedAt: ts('graded_at'),
  },
  (t) => [uniqueIndex('exam_attempts_no_uq').on(t.examId, t.studentId, t.attemptNo), index('exam_attempts_student_idx').on(t.studentId, t.startedAt)],
);

// ---------------- Library (books, textbooks, guides, files) ----------------

/**
 * Who sees an item: everyone, students (and their parents), teachers only, or one class (its students,
 * their parents). Administrators and teachers see all. The file is served only after this check.
 */
export const libraryItems = pgTable(
  'library_items',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    author: text('author'),
    description: text('description'),
    kind: libraryKindEnum('kind').notNull(),
    subjectId: uuid('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    gradeLevel: smallint('grade_level'),
    audience: text('audience').notNull().default('all'),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id').references(() => files.id, { onDelete: 'set null' }),
    /** An outside address (https only) instead of, or besides, a file. */
    url: text('url'),
    downloads: integer('downloads').notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('library_subject_idx').on(t.subjectId),
    index('library_created_idx').on(t.createdAt),
    check('library_audience_chk', sql`${t.audience} in ('all', 'students', 'teachers', 'class')`),
    check('library_class_chk', sql`(${t.audience} = 'class') = (${t.classId} is not null)`),
    check('library_grade_chk', sql`${t.gradeLevel} is null or ${t.gradeLevel} between 1 and 11`),
    check('library_source_chk', sql`${t.fileId} is not null or ${t.url} is not null`),
  ],
);

// ---------------- Platform: school applications and the platform owner ----------------

/** A school asking to join the platform. Never activated automatically: the platform owner reviews it. */
export const schoolApplications = pgTable(
  'school_applications',
  {
    /** The school created from this application (when approved). */
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'set null' }),
    id: uuid('id').primaryKey().defaultRandom(),
    number: integer('number').generatedAlwaysAsIdentity({ startWith: 101 }),
    schoolName: text('school_name').notNull(),
    region: text('region').notNull(),
    district: text('district'),
    address: text('address'),
    contactName: text('contact_name').notNull(),
    contactPhone: text('contact_phone').notNull(),
    contactEmail: text('contact_email'),
    studentsCount: integer('students_count'),
    teachersCount: integer('teachers_count'),
    /** The school's own number («28») and country. */
    schoolNumber: text('school_number'),
    country: text('country').notNull().default('O‘zbekiston'),
    /** The country's ISO 3166-1 alpha-2 code («UZ», «KZ»), from the form's list (i18n/countries.ts); null — old forms. */
    countryCode: text('country_code'),
    /** The director, when the applicant is someone else (contact_* is who filled the form in). */
    directorName: text('director_name'),
    directorPhone: text('director_phone'),
    message: text('message'),
    status: schoolApplicationStatusEnum('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    /** «Qo‘shimcha ma’lumot kutilmoqda»: what the owner asked, and the applicant's answer (on the tracking page). */
    infoRequest: text('info_request'),
    infoRequestedAt: ts('info_requested_at'),
    infoReply: text('info_reply'),
    infoRepliedAt: ts('info_replied_at'),
    /** SHA-256 of the applicant's tracking link token (/ariza/<token>): the raw token is shown once, at sending. */
    trackHash: text('track_hash'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: ts('reviewed_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('school_applications_number_uq').on(t.number),
    index('school_applications_status_idx').on(t.status, t.createdAt),
    uniqueIndex('school_applications_track_uq').on(t.trackHash),
    check('school_applications_country_code_chk', sql`${t.countryCode} is null or ${t.countryCode} ~ '^[A-Z]{2}$'`),
  ],
);

/**
 * A one-time invitation for a school's director (or another first administrator): the platform owner makes
 * it, the link /taklif/<token> lets that person choose a login and password. Only the SHA-256 of the token
 * is kept. Used once; expires; can be revoked. Accepting it activates an approved school.
 */
export const schoolInvites = pgTable(
  'school_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    /** The token sealed with SECRETS_KEY — only for an invite shown on the applicant's tracking page. */
    tokenSealed: text('token_sealed'),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    /** The account becomes the school's director (schools.director_user_id). */
    makeDirector: boolean('make_director').notNull().default(true),
    /** Shown on the applicant's tracking page too (the application the school came from). */
    applicationId: uuid('application_id').references(() => schoolApplications.id, { onDelete: 'set null' }),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    usedBy: uuid('used_by').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: ts('revoked_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('school_invites_token_uq').on(t.tokenHash), index('school_invites_school_idx').on(t.schoolId, t.createdAt)],
);

/**
 * A school's subscription to the platform (its tariff), set by the platform owner — there is no online
 * billing for schools: a payment is recorded by the owner («to‘landi») with a note. Each change is a new row
 * (the history); the current one is the latest not cancelled. Row level security: a school sees only its own.
 */
export const schoolSubscriptions = pgTable(
  'school_subscriptions',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    plan: text('plan').notNull(),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    studentsLimit: integer('students_limit'),
    priceTiyin: bigint('price_tiyin', { mode: 'number' }),
    paid: boolean('paid').notNull().default(false),
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    cancelledAt: ts('cancelled_at'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('school_subscriptions_school_idx').on(t.schoolId, t.endsAt),
    check('school_subscriptions_plan_chk', sql`${t.plan} in ('trial', 'basic', 'standard', 'premium')`),
    check('school_subscriptions_period_chk', sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

/**
 * «AI System Doctor»: a fix for something the diagnostics found — only from the fixed catalog
 * (services/system-doctor.ts), never code written by the AI. Its life: proposed → tested (a dry run inside a
 * transaction that is rolled back) → the owner approves and it is applied (after a fresh verified backup when
 * the change matters) → verified by checking again. Every step is audited.
 */
export const doctorFixes = pgTable(
  'doctor_fixes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: integer('number').generatedAlwaysAsIdentity({ startWith: 1 }),
    kind: text('kind').notNull(),
    target: jsonb('target').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    findingId: text('finding_id'),
    title: text('title').notNull(),
    plan: jsonb('plan').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    risk: text('risk').notNull().default('low'),
    needsBackup: boolean('needs_backup').notNull().default(false),
    status: text('status').notNull().default('proposed'),
    testResult: jsonb('test_result').$type<Record<string, unknown>>(),
    applyResult: jsonb('apply_result').$type<Record<string, unknown>>(),
    verifyResult: jsonb('verify_result').$type<Record<string, unknown>>(),
    backupRunId: uuid('backup_run_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    testedAt: ts('tested_at'),
    approvedAt: ts('approved_at'),
    appliedAt: ts('applied_at'),
    verifiedAt: ts('verified_at'),
    rejectedAt: ts('rejected_at'),
  },
  (t) => [
    uniqueIndex('doctor_fixes_number_uq').on(t.number),
    index('doctor_fixes_status_idx').on(t.status, t.createdAt),
    check('doctor_fixes_status_chk', sql`${t.status} in ('proposed', 'tested', 'test_failed', 'applied', 'verified', 'failed', 'rejected')`),
    check('doctor_fixes_risk_chk', sql`${t.risk} in ('low', 'medium', 'high')`),
  ],
);

/** The platform owner account applied from SUPER_ADMIN_* settings (like director_settings). One row. */
export const platformOwner = pgTable(
  'platform_owner',
  {
    id: smallint('id').primaryKey().default(1),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    appliedPasswordHash: text('applied_password_hash').notNull(),
    appliedAt: ts('applied_at').notNull().defaultNow(),
  },
  (t) => [check('platform_owner_single_row', sql`${t.id} = 1`)],
);

// ---------------- Card transfers checked by the administrator ----------------

/**
 * A Premium payment by card transfer: the payer uploads the receipt, an administrator checks the money
 * against the bank and approves (→ a `manual` payment and a subscription, in one transaction) or
 * rejects. A receipt alone is not a payment. At most one open request per user.
 */
export const paymentRequests = pgTable(
  'payment_requests',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    number: integer('number').generatedAlwaysAsIdentity({ startWith: 5001 }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    planId: text('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id),
    months: smallint('months').notNull(),
    amountTiyin: bigint('amount_tiyin', { mode: 'number' }).notNull(),
    status: paymentRequestStatusEnum('status').notNull().default('pending'),
    receiptFileId: uuid('receipt_file_id').references(() => files.id, { onDelete: 'set null' }),
    /** What the payer says about the transfer (card last digits, time, name). */
    payerNote: text('payer_note'),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: ts('reviewed_at'),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    /** «bot» — ordered in @super_adminuz_bot; «web» — the older website form. */
    source: text('source').notNull().default('web'),
    /** The payer's Telegram account (bot orders): results are sent there. */
    telegramUserId: bigint('telegram_user_id', { mode: 'number' }),
    receiptSubmittedAt: ts('receipt_submitted_at'),
    /** An order without a receipt ends then (EXPIRED). */
    expiresAt: ts('expires_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payment_requests_number_uq').on(t.number),
    index('payment_requests_status_idx').on(t.status, t.createdAt),
    // One open order per person is kept by the code under a per-person lock (payment-requests.ts): a
    // partial unique index would have to name the new statuses in the migration that adds them.
    index('payment_requests_user_idx').on(t.userId, t.status),
  ],
);

/** One-time links from the website / app to the Premium bot: who opened it is checked against the linked Telegram. */
export const premiumBotLinks = pgTable(
  'premium_bot_links',
  {
    schoolId: tenantId(),
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    planId: text('plan_id').references(() => subscriptionPlans.id),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('premium_bot_links_user_idx').on(t.userId, t.createdAt)],
);

// ---------------- A parent asking to be linked to a child ----------------

/**
 * The parent names the child (first and last name; the parent's own surname is optional); the system
 * suggests matching pupils, and an administrator picks the right one and approves. Never linked by
 * name alone.
 */
export const parentLinkRequests = pgTable(
  'parent_link_requests',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    parentId: uuid('parent_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    childFirstName: text('child_first_name').notNull(),
    childLastName: text('child_last_name').notNull(),
    classHint: text('class_hint'),
    parentName: text('parent_name').notNull(),
    relation: text('relation'),
    message: text('message'),
    status: linkRequestStatusEnum('status').notNull().default('pending'),
    studentId: uuid('student_id').references(() => users.id, { onDelete: 'set null' }),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: ts('reviewed_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('parent_link_requests_status_idx').on(t.status, t.createdAt), index('parent_link_requests_parent_idx').on(t.parentId)],
);

// ---------------- Online lessons ----------------

/**
 * An online lesson of a teaching assignment (its class, or only its group). What is watched: a video
 * uploaded to the platform (served by the API to those who may see the lesson, with ranges), a YouTube
 * video (embedded in the platform's player) or a direct https video link — and/or a live meeting link
 * (Zoom, Google Meet, Teams, Jitsi…). A lesson without any of them shows no video: none is made up.
 * The «Darsga kirish» state is computed by the API from the time (school time zone), never stored.
 */
export const onlineLessons = pgTable(
  'online_lessons',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** «Mavzu» and «Bob» as the teacher writes them («1-mavzu», «1-bob»). */
    topic: text('topic'),
    chapter: text('chapter'),
    startsAt: ts('starts_at').notNull(),
    durationMin: smallint('duration_min').notNull().default(45),
    /** A live meeting (https) — optional since lessons can be recorded videos. */
    meetingUrl: text('meeting_url'),
    /**
     * 'platform': the lesson is streamed live on the platform's own video system (services/live.ts);
     * 'none': a recorded video and/or an outside meeting link.
     */
    liveMode: text('live_mode').notNull().default('none'),
    /** When the teacher actually went on air / ended the stream (platform live lessons). */
    liveStartedAt: ts('live_started_at'),
    liveEndedAt: ts('live_ended_at'),
    /** A YouTube video or a direct https video file link. */
    videoUrl: text('video_url'),
    /** The video uploaded to the platform (files.kind = lesson_video). */
    videoFileId: uuid('video_file_id').references(() => files.id, { onDelete: 'set null' }),
    status: onlineLessonStatusEnum('status').notNull().default('scheduled'),
    notes: text('notes'),
    /** Parents of the class (group) are told too (each can still mute «Onlayn darslar» on Telegram). */
    notifyParents: boolean('notify_parents').notNull().default(true),
    /** When the class was told; null while the teacher's video is still uploading. */
    notifiedAt: ts('notified_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('online_lessons_assignment_idx').on(t.assignmentId, t.startsAt),
    index('online_lessons_starts_idx').on(t.startsAt),
    check('online_lessons_duration_chk', sql`${t.durationMin} between 10 and 240`),
    check('online_lessons_live_mode_chk', sql`${t.liveMode} in ('none', 'platform')`),
  ],
);

/** Files of an online lesson: PDF, pictures, Word, PowerPoint, Excel. */
export const onlineLessonMaterials = pgTable(
  'online_lesson_materials',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    lessonId: uuid('lesson_id')
      .notNull()
      .references(() => onlineLessons.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('online_lesson_materials_lesson_idx').on(t.lessonId, t.createdAt), uniqueIndex('online_lesson_materials_file_uq').on(t.fileId)],
);

/**
 * More audiences of one online lesson: other teaching assignments of the same teacher (another class,
 * groups) — «10-A sinf yoki bir nechta guruh». The lesson's own assignment is always its first audience.
 */
export const onlineLessonAudiences = pgTable(
  'online_lesson_audiences',
  {
    schoolId: tenantId(),
    lessonId: uuid('lesson_id')
      .notNull()
      .references(() => onlineLessons.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.lessonId, t.assignmentId] }), index('online_lesson_audiences_assignment_idx').on(t.assignmentId)],
);

// ---------------- Parents' meetings (live) ----------------

/**
 * A parents' meeting of one class: the administrator or the class's homeroom teacher sets the day, the
 * start and the topic; the class's linked parents are invited (website, app, Telegram) and answer
 * «Qatnashaman» / «Bandman». It is held live on the platform; recorded only when that was announced
 * with the invitation (`recordingPlanned`) and each speaking parent agreed when joining.
 */
export const parentMeetings = pgTable(
  'parent_meetings',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    hostId: uuid('host_id').references(() => users.id, { onDelete: 'set null' }),
    topic: text('topic').notNull(),
    agenda: text('agenda'),
    startsAt: ts('starts_at').notNull(),
    durationMin: smallint('duration_min').notNull().default(45),
    status: parentMeetingStatusEnum('status').notNull().default('scheduled'),
    /** Announced with the invitation: the meeting will be recorded (with each speaker’s consent). */
    recordingPlanned: boolean('recording_planned').notNull().default(false),
    liveStartedAt: ts('live_started_at'),
    liveEndedAt: ts('live_ended_at'),
    cancelReason: text('cancel_reason'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('parent_meetings_class_idx').on(t.classId, t.startsAt),
    index('parent_meetings_starts_idx').on(t.startsAt),
    check('parent_meetings_duration_chk', sql`${t.durationMin} between 15 and 240`),
  ],
);

/**
 * A live broadcast by the school's administration: an administrator goes on air from their profile for the
 * whole school or for chosen classes, and chooses who may watch and is told — the students, the teachers,
 * the parents (of those classes' students). Recorded when chosen at the start; the recording is open to the
 * same audience (services/broadcasts.ts).
 */
export const schoolBroadcasts = pgTable(
  'school_broadcasts',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    /** 'school' — everyone of the chosen roles; 'classes' — only those of `classIds`. */
    scope: text('scope').notNull(),
    classIds: uuid('class_ids').array().notNull().default(sql`'{}'::uuid[]`),
    toStudents: boolean('to_students').notNull().default(true),
    toTeachers: boolean('to_teachers').notNull().default(true),
    toParents: boolean('to_parents').notNull().default(false),
    /** The host's page records it from the start. */
    record: boolean('record').notNull().default(true),
    hostId: uuid('host_id').references(() => users.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('live'),
    startedAt: ts('started_at').notNull().defaultNow(),
    endedAt: ts('ended_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('school_broadcasts_started_idx').on(t.startedAt),
    check('school_broadcasts_scope_chk', sql`${t.scope} in ('school', 'classes')`),
    check('school_broadcasts_status_chk', sql`${t.status} in ('live', 'ended')`),
  ],
);

/** One invited parent: the answer, the consent to the recording, and the reminders to watch it. */
export const parentMeetingInvites = pgTable(
  'parent_meeting_invites',
  {
    schoolId: tenantId(),
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => parentMeetings.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rsvp: meetingRsvpEnum('rsvp').notNull().default('pending'),
    rsvpAt: ts('rsvp_at'),
    /** Agreed, when joining, that the announced recording includes them. */
    recordingConsentAt: ts('recording_consent_at'),
    /** The recording link was sent (not attended) / the last daily reminder / first real viewing. */
    recordingSentAt: ts('recording_sent_at'),
    lastReminderAt: ts('last_reminder_at'),
    remindersSent: smallint('reminders_sent').notNull().default(0),
    recordingViewedAt: ts('recording_viewed_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.parentId] }), index('parent_meeting_invites_parent_idx').on(t.parentId)],
);

/** Who was in a live room and for how long (heartbeats from the open room), per lesson or meeting. */
export const liveAttendance = pgTable(
  'live_attendance',
  {
    schoolId: tenantId(),
    kind: liveKindEnum('kind').notNull(),
    refId: uuid('ref_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    firstJoinedAt: ts('first_joined_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    seconds: integer('seconds').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.kind, t.refId, t.userId] })],
);

/**
 * A recording of a live lesson or meeting: recorded in the host's browser, uploaded in pieces while on
 * air, then made playable on the server (MP4; a standard-quality copy for viewers without Premium).
 * Kept until `retainUntil` (the school's setting), then deleted.
 */
export const liveRecordings = pgTable(
  'live_recordings',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    kind: liveKindEnum('kind').notNull(),
    refId: uuid('ref_id').notNull(),
    status: liveRecordingStatusEnum('status').notNull().default('recording'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** As recorded by the browser (video/webm or video/mp4). */
    mime: text('mime').notNull(),
    /** Pieces received so far (each acknowledged once) and their bytes. */
    chunks: integer('chunks').notNull().default(0),
    bytes: bigint('bytes', { mode: 'number' }).notNull().default(0),
    /** The playable recording (high quality) and its standard-quality copy. */
    fileId: uuid('file_id').references(() => files.id, { onDelete: 'set null' }),
    sdFileId: uuid('sd_file_id').references(() => files.id, { onDelete: 'set null' }),
    durationSec: integer('duration_sec'),
    width: smallint('width'),
    height: smallint('height'),
    /** The notice shown to everyone in the room while recording (meetings). */
    notice: text('notice'),
    /** The name the teacher gives it (shown instead of the date); null — the date and time. */
    title: text('title'),
    /**
     * «Asosiy material»: part of the lesson everyone must be able to watch — without Premium it stays open in
     * standard quality for as long as it is kept (no 3-day limit). Premium still adds high quality and saving.
     */
    essential: boolean('essential').notNull().default(false),
    startedAt: ts('started_at').notNull().defaultNow(),
    endedAt: ts('ended_at'),
    retainUntil: ts('retain_until'),
    error: text('error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('live_recordings_ref_idx').on(t.kind, t.refId),
    index('live_recordings_status_idx').on(t.status),
    index('live_recordings_retain_idx').on(t.retainUntil),
    // One recording at a time per lesson or meeting (two hosts pressing «Yozib olish» at once).
    uniqueIndex('live_recordings_open_uq').on(t.kind, t.refId).where(sql`${t.status} = 'recording'`),
    check('live_recordings_title_chk', sql`${t.title} is null or char_length(${t.title}) between 1 and 120`),
  ],
);

/**
 * A lesson recording narrowed to some of the lesson's classes or groups (the teacher's «Guruhga biriktirish»).
 * No rows: everyone the lesson is for. Rows: only those classes or groups (and their parents) may watch it.
 */
export const liveRecordingAudiences = pgTable(
  'live_recording_audiences',
  {
    schoolId: tenantId(),
    recordingId: uuid('recording_id')
      .notNull()
      .references(() => liveRecordings.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => teachingAssignments.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.recordingId, t.assignmentId] }), index('live_recording_audiences_assignment_idx').on(t.assignmentId)],
);

/** Who watched a recording, when, how long and how far (the history the host sees; stops reminders). */
export const recordingViews = pgTable(
  'recording_views',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    recordingId: uuid('recording_id')
      .notNull()
      .references(() => liveRecordings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    quality: text('quality').notNull().default('hq'),
    startedAt: ts('started_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    watchedSec: integer('watched_sec').notNull().default(0),
    maxPositionSec: integer('max_position_sec').notNull().default(0),
    completedAt: ts('completed_at'),
  },
  (t) => [index('recording_views_recording_idx').on(t.recordingId, t.userId)],
);

// ---------------- What each person wants to be told ----------------

/** Categories a user muted (in the app list they stay; Telegram is not sent). No row = everything on. */
export const notificationPreferences = pgTable('notification_preferences', {
  schoolId: tenantIdOrPlatform(),
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  telegram: boolean('telegram').notNull().default(true),
  muted: jsonb('muted').$type<string[]>().notNull().default([]),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

// ---------------- Telegram identity, proved through the account bot (@user28_cod_bot) ----------------

export const telegramVerificationStatusEnum = pgEnum('telegram_verification_status', ['started', 'identify', 'code_sent', 'linked', 'expired', 'cancelled', 'locked']);
export type TelegramVerificationStatus = (typeof telegramVerificationStatusEnum.enumValues)[number];

/**
 * One Telegram account per platform account and one platform account per Telegram account, proved both
 * ways: the deep link from a signed-in page reaches the bot, and the code the bot gives comes back to
 * that page. Only these identities count for the Premium bot. The Telegram ID is the key — the
 * username can change and is only shown.
 */
export const telegramIdentities = pgTable(
  'telegram_identities',
  {
    schoolId: tenantId(),
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    telegramUserId: bigint('telegram_user_id', { mode: 'number' }).notNull(),
    chatId: bigint('chat_id', { mode: 'number' }).notNull(),
    telegramUsername: text('telegram_username'),
    verifiedAt: ts('verified_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('telegram_identities_tg_uq').on(t.telegramUserId)],
);

/**
 * One attempt to link a Telegram account: started on the site (deep link token, only its hash is
 * kept), claimed by the Telegram account that opened it, identified by the account's login or phone,
 * then a 6-digit code (5 minutes, 5 attempts, hash only) that has to come back to the signed-in page.
 */
export const telegramVerifications = pgTable(
  'telegram_verifications',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    startTokenHash: text('start_token_hash').notNull(),
    status: telegramVerificationStatusEnum('status').notNull().default('started'),
    /** The whole attempt ends then at the latest (the deep link too). */
    expiresAt: ts('expires_at').notNull(),
    telegramUserId: bigint('telegram_user_id', { mode: 'number' }),
    chatId: bigint('chat_id', { mode: 'number' }),
    telegramUsername: text('telegram_username'),
    identifyAttempts: smallint('identify_attempts').notNull().default(0),
    codeHash: text('code_hash'),
    codeExpiresAt: ts('code_expires_at'),
    codeAttempts: smallint('code_attempts').notNull().default(0),
    codesIssued: smallint('codes_issued').notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
    completedAt: ts('completed_at'),
  },
  (t) => [
    uniqueIndex('telegram_verifications_token_uq').on(t.startTokenHash),
    index('telegram_verifications_user_idx').on(t.userId, t.createdAt),
    index('telegram_verifications_tg_idx').on(t.telegramUserId, t.createdAt),
  ],
);

/**
 * Messages one of the two purpose bots sends on its own: «linked» from the account bot, order updates
 * from the Premium bot. The bot process sends them (retrying) — tokens never leave it.
 */
export const telegramOutbox = pgTable(
  'telegram_outbox',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** "account" — TELEGRAM_BOT_TOKEN (@user28_cod_bot); "premium" — TELEGRAM_ADMIN_BOT_TOKEN (@super_adminuz_bot). */
    bot: text('bot').notNull(),
    chatId: bigint('chat_id', { mode: 'number' }).notNull(),
    /** Telegram HTML. */
    text: text('text').notNull(),
    replyMarkup: jsonb('reply_markup').$type<Record<string, unknown>>(),
    dedupeKey: text('dedupe_key'),
    attempts: smallint('attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    sentAt: ts('sent_at'),
    failedAt: ts('failed_at'),
  },
  (t) => [
    index('telegram_outbox_pending_idx').on(t.bot, t.createdAt).where(sql`${t.sentAt} is null and ${t.failedAt} is null`),
    uniqueIndex('telegram_outbox_dedupe_uq').on(t.dedupeKey),
    check('telegram_outbox_bot_chk', sql`${t.bot} in ('account', 'premium')`),
  ],
);

/** Usernames of the two purpose bots (the bot process writes them after getMe), for deep links. */
export const telegramBotProfiles = pgTable(
  'telegram_bot_profiles',
  {
    purpose: text('purpose').primaryKey(),
    username: text('username'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('telegram_bot_profiles_purpose_chk', sql`${t.purpose} in ('account', 'premium')`)],
);

/**
 * Chat (services/chat.ts) inside a school: `direct` — one-to-one (one conversation per pair, `user_a < user_b`);
 * `group` — made by people, with owner/admins; `class` — one per class, its pupils and teachers (kept in step with
 * the class by the service). Only participants read a conversation; a pupil's private conversation with staff is
 * also readable by the pupil's linked parents (read-only). The administration and the platform owner see only
 * reported messages. Row level security keeps every school's conversations apart.
 */
export const chatConversations = pgTable(
  'chat_conversations',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    /** direct · group · class */
    kind: text('kind').notNull().default('direct'),
    /** A direct conversation's two people, the smaller id first (null for groups and class chats). */
    userA: uuid('user_a').references(() => users.id, { onDelete: 'cascade' }),
    userB: uuid('user_b').references(() => users.id, { onDelete: 'cascade' }),
    /** Group / class chat name and description. */
    title: text('title'),
    about: text('about'),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'cascade' }),
    /** The one pinned message (shown on top of the conversation). */
    pinnedMessageId: uuid('pinned_message_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** A group's photo (files, kind 'avatar'): the group's people see it (file-access.ts). */
    photoFileId: uuid('photo_file_id').references(() => files.id, { onDelete: 'set null' }),
    /** A group's own rules (GroupSettings below). */
    settings: jsonb('settings').$type<GroupSettings>().notNull().default({}),
    lastMessageAt: ts('last_message_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('chat_conversations_pair_uq').on(t.schoolId, t.userA, t.userB),
    uniqueIndex('chat_conversations_class_uq').on(t.classId),
    index('chat_conversations_a_idx').on(t.userA, t.lastMessageAt),
    index('chat_conversations_b_idx').on(t.userB, t.lastMessageAt),
    check('chat_conversations_pair_chk', sql`${t.userA} < ${t.userB}`),
    check('chat_conversations_kind_chk', sql`${t.kind} in ('direct', 'group', 'class')`),
    check(
      'chat_conversations_shape_chk',
      sql`(${t.kind} = 'direct' and ${t.userA} is not null and ${t.userB} is not null) or (${t.kind} <> 'direct' and ${t.userA} is null and ${t.userB} is null and ${t.title} is not null)`,
    ),
    check('chat_conversations_class_chk', sql`(${t.kind} = 'class') = (${t.classId} is not null)`),
    check('chat_conversations_title_chk', sql`${t.title} is null or char_length(${t.title}) between 1 and 80`),
    check('chat_conversations_about_chk', sql`${t.about} is null or char_length(${t.about}) between 1 and 300`),
  ],
);

/**
 * A group's own rules (chat ULTIMATE §6): `onlyAdmins` — only the owner and administrators write (announcements);
 * `membersAdd` — ordinary members may add people too (every chat rule still decides whom); `approved` — made with the
 * school administration's permission, so pupils of both age groups (2–7 and 8–11) may be in it.
 */
export type GroupSettings = { onlyAdmins?: boolean; membersAdd?: boolean; approved?: { by: string; at: string } };

/** Each participant's own state: what they have read, whether Telegram/app alerts are muted. */
export const chatParticipants = pgTable(
  'chat_participants',
  {
    schoolId: tenantId(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => chatConversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastReadAt: ts('last_read_at'),
    /** Until when this person's app or page has received the messages (the second tick). */
    lastDeliveredAt: ts('last_delivered_at'),
    muted: boolean('muted').notNull().default(false),
    /** Last Telegram alert for this conversation: one alert per quiet spell, not one per message. */
    notifiedAt: ts('notified_at'),
    /** owner · admin · member (groups and class chats; a direct conversation's two people are members). */
    role: text('role').notNull().default('member'),
    /** Pinned to the top of this person's list / moved to their archive. */
    pinnedAt: ts('pinned_at'),
    archivedAt: ts('archived_at'),
    joinedAt: ts('joined_at').notNull().defaultNow(),
    /** Left the group or was removed (a class chat: no longer in the class); null — a member now. */
    leftAt: ts('left_at'),
    /**
     * «Maxfiy chat» (adults only, never a conversation with a pupil): out of this person's normal list until they
     * unlock hidden chats with a one-time code (chat_unlocks). Only hidden from view — nothing is deleted.
     */
    hiddenAt: ts('hidden_at'),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.userId] }), index('chat_participants_user_idx').on(t.userId), check('chat_participants_role_chk', sql`${t.role} in ('owner', 'admin', 'member')`)],
);

/**
 * Group invite links (chat ULTIMATE §6): made by the group's owner or an administrator with an end date, revoked at any
 * time. Whoever opens one joins only if every chat rule lets the link's maker add them (chat.ts joinByInvite), and only
 * while the maker still runs the group. Only the token's hash is kept — the link itself is shown once, when made.
 */
export const chatInvites = pgTable(
  'chat_invites',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => chatConversations.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: ts('expires_at').notNull(),
    uses: integer('uses').notNull().default(0),
    revokedAt: ts('revoked_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('chat_invites_token_uq').on(t.tokenHash), index('chat_invites_conversation_idx').on(t.conversationId), check('chat_invites_uses_chk', sql`${t.uses} >= 0`)],
);

/**
 * The private folder's security events for the platform owner's «Xavfsizlik markazi» (chat ULTIMATE §2): wrong
 * passwords, the 15-minute lock, a reset — who, which school, when, from which device (browser, address). After the
 * 3rd wrong password the person at the device is asked openly whether one front-camera photo may be sent; only after
 * «Ruxsat beraman» is it taken, with the picture and a 3-2-1 count on the screen. Only the platform owner sees it (each
 * view audited); it is deleted after 30 days (services/chat-security.ts). A «no» changes nothing else.
 */
export const chatSecurityEvents = pgTable(
  'chat_security_events',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** wrong_password · locked · reset */
    kind: text('kind').notNull(),
    attempt: integer('attempt'),
    /** The sign-in session the attempt came from: the photo question is asked on that device only. */
    sessionId: text('session_id'),
    userAgent: text('user_agent'),
    ip: text('ip'),
    photoFileId: uuid('photo_file_id').references(() => files.id, { onDelete: 'set null' }),
    photoTakenAt: ts('photo_taken_at'),
    photoDeclinedAt: ts('photo_declined_at'),
    reviewedAt: ts('reviewed_at'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('chat_security_events_created_idx').on(t.createdAt),
    index('chat_security_events_user_idx').on(t.userId, t.createdAt),
    check('chat_security_events_kind_chk', sql`${t.kind} in ('wrong_password', 'locked', 'reset')`),
  ],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => chatConversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id').references(() => users.id, { onDelete: 'set null' }),
    /** text · image · file · voice · video_note · system (group events, written by the service). */
    kind: text('kind').notNull().default('text'),
    /** The text, or a picture's/file's caption. Null once deleted (the row stays, so the thread keeps its shape). */
    body: text('body'),
    /** The picture, file, voice message or round video (a stored `chat` file). */
    fileId: uuid('file_id').references(() => files.id, { onDelete: 'set null' }),
    /** Voice message / round video length, seconds (as the recording device measured it). */
    durationSec: smallint('duration_sec'),
    replyToId: uuid('reply_to_id').references((): AnyPgColumn => chatMessages.id, { onDelete: 'set null' }),
    /** A forwarded message: the original sender's name as it was then (the original itself is not linked). */
    forwardedFrom: text('forwarded_from'),
    editedAt: ts('edited_at'),
    /** Earlier texts of an edited message (kept for a report's review; never shown to the other people). */
    editHistory: jsonb('edit_history').$type<{ body: string; at: string }[]>(),
    createdAt: ts('created_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
    reportedAt: ts('reported_at'),
  },
  (t) => [
    index('chat_messages_conversation_idx').on(t.conversationId, t.createdAt),
    index('chat_messages_sender_idx').on(t.senderId, t.createdAt),
    check('chat_messages_body_chk', sql`${t.body} is null or char_length(${t.body}) between 1 and 2000`),
    check('chat_messages_kind_chk', sql`${t.kind} in ('text', 'image', 'file', 'voice', 'video', 'video_note', 'system')`),
    check('chat_messages_duration_chk', sql`${t.durationSec} is null or ${t.durationSec} between 0 and 3600`),
    check('chat_messages_forwarded_chk', sql`${t.forwardedFrom} is null or char_length(${t.forwardedFrom}) between 1 and 120`),
  ],
);

/** One reaction per person per message (services/chat.ts CHAT_REACTIONS). */
export const chatReactions = pgTable(
  'chat_reactions',
  {
    schoolId: tenantId(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    emoji: text('emoji').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] }), check('chat_reactions_emoji_chk', sql`char_length(${t.emoji}) between 1 and 8`)],
);

/** «Faqat men uchun o‘chirish»: a message this person no longer sees (the others still do). */
export const chatHiddenMessages = pgTable(
  'chat_hidden_messages',
  {
    schoolId: tenantId(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] })],
);

/** A person blocked another: no direct messages either way, no adding to groups. */
export const chatBlocks = pgTable(
  'chat_blocks',
  {
    schoolId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.blockedId] }), index('chat_blocks_blocked_idx').on(t.blockedId), check('chat_blocks_self_chk', sql`${t.userId} <> ${t.blockedId}`)],
);

/**
 * A report about one message: the school's administration and the platform owner review it (services/chat-moderation.ts)
 * — they see that message only, never the rest of the conversation.
 */
export const chatReports = pgTable(
  'chat_reports',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    /** open · resolved · dismissed */
    status: text('status').notNull().default('open'),
    /** What was done: hidden (deleted for everyone) · banned (the sender may not write for some days) · none. */
    action: text('action'),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: ts('resolved_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('chat_reports_message_reporter_uq').on(t.messageId, t.reporterId),
    index('chat_reports_status_idx').on(t.status, t.createdAt),
    check('chat_reports_status_chk', sql`${t.status} in ('open', 'resolved', 'dismissed')`),
    check('chat_reports_action_chk', sql`${t.action} is null or ${t.action} in ('hidden', 'banned', 'none')`),
    check('chat_reports_reason_chk', sql`${t.reason} is null or char_length(${t.reason}) <= 300`),
  ],
);

/**
 * The private folder («Maxfiy papka», adults only): its own password (scrypt hash only), wrong tries (an alert to the
 * platform owner, then a pause), and how long it stays open. `code_*` — a one-time 6-digit code sent to the person's
 * own Telegram to reset a forgotten password (only its salted hash is kept). One row per person.
 */
export const chatUnlocks = pgTable(
  'chat_unlocks',
  {
    schoolId: tenantId(),
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash'),
    codeExpiresAt: ts('code_expires_at'),
    attempts: smallint('attempts').notNull().default(0),
    unlockedUntil: ts('unlocked_until'),
    /** The folder's password — scrypt (lib/password.ts), never the password itself. */
    passwordHash: text('password_hash'),
    passwordSetAt: ts('password_set_at'),
    /** Wrong passwords in a row (reset by a right one or by the pause). */
    failedCount: smallint('failed_count').notNull().default(0),
    /** After too many wrong passwords: no tries until then. */
    lockedUntil: ts('locked_until'),
    /** When the platform owner was last alerted about wrong tries for this person (one alert per spell). */
    alertedAt: ts('alerted_at'),
    /** The sign-in session (its id, already a hash) the folder was opened in: open on that device only. */
    unlockedSession: text('unlocked_session'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('chat_unlocks_attempts_chk', sql`${t.attempts} between 0 and 20`), check('chat_unlocks_failed_chk', sql`${t.failedCount} between 0 and 100`)],
);

/**
 * A pupil's request for a group with pupils of other classes («sinflararo guruh»): only with the school
 * administration's permission. On approval the group is made with the requester as its owner.
 */
export const chatGroupRequests = pgTable(
  'chat_group_requests',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    about: text('about'),
    memberIds: jsonb('member_ids').$type<string[]>().notNull(),
    /** pending · approved · rejected · cancelled */
    status: text('status').notNull().default('pending'),
    reason: text('reason'),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: ts('decided_at'),
    conversationId: uuid('conversation_id').references(() => chatConversations.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('chat_group_requests_status_idx').on(t.status, t.createdAt),
    index('chat_group_requests_requester_idx').on(t.requestedBy, t.createdAt),
    check('chat_group_requests_status_chk', sql`${t.status} in ('pending', 'approved', 'rejected', 'cancelled')`),
    check('chat_group_requests_title_chk', sql`char_length(${t.title}) between 1 and 80`),
    check('chat_group_requests_about_chk', sql`${t.about} is null or char_length(${t.about}) <= 300`),
    check('chat_group_requests_reason_chk', sql`${t.reason} is null or char_length(${t.reason}) <= 300`),
  ],
);

/** A moderator's ban: the person may read but not write in chat until `until`. */
export const chatBans = pgTable(
  'chat_bans',
  {
    schoolId: tenantId(),
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    until: ts('until').notNull(),
    reason: text('reason'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [check('chat_bans_reason_chk', sql`${t.reason} is null or char_length(${t.reason}) <= 300`)],
);

/**
 * Interface translations edited on the platform («Tarjimalar», the platform owner): one text of the source catalog
 * (i18n/source.json, key = the hash of the Uzbek text) in one language. Laid over the translation packages in the
 * code (i18n/packs/*.json): `auto` — written by a machine (AI), not checked by a person yet; `reviewed` — a person
 * checked it. Platform-wide, not a school's: no school_id (every school sees the same translations).
 */
export const translations = pgTable(
  'translations',
  {
    locale: text('locale').notNull(),
    key: text('key').notNull(),
    text: text('text').notNull(),
    status: text('status').notNull(),
    /** The Uzbek text translated (in normal form) — what the key stood for when it was translated. */
    source: text('source').notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.locale, t.key] }),
    check('translations_status_chk', sql`${t.status} in ('auto', 'reviewed')`),
    check('translations_text_chk', sql`char_length(${t.text}) between 1 and 2000`),
    check('translations_locale_chk', sql`${t.locale} ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$'`),
  ],
);

/**
 * «Eng katta administrator bilan aloqa» — a person of a school writes to the platform owner (services/support.ts).
 * The row belongs to the writer's school (row level security: a school sees only its own tickets, and the API only
 * the writer's own); the owner reads every school's in platform mode. `number` is what both sides quote (#1001…).
 */
export const supportTickets = pgTable(
  'support_tickets',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    number: integer('number').generatedAlwaysAsIdentity({ startWith: 1001 }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The writer's role when the ticket was opened (a later role change does not rewrite history). */
    role: text('role').notNull(),
    kind: text('kind').notNull(),
    subject: text('subject').notNull(),
    status: text('status').notNull().default('new'),
    priority: text('priority').notNull().default('normal'),
    /** A director writing in the school's name (not only for themselves). */
    onBehalfOfSchool: boolean('on_behalf_of_school').notNull().default(false),
    /** The browser's id for this ticket — a retried «Yuborish» returns the same ticket. */
    clientId: text('client_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    lastMessageAt: ts('last_message_at').notNull().defaultNow(),
    lastOwnerReplyAt: ts('last_owner_reply_at'),
    /** Up to when each side has read the conversation (unread = the other side's messages after it). */
    userReadAt: ts('user_read_at'),
    ownerReadAt: ts('owner_read_at'),
    resolvedAt: ts('resolved_at'),
    closedAt: ts('closed_at'),
  },
  (t) => [
    index('support_tickets_user_idx').on(t.userId, t.lastMessageAt),
    index('support_tickets_status_idx').on(t.status, t.lastMessageAt),
    index('support_tickets_school_idx').on(t.schoolId, t.lastMessageAt),
    uniqueIndex('support_tickets_number_uq').on(t.number),
    uniqueIndex('support_tickets_client_uq').on(t.userId, t.clientId),
    check('support_tickets_status_chk', sql`${t.status} in ('new', 'in_review', 'answered', 'waiting_user', 'resolved', 'closed')`),
    check('support_tickets_priority_chk', sql`${t.priority} in ('normal', 'medium', 'important', 'urgent')`),
    check('support_tickets_kind_chk', sql`${t.kind} in ('tech_error', 'site_down', 'mobile', 'ai', 'login', 'timetable', 'students', 'teachers', 'feature', 'language', 'other', 'message')`),
    check('support_tickets_subject_chk', sql`char_length(${t.subject}) between 3 and 160`),
  ],
);

/**
 * A message of a support ticket. `fromOwner` — written by the platform owner; `internal` — the owner's own note on
 * the ticket, never shown to the writer (the API leaves it out). An attachment is a stored file (kind «support»).
 */
export const supportMessages = pgTable(
  'support_messages',
  {
    schoolId: tenantId(),
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => supportTickets.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    fromOwner: boolean('from_owner').notNull(),
    internal: boolean('internal').notNull().default(false),
    body: text('body').notNull().default(''),
    fileId: uuid('file_id').references(() => files.id, { onDelete: 'set null' }),
    /** The browser's id for this message — a retried send is not saved twice. */
    clientId: text('client_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('support_messages_ticket_idx').on(t.ticketId, t.createdAt),
    uniqueIndex('support_messages_client_uq').on(t.ticketId, t.clientId),
    check('support_messages_body_chk', sql`char_length(${t.body}) <= 4000`),
    check('support_messages_content_chk', sql`char_length(${t.body}) > 0 or ${t.fileId} is not null`),
    check('support_messages_internal_chk', sql`not ${t.internal} or ${t.fromOwner}`),
  ],
);
