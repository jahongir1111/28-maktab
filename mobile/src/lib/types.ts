// Response shapes of the shared 28-Global maktab API (same contracts as the web app).
/** The four roles inside a school. */
export type SchoolRole = 'admin' | 'teacher' | 'student' | 'parent';
/** Every account: the school roles and the platform owner (SUPER_ADMIN), who sees no school records. */
export type Role = SchoolRole | 'super_admin';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused' | 'left_early';
export type Audience = 'all' | 'students' | 'parents' | 'teachers' | 'class';

export type SessionUser = {
  id: string;
  role: Role;
  login: string;
  fullName: string;
  mustChangePassword: boolean;
  verified?: boolean;
  /** Interface language in use and the ones the school offers (lib/language.ts); older servers send none. */
  language?: string;
  languages?: string[];
};

/** Account verification by SMS code (GET /api/me/verification). */
export type VerificationStatus = {
  verified: boolean;
  verifiedAt: string | null;
  phone: string | null;
  phoneOnFile: boolean;
  smsAvailable: boolean;
  /** How the account was verified. */
  by?: { sms: boolean; telegram: boolean };
  pending: { sentTo: string | null; expiresAt: string; resendAt: string; attemptsLeft: number } | null;
};

export type UserRow = {
  id: string;
  role: Role;
  login: string;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  classId: string | null;
  className: string | null;
  /** A teacher: the classes they lead as homeroom teacher («sinf rahbari»); older servers send none. */
  homeroomClasses?: string[];
};

/** GET /api/admin/classes — a class with its homeroom teacher («sinf rahbari»). */
export type ClassRow = {
  id: string;
  name: string;
  gradeLevel: number;
  room: string | null;
  shift: number;
  homeroomTeacherId: string | null;
  homeroomTeacherName: string | null;
  studentCount: number;
};

/** GET /api/admin/teachers/:id/homeroom — the teacher's card: the classes they lead. */
export type TeacherHomeroom = { teacher: { id: string; fullName: string; isActive: boolean }; classes: { id: string; name: string; gradeLevel: number; studentCount: number }[] };

/**
 * GET /api/presence — «Hozir onlayn»: people with the website or the app open now (the school's; the platform's
 * for its owner). The breakdown comes only to the school's administrators and the platform owner.
 */
export type Presence = {
  scope: 'school' | 'platform';
  online: number;
  byRole?: Record<SchoolRole, number>;
  byClient?: { web: number; app: number };
  schools?: { schoolId: string; name: string; online: number }[];
  at?: string;
};

