import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listAccounts } from "../api";
import { COLORS } from "../colors";
import {
  approveParsers,
  assignAccount,
  classify,
  emailPage,
  fieldNames,
  fields,
  generationJob,
  loadEmail,
  loadParsers,
  loadReviewQueue,
  resolve,
  saveParsers,
  startGeneration,
  transactionCardDate,
  type Email,
  type Field,
  type Parameter,
  type Parsers,
  type Template,
} from "../review";
import { message, modKey, reduced } from "../ui";
import { KeyHint } from "./KeyHint";
import { ReviewIcon } from "./ReviewIcon";
import { ReviewAccountPicker } from "./ReviewAccountPicker";
import { AccountSetup } from "./AccountSetup";
import { ParserEditor } from "./ParserEditor";
import clip from "../assets/review-clip.png";

const titleFocus = (node: HTMLHeadingElement | null) =>
  node?.focus({ preventScroll: true });
const currencyAliases: Record<string, string> = {
  "₹": "INR",
  RS: "INR",
  "RS.": "INR",
};
const amountFormat = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const showAccountSheet = (node: HTMLDialogElement | null) => {
  if (node && !node.open) node.showModal();
};

function EmailBody({
  email,
  parsers,
  parameters,
  editing,
}: {
  email: Email;
  parsers: Parsers | undefined;
  parameters: Parameter[];
  editing: boolean;
}) {
  const [tagged, setTagged] = useState<number | null>(null);
  const activeTag = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();

  useLayoutEffect(() => {
    const tooltip = activeTag.current;
    const body = tooltip?.closest(".review-email-body");
    if (!tooltip || !body) return;
    tooltip.classList.remove("review-field-tooltip-right");
    if (
      tooltip.getBoundingClientRect().right >
      body.getBoundingClientRect().right - 8
    )
      tooltip.classList.add("review-field-tooltip-right");
  }, [tagged, parsers]);

  // Map repeated values in template order when every occurrence is accounted for.
  const highlights = parameters
    .flatMap(({ index, value }) => {
      if (!value) return [];
      const occurrences: number[] = [];
      for (
        let offset = email.body.indexOf(value);
        offset !== -1;
        offset = email.body.indexOf(value, offset + value.length)
      ) {
        occurrences.push(offset);
      }
      const matchingParameters = parameters.filter(
        (parameter) => parameter.value === value,
      );
      if (occurrences.length !== matchingParameters.length) return [];
      const start =
        occurrences[
          matchingParameters.findIndex((parameter) => parameter.index === index)
        ];
      const matched = fieldNames.filter((field) => {
        const rule = parsers?.[field];
        return (
          rule?.rule === "extracted" && rule.parameter_indices.includes(index)
        );
      });
      return matched.length || editing ? [{ start, value, matched }] : [];
    })
    .sort((a, b) => a.start - b.start || b.value.length - a.value.length);
  const isMoneyField = (field: Field) =>
    field === "amount" || field === "currency_code";
  const moneyAnchor = highlights.find(({ matched }) =>
    matched.some(isMoneyField),
  );
  let cursor = 0;
  const parts: ReactNode[] = [];
  for (const { start, value, matched } of highlights) {
    if (start < cursor) continue;
    const anchor = matched.some(isMoneyField)
      ? (moneyAnchor?.start ?? start)
      : start;
    const label =
      [
        ...new Set(
          matched.map((field) =>
            isMoneyField(field) ? fields.amount : fields[field],
          ),
        ),
      ].join(", ") || "Not assigned";
    parts.push(
      email.body.slice(cursor, start),
      <mark
        key={start}
        data-field={matched[0]}
        data-tagged={tagged === start}
        tabIndex={0}
        aria-describedby={`${tooltipId}-${anchor}`}
        onMouseEnter={() => setTagged(anchor)}
        onMouseLeave={() => setTagged(null)}
        onFocus={() => setTagged(anchor)}
        onBlur={() => setTagged(null)}
      >
        {value}
        {start === anchor && (
          <span
            className="review-field-tooltip"
            id={`${tooltipId}-${start}`}
            ref={tagged === start ? activeTag : undefined}
            role="tooltip"
          >
            {label}
          </span>
        )}
      </mark>,
    );
    cursor = start + value.length;
  }
  return (
    <div className="review-email-body">
      {parts}
      {email.body.slice(cursor)}
    </div>
  );
}

