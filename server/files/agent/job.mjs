/** Thrown inside work that someone stopped. Never shown. */
export class Stopped extends Error {}

/**
 * One request an agent is working on. It can be stopped until it begins to change the
 * file: a change is carried out whole or not at all.
 */
export class Job {
  #stopped = false;
  #changing = false;
  #isSecret = false;
  /** Settles when all of it is over. */
  run = Promise.resolve();

  constructor(userId, fileId) {
    this.userId = userId;
    this.fileId = fileId;
  }

  get stopped() {
    return this.#stopped;
  }
  /** Whether it could still be stopped. */
  stop() {
    if (!this.#changing) this.#stopped = true;
    return this.#stopped;
  }
  /** Whoever asked may no longer see the file, and hears nothing more of it. A change
      that has begun is still finished. Returns whether it stopped. */
  shutOut() {
    this.#isSecret = true;
    return this.stop();
  }
  get isSecret() {
    return this.#isSecret;
  }
  /** Called between steps, and with every piece the model writes. */
  goOn() {
    if (this.#stopped) throw new Stopped();
  }
  beginChange() {
    this.goOn();
    this.#changing = true;
  }
  /** What it wanted could not be done, and it tries again. */
  changeFailed() {
    this.#changing = false;
  }
}
