function outcome(scoreA, scoreB) {
  if (scoreA > scoreB) return "A";
  if (scoreB > scoreA) return "B";
  return "D";
}

function calculatePoints(actualA, actualB, predictedA, predictedB) {
  const a = Number(actualA);
  const b = Number(actualB);
  const pa = Number(predictedA);
  const pb = Number(predictedB);

  if ([a, b, pa, pb].some((value) => !Number.isInteger(value) || value < 0)) {
    return 0;
  }

  const actualOutcome = outcome(a, b);
  const predictedOutcome = outcome(pa, pb);
  const totalGoals = a + b;

  if (a === pa && b === pb) {
    return totalGoals > 5 ? totalGoals : 3;
  }

  const diffA = Math.abs(pa - a);
  const diffB = Math.abs(pb - b);
  const sameOutcome = actualOutcome === predictedOutcome;

  if (sameOutcome) {
    const oneTeamExactOtherWithinOne = (diffA === 0 && diffB === 1) || (diffB === 0 && diffA === 1);
    const sameGoalDifferenceBothWithinOne = (pa - pb) === (a - b) && diffA === 1 && diffB === 1;

    if (oneTeamExactOtherWithinOne || sameGoalDifferenceBothWithinOne) {
      return 2;
    }

    return 1;
  }

  const oneGoalChangedOutcome = (diffA === 0 && diffB === 1) || (diffB === 0 && diffA === 1);
  if (oneGoalChangedOutcome) {
    return 0.5;
  }

  return 0;
}

function calculateGroupTeamPoints(finalPosition, predictedPosition) {
  const diff = Math.abs(Number(finalPosition) - Number(predictedPosition));
  if (diff === 0) return 4;
  if (diff === 1) return 3;
  return 0;
}

module.exports = { calculatePoints, calculateGroupTeamPoints, outcome };
