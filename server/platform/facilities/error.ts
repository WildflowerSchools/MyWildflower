export class FacilitiesError extends Error {
  constructor(message: string, public status: 400 | 403 | 404 | 409 | 410 | 503 = 400, public extra: Record<string, unknown> = {}) { super(message); }
}
