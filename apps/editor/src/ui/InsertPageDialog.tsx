import { useState, type FormEvent, type ReactNode } from "react";
import type { BlankPageSizes } from "../model/index.js";
import type { BlankPageChoice } from "../state/blank-page-actions.js";
import { Modal } from "./Modal.js";

/** One question with its answers as radio buttons. */
function Choice<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange(value: T): void;
}) {
  return (
    <fieldset className="choice">
      <legend className="modal-label">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="choice-option">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            data-autofocus={
              name === "color" && option.value === value ? true : undefined
            }
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

/** Asks for the color, place and size of a blank page. */
export function InsertPageDialog({
  viewNumber,
  sizesFor,
  onInsert,
  onCancel,
}: {
  /** The selected view, counted from 1. */
  viewNumber: number;
  /** The sizes on offer on that side of the view. */
  sizesFor(side: BlankPageChoice["side"]): BlankPageSizes | null;
  onInsert(choice: BlankPageChoice): void;
  onCancel(): void;
}) {
  const [color, setColor] = useState<BlankPageChoice["color"]>("white");
  const [side, setSide] = useState<BlankPageChoice["side"]>("after");
  const [size, setSize] = useState<BlankPageChoice["size"]>("single");
  const sizes = sizesFor(side);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (sizes) onInsert({ color, side, size });
  }

  const sizeLabel = (name: string, kind: BlankPageChoice["size"]) => (
    <span>
      {name}{" "}
      {sizes && (
        <span className="choice-detail">
          {sizes[kind].width} × {sizes[kind].height} pixels
        </span>
      )}
    </span>
  );

  return (
    <Modal title="Insert blank page" onCancel={onCancel} returnFocus>
      <form onSubmit={submit}>
        <Choice<BlankPageChoice["color"]>
          legend="Color"
          name="color"
          value={color}
          options={[
            { value: "white", label: "White" },
            { value: "black", label: "Black" },
          ]}
          onChange={setColor}
        />
        <Choice<BlankPageChoice["side"]>
          legend="Position"
          name="side"
          value={side}
          options={[
            { value: "before", label: `Before view ${viewNumber}` },
            { value: "after", label: `After view ${viewNumber}` },
          ]}
          onChange={setSide}
        />
        <Choice<BlankPageChoice["size"]>
          legend="Size"
          name="size"
          value={size}
          options={[
            { value: "single", label: sizeLabel("Single page", "single") },
            { value: "wide", label: sizeLabel("Wide page", "wide") },
          ]}
          onChange={setSize}
        />
        <div className="modal-actions">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="button button-primary">
            Insert page
          </button>
        </div>
      </form>
    </Modal>
  );
}
