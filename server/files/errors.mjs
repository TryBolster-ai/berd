/** An error whose message is safe and useful to show to the person or agent. */
export class FileError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Also the answer for a file someone may not see, so that asking does not tell
    them it exists. */
export const notFound = () => new FileError("That file no longer exists", 404);
