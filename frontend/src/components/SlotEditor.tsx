"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import {
  fetchLayout,
  fetchSnapshotUrl,
  LayoutValidationError,
  saveLayout,
} from "@/lib/api";
import type { Layout, LayoutSlot } from "@/lib/types";

interface SlotEditorProps {
  onClose: () => void;
  onSaved: () => Promise<void>;
}

function nextSlotId(slots: LayoutSlot[]): string {
  let number = 1;
  while (
    slots.some(
      (slot) => slot.slot_id === `S${String(number).padStart(2, "0")}`,
    )
  ) {
    number += 1;
  }
  return `S${String(number).padStart(2, "0")}`;
}

export default function SlotEditor({ onClose, onSaved }: SlotEditorProps) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [slots, setSlots] = useState<LayoutSlot[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState("");
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [currentPoints, setCurrentPoints] = useState<[number, number][]>([]);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    void fetchLayout()
      .then((result) => {
        if (!active) return;
        setLayout(result);
        setSlots(
          result.slots.map((slot) => ({
            slot_id: slot.slot_id,
            points: slot.points.map(([x, y]) => [x, y]),
          })),
        );
        setSnapshotUrl(fetchSnapshotUrl());
      })
      .catch((reason: unknown) => {
        if (active) {
          setLoadError(
            reason instanceof Error ? reason.message : "Could not load the layout.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !layout) return;

    canvas.width = layout.frame.width;
    canvas.height = layout.frame.height;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.lineWidth = Math.max(2, layout.frame.width / 640);
    context.font = `bold ${Math.max(14, layout.frame.width / 64)}px Arial`;

    for (const slot of slots) {
      if (slot.slot_id === editingSlotId || slot.points.length < 3) continue;
      context.beginPath();
      slot.points.forEach(([x, y], index) => {
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.closePath();
      context.fillStyle =
        slot.slot_id === selectedSlotId
          ? "rgba(255, 191, 71, 0.18)"
          : "rgba(32, 199, 131, 0.16)";
      context.strokeStyle =
        slot.slot_id === selectedSlotId ? "#ffbf47" : "#20c783";
      context.fill();
      context.stroke();
      const center = slot.points.reduce(
        (sum, [x, y]) => ({ x: sum.x + x / slot.points.length, y: sum.y + y / slot.points.length }),
        { x: 0, y: 0 },
      );
      context.fillStyle = "#ffffff";
      context.fillText(slot.slot_id, center.x, center.y);
    }

    if (currentPoints.length > 0) {
      context.beginPath();
      currentPoints.forEach(([x, y], index) => {
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      if (currentPoints.length >= 3) context.closePath();
      context.fillStyle = "rgba(255, 191, 71, 0.2)";
      context.strokeStyle = "#ffbf47";
      context.fill();
      context.stroke();
      for (const [x, y] of currentPoints) {
        context.beginPath();
        context.arc(x, y, Math.max(4, layout.frame.width / 160), 0, Math.PI * 2);
        context.fillStyle = "#ffffff";
        context.fill();
      }
    }
  }, [currentPoints, editingSlotId, layout, selectedSlotId, slots]);

  const reloadSnapshot = useCallback(() => {
    try {
      setSnapshotUrl(fetchSnapshotUrl());
      setLoadError(null);
    } catch (reason: unknown) {
      setLoadError(
        reason instanceof Error ? reason.message : "Could not reload the snapshot.",
      );
    }
  }, []);

  const closePolygon = () => {
    if (currentPoints.length === 0) return;
    if (currentPoints.length < 3) {
      setSaveError("A slot needs at least 3 points before it can be closed.");
      return;
    }
    const slotId = editingSlotId ?? nextSlotId(slots);
    const updatedSlot: LayoutSlot = {
      slot_id: slotId,
      points: currentPoints,
    };
    setSlots((current) => {
      const index = current.findIndex((slot) => slot.slot_id === slotId);
      if (index < 0) return [...current, updatedSlot];
      return current.map((slot) => (slot.slot_id === slotId ? updatedSlot : slot));
    });
    setSelectedSlotId(slotId);
    setEditingSlotId(null);
    setCurrentPoints([]);
    setSaveError(null);
  };

  const addCanvasPoint = (event: MouseEvent<HTMLCanvasElement>) => {
    if (!layout) return;
    if (event.detail > 1) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(
        layout.frame.width - 1,
        Math.round(((event.clientX - bounds.left) / bounds.width) * layout.frame.width),
      ),
    );
    const y = Math.max(
      0,
      Math.min(
        layout.frame.height - 1,
        Math.round(((event.clientY - bounds.top) / bounds.height) * layout.frame.height),
      ),
    );
    setCurrentPoints((current) => [...current, [x, y]]);
    setSaveError(null);
    setSavedMessage(null);
  };

  const undo = () => {
    if (currentPoints.length > 0) {
      setCurrentPoints((current) => current.slice(0, -1));
      return;
    }
    if (editingSlotId) {
      setEditingSlotId(null);
      setSelectedSlotId(editingSlotId);
      return;
    }
    setSlots((current) => current.slice(0, -1));
  };

  const clearAll = () => {
    if (!window.confirm("Clear all parking slots from this layout?")) return;
    setSlots([]);
    setSelectedSlotId("");
    setEditingSlotId(null);
    setCurrentPoints([]);
    setValidationErrors([]);
    setSaveError(null);
    setSavedMessage(null);
  };

  const redrawSelected = () => {
    const selected = slots.find((slot) => slot.slot_id === selectedSlotId);
    if (!selected) return;
    setEditingSlotId(selected.slot_id);
    setCurrentPoints(selected.points.map(([x, y]) => [x, y]));
    setSaveError(null);
    setSavedMessage(null);
  };

  const deleteSelected = () => {
    if (!selectedSlotId) return;
    setSlots((current) =>
      current.filter((slot) => slot.slot_id !== selectedSlotId),
    );
    if (editingSlotId === selectedSlotId) {
      setEditingSlotId(null);
      setCurrentPoints([]);
    }
    setSelectedSlotId("");
    setSavedMessage(null);
  };

  const save = async () => {
    if (!layout) return;
    setValidationErrors([]);
    setSaveError(null);
    setSavedMessage(null);
    if (token.trim() === "") {
      setSaveError("Enter the admin token to save this layout.");
      return;
    }
    if (currentPoints.length > 0) {
      setValidationErrors(["Close the current polygon before saving."]);
      return;
    }

    setSaving(true);
    try {
      const result = await saveLayout(
        {
          frame_width: layout.frame.width,
          frame_height: layout.frame.height,
          slots,
        },
        token,
      );
      setSavedMessage(
        result.db_saved
          ? `Saved as version ${result.version}.`
          : `Saved as version ${result.version}. MongoDB is unavailable; the JSON layout was saved.`,
      );
      await onSaved();
    } catch (reason: unknown) {
      if (reason instanceof LayoutValidationError) {
        setValidationErrors(reason.errors);
      } else {
        setSaveError(
          reason instanceof Error ? reason.message : "Could not save the layout.",
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const selectedSlot = slots.find((slot) => slot.slot_id === selectedSlotId);

  return (
    <div className="slot-editor-backdrop">
      <section
        className="slot-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="slot-editor-heading"
      >
        <header className="slot-editor-header">
          <div>
            <p className="eyebrow">Parking layout</p>
            <h2 id="slot-editor-heading">Configure slots</h2>
          </div>
          <button className="button-secondary" type="button" onClick={onClose}>
            Cancel
          </button>
        </header>

        {loadError && <p className="error-text" role="alert">{loadError}</p>}
        {!layout ? (
          <p className="empty-state">Loading layout and camera snapshot...</p>
        ) : (
          <>
            <div className="slot-editor-workspace">
              <div>
                <p className="subtle-text">
                  Click to add points. Double-click, right-click, or use Close polygon to finish.
                </p>
                <div
                  className="slot-editor-stage"
                  style={{
                    aspectRatio: `${layout.frame.width} / ${layout.frame.height}`,
                  }}
                >
                  {snapshotUrl && (
                    <img
                      className="slot-editor-image"
                      src={snapshotUrl}
                      alt="Current camera frame for slot configuration"
                      onError={() =>
                        setLoadError("Could not load the camera snapshot.")
                      }
                    />
                  )}
                  <canvas
                    ref={canvasRef}
                    className="slot-editor-canvas"
                    aria-label="Parking slot drawing canvas"
                    onClick={addCanvasPoint}
                    onDoubleClick={closePolygon}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      closePolygon();
                    }}
                  />
                </div>
              </div>

              <aside className="slot-editor-controls">
                <label className="editor-label" htmlFor="selected-slot">
                  Existing slots
                </label>
                <select
                  id="selected-slot"
                  value={selectedSlotId}
                  onChange={(event) => setSelectedSlotId(event.target.value)}
                >
                  <option value="">Select a slot</option>
                  {slots.map((slot) => (
                    <option key={slot.slot_id} value={slot.slot_id}>
                      {slot.slot_id}
                    </option>
                  ))}
                </select>
                <div className="editor-button-row">
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={!selectedSlot}
                    onClick={redrawSelected}
                  >
                    Redraw selected
                  </button>
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={!selectedSlot}
                    onClick={deleteSelected}
                  >
                    Delete selected
                  </button>
                </div>
                <p className="subtle-text">
                  {editingSlotId
                    ? `Redrawing ${editingSlotId}. Finish to replace it.`
                    : `Current polygon: ${currentPoints.length} points`}
                </p>
                <div className="editor-button-row">
                  <button
                    className="button-secondary"
                    type="button"
                    onClick={undo}
                  >
                    Undo
                  </button>
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={currentPoints.length === 0}
                    onClick={closePolygon}
                  >
                    Close polygon
                  </button>
                </div>
                <div className="editor-button-row">
                  <button
                    className="button-secondary"
                    type="button"
                    onClick={clearAll}
                  >
                    Clear all
                  </button>
                  <button
                    className="button-secondary"
                    type="button"
                    onClick={reloadSnapshot}
                  >
                    Reload snapshot
                  </button>
                </div>
                <label className="editor-label" htmlFor="slot-admin-token">
                  Admin token
                </label>
                <input
                  id="slot-admin-token"
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                />
              </aside>
            </div>

            {validationErrors.length > 0 && (
              <ul className="error-text slot-validation-errors" role="alert">
                {validationErrors.map((error, index) => (
                  <li key={`${error}-${index}`}>{error}</li>
                ))}
              </ul>
            )}
            {saveError && <p className="error-text" role="alert">{saveError}</p>}
            {savedMessage && (
              <p className="success-text" role="status">{savedMessage}</p>
            )}
            <footer className="slot-editor-footer">
              <span className="subtle-text">{slots.length} slots</span>
              <button type="button" disabled={saving} onClick={() => void save()}>
                {saving ? "Saving..." : "Save layout"}
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
