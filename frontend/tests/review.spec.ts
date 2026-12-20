import { test, expect } from "@playwright/test";
import type { Parsers, Template } from "../src/review";

test("classifies, reviews, corrects, and approves a template with an account", async ({
  page,
}) => {
  const template: Template = {
    id: 3,
    is_transaction_alert: null,
    field_parser_status: null,
    account_id: null,
  };
  let parsers: Parsers = {
    amount: { rule: "extracted", parameter_indices: [0] },
    currency_code: { rule: "extracted", parameter_indices: [2] },
    description: { rule: "missing" },
    payee: { rule: "constant", constant_value: "Store" },
    transaction_date: { rule: "extracted", parameter_indices: [1] },
    account_hint: { rule: "missing" },
    is_credit: { rule: "constant", constant_value: "false" },
  };
  const parameters = (value: string) => [
    { index: 0, value, mask_name: "NUMBER" },
    { index: 1, value: "30-09-26", mask_name: "DATE" },
    { index: 2, value: "INR", mask_name: "CURRENCY_CODE" },
  ];
  let approvalAttempts = 0;
  const accounts = [{ id: 7, name: "Checking", color: 0 }];
  await page.route("**/api/**", async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const method = route.request().method();
    const snapshot = () => ({
      parsers,
      parameters: parameters("1200"),
      field_parser_status: template.field_parser_status,
    });
    switch (pathname) {
      case "/api/email-sync":
        return route.fulfill({ json: { job_id: "sync" } });
      case "/api/jobs/sync":
        return route.fulfill({
          json: {
            status: "succeeded",
            result: { template_assignment_job_id: "assign" },
          },
        });
      case "/api/jobs/assign":
        return route.fulfill({
          json: {
            status: "succeeded",
            result: { templates_created: 1, template_classification_jobs: [] },
          },
        });
      case "/api/accounts":
        if (method === "POST") {
          const created = { ...route.request().postDataJSON(), id: 8 };
          accounts.push(created);
          return route.fulfill({ status: 201, json: created });
        }
        return route.fulfill({
          json: {
            items: accounts,
            total_pages: 1,
          },
        });
      case "/api/templates":
        return route.fulfill({ json: { items: [template], total_pages: 1 } });
      case "/api/emails":
        return route.fulfill({
          json: {
            items: [{ id: searchParams.get("page") === "1" ? 10 : 11 }],
            total: 2,
            page_size: 1,
          },
        });
      case "/api/emails/10":
      case "/api/emails/11": {
        const first = pathname.endsWith("/10");
        const value = first ? "1200" : "2500";
        return route.fulfill({
          json: {
            id: first ? 10 : 11,
            subject: first ? "First alert" : "Second alert",
            sender: "alerts@example.test",
            received_at: "2026-09-30T10:14",
            body: `Paid INR ${value} at the Store on 30-09-26.`,
            representation: { extracted_parameters: parameters(value) },
          },
        });
      }
      case "/api/templates/3/classification":
        expect(route.request().postDataJSON()).toEqual({
          is_transaction_alert: true,
        });
        template.is_transaction_alert = true;
        template.field_parser_status = "needs_generation";
        return route.fulfill({ json: template });
      case "/api/templates/3/field-parsers/generate":
        return route.fulfill({ status: 202, json: { job_id: "generate" } });
      case "/api/jobs/generate":
        template.field_parser_status = "needs_review";
        return route.fulfill({ json: { status: "succeeded" } });
      case "/api/templates/3/field-parsers":
        if (method === "PUT") parsers = route.request().postDataJSON();
        return route.fulfill({ json: snapshot() });
      case "/api/templates/3/field-parsers/approve":
        if (++approvalAttempts === 1)
          return route.fulfill({
            status: 422,
            json: { detail: "Check the parser preview." },
          });
        template.field_parser_status = "approved";
        return route.fulfill({ json: snapshot() });
      case "/api/templates/3/account":
        template.account_id = route.request().postDataJSON().account_id;
        return route.fulfill({ json: template });
      default:
        return route.fulfill({
          status: 404,
          json: { detail: "Unexpected request" },
        });
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: "See templates" }).click();
  await expect(
    page.getByRole("heading", { name: "Is this a transaction email?" }),
  ).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "First alert" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "This is a transaction email" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Does this transaction look right?" }),
  ).toBeVisible();
  const amount = page.locator('mark[data-field="amount"]');
  const currency = page.locator('mark[data-field="currency_code"]');
  await expect(amount).toHaveText("1200");
  await amount.hover();
  const amountTooltip = currency.getByRole("tooltip");
  await expect(amountTooltip).toHaveText("Transaction amount");
  await expect(amountTooltip).toHaveCSS("opacity", "1");
  const date = page.locator('mark[data-field="transaction_date"]');
  await date.focus();
  const dateTooltip = date.getByRole("tooltip");
  await expect(dateTooltip).toHaveText("Date of transaction");
  await expect(dateTooltip).toHaveCSS("background-color", "rgb(160, 149, 26)");
  await expect(dateTooltip).toHaveCSS("opacity", "1");
  const preview = page.getByRole("region", { name: "Transaction preview" });
  await expect(preview).toContainText("Sep 30, 10:14 AM");
  for (const name of ["Retry tagging with AI", "Not a transaction"]) {
    const control = page.getByRole("button", { name, exact: true });
    await expect(control.locator("svg")).toBeVisible();
  }
  await page.getByRole("button", { name: "Next email" }).click();
  await expect(page.getByText("Viewing 2 of 2 emails")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Transaction preview" }),
  ).toContainText("2,500.00");
  await page.getByRole("button", { name: "Edit tags" }).click();
  await expect(
    page.getByRole("combobox", { name: "Date of transaction" }),
  ).toBeFocused();
  await page.getByLabel("Choose values for Transaction amount").click();
  await expect(
    page.getByRole("option", { name: "2500 Number" }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("Choose values for Transaction amount").click();
  const payee = page.getByRole("combobox", { name: "Payee" });
  await payee.click();
  await expect(
    page.getByRole("listbox", { name: "Payee" }).getByRole("option"),
  ).toHaveCount(3);
  await page
    .getByRole("button", { name: "Remove fixed value from Payee" })
    .click();
  await payee.fill("Bookshop");
  await expect(
    page.getByRole("option", { name: "Add “Bookshop” as a fixed value" }),
  ).toBeVisible();
  await payee.press("Enter");
  await expect(
    page.getByRole("button", { name: "Remove fixed value from Payee" }),
  ).toHaveText("Bookshop×");
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(
    page.getByRole("region", { name: "Transaction preview" }),
  ).toContainText("Bookshop");
  await expect(payee).toHaveCount(0);
  await page.getByRole("button", { name: "Looks right!" }).click();
  await expect(page.getByRole("alert")).toContainText("Select an account");
  const accountPicker = page.getByRole("combobox", { name: "Account name" });
  await accountPicker.fill("Travel Card");
  await accountPicker.press("Enter");
  const accountSheet = page.getByRole("dialog", { name: "New account" });
  await expect(
    accountSheet.getByRole("textbox", { name: "Account name" }),
  ).toHaveValue("Travel Card");
  await accountSheet.getByRole("button", { name: "Create account" }).click();
  await expect(accountSheet).toHaveCount(0);
  await expect(accountPicker).toHaveValue("Travel Card");
  await accountPicker.fill("Check");
  await page.getByRole("option", { name: "Checking" }).click();
  await accountPicker.click();
  await expect(page.getByRole("option", { name: "Checking" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("option", { name: "Manage accounts" }).click();
  const manageSheet = page.getByRole("dialog", { name: "Edit account" });
  const accountName = manageSheet.getByRole("textbox", {
    name: "Account name",
  });
  await expect(accountName).toHaveValue("Checking");
  await accountName.press("Escape");
  await expect(manageSheet).toHaveCount(0);
  await expect(accountPicker).toBeFocused();
  await page.getByRole("button", { name: "Looks right!" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Check the parser preview.",
  );
  await expect(accountPicker).toHaveValue("Checking");
  expect(template.account_id).toBeNull();
  await page.getByRole("button", { name: "Looks right!" }).click();
  await expect(
    page.getByRole("heading", { name: "All templates reviewed" }),
  ).toBeVisible();
  expect(template.account_id).toBe(7);
  expect(parsers.payee).toEqual({
    rule: "constant",
    constant_value: "Bookshop",
  });
});
