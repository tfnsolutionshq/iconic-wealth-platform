import { useState, type ChangeEvent } from "react";
import { Download } from "lucide-react";
import { ValidationError } from "@/domain/errors";
import { HEARD_OPTIONS } from "@/domain/rules";
import { useServices } from "../../../contexts/ServicesContext";
import { Banner, Button, Modal } from "../../../design-system";
import { downloadCsv } from "../../../utils/csv";
import { toNewMember } from "../addMember";
import {
  IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  readImport,
  type ImportRow,
} from "../importMembers";

interface Problem {
  line: number;
  name: string;
  message: string;
}

const nameOf = (r: ImportRow) =>
  `${r.form.firstName} ${r.form.lastName}`.trim() || "No name";
const members = (n: number) => `${n} member${n === 1 ? "" : "s"}`;
const birthday = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** ADM-06: add several members from a CSV file. Every row is checked before anything is saved. */
export function ImportMembersModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const { repos } = useServices();
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ added: number; problems: Problem[] } | null>(null);

  const busy = progress !== null;
  const ready = rows.filter((r) => r.errors.length === 0);
  const broken = rows.filter((r) => r.errors.length > 0);

  const reset = () => {
    setFileName("");
    setFileError(null);
    setRows([]);
    setResult(null);
  };
  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const chooseFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    reset();
    setFileName(file.name);
    try {
      if (!/\.csv$/i.test(file.name)) {
        throw new Error("Choose a CSV file. In Excel, use Save As and pick CSV.");
      }
      setRows(readImport(await file.text()));
    } catch (error) {
      setFileError((error as Error).message);
    } finally {
      // Lets the same file be chosen again after it is corrected.
      input.value = "";
    }
  };

  const importRows = async () => {
    if (busy || !ready.length) return;
    const problems: Problem[] = [];
    let added = 0;
    for (const [i, row] of ready.entries()) {
      setProgress(i + 1);
      try {
        await repos.admin.addMember(toNewMember(row.form));
        added += 1;
      } catch (error) {
        const fields =
          error instanceof ValidationError ? Object.values(error.fields).flat().join(" ") : "";
        problems.push({
          line: row.line,
          name: nameOf(row),
          message: fields || (error as Error).message || "Could not be added.",
        });
        if (!(error instanceof ValidationError)) {
          // Connection or server trouble would fail every row after this one too.
          ready.slice(i + 1).forEach((r) =>
            problems.push({ line: r.line, name: nameOf(r), message: "Not tried, because the import stopped." }),
          );
          break;
        }
      }
    }
    setProgress(null);
    setRows([]);
    setResult({ added, problems });
    if (added) onImported();
  };

  const problems: Problem[] = result
    ? result.problems
    : broken.map((r) => ({ line: r.line, name: nameOf(r), message: r.errors.join(" ") }));

  return (
    <Modal
      open={open}
      wide
      locked={busy}
      title="Import members"
      onClose={close}
      footer={
        result ? (
          <>
            <Button variant="outline" onClick={reset}>Import another file</Button>
            <Button onClick={close}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
            <Button disabled={busy || !ready.length} onClick={() => void importRows()}>
              {busy ? `Adding ${progress} of ${ready.length}…` : ready.length ? `Add ${members(ready.length)}` : "Add members"}
            </Button>
          </>
        )
      }
    >
      {!result && (
        <>
          <p className="text-sm font-semibold text-mute">
            Fill in the template, save it as CSV, then choose it here. You can add up to{" "}
            {MAX_IMPORT_ROWS} members at a time. Nothing is saved until you confirm.
          </p>
          <ul className="list-disc pl-5 text-[13px] font-semibold text-mute">
            <li>Date of birth: day first, like 12/05/1990.</li>
            <li>Gender: Female, Male or Other.</li>
            <li>How they heard about us: {HEARD_OPTIONS.join(", ")}.</li>
            <li>Phone and Referred by can be empty, unless a member referred them.</li>
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="md"
              icon={<Download size={16} />}
              disabled={busy}
              onClick={() => downloadCsv("iwh-members-template.csv", IMPORT_COLUMNS.map((c) => c.header), [])}
            >
              Download template
            </Button>
            <label className="flex flex-col gap-1 text-sm font-bold">
              <span>Choose your CSV file</span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(e) => void chooseFile(e)}
                className="text-sm font-semibold text-mute"
              />
            </label>
          </div>
          {fileError && <Banner tone="fail">{fileError}</Banner>}
          {rows.length > 0 && (
            <p className="text-sm font-bold" role="status">
              {fileName}: {ready.length} ready to add
              {broken.length ? `, ${broken.length} to fix. Rows to fix are skipped.` : "."}
            </p>
          )}
          {ready.length > 0 && (
            <ul className="max-h-48 overflow-auto rounded-xl border border-line px-4 py-2 text-[13px]">
              {ready.map((r) => (
                <li key={r.line} className="py-1">
                  <b>{nameOf(r)}</b> · {r.form.email} · born {birthday(r.form.dateOfBirth)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {result && (
        <Banner tone={result.problems.length ? "warn" : "info"}>
          {members(result.added)} added
          {result.problems.length ? `, ${result.problems.length} not added.` : "."}
          {result.added > 0 &&
            " They have not been emailed. Open a member and use Reset credentials to send a login link, or ask them to use Forgot password."}
        </Banner>
      )}
      {problems.length > 0 && (
        <ul className="max-h-56 overflow-auto rounded-xl border border-line px-4 py-2 text-[13px]">
          {problems.map((p) => (
            <li key={p.line} className="py-1">
              <b>Row {p.line}, {p.name}:</b> <span className="text-fail">{p.message}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
