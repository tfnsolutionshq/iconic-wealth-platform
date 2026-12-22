import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Mail,
  MessageCircle,
  RotateCw,
  TriangleAlert,
} from "lucide-react";
import type {
  ContactSubmission,
  ContactSubmissionPage,
} from "@/domain/entities";
import { useServices } from "../../../contexts/ServicesContext";
import { useToast } from "../../../contexts/ToastContext";
import {
  Button,
  ButtonLink,
  DataTable,
  EmptyState,
  LoadingScreen,
  Modal,
  Pill,
} from "../../../design-system";
import { AdminPageHeader } from "../../../layouts/AdminLayout";

const fmtDateTime = (value: string) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return value || "—";
  return `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

/** WhatsApp links need the country code: 0803… becomes 234803…. */
const whatsappUrl = (phone: string) =>
  `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "234")}`;

const mailtoUrl = (m: ContactSubmission) =>
  `mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.topic || "Your message"} - Iconic Wealth Hub`)}`;

/** Messages sent from the public contact form, newest first as returned by the API. */
export function ContactMessagesPage() {
  const { repos } = useServices();
  const toast = useToast();
  const [result, setResult] = useState<ContactSubmissionPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<ContactSubmission | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    setResult(null);
    setError(null);
    repos.contact
      .list(page)
      .then((next) => live && setResult(next))
      .catch((e: unknown) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [repos, page, attempt]);

  const view = (m: ContactSubmission) => {
    setSelected(m);
    setOpen(true);
    repos.contact
      .get(m.id)
      .then((full) => setSelected((cur) => (cur?.id === m.id ? full : cur)))
      .catch((e: unknown) => toast((e as Error).message));
  };

  const meta = result?.meta;

  return (
    <>
      <AdminPageHeader
        title="Contact messages"
        sub="Messages sent from the website contact form"
      />
      <div className="flex flex-col gap-4 px-4 py-5 sm:px-8 sm:py-6">
        {error ? (
          <EmptyState
            icon={<TriangleAlert size={24} />}
            title="We couldn’t load the messages"
          >
            <span className="flex flex-col items-center gap-3">
              {error}
              <Button
                variant="outline"
                size="sm"
                icon={<RotateCw size={16} />}
                onClick={() => setAttempt((n) => n + 1)}
              >
                Try again
              </Button>
            </span>
          </EmptyState>
        ) : !result ? (
          <LoadingScreen label="Loading messages…" />
        ) : result.rows.length === 0 ? (
          <EmptyState icon={<Mail size={24} />} title="No messages yet">
            Messages from the contact page will appear here.
          </EmptyState>
        ) : (
          <DataTable
            rows={result.rows}
            rowKey={(m) => m.id}
            onRowClick={view}
            columns={[
              {
                header: "From",
                render: (m) => (
                  <span className="flex flex-col">
                    <b>{m.name || "—"}</b>
                    <span className="text-xs font-semibold text-mute">
                      {m.email}
                    </span>
                  </span>
                ),
              },
              {
                header: "Topic",
                render: (m) => (
                  <Pill tone="mute" icon={false}>
                    {m.topic || "—"}
                  </Pill>
                ),
              },
              {
                header: "Message",
                render: (m) => (
                  <span className="line-clamp-2 max-w-100 text-mute">
                    {m.message}
                  </span>
                ),
              },
              {
                header: "Received",
                render: (m) => (
                  <span className="whitespace-nowrap text-mute">
                    {fmtDateTime(m.sentAt)}
                  </span>
                ),
              },
            ]}
          />
        )}
        {meta && meta.last_page > 1 && (
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-label="Previous page"
              icon={<ChevronLeft size={16} />}
              disabled={meta.current_page <= 1}
              onClick={() => setPage(meta.current_page - 1)}
            >
              <span className="sr-only">Previous page</span>
            </Button>
            <span className="text-[13px] font-semibold text-mute">
              Page {meta.current_page} of {meta.last_page}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label="Next page"
              icon={<ChevronRight size={16} />}
              disabled={meta.current_page >= meta.last_page}
              onClick={() => setPage(meta.current_page + 1)}
            >
              <span className="sr-only">Next page</span>
            </Button>
          </div>
        )}
      </div>

      <Modal
        open={open}
        title={selected?.topic || "Message"}
        onClose={() => setOpen(false)}
        footer={
          selected && (
            <>
              {selected.phone && (
                <ButtonLink
                  to={whatsappUrl(selected.phone)}
                  external
                  variant="outline"
                  size="md"
                  icon={<MessageCircle size={18} />}
                >
                  Reply on WhatsApp
                </ButtonLink>
              )}
              {selected.email && (
                <ButtonLink
                  to={mailtoUrl(selected)}
                  external
                  size="md"
                  icon={<Mail size={18} />}
                >
                  Reply by email
                </ButtonLink>
              )}
            </>
          )
        }
      >
        {selected && (
          <>
            <div className="flex flex-col gap-0.5 text-sm font-semibold">
              <b className="text-[15px]">{selected.name}</b>
              <span className="break-words text-mute">{selected.email}</span>
              <span className="text-mute">{selected.phone}</span>
              <span className="text-mute">{fmtDateTime(selected.sentAt)}</span>
            </div>
            <p className="rounded-input bg-soft p-4 text-[15px] leading-relaxed break-words whitespace-pre-wrap">
              {selected.message}
            </p>
          </>
        )}
      </Modal>
    </>
  );
}
