import { Btn, Checkbox } from "../../../ui";
import { clock } from "../../format";
import { QUIET, SavedField } from "../../parts";
import type { AdCreative, CreativeShot } from "../../types";
import { newKey } from "./newKey";

const SECONDS_EACH = 5;

/** What has to be filmed, to tick off. */
export function Shots({
  creative: { shots },
  onSave,
}: {
  creative: AdCreative;
  onSave: (patch: Partial<AdCreative>) => void;
}) {
  const change = (shot: string, patch: Partial<CreativeShot>) =>
    onSave({
      shots: shots.map((s) => (s.id === shot ? { ...s, ...patch } : s)),
    });
  return (
    <div className="space-y-1.5">
      {shots.length === 0 && (
        <p className="text-xs" style={QUIET}>
          No shots yet. Whoever films it sees them in the brief.
        </p>
      )}
      {shots.map((s, i) => (
        <div key={s.id} className="b-card px-3 py-2 flex items-center gap-2">
          <Checkbox
            aria-label={`Shot ${i + 1} is done`}
            checked={s.done}
            onChange={(done) => change(s.id, { done })}
          />
          <div className="w-20 shrink-0">
            <SavedField
              aria-label={`When shot ${i + 1} begins`}
              value={s.timecode}
              onSave={(timecode) => change(s.id, { timecode })}
            />
          </div>
          <div className="flex-1 min-w-0">
            <SavedField
              aria-label={`What is seen in shot ${i + 1}`}
              value={s.visual}
              onSave={(visual) => change(s.id, { visual })}
              placeholder="What is seen"
            />
          </div>
          <div className="flex-1 min-w-0 hidden sm:block">
            <SavedField
              aria-label={`Notes on shot ${i + 1}`}
              value={s.notes}
              onSave={(notes) => change(s.id, { notes })}
              placeholder="Notes"
            />
          </div>
          <Btn
            size="xs"
            square
            icon="trash"
            aria-label={`Delete shot ${i + 1}`}
            onClick={() =>
              onSave({ shots: shots.filter((x) => x.id !== s.id) })
            }
          />
        </div>
      ))}
      <Btn
        icon="plus"
        onClick={() =>
          onSave({
            shots: [
              ...shots,
              {
                id: newKey("s"),
                timecode: clock(shots.length * SECONDS_EACH),
                visual: "",
                notes: "",
                done: false,
              },
            ],
          })
        }
      >
        Add a shot
      </Btn>
    </div>
  );
}
