import type { HqFile, GivenRole } from "../../types";
import type { MenuEntry } from "../../ui/Menu";
import { Face, useNames } from "../people";
import { type Member, isMore } from "./audience";
import { RoleMenu } from "./RoleMenu";
import { ROLE_WORDS } from "./words";

/** Someone who can use the file: why, when they were not added here, and what they
    may do. */
export function MemberRow({
  member,
  file,
  reason,
  canChange,
  onRole,
  onOwner,
}: {
  member: Member;
  file: HqFile;
  reason: string | null;
  canChange: boolean;
  /** Null takes away what they were given here. */
  onRole: (role: GivenRole | null) => void;
  onOwner: () => void;
}) {
  const { me, find, nameOf } = useNames();
  const { personId, role, own, inherited } = member;
  const isOwner = personId === file.ownerId;
  const more: MenuEntry[] = [
    // HQ itself is no person and cannot be made one.
    ...(find(personId)
      ? [{ label: "Make owner", icon: "user" as const, onSelect: onOwner }]
      : []),
    ...(own
      ? [
          {
            label: "Take off",
            icon: "x" as const,
            danger: true,
            onSelect: () => onRole(null),
          },
        ]
      : []),
  ];
  return (
    <li className="flex items-center gap-3 min-h-11">
      <Face id={personId} size={28} />
      <span className="flex-1 min-w-0">
        <span
          className="block text-sm truncate"
          style={{ color: "var(--b-pitch)" }}
        >
          {nameOf(personId)}
          {personId === me && (
            <span style={{ color: "var(--b-pitch-500)" }}> (you)</span>
          )}
        </span>
        {reason && (
          <span
            className="block text-xs truncate"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {reason}
          </span>
        )}
      </span>
      {canChange && !isOwner && role !== "owner" ? (
        <RoleMenu
          label={nameOf(personId)}
          role={role}
          least={inherited}
          more={more}
          onChange={(next) => onRole(isMore(next, inherited) ? next : null)}
        />
      ) : (
        <span
          className="px-2 text-xs shrink-0"
          style={{ color: "var(--b-pitch-600)" }}
        >
          {role === "owner" && !isOwner
            ? "Can edit and share"
            : ROLE_WORDS[role]}
        </span>
      )}
    </li>
  );
}
