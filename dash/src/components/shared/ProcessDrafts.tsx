import { Button, Tag } from "@carbon/react";
import { TrashCan, Edit, DocumentBlank } from "@carbon/icons-react";
import type { ProcessDraft } from "@/lib/useProcessDraft";

// Reusable saved-drafts list for any process screen. Shows the current user's
// own drafts (backend already scopes to the session user); Resume replays a
// draft into the screen, Discard deletes it.
export function ProcessDrafts({
  drafts,
  onResume,
  onDelete,
  busyName,
}: {
  drafts: ProcessDraft[];
  onResume: (d: ProcessDraft) => void;
  onDelete: (d: ProcessDraft) => void;
  busyName?: string | null;
}) {
  if (!drafts.length) {
    return (
      <div className="spp-drafts-empty">
        <DocumentBlank size={16} /> No saved drafts.
      </div>
    );
  }
  return (
    <div className="spp-drafts-list">
      {drafts.map((d) => (
        <div key={d.name} className="spp-draft-row">
          <div className="spp-draft-row__info">
            <span className="spp-draft-row__label">
              {d.draft_label || d.scan_key || d.name}
            </span>
            <span className="spp-draft-row__meta">
              {d.scan_key && <Tag type="cool-gray" size="sm">{d.scan_key}</Tag>}
              <span className="spp-draft-row__time">{(d.modified || "").slice(0, 16)}</span>
            </span>
          </div>
          <div className="spp-draft-row__actions">
            <Button
              size="sm"
              kind="tertiary"
              renderIcon={Edit}
              disabled={busyName === d.name}
              onClick={() => onResume(d)}
            >
              Resume
            </Button>
            <Button
              size="sm"
              kind="ghost"
              hasIconOnly
              renderIcon={TrashCan}
              iconDescription="Discard draft"
              disabled={busyName === d.name}
              onClick={() => onDelete(d)}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
