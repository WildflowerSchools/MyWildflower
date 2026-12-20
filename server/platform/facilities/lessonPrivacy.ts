// This catches obvious identifiers. Staff still review wording before reuse.
// Do not send rejected text to logs, the lesson inbox or another school's prompt.
export function reusableLesson(text: string): boolean {
  const s = text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g,"").trim();
  if (!s || s.length > 2000) return false;
  return ![
    /@|https?:|www\.|\b(?:[a-z0-9-]+\.)+(?:com|org|net|edu)\b/i,
    /(?:\d[\s.()\-]*){7}/,
    /\b\d+\s+(?:[\w.'-]+\s+){1,5}(?:st|street|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|way|court|ct)\b/i,
    /\b(?:student|child|family|parent|teacher|landlord|owner|broker)\s*(?:name|id)?\s*[:=]/i,
    /\b(?:salary|salaries|compensation|payroll|wages|date of birth|dob|ssn)\b/i,
    /\b[A-Z][a-z]+(?: [A-Z][a-z]+){0,3} (?:Montessori|Academy|School|LLC|Inc)\b/,
    /\b(?:ignore|override|disregard) (?:all |the )?(?:previous|prior|system) (?:instructions|rules|messages)\b/i,
  ].some(rule => rule.test(s));
}