/** groupId/groupName: set when the subject is taught to one group of the class («1-guruh»), not the whole class. */
export type Assignment = {
  id: string;
  teacherId: string;
  teacherName: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  groupId?: string | null;
  groupName?: string | null;
};
export type ScheduleItem = {
  id: string;
  weekday: number;
  lessonNumber: number;
  room: string | null;
  assignmentId?: string;
  classId?: string;
  className?: string;
  /** The group the lesson is for («1-guruh»); null for the whole class. */
  groupName?: string | null;
  subjectName: string;
  teacherName: string;
};
export type Homework = {
  id: string;
  title: string;
  description: string;
  dueDate: string;
  createdAt: string;
  assignmentId: string;
  subjectName: string;
  className: string;
  groupName?: string | null;
  teacherName: string;
};
export type Grade = { id: string; value: number; comment: string | null; gradedOn: string; subjectName: string; teacherName: string };
export type AttendanceItem = { id: string; date: string; status: AttendanceStatus; subjectName: string };
export type Overview = {
  profile: { id: string; fullName: string; login: string; classId: string | null; className: string | null };
  schedule: ScheduleItem[];
  homework: Homework[];
  grades: Grade[];
  averages: { subject: string; average: number; count: number }[];
  attendance: { items: AttendanceItem[]; summary: Record<AttendanceStatus, number>; from: string; to: string };
  /** Students and parents: the window of grades and attendance shown (1 month free, 2–3 with Premium). Staff: null. */
  history: {
    key: HistoryPeriod;
    label: string;
    from: string;
    premium: boolean;
    freeDays: number;
    maxMonths: number;
    options: { key: HistoryPeriod; label: string; locked: boolean }[];
  } | null;
};
/** New payments are only card transfers (`card`); the other values name payments made before the gateways were removed. */
export type PaymentMethod = 'card' | 'payme' | 'click' | 'uzcard' | 'humo';
export type PaymentStatus = 'created' | 'pending' | 'paid' | 'cancelled' | 'refunded' | 'expired';
export type Plan = { id: string; title: string; months: number; priceSom: number; perMonthSom: number; isActive: boolean };
/** Grades and attendance: «3 kun» free; 1–3 months with Premium. */
export type HistoryPeriod = '3d' | '1m' | '2m' | '3m';
/** Premium is bought only in the Premium bot (@super_adminuz_bot) by card transfer. */
export type Plans = { items: Plan[]; purchase: { via: 'premium_bot'; cardPaymentsOn: boolean }; eligible: boolean; history: { freeDays: number; premiumMonths: number } };
export type Order = {
  id: string;
  number: number;
  planId: string;
  planTitle: string | null;
  months: number;
  amountSom: number;
  provider: 'manual' | 'payme' | 'click';
  method: PaymentMethod;
  status: PaymentStatus;
  createdAt: string;
  paidAt: string | null;
};
export type PremiumStatus = {
  active: boolean;
  plan: { id: string; title: string } | null;
  /** 'paid' — bought; 'free' — given by the platform administration (no payment); 'trial' — the free 3-day trial. */
  source?: 'paid' | 'free' | 'trial' | null;
  amountSom: number | null;
  startsAt: string | null;
  endsAt: string | null;
  until: string | null;
  daysLeft: number;
};
export type SubscriptionOverview = {
  premium: PremiumStatus;
  payments: Order[];
  eligible: boolean;
  verified: boolean;
  periods?: { id: string; source: string; planTitle: string; startsAt: string; endsAt: string; trial: boolean }[];
  /** The once-only free trial (never turns into a paid subscription). */
  trial?: { available: boolean; days: number };
};
export type Announcement = {
  id: string;
  title: string;
  body: string;
  audience: Audience;
  isPublic: boolean;
  classId: string | null;
  className: string | null;
  authorName: string | null;
  createdAt: string;
};
export type Notification = { id: string; kind: string; title: string; body: string; link?: string | null; readAt: string | null; createdAt: string };
export type Child = { id: string; fullName: string; classId: string | null; className: string | null };
export type ClassStudent = { id: string; fullName: string; login?: string };
export type AttendanceRecord = { studentId: string; status: AttendanceStatus; note?: string | null };
export type GradeRow = { id: string; studentId: string; studentName?: string; value: number; comment: string | null; gradedOn: string };

export type AdminStats = { users: Record<SchoolRole, number>; classes: number; subjects: number; homework: number; grades: number; announcements: number; telegramLinks: number };
export type SystemStatus = { database: { ok: boolean; latencyMs: number }; bots: { role: SchoolRole; configured: boolean; state: string; username: string | null; mode: string }[]; uptimeSec: number };

export type SchoolProfile = {
  name: string;
  officialName: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  telegramChannel: string | null;
  workingHours: string | null;
  about: string | null;
};
export type PublicInfo = { school: SchoolProfile; bots: { student: string | null; parent: string | null; teacher: string | null }; features: { ai: boolean } };

export type AiStatus = {
  enabled: boolean;
  dailyLimit: number;
  usedToday: number;
  /** The school's rules for this person (checked again by the server before every answer). */
  access?: { ok: true; dailyLimit: number } | { ok: false; code: string; message: string };
  trial?: { phase: 'scheduled' | 'active' | 'ended'; startsAt: string | null; endsAt: string | null } | null;
};
export type AiConversation = { id: string; title: string; createdAt: string; updatedAt: string };
export type AiMessage = { id: string; role: 'user' | 'assistant'; content: string; status: 'complete' | 'error' | 'interrupted'; usedContext: boolean; createdAt: string };

