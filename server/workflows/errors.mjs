/** An error whose message is safe and useful to show to the person or agent. */
export class WorkflowError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}
