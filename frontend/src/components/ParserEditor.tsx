import { useEffect, useId, useRef, useState } from "react";
import {
  fieldNames,
  fields,
  type Field,
  type Parameter,
  type Parsers,
  type Rule,
} from "../review";

const parameterLabels: Record<string, string> = {
  NUMBER: "Number",
  CURRENCY_CODE: "Currency code",
  DATE: "Date & time",
  TIME: "Time",
  "*": "Text",
};

function TagField({
  field,
  rule,
  parameters,
  onChange,
}: {
  field: Field;
  rule: Rule | null;
  parameters: Parameter[];
  onChange: (rule: Rule) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (field === "transaction_date")
      input.current?.focus({ preventScroll: true });
  }, [field]);
  const label = fields[field];
  const selected = rule?.rule === "extracted" ? rule.parameter_indices : [];
  const fixed = rule?.rule === "constant" ? rule.constant_value : null;
  const text = query.trim();
  const matches = parameters.filter((parameter) =>
    (parameter.value ?? "").toLowerCase().includes(text.toLowerCase()),
  );
  const optionCount = matches.length + Number(Boolean(text));
  const changeActive = (index: number) => {
    setActive(index);
    document
      .getElementById(`${menuId}-${index}`)
      ?.scrollIntoView({ block: "nearest" });
  };
  const close = () => {
    setOpen(false);
    setQuery("");
    setActive(0);
  };
  const toggle = (index: number) => {
    const next = selected.includes(index)
      ? selected.filter((value) => value !== index)
      : [...selected, index];
    onChange(
      next.length
        ? { rule: "extracted", parameter_indices: next }
        : { rule: "missing" },
    );
  };
  const pick = (index: number) => {
    const match = matches[index];
    if (match) toggle(match.index);
    else if (text) onChange({ rule: "constant", constant_value: text });
    close();
  };
  return (
    <div
      className="review-tag-field"
      data-field={field}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <span className="review-field-tab">{label}</span>
      <div className="review-tag-control">
        <div className="review-tag-values">
          {selected.map((index) => {
            const parameter = parameters.find((item) => item.index === index);
            return (
              <button
                key={index}
                type="button"
                className="review-chip"
                aria-label={`Remove value ${index + 1} from ${label}`}
                onClick={() => toggle(index)}
              >
                <span>
                  {parameter?.value ??
                    parameter?.mask_name ??
                    `Value ${index + 1}`}
                </span>
                <span aria-hidden="true">×</span>
              </button>
            );
          })}
          {fixed !== null && (
            <button
              type="button"
              className="review-chip review-fixed-chip"
              aria-label={`Remove fixed value from ${label}`}
              onClick={() => onChange({ rule: "missing" })}
            >
              <span>{fixed}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          <input
            ref={input}
            className="review-tag-input"
            role="combobox"
            aria-label={label}
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              open && optionCount ? `${menuId}-${active}` : undefined
            }
            autoComplete="off"
            value={query}
            placeholder={
              selected.length || fixed !== null
                ? ""
                : field === "description"
                  ? "Add if this template has one"
                  : "Search for a field"
            }
            onClick={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setOpen(true);
                if (open && optionCount) {
                  const direction = event.key === "ArrowDown" ? 1 : -1;
                  changeActive(
                    (active + direction + optionCount) % optionCount,
                  );
                }
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (open && optionCount) pick(active);
                else setOpen(true);
              } else if (event.key === "Escape" && open) {
                event.stopPropagation();
                close();
              } else if (event.key === "Backspace" && !query) {
                const last = selected.at(-1);
                if (last !== undefined) toggle(last);
                else if (fixed !== null) onChange({ rule: "missing" });
              }
            }}
          />
        </div>
        <button
          type="button"
          className="review-picker-toggle"
          aria-label={`Choose values for ${label}`}
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) close();
            else {
              input.current?.focus();
              setOpen(true);
            }
          }}
        >
          <span aria-hidden="true" />
        </button>
        {open && (
          <div
            className="review-value-options"
            id={menuId}
            role="listbox"
            aria-label={label}
            aria-multiselectable="true"
            onMouseDown={(event) => event.preventDefault()}
          >
            {matches.map(({ index, value, mask_name }, position) => (
              <button
                key={index}
                id={`${menuId}-${position}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={selected.includes(index)}
                data-active={active === position}
                onMouseEnter={() => setActive(position)}
                onClick={() => pick(position)}
              >
                <span>{value ?? `Value ${index + 1}`}</span>
                <small>{parameterLabels[mask_name] ?? mask_name}</small>
              </button>
            ))}
            {text && (
              <button
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected="false"
                id={`${menuId}-${matches.length}`}
                data-active={active === matches.length}
                onMouseEnter={() => setActive(matches.length)}
                onClick={() => pick(matches.length)}
              >
                Add “{text}” as a fixed value
              </button>
            )}
            {!optionCount && (
              <div className="review-picker-empty">
                Type to add a fixed value
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ParserEditor({
  parsers,
  parameters,
  disabled,
  onChange,
}: {
  parsers: Parsers;
  parameters: Parameter[];
  disabled: boolean;
  onChange: (rules: Parsers) => void;
}) {
  const direction = parsers.is_credit;
  return (
    <fieldset
      className="review-editor"
      disabled={disabled}
      aria-label="Edit tags for this template"
    >
      <div
        className="review-direction"
        role="group"
        aria-label="Transaction direction"
      >
        {[
          ["false", "Debit"],
          ["true", "Credit"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={
              direction?.rule === "constant" &&
              direction.constant_value === value
            }
            onClick={() =>
              onChange({
                ...parsers,
                is_credit: { rule: "constant", constant_value: value },
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {fieldNames
        .filter((field) => field !== "is_credit")
        .map((field) => (
          <TagField
            key={field}
            field={field}
            rule={parsers[field]}
            parameters={parameters}
            onChange={(rule) => onChange({ ...parsers, [field]: rule })}
          />
        ))}
      {direction?.rule !== "constant" && (
        <TagField
          field="is_credit"
          rule={direction}
          parameters={parameters}
          onChange={(rule) => onChange({ ...parsers, is_credit: rule })}
        />
      )}
    </fieldset>
  );
}