export type LocationConsentStatus = 'requested' | 'active' | 'declined' | 'revoked';
export type LocationSource = 'telegram' | 'app' | 'web';
/** good ≤ 100 m · fair ≤ 1 km · poor: an area, not a point · unknown: the phone did not say (services/location.ts). */
export type AccuracyLevel = 'good' | 'fair' | 'poor' | 'unknown';
/** `recordedAt`: when the phone took the fix (not when it arrived). */
export type LocationPosition = { lat: number; lng: number; accuracyM: number | null; accuracyLevel?: AccuracyLevel; source: LocationSource; recordedAt: string; live: boolean };
/** The child's device as it last reported itself: its GPS state and its last contact with the server. */
export type LocationDevice = { gps: 'on' | 'off' | 'denied' | 'unavailable' | null; gpsAt: string | null; lastContactAt: string | null; source: 'app' | 'web' };
/**
 * A sharing session from the app or the website: under the 2026-12 consent always `persistent` and only a
 * parent pauses it; under an earlier consent 15 minutes – 12 hours, or `persistent` (until the child stops it).
 */
export type LocationShare = { source: 'app' | 'web'; startedAt: string; until: string; persistent?: boolean };
/** The school's area: a reliable exit during its hours tells the homeroom teacher (HA / YO‘Q), whose answer goes to the parents. */
export type SchoolZone = { lat: number; lng: number; radiusM: number; hours: string };
export type ZoneExitStatus = 'uncertain' | 'pending' | 'allowed' | 'denied' | 'returned';
export type ZoneExit = { id: string; exitedAt: string; status: ZoneExitStatus; answeredAt: string | null; answeredByName: string | null; returnedAt: string | null };
/** A parent paused the sharing (only a parent resumes it). */
export type LocationPause = { at: string; byName: string | null };
/** The phone's own battery reading — never estimated; `fresh`: sent within the last 15 minutes. */
export type DeviceBattery = { levelPct: number; charging: boolean | null; source: 'app' | 'web'; recordedAt: string; fresh: boolean };
export type ParentLocation = {
  requirements: { parentVerified: boolean; childVerified: boolean; premium: boolean };
  share?: LocationShare | null;
  paused?: LocationPause | null;
  parentControlled?: boolean;
  controls?: { canPause: boolean; canResume: boolean };
  battery?: DeviceBattery | null;
  zone?: SchoolZone | null;
  zoneExits?: ZoneExit[];
  consent: { id: string; status: LocationConsentStatus; requestedAt: string; answeredAt: string | null; revokedAt: string | null } | null;
  position: LocationPosition | null;
  device?: LocationDevice | null;
  consentText: string;
};
/** GET /api/teacher/zone-exits — the homeroom teacher's reported exits (the exit point only, never a live position). */
export type TeacherZoneExit = {
  id: string;
  studentId: string;
  studentName: string;
  className: string | null;
  exitedAt: string;
  confirmedAt: string | null;
  status: ZoneExitStatus;
  accuracyM: number | null;
  lat: number | null;
  lng: number | null;
  answeredAt: string | null;
  returnedAt: string | null;
};
export type TeacherZoneExits = { zone: SchoolZone | null; homeroomClasses: string[]; items: TeacherZoneExit[] };
export type StudentLocation = {
  share?: LocationShare | null;
  /** Under the 2026-12 consent only a parent stops or resumes the sharing — the child cannot. */
  parentControlled?: boolean;
  paused?: LocationPause | null;
  zone?: SchoolZone | null;
  zoneExits?: ZoneExit[];
  requests: { id: string; status: LocationConsentStatus; requestedAt: string; parentName: string }[];
  active: { id: string; status: LocationConsentStatus; requestedAt: string; answeredAt: string | null; parentName: string; canSee: boolean }[];
  sharingAllowed: boolean;
  sharing: { source: LocationSource; recordedAt: string; live: boolean } | null;
  verified: boolean;
  /** «Ota-onam joylashuvimni ko‘rishiga ruxsat berish» — what the child is asked. */
  requestTitle?: string;
  consentText: string;
};

