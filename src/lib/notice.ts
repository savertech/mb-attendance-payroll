/**
 * Some pages send both results and problems back in one `msg` parameter.
 * This tells them apart so the notice can be shown green (done) or red (problem).
 */
export function looksLikeProblem(msg: string): boolean {
  return /^(not |only |nothing |enter |pick |choose |select )/i.test(msg)
    || /\b(not found|can only|cannot|can['’]t|must be|already used|already uses|not allowed|failed|invalid)\b/i.test(msg);
}
