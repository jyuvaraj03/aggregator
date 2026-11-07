import { request, type Job } from "./api";

export const fields = {
  transaction_date: "Date of transaction",
  payee: "Payee",
  currency_code: "Currency",
  amount: "Transaction amount",
  description: "Description",
  account_hint: "Account hint",
  is_credit: "Direction",
} as const;

export type Field = keyof typeof fields;
export const fieldNames = Object.keys(fields) as Field[];
export type Rule =
  | { rule: "extracted"; parameter_indices: number[] }
  | { rule: "constant"; constant_value: string }
  | { rule: "missing" };
export type Parsers = Record<Field, Rule | null>;
type ParserStatus = "needs_generation" | "needs_review" | "approved" | null;
export interface Template {
  id: number;
  is_transaction_alert: boolean | null;
  account_id: number | null;
  field_parser_status: ParserStatus;
}
export interface Parameter {
  index: number;
  mask_name: string;
  value: string | null;
}
export interface ParserSnapshot {
  parsers: Parsers;
  parameters: Parameter[];
  field_parser_status: ParserStatus;
}
export interface Email {
  id: number;
  sender: string;
  received_at?: string;
  subject: string | null;
  body: string;
  representation: { extracted_parameters: Parameter[] } | null;
}
interface Page<T> {
  items: T[];
  page_size: number;
  total: number;
  total_pages: number;
}

export async function loadReviewQueue(signal: AbortSignal) {
  const queue: Template[] = [];
  let page = 1;
  let totalPages: number;
  do {
    const result = await request<Page<Template>>(
      `/templates?page=${page}&classification=transaction_alert&classification=unclassified`,
      { signal },
    );
    queue.push(
      ...result.items.filter(
        (template) =>
          template.is_transaction_alert !== false &&
          (template.field_parser_status !== "approved" ||
            template.account_id === null),
      ),
    );
    totalPages = result.total_pages;
    page += 1;
  } while (page <= totalPages);
  return queue;
}

export const emailPage = (
  templateId: number,
  page: number,
  signal: AbortSignal,
) =>
  request<Page<Pick<Email, "id">>>(
    `/emails?template_id=${templateId}&page=${page}`,
    { signal },
  );

export const loadEmail = (id: number, signal: AbortSignal) =>
  request<Email>(`/emails/${id}`, { signal });

const parserPath = (id: number) => `/templates/${id}/field-parsers`;

export const loadParsers = (id: number, signal?: AbortSignal) =>
  request<ParserSnapshot>(parserPath(id), { signal });

export const classify = (id: number, isAlert: boolean) =>
  request<Template>(`/templates/${id}/classification`, {
    method: "PUT",
    body: JSON.stringify({ is_transaction_alert: isAlert }),
  });

export const assignAccount = (id: number, accountId: number) =>
  request<Template>(`/templates/${id}/account`, {
    method: "PUT",
    body: JSON.stringify({ account_id: accountId }),
  });

export const saveParsers = (id: number, parsers: Parsers) =>
  request<ParserSnapshot>(parserPath(id), {
    method: "PUT",
    body: JSON.stringify(parsers),
  });

export const approveParsers = (id: number) =>
  request<ParserSnapshot>(`${parserPath(id)}/approve`, { method: "POST" });

export const startGeneration = (id: number) =>
  request<{ job_id: string }>(`${parserPath(id)}/generate`, { method: "POST" });

export const generationJob = (id: string, signal: AbortSignal) =>
  request<Job>(`/jobs/${encodeURIComponent(id)}`, { signal });

export function resolve(
  rule: Rule | null,
  parameters: Parameter[],
): string | null {
  if (rule?.rule === "constant") return rule.constant_value;
  if (rule?.rule !== "extracted") return null;
  const values = rule.parameter_indices.map(
    (index) => parameters.find((parameter) => parameter.index === index)?.value,
  );
  return values.every((value) => value != null) ? values.join(" ") : null;
}

const cardDayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const cardTimeFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

export function transactionCardDate(
  value: string | null,
  receivedAt?: string,
): string {
  if (!value) return "Date not set";
  const normalized = value
    .trim()
    .replace(
      /^([A-Za-z]{3}) (\d{1,2}), (\d{4}) at /,
      (original, month: string, day: string, year: string) => {
        const months = [
          "Jan",
          "Feb",
          "Mar",
          "Apr",
          "May",
          "Jun",
          "Jul",
          "Aug",
          "Sep",
          "Oct",
          "Nov",
          "Dec",
        ];
        const index = months.indexOf(month);
        return index < 0 ? original : `${year}-${index + 1}-${day} `;
      },
    )
    .replace(/, (?=\d{1,2}:\d{2})/, " ")
    .replace(/ IST$/, "");
  const numeric =
    /^(?:(\d{4})[-/](\d{1,2})[-/](\d{1,2})|(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2}))(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(am|pm))?)?$/i.exec(
      normalized,
    );
  if (!numeric) {
    if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value))
      return value;
    const dateTime = new Date(value);
    return Number.isNaN(dateTime.valueOf())
      ? value
      : `${cardDayFormat.format(dateTime)}, ${cardTimeFormat.format(dateTime)}`;
  }
  const [
    ,
    isoYear,
    isoMonth,
    isoDay,
    day,
    month,
    year,
    rawHour,
    rawMinute,
    period,
  ] = numeric;
  const y = Number(isoYear ?? year) + (year?.length === 2 ? 2000 : 0);
  const m = Number(isoMonth ?? month) - 1;
  const d = Number(isoDay ?? day);
  const amPm = period?.toLowerCase();
  const hour = Number(rawHour ?? 0);
  const minute = Number(rawMinute ?? 0);
  if (hour > 23 || minute > 59 || (amPm && (hour < 1 || hour > 12)))
    return value;
  const date = new Date(
    y,
    m,
    d,
    amPm ? (hour % 12) + (amPm === "pm" ? 12 : 0) : hour,
    minute,
  );
  if (date.getFullYear() !== y || date.getMonth() !== m || date.getDate() !== d)
    return value;
  const dateLabel = cardDayFormat.format(date);
  if (rawHour !== undefined)
    return `${dateLabel}, ${cardTimeFormat.format(date)}`;
  const received = receivedAt ? new Date(receivedAt) : null;
  return received?.toDateString() === date.toDateString()
    ? `${dateLabel}, ${cardTimeFormat.format(received)}`
    : dateLabel;
}
