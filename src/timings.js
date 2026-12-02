// -----------------------------------------------------------------------------
// TIMINGS (2.7.0): how long each step of the last project refresh took, in
// milliseconds. Kept in memory only, for the tests and for measuring startup;
// nothing is shown or logged.
// -----------------------------------------------------------------------------

/** @type {[string, number][]} step name, ms since the previous step */
let steps = [];
let last = 0;

/** Start timing a new refresh (forgets the previous one). */
function startTimings() {
  steps = [];
  last = Date.now();
}

/** A step just finished: its time since the previous step. @param {string} name */
function lap(name) {
  const now = Date.now();
  steps.push([name, now - last]);
  last = now;
}

/** @returns {[string, number][]} the last refresh's steps */
const lastTimings = () => steps.slice();

module.exports = { startTimings, lap, lastTimings };
