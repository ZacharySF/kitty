// An overall score from a few measured parts. It is a judgement, so it is built to be read as a range.
//
// fit: the parts that say how well the thing fits what it is for, blended with weights. polish: parts that can only hold the score
// back, each by at most its swing: a perfect polish part changes nothing, a poor one takes up to `swing` of the fit off. So a clean
// layout or a matching degree cannot make up for missing what the role asks for.
//
// How much each part counts is a choice nobody has tested against interviews or offers, so the score uses one set and the range
// reports the lowest and highest result under several sets. A part that is itself an estimate can come with its typical error and
// the range widens to cover it. A part that is null (it does not apply) is left out.

const clamp = (v) => Math.min(1, Math.max(0, v));

/** sets: { name: { fit: { part: weight }, polish: { part: swing } } }, the first being the usual one. error: { part: typical error in 0..1 }. Returns 0..1. */
export function blend(parts, sets, error = {}) {
  const score = ({ fit, polish = {} }, sign = 0) => {
    const val = (k) => (parts[k] == null ? null : clamp(parts[k] + sign * (error[k] ?? 0)));
    let sum = 0, total = 0;
    for (const [k, weight] of Object.entries(fit)) { const v = val(k); if (v != null) { sum += weight * v; total += weight; } }
    let result = total ? sum / total : 0;
    for (const [k, swing] of Object.entries(polish)) { const v = val(k); if (v != null) result *= 1 - swing * (1 - v); }
    return result;
  };
  const all = Object.values(sets).flatMap((set) => [-1, 0, 1].map((sign) => score(set, sign)));
  return { score: score(Object.values(sets)[0]), low: Math.min(...all), high: Math.max(...all) };
}
