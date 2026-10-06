import { useEffect, useState } from "react";
import { applyTextDiff } from "./text";
import { useCollabDoc } from "./useCollabDoc";

const TEXT_KEY = "note";

const STATUS_LABEL = {
  connecting: "Connecting…",
  synced: "Synced",
  unauthorized: "Not authorized",
  disconnected: "Disconnected, retrying…",
} as const;

interface SharedNoteProps {
  name: string;
  url: string;
}

export function SharedNote({ name, url }: SharedNoteProps) {
  const { doc, status } = useCollabDoc(name, url);
  const [value, setValue] = useState("");

  useEffect(() => {
    if (!doc) {
      setValue("");
      return;
    }
    const text = doc.getText(TEXT_KEY);
    const sync = () => setValue(text.toString());
    sync();
    text.observe(sync);
    return () => text.unobserve(sync);
  }, [doc]);

  return (
    <section>
      <h2>Shared note</h2>
      <p aria-live="polite">Status: {STATUS_LABEL[status]}</p>
      <textarea
        aria-label="Shared note"
        rows={8}
        cols={60}
        value={value}
        disabled={!doc || status === "unauthorized"}
        onChange={(event) => {
          if (doc) {
            applyTextDiff(doc.getText(TEXT_KEY), event.target.value);
          }
        }}
      />
    </section>
  );
}
