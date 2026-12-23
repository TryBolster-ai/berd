/** An error whose message is safe and useful to show to the person or agent. */
export class ProductError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Work stops here until a person says to go on. */
export class LimitError extends ProductError {}

/** Somebody stopped or dropped a change while agents were at it. Nothing went wrong. */
export class Stopped extends Error {}
