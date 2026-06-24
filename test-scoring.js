const assert = require("assert");
const { calculatePoints, calculateGroupTeamPoints } = require("./src/scoring");

assert.equal(calculatePoints(3, 1, 3, 1), 3);
assert.equal(calculatePoints(3, 1, 4, 1), 2);
assert.equal(calculatePoints(3, 1, 2, 1), 2);
assert.equal(calculatePoints(3, 1, 3, 0), 2);
assert.equal(calculatePoints(3, 1, 3, 2), 2);
assert.equal(calculatePoints(3, 1, 4, 2), 2);
assert.equal(calculatePoints(3, 1, 2, 0), 2);
assert.equal(calculatePoints(3, 1, 1, 0), 1);
assert.equal(calculatePoints(3, 1, 4, 0), 1);
assert.equal(calculatePoints(1, 2, 1, 1), 0.5);
assert.equal(calculatePoints(1, 2, 2, 2), 0.5);
assert.equal(calculatePoints(1, 1, 1, 0), 0.5);
assert.equal(calculatePoints(1, 1, 0, 1), 0.5);
assert.equal(calculatePoints(1, 1, 2, 1), 0.5);
assert.equal(calculatePoints(1, 1, 1, 2), 0.5);
assert.equal(calculatePoints(4, 2, 4, 2), 6);
assert.equal(calculateGroupTeamPoints(1, 1), 4);
assert.equal(calculateGroupTeamPoints(2, 1), 3);
assert.equal(calculateGroupTeamPoints(2, 3), 3);
assert.equal(calculateGroupTeamPoints(4, 1), 0);

console.log("Scoring rules passed.");
