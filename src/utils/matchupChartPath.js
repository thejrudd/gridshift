function roundedLeadPath(points, path) {
  for (let index = 1; index < points.length; index += 1) {
    const [previousX, previousY] = points[index - 1];
    const [x, y] = points[index];
    const rise = y - previousY;
    const radius = Math.min(4, Math.abs(x - previousX) * 0.38, Math.abs(rise) * 0.48);
    if (radius === 0) {
      path += x === previousX ? `V${y}` : `H${x}`;
      continue;
    }

    const cornerStart = x - Math.sign(x - previousX) * radius;
    const cornerEnd = previousY + Math.sign(rise) * radius;
    path += `H${cornerStart}Q${x} ${previousY} ${x} ${cornerEnd}V${y}`;
  }
  return path;
}

function monotoneProbabilityPath(points, path) {
  const slopes = points.slice(1).map(([x, y], index) => {
    const [previousX, previousY] = points[index];
    return x === previousX ? 0 : (y - previousY) / (x - previousX);
  });

  // Match the preview's harmonic slopes. A flat interval, vertical segment,
  // or reversal gets a zero tangent at the join.
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1];
    const after = slopes[index];
    if (before === undefined) return after;
    if (after === undefined) return before;
    if (before === 0 || after === 0 || Math.sign(before) !== Math.sign(after)) return 0;
    return 2 / (1 / before + 1 / after);
  });

  for (let index = 1; index < points.length; index += 1) {
    const [previousX, previousY] = points[index - 1];
    const [x, y] = points[index];
    if (x === previousX) {
      path += `V${y}`;
      continue;
    }

    const offset = (x - previousX) / 3;
    const firstControlY = previousY + tangents[index - 1] * offset;
    const secondControlY = y - tangents[index] * offset;
    path += `C${previousX + offset} ${firstControlY} ${x - offset} ${secondControlY} ${x} ${y}`;
  }
  return path;
}

export function matchupChartPath(points, isLead) {
  if (points.length === 0) return '';
  const [[x, y]] = points;
  const start = `M${x} ${y}`;
  return isLead ? roundedLeadPath(points, start) : monotoneProbabilityPath(points, start);
}