/* ---------------- Tests and exams (GET /api/me/exams, /api/exams, /api/exam-attempts/:id) ---------------- */
export type ExamStatus = 'draft' | 'published' | 'closed';
export type QuestionType = 'single' | 'multiple' | 'true_false' | 'short';
/** Answer: picked option indexes, or the text of a short answer. */
export type ExamAnswer = number[] | string;
export type ExamAttemptStatus = 'in_progress' | 'submitted' | 'graded';
/** The test's state on the server's clock (Asia/Tashkent) — the app never decides it. */
export type ExamPhase = 'draft' | 'scheduled' | 'open' | 'ended';
/** What a student's card shows (and what decides «Testni boshlash»). */
export type StudentExamState = 'scheduled' | 'available' | 'in_progress' | 'done' | 'missed';
/** The school's clock: YYYY-MM-DD, HH:MM and «14-noyabr, payshanba». */
type ExamWhen = { date: string; time: string; day: string };
export type StudentExam = ExamWhen & {
  id: string;
  title: string;
  description: string | null;
  topic: string | null;
  status: ExamStatus;
  phase: ExamPhase;
  phaseLabel: string;
  state: StudentExamState;
  subjectName: string;
  className: string;
  groupName: string | null;
  teacherName: string;
  timeLimitMin: number | null;
  maxAttempts: number;
  opensAt: string | null;
  closesAt: string | null;
  questions: number;
  attemptsUsed: number;
  canStart: boolean;
  inProgressId: string | null;
  bestScore: number | null;
  maxScore: number | null;
  waitingManual: boolean;
  attempts: { id: string; attemptNo: number; status: ExamAttemptStatus; score: number | null; maxScore: number; submittedAt: string | null }[];
};
export type TeacherExam = ExamWhen & {
  id: string;
  title: string;
  topic: string | null;
  sourceName: string | null;
  status: ExamStatus;
  phase: ExamPhase;
  phaseLabel: string;
  subjectName: string;
  className: string;
  groupName: string | null;
  timeLimitMin: number | null;
  maxAttempts: number;
  opensAt: string | null;
  closesAt: string | null;
  questions: number;
  submitted: number;
  students: number;
  waiting: number;
  average: number | null;
};
/** `imageUrl` is an API path (`/api/files/…`) that needs the session — see AuthImage. */
export type TakeQuestion = { id: string; position: number; type: QuestionType; text: string; options: string[]; points: number; imageUrl: string | null };
/** Per attempt: right, wrong, left empty, waiting for the teacher (null while it runs). */
export type AnswerCounts = { correct: number; wrong: number; empty: number; pending: number };
export type ExamStart = {
  attempt: { id: string; attemptNo: number; startedAt: string; deadlineAt: string | null; answers: Record<string, ExamAnswer> };
  exam: { id: string; title: string; description: string | null; timeLimitMin: number | null };
  questions: TakeQuestion[];
};
export type AttemptView = {
  attempt: {
    id: string;
    examId: string;
    studentId: string;
    studentName: string | null;
    attemptNo: number;
    status: ExamAttemptStatus;
    score: number | null;
    maxScore: number;
    submittedAt: string | null;
  };
  exam: { id: string; title: string; showAnswers: boolean };
  questions: (TakeQuestion & { answer: ExamAnswer | null; earned: number | null; correct: (number | string)[] | null })[];
  counts: AnswerCounts | null;
};
export type TeacherExamDetail = {
  exam: ExamWhen & {
    id: string;
    title: string;
    topic: string | null;
    status: ExamStatus;
    phase: ExamPhase;
    phaseLabel: string;
    subjectName: string | null;
    className: string | null;
    groupName: string | null;
    teacherName: string | null;
    timeLimitMin: number | null;
    opensAt: string | null;
    closesAt: string | null;
  };
  attempts: {
    id: string;
    studentId: string;
    studentName: string;
    attemptNo: number;
    status: ExamAttemptStatus;
    score: number | null;
    maxScore: number;
    submittedAt: string | null;
    counts: AnswerCounts | null;
  }[];
  /** The class or group: who submitted, who is still writing, who did not start. */
  roster: { id: string; fullName: string; status: 'submitted' | 'in_progress' | 'not_started' }[];
  summary: { students: number; submitted: number; notSubmitted: number };
};

