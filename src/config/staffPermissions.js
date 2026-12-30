/**
 * What a MANAGER account may use. The super admin ticks these areas per manager.
 *
 * Admin routes were written for one ADMIN role, so a manager's request is matched here
 * by path before any router runs (middleware/staffAccess.middleware.js). Anything not
 * listed is refused: a new admin route is closed to managers until it is added.
 */
const STAFF_PERMISSIONS = {
  COURSES: "Courses & batches",
  STUDENTS: "Students & registrations",
  CONTENT: "Materials & recordings",
  EXAMS: "Question bank & quizzes",
  EVENTS: "Mock exams & workshops",
  FINANCE: "Payments & bank slips",
  COMMUNICATION: "Announcements & feedback",
};

const ANY = Object.keys(STAFF_PERMISSIONS);
const READ = ["GET", "HEAD"];

/** [methods or null for all, path pattern, areas that open it]. The first match decides. */
const RULES = [
  // Their own account, and the branding every admin page shows
  [null, /^\/admin\/settings\/(profile|security|preferences)(\/|$)/, ANY],
  [READ, /^\/admin\/settings\/system$/, ANY],

  // Paths that sit under another area's prefix
  [null, /^\/courses\/[^/]+\/question-bank(\/|$)/, ["EXAMS"]],
  [null, /^\/batches\/[^/]+\/exams(\/|$)/, ["EXAMS"]],
  [null, /^\/admin\/courses\/[^/]+\/(analytics|final-exam-cutoff)(\/|$)/, ["EXAMS"]],
  [null, /^\/admin\/students\/[^/]+\/final-mock-access(\/|$)/, ["EXAMS"]],
  [READ, /^\/students\/[^/]+\/payment-slips$/, ["FINANCE"]],
  [null, /^\/students\/batches\/bulk-assign$/, ["STUDENTS", "COURSES"]],

  [null, /^\/admin\/(mock-exams|workshops)(\/|$)/, ["EVENTS"]],
  [READ, /^\/admin\/course-registrations(\/|$)/, ["STUDENTS", "FINANCE"]],
  [null, /^\/admin\/registrations(\/|$)/, ["STUDENTS", "FINANCE"]],
  [READ, /^\/admin\/dashboard$/, ["FINANCE"]],

  // Lists other screens need to fill their filters
  [READ, /^\/(courses|batches|batches-list)(\/|$)/, ANY],
  [READ, /^\/students$/, ["STUDENTS", "FINANCE", "COMMUNICATION", "COURSES"]],

  [null, /^\/(courses|batches|batches-list|sessions)(\/|$)/, ["COURSES"]],
  [null, /^\/discount-offers(\/|$)/, ["COURSES", "FINANCE"]],
  [null, /^\/students(\/|$)/, ["STUDENTS"]],
  [null, /^\/(materials|recordings)(\/|$)/, ["CONTENT"]],
  [null, /^\/(question-bank|question-bulk-upload|quizzes|exams|practice-questions|mock-exams)(\/|$)/, ["EXAMS"]],
  [null, /^\/(payments|payment-slips)(\/|$)/, ["FINANCE"]],
  [null, /^\/(announcements|feedback)(\/|$)/, ["COMMUNICATION"]],
];

/**
 * @param {string} method
 * @param {string} path below /api, e.g. "/payments/12"
 * @param {string[]} permissions the manager's areas
 */
function managerMayUse(method, path, permissions) {
  // Express matches paths case-insensitively and ignores one trailing slash
  const clean = path.toLowerCase().replace(/(.)\/$/, "$1");
  const rule = RULES.find(([methods, pattern]) => (!methods || methods.includes(method)) && pattern.test(clean));
  return Boolean(rule) && rule[2].some((area) => permissions.includes(area));
}

module.exports = { STAFF_PERMISSIONS, managerMayUse };
