export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string, readonly data?: unknown, readonly path?: string) {
    super(message);

    this.name = 'ApiError';
    this.status = status;
  }
}