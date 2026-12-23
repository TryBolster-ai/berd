/** Thrown inside work that someone stopped. Never shown. */
export class Stopped extends Error {}

/**
 * One request an agent is working on. It can be stopped until it begins to change the
 * file: a change is carried out whole or not at all.
 */
export class Job {
  #stopped = false;
  #changing = false;
  /** Settles when all of it is over. */
  run = Promise.resolve();

  get stopped() {
    return this.#stopped;
  }
  /** Whether it could still be stopped. */
  stop() {
    if (!this.#changing) this.#stopped = true;
    return this.#stopped;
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
