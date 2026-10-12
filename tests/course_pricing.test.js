/**
 * Unit tests for src/utils/coursePricing.js: main prices, limited-time offers and the
 * "pay before the offer ends" lock. Pure functions, so no database or server is needed.
 *
 * Run: npm run test:course-pricing
 */
const assert = require("assert");
const {
  isOfferRunning,
  findRunningOffer,
  listPriceFor,
  quoteCoursePrice,
  enrollmentPriceDue,
  shouldLockOfferPrice,
} = require("../src/utils/coursePricing");

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-10-13T10:00:00.000Z");
const at = (offsetMs) => new Date(NOW.getTime() + offsetMs);

const course = {
  courseId: 1,
  price: "100000.00",
  deliveryOptions: [
    { format: "ONLINE", mode: "GROUP", price: "100000.00", isActive: true },
    { format: "ONLINE", mode: "INDIVIDUAL", price: "150000.00", isActive: true },
    { format: "PHYSICAL", mode: "GROUP", price: "120000.00", isActive: true },
    { format: "PHYSICAL", mode: "INDIVIDUAL", price: "180000.00", isActive: false },
  ],
};

const runningOffer = {
  offerId: 7,
  startsAt: at(-DAY),
  endsAt: at(DAY),
  cancelledAt: null,
  prices: [
    { format: "ONLINE", mode: "GROUP", offerPrice: "80000.00" },
    { format: "PHYSICAL", mode: "GROUP", offerPrice: "130000.00" }, // not cheaper: ignored
  ],
};

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.message}`);
    failed++;
  }
}

console.log("Course pricing rules");

// ---- offer window ----
test("offer runs from startsAt (inclusive) to endsAt (exclusive)", () => {
  assert.strictEqual(isOfferRunning(runningOffer, NOW), true);
  assert.strictEqual(isOfferRunning(runningOffer, runningOffer.startsAt), true);
  assert.strictEqual(isOfferRunning(runningOffer, runningOffer.endsAt), false);
  assert.strictEqual(isOfferRunning(runningOffer, at(-2 * DAY)), false);
});

test("a cancelled offer is not running", () => {
  assert.strictEqual(isOfferRunning({ ...runningOffer, cancelledAt: at(-1000) }, NOW), false);
});

test("findRunningOffer skips ended and scheduled offers", () => {
  const ended = { ...runningOffer, offerId: 1, startsAt: at(-5 * DAY), endsAt: at(-3 * DAY) };
  const scheduled = { ...runningOffer, offerId: 2, startsAt: at(3 * DAY), endsAt: at(5 * DAY) };
  assert.strictEqual(findRunningOffer([ended, scheduled], NOW), null);
  assert.strictEqual(findRunningOffer([ended, runningOffer, scheduled], NOW).offerId, 7);
});

// ---- main price ----
test("main price comes from the team's delivery option", () => {
  assert.strictEqual(listPriceFor(course, "ONLINE_INDIVIDUAL"), 150000);
  assert.strictEqual(listPriceFor(course, "PHYSICAL_GROUP"), 120000);
});

test("main price falls back to Course.price for an inactive or missing option", () => {
  assert.strictEqual(listPriceFor(course, "PHYSICAL_INDIVIDUAL"), 100000);
  assert.strictEqual(listPriceFor({ price: "5000" }, "ONLINE_GROUP"), 5000);
});

// ---- registration quote ----
test("registering during an offer quotes the offer price", () => {
  const q = quoteCoursePrice({ course, offers: [runningOffer], team: "ONLINE_GROUP", at: NOW });
  assert.deepStrictEqual(
    { listPrice: q.listPrice, offerPrice: q.offerPrice, courseOfferId: q.courseOfferId, price: q.price },
    { listPrice: 100000, offerPrice: 80000, courseOfferId: 7, price: 80000 }
  );
});

test("a team the offer does not cover pays the main price", () => {
  const q = quoteCoursePrice({ course, offers: [runningOffer], team: "ONLINE_INDIVIDUAL", at: NOW });
  assert.strictEqual(q.price, 150000);
  assert.strictEqual(q.courseOfferId, null);
});

test("an offer price that is not cheaper than the main price is ignored", () => {
  const q = quoteCoursePrice({ course, offers: [runningOffer], team: "PHYSICAL_GROUP", at: NOW });
  assert.strictEqual(q.price, 120000);
  assert.strictEqual(q.offerPrice, null);
});

test("registering after the offer ended quotes the main price", () => {
  const q = quoteCoursePrice({ course, offers: [runningOffer], team: "ONLINE_GROUP", at: at(2 * DAY) });
  assert.strictEqual(q.price, 100000);
});

// ---- what an enrollment owes ----
const offerEnrollment = {
  listPrice: "100000.00",
  offerPrice: "80000.00",
  priceLockedAt: null,
  courseOffer: runningOffer,
};

test("unpaid offer enrollment owes the offer price while the offer runs", () => {
  const due = enrollmentPriceDue({ enrollment: offerEnrollment, coursePrice: "100000", at: NOW });
  assert.strictEqual(due.amount, 80000);
  assert.strictEqual(due.source, "OFFER");
});

test("unpaid offer enrollment owes the main price once the offer ended", () => {
  const due = enrollmentPriceDue({ enrollment: offerEnrollment, coursePrice: "100000", at: at(2 * DAY) });
  assert.strictEqual(due.amount, 100000);
  assert.strictEqual(due.offerExpired, true);
});

test("ending the offer early (cancel) also reverts unpaid enrollments", () => {
  const cancelled = { ...offerEnrollment, courseOffer: { ...runningOffer, cancelledAt: at(-1000) } };
  assert.strictEqual(enrollmentPriceDue({ enrollment: cancelled, coursePrice: "100000", at: NOW }).amount, 100000);
});

test("a locked offer price holds after the offer ended (installments keep it)", () => {
  const locked = { ...offerEnrollment, priceLockedAt: at(-1000) };
  const due = enrollmentPriceDue({ enrollment: locked, coursePrice: "100000", at: at(30 * DAY) });
  assert.strictEqual(due.amount, 80000);
  assert.strictEqual(due.source, "OFFER");
});

test("an enrollment from before offers existed bills Course.price", () => {
  const legacy = { listPrice: null, offerPrice: null, priceLockedAt: null, courseOffer: null };
  const due = enrollmentPriceDue({ enrollment: legacy, coursePrice: "95000.00", at: NOW });
  assert.strictEqual(due.amount, 95000);
  assert.strictEqual(due.source, "COURSE");
});

test("an enrollment without an offer owes its main price snapshot, not today's Course.price", () => {
  const plain = { listPrice: "100000.00", offerPrice: null, priceLockedAt: null, courseOffer: null };
  assert.strictEqual(enrollmentPriceDue({ enrollment: plain, coursePrice: "110000", at: NOW }).amount, 100000);
});

// ---- locking ----
test("a payment started before the offer ends locks the price", () => {
  assert.strictEqual(shouldLockOfferPrice(offerEnrollment, at(DAY - 60 * 1000)), true);
});

test("a payment started after the offer ended does not lock", () => {
  assert.strictEqual(shouldLockOfferPrice(offerEnrollment, at(DAY)), false);
});

test("an already locked or non-offer enrollment is not locked again", () => {
  assert.strictEqual(shouldLockOfferPrice({ ...offerEnrollment, priceLockedAt: NOW }, NOW), false);
  assert.strictEqual(shouldLockOfferPrice({ ...offerEnrollment, offerPrice: null }, NOW), false);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