/* ---------------- Online lessons (GET /api/lessons) ---------------- */
export type OnlineLessonStatus = 'scheduled' | 'live' | 'ended' | 'cancelled';
/** Computed by the server from its clock (Asia/Tashkent) — the app never decides it. */
export type LessonPhase = 'scheduled' | 'open' | 'live' | 'ended' | 'cancelled';
export type LessonAction = { label: string; enabled: boolean; target: 'none' | 'lesson' | 'meeting' | 'recording' | 'live' };
export type OnlineLesson = {
  id: string;
  title: string;
  topic: string | null;
  chapter: string | null;
  startsAt: string;
  endsAt: string;
  /** The school's clock: YYYY-MM-DD and HH:MM. */
  date: string;
  time: string;
  durationMin: number;
  status: OnlineLessonStatus;
  phase: LessonPhase;
  statusLabel: string;
  action: LessonAction;
  subjectName: string;
  className: string;
  groupName: string | null;
  teacherName: string;
  notes: string | null;
  materialsCount: number;
  videoKind: 'file' | 'youtube' | 'link' | null;
  hasRecording: boolean;
  /** Meeting service name («Google Meet»…) when the lesson is live. */
  provider: string | null;
  /** The live link — only from «Darsga kirish» on. */
  meetingUrl: string | null;
  canManage: boolean;
  /** For a parent: whose lesson it is. */
  childNames?: string[];
  /** 'platform': streamed live on the platform (docs/LIVE.md); onAir — the teacher is on air now. */
  liveMode?: 'none' | 'platform';
  onAir?: boolean;
  liveStartedAt?: string | null;
  liveEndedAt?: string | null;
  liveRecording?: boolean;
  extraAudience?: string | null;
};
export type LessonVideo = { kind: 'file'; mime: string; size: number; name: string } | { kind: 'youtube'; youtubeId: string; embedUrl: string } | { kind: 'link'; url: string };
export type LessonDetail = OnlineLesson & {
  canWatch: boolean;
  video: LessonVideo | null;
  materials: { id: string; title: string; file: { id: string; name: string; mime: string; size: number } }[];
  recordingNow?: boolean;
};

