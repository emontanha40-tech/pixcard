export function normalizePersonName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function namesMatch(expectedFullName: string, candidateFullName: string): boolean {
  const a = normalizePersonName(expectedFullName);
  const b = normalizePersonName(candidateFullName);
  return a.length >= 3 && a === b;
}
