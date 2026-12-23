import type { FaIconName } from "../../../components/FaIcon";
import type { ColumnType, ViewType } from "../model";

/* What columns and views are called and look like. */

export const TYPES: Record<
  ColumnType,
  { name: string; icon: FaIconName; hint: string }
> = {
  title: { name: "Name", icon: "textFormat", hint: "What the row is called" },
  text: { name: "Text", icon: "alignLeft", hint: "Words, short or long" },
  number: { name: "Number", icon: "hash", hint: "Amounts, prices, percent" },
  select: { name: "Select", icon: "chevronDown", hint: "One of a list" },
  multi: {
    name: "Multi-select",
    icon: "listBullet",
    hint: "Several of a list",
  },
  status: { name: "Status", icon: "refresh", hint: "To do, doing or done" },
  date: { name: "Date", icon: "calendar", hint: "A day, a time or a span" },
  person: { name: "Person", icon: "users", hint: "People in HQ" },
  checkbox: { name: "Checkbox", icon: "checkSquare", hint: "Yes or no" },
  link: { name: "Link", icon: "link", hint: "A web address" },
  email: { name: "Email", icon: "at", hint: "An email address" },
  phone: { name: "Phone", icon: "phone", hint: "A number to call" },
  files: { name: "Files", icon: "paperclip", hint: "Files and pictures" },
  relation: {
    name: "Relation",
    icon: "forward",
    hint: "Rows of another database",
  },
  rollup: { name: "Rollup", icon: "search", hint: "Adds up what is linked" },
  formula: { name: "Formula", icon: "sigma", hint: "Works something out" },
  createdAt: { name: "Created", icon: "clock", hint: "When it was made" },
  createdBy: { name: "Created by", icon: "user", hint: "Who made it" },
  changedAt: { name: "Changed", icon: "history", hint: "When it last changed" },
  changedBy: {
    name: "Changed by",
    icon: "userPlus",
    hint: "Who changed it last",
  },
  counter: { name: "Number id", icon: "listOrdered", hint: "1, 2, 3 and on" },
};

export const VIEWS: Record<
  ViewType,
  { name: string; icon: FaIconName; hint: string }
> = {
  table: { name: "Table", icon: "table", hint: "Rows and columns" },
  board: { name: "Board", icon: "layers", hint: "Cards in groups" },
  list: { name: "List", icon: "listBullet", hint: "One line for each" },
  gallery: { name: "Gallery", icon: "grid", hint: "Cards with a picture" },
  calendar: { name: "Calendar", icon: "calendar", hint: "By day" },
  timeline: { name: "Timeline", icon: "timeline", hint: "From start to end" },
};
