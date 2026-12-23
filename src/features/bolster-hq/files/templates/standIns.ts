import { ME, TODAY } from "../database/model";

/** What stands in a template for whoever uses it and for the day they do, in its text and
    in the cells of its databases. HQ fills them in when it is used, see
    server/files/templates/fill.mjs. */
export const STAND_INS = {
  me: { id: ME, name: "Me", about: "Whoever uses the template" },
  today: { id: TODAY, name: "Today", about: "The day the template is used" },
};
