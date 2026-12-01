"use client";

import { useState } from "react";
import { EditorBar, SaveButton, useSave } from "./use-save";

export function TextEditor({
  id,
  text: initial,
  readOnly,
}: {
  id: string;
  text: string;
  readOnly?: boolean;
}) {
  const [text, setText] = useState(initial);
  const s = useSave(id, () => ({ kind: "text", text }));
  return (
    <div>
      {!readOnly && <EditorBar right={<SaveButton {...s} />} />}
      <div className="px-2 py-6 sm:px-6">
        <textarea
          value={text}
          readOnly={readOnly}
          onChange={(e) => (setText(e.target.value), s.markDirty())}
          spellCheck={false}
          aria-label="File contents"
          data-testid="text-editor"
          className="bg-background mx-auto block min-h-[70vh] w-full max-w-[960px] resize-y rounded-sm p-6 font-mono text-sm leading-6 shadow-sm ring-1 ring-black/5 outline-none"
        />
      </div>
    </div>
  );
}
