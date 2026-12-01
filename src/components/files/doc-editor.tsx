"use client";

import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Undo2,
} from "lucide-react";
import type { DocNode } from "@/lib/office";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import { EditorBar, SaveButton, useSave } from "./use-save";

/** A Word-style editor: a clean page with a formatting bar. Saves as a real .docx. */
export function DocEditor({
  id,
  html,
  readOnly,
}: {
  id: string;
  html: string;
  readOnly?: boolean;
}) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: false, underline: false })],
    content: html,
    editable: !readOnly,
    immediatelyRender: false,
    onUpdate: () => s.markDirty(),
    editorProps: {
      attributes: {
        class: "doc-prose min-h-[60vh] outline-none",
        "aria-label": "Document",
        "data-testid": "doc-editor",
      },
    },
  });
  // Round-trip through JSON: the editor's attrs objects aren't plain enough to send to a server action.
  const s = useSave(id, () => ({
    kind: "doc",
    doc: JSON.parse(
      JSON.stringify(editor?.getJSON() ?? { type: "doc" }),
    ) as DocNode,
  }));

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e && {
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        strike: e.isActive("strike"),
        code: e.isActive("code"),
        h1: e.isActive("heading", { level: 1 }),
        h2: e.isActive("heading", { level: 2 }),
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        quote: e.isActive("blockquote"),
        undo: e.can().undo(),
        redo: e.can().redo(),
      },
  });

  const chain = () => editor!.chain().focus();
  const T = ({
    on,
    label,
    run,
    children,
  }: {
    on?: boolean;
    label: string;
    run: () => void;
    children: React.ReactNode;
  }) => (
    <Toggle
      size="sm"
      pressed={!!on}
      onPressedChange={run}
      aria-label={label}
      title={label}
      disabled={!editor}
    >
      {children}
    </Toggle>
  );

  return (
    <div>
      {!readOnly && (
        <EditorBar right={<SaveButton {...s} />}>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Undo"
            disabled={!state?.undo}
            onClick={() => chain().undo().run()}
          >
            <Undo2 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Redo"
            disabled={!state?.redo}
            onClick={() => chain().redo().run()}
          >
            <Redo2 />
          </Button>
          <Separator orientation="vertical" className="mx-1 !h-5" />
          <T
            label="Heading 1"
            on={state?.h1}
            run={() => chain().toggleHeading({ level: 1 }).run()}
          >
            <Heading1 />
          </T>
          <T
            label="Heading 2"
            on={state?.h2}
            run={() => chain().toggleHeading({ level: 2 }).run()}
          >
            <Heading2 />
          </T>
          <Separator orientation="vertical" className="mx-1 !h-5" />
          <T
            label="Bold"
            on={state?.bold}
            run={() => chain().toggleBold().run()}
          >
            <Bold />
          </T>
          <T
            label="Italic"
            on={state?.italic}
            run={() => chain().toggleItalic().run()}
          >
            <Italic />
          </T>
          <T
            label="Strikethrough"
            on={state?.strike}
            run={() => chain().toggleStrike().run()}
          >
            <Strikethrough />
          </T>
          <T
            label="Code"
            on={state?.code}
            run={() => chain().toggleCode().run()}
          >
            <Code />
          </T>
          <Separator orientation="vertical" className="mx-1 !h-5" />
          <T
            label="Bulleted list"
            on={state?.bullet}
            run={() => chain().toggleBulletList().run()}
          >
            <List />
          </T>
          <T
            label="Numbered list"
            on={state?.ordered}
            run={() => chain().toggleOrderedList().run()}
          >
            <ListOrdered />
          </T>
          <T
            label="Quote"
            on={state?.quote}
            run={() => chain().toggleBlockquote().run()}
          >
            <Quote />
          </T>
          <T label="Divider" run={() => chain().setHorizontalRule().run()}>
            <Minus />
          </T>
        </EditorBar>
      )}
      <div className="px-2 py-6 sm:px-6 sm:py-10">
        <div className="bg-background mx-auto max-w-[816px] rounded-sm px-6 py-10 shadow-sm ring-1 ring-black/5 sm:px-16 sm:py-16">
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}
