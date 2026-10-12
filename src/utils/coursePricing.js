/**
 * The one place that decides what a course costs a student.
 *
 * A course has a main price per format x mode (CourseDeliveryOption) and may have a
 * limited-time offer (CourseOffer) with its own price per format x mode. At registration
 * the enrollment keeps a snapshot of both prices (listPrice / offerPrice). From then on:
 *
 *   - while the offer is still running, the student owes the offer price;
 *   - once a payment is started before the offer ends, the offer price is locked for good
 *     (priceLockedAt), including every later installment;
 *   - if the offer ends before any payment was started, the main price applies.
 *
 * Enrollments made before offers existed have no snapshot and keep billing from Course.price.
 *
 * Nothing here reads the database: callers pass in what they loaded, so the rules can be
 * tested on their own. Seasonal / full-payment discounts are applied afterwards, on top of
 * the amount returned here.
 */

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const round2 = (value) => Math.round(value * 100) / 100;

const toTime = (value) => {
  if (value === null || value === undefined) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
};

/** "ONLINE_GROUP" -> { format: "ONLINE", mode: "GROUP" } */
function splitTeam(team) {
  if (typeof team !== "string") return null;
  const [format, mode] = team.split("_");
  if (!format || !mode) return null;
  return { format, mode };
}

/** An offer is running while it is not cancelled and startsAt <= at < endsAt */
function isOfferRunning(offer, at = new Date()) {
  if (!offer || offer.cancelledAt) return false;
  const now = toTime(at);
  const starts = toTime(offer.startsAt);
  const ends = toTime(offer.endsAt);
  if (now === null || starts === null || ends === null) return false;
  return starts <= now && now < ends;
}

/** The course's running offer at the given moment, if any */
function findRunningOffer(offers, at = new Date()) {
  if (!Array.isArray(offers)) return null;
  return offers.find((offer) => isOfferRunning(offer, at)) || null;
}

/** The offer price an offer sets for one format x mode, or null when it does not cover it */
function offerPriceFor(offer, format, mode) {
  if (!offer || !Array.isArray(offer.prices)) return null;
  const row = offer.prices.find((p) => p.format === format && p.mode === mode);
  return row ? toNumber(row.offerPrice) : null;
}

/**
 * The course's main price for a team: the active delivery option for that format x mode,
 * falling back to the legacy Course.price for courses that have no delivery options.
 */
function listPriceFor(course, team) {
  const parts = splitTeam(team);
  if (parts && Array.isArray(course?.deliveryOptions)) {
    const option = course.deliveryOptions.find(
      (o) => o.format === parts.format && o.mode === parts.mode && o.isActive !== false
    );
    if (option) return toNumber(option.price);
  }
  return toNumber(course?.price);
}

/**
 * The price snapshot to store on a new enrollment.
 * @param {object} params
 * @param {object} params.course  Course with deliveryOptions
 * @param {Array}  params.offers  The course's offers, each with prices
 * @param {string} params.team    StudentTeam, e.g. "ONLINE_GROUP"
 * @param {Date}   [params.at]    Moment of registration
 * @returns {{ listPrice: number|null, offerPrice: number|null, courseOfferId: number|null, price: number|null, offerEndsAt: Date|null }}
 *          price is what is owed right now
 */
function quoteCoursePrice({ course, offers, team, at = new Date() }) {
  const listPrice = listPriceFor(course, team);
  const parts = splitTeam(team);
  const offer = findRunningOffer(offers, at);
  const offerPrice = offer && parts ? offerPriceFor(offer, parts.format, parts.mode) : null;

  // An offer only counts when it is actually cheaper than the main price
  const appliesOffer = offerPrice !== null && offerPrice > 0 && (listPrice === null || offerPrice < listPrice);

  return {
    listPrice,
    offerPrice: appliesOffer ? offerPrice : null,
    courseOfferId: appliesOffer ? offer.offerId : null,
    price: appliesOffer ? offerPrice : listPrice,
    offerEndsAt: appliesOffer ? new Date(offer.endsAt) : null,
  };
}

/**
 * What an enrollment owes for its course at a given moment.
 * @param {object} params
 * @param {object} params.enrollment  Enrollment with listPrice, offerPrice, priceLockedAt and courseOffer
 * @param {*}      params.coursePrice  Course.price, used for enrollments without a snapshot
 * @param {Date}   [params.at]
 * @returns {{ amount: number, source: "OFFER"|"LIST"|"COURSE", offerEndsAt: Date|null, offerExpired: boolean }}
 *          offerExpired: the student registered at an offer price but did not pay in time
 */
function enrollmentPriceDue({ enrollment, coursePrice, at = new Date() }) {
  const listPrice = toNumber(enrollment?.listPrice);
  const offerPrice = toNumber(enrollment?.offerPrice);

  // Enrolled before offers existed
  if (listPrice === null) {
    return { amount: round2(toNumber(coursePrice) || 0), source: "COURSE", offerEndsAt: null, offerExpired: false };
  }

  if (offerPrice !== null) {
    const offer = enrollment.courseOffer || null;
    const offerEndsAt = offer ? new Date(offer.endsAt) : null;
    if (enrollment.priceLockedAt || isOfferRunning(offer, at)) {
      return { amount: round2(offerPrice), source: "OFFER", offerEndsAt, offerExpired: false };
    }
    return { amount: round2(listPrice), source: "LIST", offerEndsAt, offerExpired: true };
  }

  return { amount: round2(listPrice), source: "LIST", offerEndsAt: null, offerExpired: false };
}

/**
 * Whether a payment started at `startedAt` locks the enrollment's offer price.
 * True only for an unlocked offer-price enrollment whose offer was still running then.
 */
function shouldLockOfferPrice(enrollment, startedAt = new Date()) {
  if (!enrollment || enrollment.priceLockedAt) return false;
  if (toNumber(enrollment.offerPrice) === null) return false;
  return isOfferRunning(enrollment.courseOffer, startedAt);
}

module.exports = {
  splitTeam,
  isOfferRunning,
  findRunningOffer,
  offerPriceFor,
  listPriceFor,
  quoteCoursePrice,
  enrollmentPriceDue,
  shouldLockOfferPrice,
};
