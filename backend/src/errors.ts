export class HttpError extends Error {
  status: number;
  /** Machine-readable reason the app can act on, e.g. 'pin_required'. */
  code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (m: string) => new HttpError(400, m);
export const forbidden = (m: string, code?: string) => new HttpError(403, m, code);
export const notFound = (m: string) => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);
export const tooMany = (m: string, code?: string) => new HttpError(429, m, code);
