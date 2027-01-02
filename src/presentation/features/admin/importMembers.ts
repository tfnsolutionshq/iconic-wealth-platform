import { HEARD_OPTIONS, NG_STATES } from "@/domain/rules";
import {
  EMPTY_ADD_MEMBER_FORM,
  GENDER_OPTIONS,
  validateAddMember,
  type AddMemberForm,
} from "./addMember";

export const MAX_IMPORT_ROWS = 200;

type ImportField = Exclude<keyof AddMemberForm, "password" | "passwordConfirmation">;

/** Template columns, in order. */
export const IMPORT_COLUMNS: { header: string; field: ImportField }[] = [
  { header: "First name", field: "firstName" },
  { header: "Last name", field: "lastName" },
  { header: "Date of birth", field: "dateOfBirth" },
  { header: "Gender", field: "gender" },
  { header: "Email", field: "email" },
  { header: "Phone", field: "phone" },
  { header: "State", field: "stateOfResidence" },
  { header: "Address", field: "residentialAddress" },
  { header: "How they heard about us", field: "howHeardAboutUs" },
  { header: "Referred by", field: "referredBy" },
  { header: "Next of kin name", field: "nextOfKinName" },
  { header: "Next of kin relationship", field: "nextOfKinRelationship" },
  { header: "Next of kin phone", field: "nextOfKinPhone" },
];

const OPTIONAL: ImportField[] = ["phone", "referredBy"];

export interface ImportRow {
  /** Row number as shown in Excel. */
  line: number;
  form: AddMemberForm;
  errors: string[];
}

/** Reads CSV text, including quoted cells. Excel in some regions saves with semicolons. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const comma = firstLine.split(",").length >= firstLine.split(";").length ? "," : ";";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === comma) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

const key = (value: string) => value.toLowerCase().replace(/[^a-z]/g, "");

const matchOption = <T extends string>(options: readonly T[], value: string): string =>
  options.find((o) => key(o) === key(value)) ?? value;

/** Accepts 1990-05-12 and 12/05/1990 (day first). Anything else is left for validation to reject. */
export function toIsoDate(value: string): string {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  const [y, m, d] = iso
    ? [iso[1], iso[2], iso[3]]
    : dayFirst
      ? [dayFirst[3], dayFirst[2], dayFirst[1]]
      : ["", "", ""];
  if (!y) return "";
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const real = date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d);
  return real ? date.toISOString().slice(0, 10) : "";
}

/** Excel drops the first 0 of a phone number. */
export const fixPhone = (value: string) =>
  /^[789]\d{9}$/.test(value.replace(/\D/g, "")) ? `0${value.replace(/\D/g, "")}` : value;

/** A throwaway password nobody sees; the member sets their own from a login link. */
export function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return `Aa1${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Turns the file into checked rows. Throws when the file itself can't be used. */
export function readImport(text: string): ImportRow[] {
  const [headers = [], ...body] = parseCsv(text);
  const position = new Map(headers.map((h, i) => [key(h), i]));
  const missing = IMPORT_COLUMNS.filter(
    (c) => !OPTIONAL.includes(c.field) && !position.has(key(c.header)),
  );
  if (missing.length) {
    throw new Error(
      `This file is missing: ${missing.map((c) => c.header).join(", ")}. Use the template so the columns match.`,
    );
  }
  const lines = body
    .map((cells, i) => ({ cells, line: i + 2 }))
    .filter(({ cells }) => cells.some((c) => c.trim()));
  if (!lines.length) throw new Error("This file has no members in it.");
  if (lines.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `This file has ${lines.length} members. Import up to ${MAX_IMPORT_ROWS} at a time.`,
    );
  }

  const seen = new Map<string, number>();
  return lines.map(({ cells, line }) => {
    const get = (field: ImportField) => {
      const column = IMPORT_COLUMNS.find((c) => c.field === field)!;
      return (cells[position.get(key(column.header)) ?? -1] ?? "").trim();
    };
    const state = get("stateOfResidence");
    const password = randomPassword();
    const form: AddMemberForm = {
      ...EMPTY_ADD_MEMBER_FORM,
      firstName: get("firstName"),
      lastName: get("lastName"),
      dateOfBirth: toIsoDate(get("dateOfBirth")),
      gender: matchOption(GENDER_OPTIONS, get("gender")) as AddMemberForm["gender"],
      email: get("email").toLowerCase(),
      phone: fixPhone(get("phone")),
      stateOfResidence: /abuja|^fct/i.test(state) ? "FCT" : matchOption(NG_STATES, state.replace(/ state$/i, "")),
      residentialAddress: get("residentialAddress"),
      howHeardAboutUs: matchOption(HEARD_OPTIONS, get("howHeardAboutUs")),
      referredBy: get("referredBy"),
      nextOfKinName: get("nextOfKinName"),
      nextOfKinRelationship: get("nextOfKinRelationship"),
      nextOfKinPhone: fixPhone(get("nextOfKinPhone")),
      password,
      passwordConfirmation: password,
    };
    const errors = Object.values(validateAddMember(form));
    if (!GENDER_OPTIONS.includes(form.gender)) errors.push("Gender must be Female, Male or Other.");
    const earlier = seen.get(form.email);
    if (form.email && earlier) errors.push(`Same email as row ${earlier}.`);
    else if (form.email) seen.set(form.email, line);
    return { line, form, errors };
  });
}
