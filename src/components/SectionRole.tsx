import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { rolePattern, roleAttributes, roles, sectionRole } from "../../shared/sectionRoles";
import { parseAttrs, formatAttrs } from "../lib/pandoc";
import { openDialog } from "./common";

function RoleMenu({ current, close }: { current: string; close: (value: unknown) => void }) {
  const [other, setOther] = useState(roles.includes(current) ? "" : current);
  const [choice, choose] = useState(other ? "custom" : current);
  const role = choice === "custom" ? other.trim() : choice;
  return (
    <form
      className="section-role-menu"
      onSubmit={(e) => {
        e.preventDefault();
        close(role);
      }}
    >
      <label>
        Heading role
        <select className="input" autoFocus value={choice} onChange={(e) => choose(e.target.value)}>
          <option value="">Automatic numbering</option>
          {roles.map((r) => (
            <option key={r}>{r}</option>
          ))}
          <option value="custom">Custom…</option>
        </select>
      </label>
      {choice === "custom" && (
        <label>
          Custom role
          <input
            className="input"
            required
            maxLength={32}
            pattern={rolePattern}
            title="Use letters, numbers, spaces, apostrophes or hyphens."
            value={other}
            onChange={(e) => setOther(e.target.value)}
          />
        </label>
      )}
      <div className="small muted">
        {role ? "This heading will stay outside the numbering sequence." : "The heading will follow the document’s numbering."}
        {role === "Instructor Note"
          ? " Student editions omit this section and its subsections."
          : current === "Instructor Note"
            ? " Removing the instructor role can make this content visible to students."
            : ""}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={choice === "custom" && !role}>
          Apply role
        </button>
      </div>
    </form>
  );
}

export async function editSectionRole(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos);
  if (node?.type.name !== "heading") return;
  const attrs = parseAttrs(node.attrs.pandocAttrs);
  const current = sectionRole(attrs) || (attrs.classes.includes("instructor") ? "Instructor Note" : "");
  const role = await openDialog<string>({ title: "Section role", body: (close) => <RoleMenu current={current} close={close} /> });
  if (
    role === null ||
    (role === sectionRole(attrs) && !(role === "" && attrs.classes.includes("instructor"))) ||
    editor.isDestroyed ||
    editor.state.doc.nodeAt(pos) !== node
  )
    return;
  editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "pandocAttrs", formatAttrs(roleAttributes(attrs, role))));
}