function ReviewTemplate({
  initial,
  index,
  total,
  onNext,
  onBack,
  onNotice,
}: {
  initial: Template;
  index: number;
  total: number;
  onNext: () => void;
  onBack: () => void;
  onNotice: (text: string) => void;
}) {
  const client = useQueryClient();
  const [template, setTemplate] = useState(initial);
  const [emailIndex, setEmailIndex] = useState(0);
  const [pageDirection, setPageDirection] = useState(1);
  const paper = useRef<HTMLElement>(null);
  const card = useRef<HTMLElement>(null);
  const [accountId, setAccountId] = useState(
    initial.account_id?.toString() ?? "",
  );
  const [accountSheet, setAccountSheet] = useState<
    { mode: "create"; name: string } | { mode: "manage" } | null
  >(null);
  const [draft, setDraft] = useState<Parsers | null>(null);
  const [error, setError] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const alert = template.is_transaction_alert === true;

  const firstPage = useQuery({
    queryKey: ["review-emails", template.id, 1],
    queryFn: ({ signal }) => emailPage(template.id, 1, signal),
  });
  const pageSize = firstPage.data?.page_size ?? 1;
  const page = Math.floor(emailIndex / pageSize) + 1;
  const laterPage = useQuery({
    queryKey: ["review-emails", template.id, page],
    queryFn: ({ signal }) => emailPage(template.id, page, signal),
    enabled: page > 1,
  });
  const currentPage = page === 1 ? firstPage : laterPage;
  const emailId = currentPage.data?.items[emailIndex % pageSize]?.id;
  const email = useQuery({
    queryKey: ["review-email", emailId],
    queryFn: ({ signal }) => loadEmail(emailId!, signal),
    enabled: emailId !== undefined,
  });
  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: ({ signal }) => listAccounts(signal),
    enabled: alert,
  });
  const job = useQuery({
    queryKey: ["review-generation", jobId],
    queryFn: ({ signal }) => generationJob(jobId!, signal),
    enabled: jobId !== null,
    refetchOnWindowFocus: false,
    refetchInterval: ({ state }) =>
      state.status !== "error" &&
      (!state.data ||
        ["queued", "running", "retrying"].includes(state.data.status))
        ? 2000
        : false,
  });
  const generationStatus = job.data?.status;
  const generated = generationStatus === "succeeded";
  const generationFailed =
    generationStatus === "failed" || generationStatus === "superseded";
  const generating = jobId !== null && !generated && !generationFailed;
  const parserKey = ["review-parsers", template.id, generated ? jobId : null];
  const parserQuery = useQuery({
    queryKey: parserKey,
    queryFn: ({ signal }) => loadParsers(template.id, signal),
    enabled: alert,
  });
  const snapshot = parserQuery.data;
  const parsers = draft ?? snapshot?.parsers;
  const parameters = email.data?.representation?.extracted_parameters ?? [];
  const editorParameters = parameters.length
    ? parameters
    : (snapshot?.parameters ?? []);
  const account = accounts.data?.find((item) => String(item.id) === accountId);
  const action = useMutation({
    mutationFn: async (
      kind: "classify" | "reject" | "generate" | "save" | "approve",
    ) => {
      if (kind === "reject") {
        await classify(template.id, false);
        onNext();
      } else if (kind === "classify" || kind === "generate") {
        if (kind === "classify") setTemplate(await classify(template.id, true));
        const result = await startGeneration(template.id);
        setJobId(result.job_id);
      } else if (kind === "save") {
        const result = await saveParsers(template.id, draft!);
        client.setQueryData(parserKey, result);
        setDraft(null);
      } else {
        if (!account)
          throw new Error("Select an account before approving this template.");
        if (snapshot?.field_parser_status !== "approved") {
          const result = await approveParsers(template.id);
          client.setQueryData(parserKey, result);
        }
        if (account.id !== template.account_id)
          await assignAccount(template.id, account.id);
        onNext();
      }
    },
    onError: (failure) => setError(message(failure)),
  });
  const busy = action.isPending || generating;
  const emailCount = firstPage.data?.total ?? 0;
  const canApprove =
    !!snapshot && fieldNames.every((field) => snapshot.parsers[field] !== null);
  const canSave =
    draft &&
    fieldNames.every((field) => {
      const rule = draft[field];
      return (
        rule &&
        (rule.rule === "extracted"
          ? rule.parameter_indices.length > 0
          : rule.rule === "constant"
            ? rule.constant_value.trim().length > 0
            : true)
      );
    });

  function changeEmail(next: number) {
    if (next < 0 || next >= emailCount) return;
    const direction = next > emailIndex ? 1 : -1;
    if (!reduced() && email.data) {
      const oldPaper = paper.current;
      const oldCard = card.current;
      if (direction > 0 && oldPaper) {
        const outgoing = oldPaper.cloneNode(true) as HTMLElement;
        outgoing.inert = true;
        outgoing.setAttribute("aria-hidden", "true");
        outgoing.classList.add("review-paper-outgoing");
        oldPaper.after(outgoing);
        void outgoing
          .animate(
            [
              { transform: "none" },
              { transform: "translateX(calc(-100% - 20px))" },
            ],
            { duration: 560, easing: "cubic-bezier(.3,.7,.2,1)" },
          )
          .finished.then(
            () => outgoing.remove(),
            () => outgoing.remove(),
          );
        outgoing
          .querySelectorAll("header, .review-email-body")
          .forEach((element) =>
            element.animate([{ opacity: 1 }, { opacity: 0.28 }], {
              duration: 500,
              fill: "forwards",
            }),
          );
      }
      if (oldCard) {
        const overlay = document.createElement("div");
        overlay.className = "review-card-wipe";
        overlay.inert = true;
        overlay.setAttribute("aria-hidden", "true");
        overlay.append(
          ...Array.from(oldCard.children, (child) => child.cloneNode(true)),
        );
        oldCard.after(overlay);
        const wipe = direction > 0 ? "inset(0 100% 0 0)" : "inset(0 0 0 100%)";
        void overlay
          .animate([{ clipPath: "inset(0)" }, { clipPath: wipe }], {
            duration: 480,
            delay: 60,
            easing: "cubic-bezier(.65,0,.35,1)",
            fill: "both",
          })
          .finished.then(
            () => overlay.remove(),
            () => overlay.remove(),
          );
      }
    }
    setPageDirection(direction);
    setEmailIndex(next);
  }

  const heading = alert
    ? "Does this transaction look right?"
    : "Is this a transaction email?";
  const field = (name: Field) =>
    parsers ? resolve(parsers[name], parameters) : null;
  const amount = field("amount");
  const direction = field("is_credit")?.trim().toLowerCase();
  const currency = field("currency_code")?.trim().toUpperCase() ?? "";
  const numericAmount = amount?.trim().replaceAll(",", "");
  const formattedAmount =
    numericAmount && /^-?\d+(?:\.\d+)?$/.test(numericAmount)
      ? amountFormat.format(Math.abs(Number(numericAmount)))
      : amount;
  const description = field("description");
  const dateRule = parsers?.transaction_date;
  const receivedAt =
    dateRule?.rule === "extracted" &&
    dateRule.parameter_indices.length === 1 &&
    parameters.some(
      (parameter) =>
        parameter.index === dateRule.parameter_indices[0] &&
        parameter.mask_name === "DATE",
    )
      ? email.data?.received_at
      : undefined;
  const failedQuery = [
    currentPage,
    email,
    ...(alert ? [accounts, parserQuery, job] : []),
  ].find((query) => query.isError);

  return (
    <section
      className="review"
      data-entry={index === 0 ? "first" : "next"}
      aria-labelledby="review-title"
    >
      <header>
        <p className="review-progress">
          You’ve reviewed {index} of {total} templates so far
        </p>
        <h1 key={heading} id="review-title" tabIndex={-1} ref={titleFocus}>
          {heading}
        </h1>
      </header>
      <div className="review-grid">
        <div
          className="review-clipboard"
          data-stack={Math.min(2, emailCount - emailIndex - 1)}
        >
          <img className="review-clip" src={clip} alt="" />
          <div className="review-stage" data-direction={pageDirection}>
            <article
              ref={paper}
              data-scanning={generating && !job.isError}
              key={email.data?.id ?? "loading"}
              className={`review-paper${emailIndex !== 0 || pageDirection < 0 ? " review-paper-paged" : ""}`}
              aria-label="Example email"
              tabIndex={0}
            >
              {email.data ? (
                <>
                  <header className="review-paper-header">
                    <h2>{email.data.subject || "No subject"}</h2>
                    <p className="review-sender">{email.data.sender}</p>
                    {email.data.received_at && (
                      <time dateTime={email.data.received_at}>
                        {new Date(email.data.received_at).toLocaleString(
                          undefined,
                          {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          },
                        )}
                      </time>
                    )}
                  </header>
                  <EmailBody
                    email={email.data}
                    parsers={alert ? parsers : undefined}
                    parameters={parameters}
                    editing={draft !== null}
                  />
                </>
              ) : (
                <p>
                  {currentPage.isPending || email.isFetching
                    ? "Loading email…"
                    : "No email to display."}
                </p>
              )}
            </article>
          </div>
          <nav
            className="review-email-nav"
            aria-label="Emails in this template"
          >
            <button
              type="button"
              className="button secondary"
              aria-label="Previous email"
              disabled={emailIndex === 0}
              onClick={() => changeEmail(emailIndex - 1)}
            >
              <ReviewIcon name="previous" />
            </button>
            <span aria-live="polite">
              {emailCount
                ? `Viewing ${emailIndex + 1} of ${emailCount} emails`
                : "No matching emails"}
            </span>
            <button
              type="button"
              className="button secondary"
              aria-label="Next email"
              disabled={emailIndex + 1 >= emailCount}
              onClick={() => changeEmail(emailIndex + 1)}
            >
              <ReviewIcon name="next" />
            </button>
          </nav>
        </div>
        <form
          className={`review-controls${draft ? " review-editing" : ""}`}
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            setError("");
            if (!alert) action.mutate("classify");
            else if (draft ? canSave : canApprove)
              action.mutate(draft ? "save" : "approve");
          }}
          onKeyDown={(event) => {
            if (
              (event.metaKey || event.ctrlKey) &&
              event.key === "Enter" &&
              !draft &&
              !busy &&
              snapshot &&
              snapshot.field_parser_status !== "approved"
            ) {
              event.preventDefault();
              setDraft(snapshot.parsers);
              setError("");
            }
            if (event.key === "Escape" && draft && !busy) {
              setDraft(null);
              setError("");
            }
          }}
        >
          {alert ? (
            <>
              <div className="review-card-stage" data-direction={pageDirection}>
                <section
                  ref={card}
                  className="review-card"
                  aria-label="Transaction preview"
                  aria-busy={generating}
                >
                  {generating && (
                    <div className="review-card-scan" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                  )}
                  <p className="review-payee" key={`payee-${email.data?.id}`}>
                    {field("payee") ?? "Payee unavailable"}
                  </p>
                  <div
                    className="review-amount"
                    key={`amount-${email.data?.id}-${direction}`}
                  >
                    {amount && (
                      <span>
                        {direction === "true"
                          ? "+"
                          : direction === "false" ||
                              numericAmount?.startsWith("-")
                            ? "−"
                            : ""}
                      </span>
                    )}
                    {currency && (
                      <strong>
                        {(currencyAliases[currency] ?? currency).slice(0, 6)}
                      </strong>
                    )}
                    {formattedAmount ?? "—"}
                  </div>
                  <div
                    className="review-card-details"
                    key={`details-${email.data?.id}`}
                  >
                    <span>
                      {transactionCardDate(
                        field("transaction_date"),
                        receivedAt,
                      )}
                    </span>
                    <span>
                      {account && (
                        <i style={{ background: COLORS[account.color]?.hex }} />
                      )}
                      {account?.name ?? "No account selected"}
                    </span>
                  </div>
                  {description && (
                    <p className="review-description">{description}</p>
                  )}
                </section>
              </div>
              <div className="review-fields">
                <ReviewAccountPicker
                  accounts={accounts.data ?? []}
                  account={account}
                  disabled={busy || !accounts.data}
                  onSelect={(selected) => setAccountId(String(selected.id))}
                  onCreate={(name) => setAccountSheet({ mode: "create", name })}
                  onManage={() => setAccountSheet({ mode: "manage" })}
                />
                {draft ? (
                  <div key="editing" className="review-mode">
                    <ParserEditor
                      parsers={draft}
                      parameters={editorParameters}
                      disabled={busy}
                      onChange={setDraft}
                    />
                    <div className="review-edit-actions">
                      <button
                        type="submit"
                        className="button primary"
                        disabled={busy || !canSave}
                      >
                        Done editing
                        <KeyHint>↵</KeyHint>
                      </button>
                      <div className="review-actions">
                        <button
                          type="button"
                          className="review-icon-button"
                          disabled={busy}
                          onClick={() => {
                            if (snapshot) setDraft(snapshot.parsers);
                            setError("");
                          }}
                          aria-label="Reset changes"
                        >
                          <ReviewIcon name="reset" />
                          <span aria-hidden="true" className="review-tooltip">
                            Reset changes
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div key="viewing" className="review-mode">
                    <button
                      type="submit"
                      className="button primary"
                      disabled={busy || !canApprove}
                    >
                      Looks right!
                      <KeyHint>↵</KeyHint>
                    </button>
                    <div className="review-actions">
                      <button
                        type="button"
                        className="button secondary"
                        disabled={
                          busy ||
                          !snapshot ||
                          snapshot.field_parser_status === "approved"
                        }
                        onClick={() => {
                          if (snapshot) setDraft(snapshot.parsers);
                          setError("");
                        }}
                      >
                        Edit tags
                        <span className="keys">
                          <KeyHint>{modKey}</KeyHint>
                          <KeyHint>↵</KeyHint>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="review-icon-button review-retry"
                        aria-label="Retry tagging with AI"
                        data-spinning={generating}
                        disabled={
                          busy ||
                          !snapshot ||
                          snapshot.field_parser_status === "approved"
                        }
                        onClick={() => {
                          setError("");
                          action.mutate("generate");
                        }}
                      >
                        <ReviewIcon name="retry" />
                        <span aria-hidden="true" className="review-tooltip">
                          Retry tagging with AI
                        </span>
                      </button>
                      {snapshot?.field_parser_status !== "approved" && (
                        <button
                          type="button"
                          className="review-icon-button review-reject"
                          aria-label="Not a transaction"
                          disabled={busy}
                          onClick={() => {
                            setError("");
                            action.mutate("reject");
                          }}
                        >
                          <ReviewIcon name="reject" />
                          <span aria-hidden="true" className="review-tooltip">
                            Not a transaction
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div
                className="review-card review-card-placeholder"
                aria-hidden="true"
              >
                <span />
                <span />
                <span />
              </div>
              <button type="submit" className="button primary" disabled={busy}>
                This is a transaction email
                <KeyHint>↵</KeyHint>
              </button>
              <button
                type="button"
                className="button danger"
                disabled={busy}
                onClick={() => {
                  setError("");
                  action.mutate("reject");
                }}
              >
                This is not a transaction
              </button>
            </>
          )}
          {generating && !job.isError && (
            <p role="status">Preparing transaction tags…</p>
          )}
          {error && <p role="alert">{error}</p>}
          {generationFailed && (
            <p role="alert">
              {job.data?.error ||
                "Tagging did not finish. Retry tagging with AI."}
            </p>
          )}
          {failedQuery && (
            <div role="alert">
              <p>{message(failedQuery.error)}</p>
              <button
                type="button"
                className="button secondary"
                onClick={() => void failedQuery.refetch()}
              >
                Retry loading
              </button>
            </div>
          )}
        </form>
      </div>
      {accountSheet && (
        <dialog
          ref={showAccountSheet}
          className="review-account-sheet"
          aria-labelledby="setup-title"
          onClose={() => setAccountSheet(null)}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              const bounds = event.currentTarget.getBoundingClientRect();
              if (event.clientY < bounds.top) event.currentTarget.close();
            }
          }}
        >
          <button
            type="button"
            className="review-account-sheet-grab"
            aria-label="Close account sheet"
            onClick={(event) => event.currentTarget.closest("dialog")?.close()}
          />
          <AccountSetup
            onNotice={onNotice}
            sheet={
              accountSheet.mode === "manage"
                ? {
                    name: "",
                    account: account ?? accounts.data?.[0],
                  }
                : {
                    name: accountSheet.name.slice(0, 40),
                    onCreate: (created) => {
                      setAccountId(String(created.id));
                      setAccountSheet(null);
                    },
                  }
            }
          />
        </dialog>
      )}
      <button
        type="button"
        className="text-button review-back"
        disabled={action.isPending}
        onClick={onBack}
      >
        Back to accounts
      </button>
    </section>
  );
}