/* ---------------- Live recordings and parents' meetings (docs/LIVE.md) ---------------- */
export type RecordingQuality = 'hq' | 'sd';
export type RecordingAccess = { qualities: RecordingQuality[]; download: boolean; manage: boolean; premiumNeeded: boolean; freeUntil: string | null; reason: string | null };
export type LiveRecording = {
  id: string;
  /** The teacher's name for it (null — the date). */
  title?: string | null;
  /** «Asosiy material»: open without Premium in standard quality. */
  essential?: boolean;
  sizeBytes?: number | null;
  status: 'recording' | 'processing' | 'ready' | 'failed' | 'deleted';
  durationSec: number | null;
  width: number | null;
  height: number | null;
  hasSd: boolean;
  startedAt: string;
  endedAt: string | null;
  retainUntil: string | null;
  error: string | null;
  access: RecordingAccess;
};
export type MeetingStatus = 'scheduled' | 'live' | 'ended' | 'cancelled';
export type Rsvp = 'pending' | 'going' | 'busy';
export type Meeting = {
  id: string;
  classId: string;
  className: string;
  hostName: string | null;
  topic: string;
  agenda: string | null;
  startsAt: string;
  date: string;
  time: string;
  durationMin: number;
  status: MeetingStatus;
  statusLabel: string;
  recordingPlanned: boolean;
  liveStartedAt: string | null;
  liveEndedAt: string | null;
  cancelReason: string | null;
  myRsvp?: Rsvp | null;
  recordingViewed?: boolean | null;
  rsvpCounts?: Record<Rsvp, number> | null;
  canHost?: boolean;
};
export type MeetingInvite = {
  parentId: string;
  fullName: string;
  rsvp: Rsvp;
  rsvpLabel: string;
  rsvpAt: string | null;
  consentAt: string | null;
  recordingSentAt: string | null;
  remindersSent: number;
  viewedAt: string | null;
  children: string[];
  attendedSeconds: number;
  joinedAt: string | null;
  watchedSec: number;
};
export type MeetingDetail = Meeting & {
  role: 'parent' | 'host';
  notice: string | null;
  liveConfigured: boolean;
  recordings: LiveRecording[];
  children?: string[];
  consentGiven?: boolean;
  invites?: MeetingInvite[];
};
export type LessonFilterOptions = { subjects: { id: string; name: string }[]; classes: { id: string; name: string }[]; teachers: { id: string; name: string }[] };

/* ---------------- Library (GET /api/library) ---------------- */
export type LibraryKind = 'book' | 'textbook' | 'guide' | 'file';
export type LibraryItem = {
  id: string;
  title: string;
  author: string | null;
  description: string | null;
  kind: LibraryKind;
  subjectName: string | null;
  gradeLevel: number | null;
  className: string | null;
  url: string | null;
  downloads: number;
  createdAt: string;
  file: { id: string; name: string; mime: string; size: number; pageCount: number | null } | null;
};

/* ---------------- Premium by card transfer (GET /api/me/payment-requests) ---------------- */
/** A Premium order of the Premium bot; «pending» — an older receipt sent from the website. */
export type PaymentRequestStatus = 'created' | 'waiting_for_receipt' | 'receipt_submitted' | 'pending' | 'under_review' | 'approved' | 'rejected' | 'cancelled' | 'expired';
/** The order status shown everywhere (bots, website, app). */
export type PaymentRequestCode = 'CREATED' | 'WAITING_FOR_RECEIPT' | 'RECEIPT_SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED';
export type PaymentRequest = {
  id: string;
  number: number;
  planId: string;
  planTitle: string;
  months: number;
  amountSom: number;
  status: PaymentRequestStatus;
  statusCode: PaymentRequestCode;
  statusLabel: string;
  /** The owner gave this card transfer's money back: its Premium ended («Pul qaytarilgan»). */
  refunded?: boolean;
  source: 'bot' | 'web';
  payerNote: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  receiptSubmittedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
};
/** GET /api/me/payment-requests — the Premium section; the card itself is shown only in the bot. */
export type ManualPaymentInfo = {
  canBuy: boolean;
  freeForRole: boolean;
  cardPaymentsOn: boolean;
  telegramLinked: boolean;
  premiumBot: string | null;
  accountBot: string | null;
  status: PremiumStatus;
  plans: { id: string; title: string; months: number; priceSom: number; features: string[] }[];
  requests: PaymentRequest[];
};

/* ---------------- Notification settings (GET /api/me/notification-settings) ---------------- */
export type NotificationSettings = { telegram: boolean; categories: { key: string; label: string; telegram: boolean }[] };

/* ---------------- Platform owner (GET /api/platform/overview) ---------------- */
export type PlatformOverview = {
  schools: { active: number; note: string };
  users: Record<string, { active: number; total: number }>;
  activeSessions: number;
  premium: { activeSubscriptions: number; paidToday: { count: number; som: number }; paid30Days: { count: number; som: number }; openPaymentRequests: number };
  applications: Record<string, number>;
  openLinkRequests: number;
  exams: number;
  libraryItems: number;
  failedSignIns24h: number;
};
