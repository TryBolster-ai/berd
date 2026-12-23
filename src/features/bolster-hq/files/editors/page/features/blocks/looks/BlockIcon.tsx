import { FaIcon, type FaIconName } from "../../../../../../components/FaIcon";
import { tintStyle } from "../model/tints";

interface BlockIconProps {
  /** What the line is about. Titles show their size instead of an icon. */
  name: string;
  icon?: FaIconName;
  /** A color, to show it as a letter that has it. */
  tint?: string | null;
}

/** The sign before a line of a menu, so that kinds and colors are found at a glance. */
export function BlockIcon({ name, icon, tint }: BlockIconProps) {
  const level = /heading([1-6])$/.exec(name)?.[1];
  if (tint !== undefined)
    return (
      <span className="b-block-icon b-block-swatch" style={tintStyle(tint)}>
        A
      </span>
    );
  if (level)
    return (
      <span className="b-block-icon b-block-level" aria-hidden="true">
        H<sub>{level}</sub>
      </span>
    );
  return (
    <span className="b-block-icon">
      {icon && <FaIcon name={icon} className="w-4 h-4" />}
    </span>
  );
}
