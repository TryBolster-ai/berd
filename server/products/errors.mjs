/** An error whose message is safe and useful to show to the person or agent. `code` is for
    an app that has to do something else for each reason, and not to be read. */
export class ProductError extends Error {
  constructor(message, statusCode = 400, code = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** Work stops here until a person says to go on. */
export class LimitError extends ProductError {}

/** Somebody stopped or dropped a change while agents were at it. Nothing went wrong. */
export class Stopped extends Error {}
