/** Its message is written for the person, and safe to show. */
export class ModError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}
