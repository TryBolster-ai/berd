import { useId } from "react";
import { FaIcon, type FaIconName } from "../../../components/FaIcon";
import type { GivenRole, HqFile } from "../../types";
import { type Setting, settingOf } from "./audience";
import { RoleMenu } from "./RoleMenu";
import { everyoneMay } from "./words";

/** Whether a file is for everyone or for the people added, in the words channels
    use, or the same as the folder it is in. */
export function SettingChoice({
  file,
  above,
  onChange,
  onEveryone,
}: {
  file: HqFile;
  /** What it can be the same as, and what that gives everyone. Null at the top. */
  above: { name: string; everyone: GivenRole | null } | null;
  onChange: (setting: Setting) => void;
  onEveryone: (role: GivenRole) => void;
}) {
  const name = useId();
  const now = settingOf(file);
  const choices: {
    id: Setting;
    icon: FaIconName;
    title: string;
    text: string;
  }[] = [
    ...(above
      ? [
          {
            id: "same" as const,
            icon: "folder" as const,
            title: `Same as ${above.name}`,
            text: above.everyone
              ? everyoneMay(above.everyone)
              : "Only the people added there",
          },
        ]
      : []),
    {
      id: "public",
      icon: "users",
      title: "Public",
      text: "Everyone in the company",
    },
    {
      id: "private",
      icon: "lock",
      title: "Private",
      text: "Only the people you add",
    },
  ];
  return (
    <fieldset
      className="rounded-(--b-radius) overflow-hidden"
      style={{ border: "1px solid var(--b-line-card)" }}
    >
      <legend className="sr-only">Who can open it</legend>
      {choices.map(({ id, icon, title, text }, i) => {
        const on = id === now;
        return (
          <div
            key={id}
            className="flex items-center pr-1.5"
            style={{
              borderTop: i > 0 ? "1px solid var(--b-line-card)" : undefined,
              background: on ? "var(--b-selected-bg)" : undefined,
            }}
          >
            <label className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 cursor-pointer">
              <input
                type="radio"
                name={name}
                checked={on}
                onChange={() => onChange(id)}
                style={{ accentColor: "var(--b-check)" }}
              />
              <FaIcon
                name={icon}
                className="w-4 h-4 shrink-0"
                style={{ color: "var(--b-pitch-600)" }}
              />
              <span className="min-w-0">
                <span
                  className="block text-sm font-medium truncate"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {title}
                </span>
                <span
                  className="block text-xs"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  {text}
                </span>
              </span>
            </label>
            {on && id === "public" && file.everyone && (
              <RoleMenu
                label="Everyone"
                role={file.everyone}
                onChange={onEveryone}
              />
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
