/**
 * JSON that is text already and goes on as it is.
 *
 * What a mod stored used to be taken apart and written out again on its way. A few
 * megabytes can be millions of small things, and everyone's HQ stood still meanwhile.
 */
export class JsonText {
  constructor(text) {
    this.text = text;
  }
}

export const toJson = (data) =>
  data instanceof JsonText ? data.text : (JSON.stringify(data) ?? "null");
