import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

type Session<Row> = { rows: Row[]; originalIds: string[] };

/** Dragging changes only a draft; confirming persists it, leaving the screen discards it. */
export function useReorderDraft<Row extends { syncId: string }>({ save, onSaved, onError }: {
  save: (rows: Row[]) => Promise<void>;
  onSaved: (rows: Row[]) => void;
  onError: (error: unknown) => void;
}) {
  const session = useRef<Session<Row> | null>(null);
  const pending = useRef(false);
  const [draftRows, setDraftRows] = useState<Row[] | null>(null);
  const [saving, setSaving] = useState(false);

  const cancel = useCallback(() => {
    session.current = null;
    setDraftRows(null);
  }, []);

  useFocusEffect(useCallback(() => () => cancel(), [cancel]));

  function begin(rows: Row[]) {
    if (pending.current || session.current) return;
    const draft = [...rows];
    session.current = { rows: draft, originalIds: rows.map(({ syncId }) => syncId) };
    setDraftRows(draft);
  }

  function move(from: number, to: number) {
    const current = session.current;
    if (!current || pending.current || from === to ||
      from < 0 || to < 0 || from >= current.rows.length || to >= current.rows.length) return;
    const rows = [...current.rows];
    rows.splice(to, 0, rows.splice(from, 1)[0]);
    session.current = { ...current, rows };
    setDraftRows(rows);
  }

  async function finish() {
    const current = session.current;
    if (!current || pending.current) return;
    if (current.rows.every(({ syncId }, index) => syncId === current.originalIds[index])) {
      cancel();
      return;
    }
    pending.current = true;
    setSaving(true);
    try {
      await save(current.rows);
      if (session.current === current) {
        onSaved(current.rows);
        cancel();
      }
    } catch (error) {
      if (session.current === current) onError(error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return { draftRows, saving, begin, move, finish, cancel };
}