export function TemplateReview({
  onBack,
  onNotice,
}: {
  onBack: () => void;
  onNotice: (text: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(reduced);
  const queue = useQuery({
    queryKey: ["review-queue"],
    queryFn: ({ signal }) => loadReviewQueue(signal),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnMount: "always",
  });
  const current = queue.data?.[index];
  useEffect(() => {
    if (current) window.scrollTo(0, 0);
  }, [current]);
  if (current && !revealed) {
    return (
      <section
        className="review-found"
        aria-label="Templates found"
        role="status"
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setRevealed(true);
        }}
      >
        <i />
        <i />
        <i />
        <h2>New transaction email templates found</h2>
      </section>
    );
  }
  if (current) {
    return (
      <ReviewTemplate
        key={current.id}
        initial={current}
        index={index}
        total={queue.data!.length}
        onNext={() => setIndex((previous) => previous + 1)}
        onBack={onBack}
        onNotice={onNotice}
      />
    );
  }
  return (
    <section className="handoff" aria-labelledby="review-title">
      <h1 id="review-title" tabIndex={-1} ref={titleFocus}>
        {queue.isPending
          ? "Finding templates to review…"
          : queue.isError
            ? "Couldn’t load templates"
            : index === 0
              ? "No templates to review"
              : "All templates reviewed"}
      </h1>
      {queue.isError && (
        <>
          <p role="alert">{message(queue.error)}</p>
          <button
            className="button primary"
            onClick={() => void queue.refetch()}
          >
            Retry loading
          </button>
        </>
      )}
      <button className="button secondary" onClick={onBack}>
        Back to accounts
      </button>
    </section>
  );
}
