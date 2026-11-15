import { useId, useLayoutEffect, useRef, useState } from "react";
import type { Account } from "../api";
import { COLORS } from "../colors";
import { ReviewIcon } from "./ReviewIcon";

export function ReviewAccountPicker({
  accounts,
  account,
  disabled,
  onSelect,
  onCreate,
  onManage,
}: {
  accounts: Account[];
  account: Account | undefined;
  disabled: boolean;
  onSelect: (account: Account) => void;
  onCreate: (name: string) => void;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const menuId = useId();
  const search = query.trim();
  const searchKey = search.toLowerCase();
  const matches = accounts.filter((item) =>
    item.name.toLowerCase().includes(searchKey),
  );
  const canCreate =
    (search !== "" || accounts.length === 0) &&
    !accounts.some((item) => item.name.toLowerCase() === searchKey);
  const manageIndex = matches.length + Number(canCreate);
  const expanded = open && !disabled;

  useLayoutEffect(() => {
    const list = menu.current;
    const control = input.current?.parentElement;
    if (!list || !control) return;
    const bounds = list
      .closest(".review-editing .review-fields")
      ?.getBoundingClientRect();
    const field = control.getBoundingClientRect();
    const height = list.offsetHeight;
    const top = bounds?.top ?? 8;
    const bottom = bounds?.bottom ?? window.innerHeight - 8;
    const fitsBelow = field.bottom + 6 + height <= bottom;
    const fitsAbove = field.top - 6 - height >= top;
    list.classList.toggle("review-account-options-up", !fitsBelow && fitsAbove);
    if (bounds && !fitsBelow && !fitsAbove)
      list.scrollIntoView({ block: "nearest" });
  }, [expanded, manageIndex]);

  function close() {
    setOpen(false);
    setQuery("");
    setActive(0);
  }

  function select(index: number) {
    const item = matches[index];
    close();
    if (item) onSelect(item);
    else if (index === manageIndex) onManage();
    else if (canCreate && index === matches.length) onCreate(search);
  }

  return (
    <div
      className="review-account"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <label className="review-field-tab" htmlFor={inputId}>
        Account name
      </label>
      <div
        className="review-account-control"
        onMouseDown={(event) => {
          if (disabled) return;
          if (
            event.target === input.current ||
            event.target === event.currentTarget ||
            (event.target as HTMLElement).classList.contains(
              "review-account-swatch",
            )
          ) {
            event.preventDefault();
            input.current?.focus({ preventScroll: true });
            setOpen(true);
          }
        }}
      >
        {account && (
          <span
            className="review-account-swatch"
            style={{ background: COLORS[account.color]?.hex }}
          />
        )}
        <input
          ref={input}
          id={inputId}
          role="combobox"
          aria-expanded={expanded}
          aria-autocomplete="list"
          aria-controls={expanded ? menuId : undefined}
          aria-activedescendant={expanded ? `${menuId}-${active}` : undefined}
          autoComplete="off"
          disabled={disabled}
          placeholder={account?.name ?? "Select account"}
          value={expanded ? query : (account?.name ?? "")}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (
              event.key === "ArrowDown" ||
              (event.key === "ArrowUp" && expanded)
            ) {
              event.preventDefault();
              if (expanded) {
                const count = manageIndex + 1;
                const step = event.key === "ArrowDown" ? 1 : -1;
                const next = (active + step + count) % count;
                setActive(next);
                document
                  .getElementById(`${menuId}-${next}`)
                  ?.scrollIntoView({ block: "nearest" });
              }
              setOpen(true);
            } else if (
              event.key === "Enter" &&
              expanded &&
              !(event.metaKey || event.ctrlKey)
            ) {
              event.preventDefault();
              event.stopPropagation();
              select(active);
            } else if (event.key === "Escape" && expanded) {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "Tab") {
              close();
            }
          }}
        />
        <button
          type="button"
          className="review-account-toggle"
          aria-label="Show accounts"
          aria-expanded={expanded}
          tabIndex={-1}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (expanded) close();
            else {
              input.current?.focus({ preventScroll: true });
              setOpen(true);
            }
          }}
        >
          <ReviewIcon name="chevron" />
        </button>
      </div>
      {expanded && (
        <div
          ref={menu}
          className="review-account-options"
          id={menuId}
          aria-label="Accounts"
          role="listbox"
          onMouseDown={(event) => event.preventDefault()}
        >
          {matches.map((item, index) => (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              key={item.id}
              id={`${menuId}-${index}`}
              aria-selected={item.id === account?.id}
              data-active={active === index}
              onMouseMove={() => setActive(index)}
              onClick={() => select(index)}
            >
              <span
                className="review-account-swatch"
                style={{ background: COLORS[item.color]?.hex }}
              />
              <span className="review-account-option-name">{item.name}</span>
            </button>
          ))}
          {canCreate && (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              id={`${menuId}-${matches.length}`}
              aria-selected={false}
              className="review-account-create"
              data-active={active === matches.length}
              onMouseMove={() => setActive(matches.length)}
              onClick={() => select(matches.length)}
            >
              <span className="review-account-plus" aria-hidden="true">
                +
              </span>
              <span className="review-account-option-name">
                {search ? `Add new account “${search}”` : "Add new account"}
              </span>
            </button>
          )}
          <button
            type="button"
            role="option"
            tabIndex={-1}
            id={`${menuId}-${manageIndex}`}
            aria-selected={false}
            className="review-account-manage"
            data-active={active === manageIndex}
            onMouseMove={() => setActive(manageIndex)}
            onClick={() => select(manageIndex)}
          >
            <span className="review-account-gear">
              <ReviewIcon name="manage" />
            </span>
            <span className="review-account-option-name">Manage accounts</span>
          </button>
        </div>
      )}
    </div>
  );
}
