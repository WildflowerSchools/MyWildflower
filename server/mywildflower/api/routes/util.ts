import type { NextFunction, Request, Response } from "express";
import qs from "qs";

export const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

export const NOT_FOUND = { message: "Record not found" };

/** Rails treated any present query parameter as true, even "false". */
export const present = (v: unknown) => v !== undefined && v !== null && v !== "";

export const asList = (v: unknown): string[] =>
  v == null ? [] : (Array.isArray(v) ? v : typeof v === "object" ? Object.values(v as object) : [v]).map(String);

/**
 * Query string parsed the Rails way (nested keys such as people_filters[roles][]), whatever
 * query parser the host Express app is set to.
 */
export function railsQuery(req: Request): Record<string, any> {
  const i = req.originalUrl.indexOf("?");
  return i < 0 ? {} : qs.parse(req.originalUrl.slice(i + 1), { arrayLimit: 1000 });
}
