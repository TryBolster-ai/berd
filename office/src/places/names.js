/* What something without words is called in a comment on it, by the names that the
   editors' published interface has for kinds of drawings. */

const NAMES = {
  image: "Picture",
  chart: "Chart",
  table: "Table",
  oleObject: "Object",
};

export const nameOf = (type) => NAMES[type] ?? "Shape";
