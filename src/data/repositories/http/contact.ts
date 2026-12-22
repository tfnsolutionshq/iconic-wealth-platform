import type {
  ContactInput,
  ContactSubmission,
  ContactSubmissionPage,
} from "@/domain/entities";
import type { ContactRepository } from "@/domain/repositories";
import { ApiError, type HttpClient } from "@/data/api/httpClient";
import { ValidationError } from "@/domain/errors";

interface ApiContactSubmission {
  id: string | number;
  full_name?: string | null;
  phone_number?: string | null;
  email?: string | null;
  topic?: string | null;
  message?: string | null;
  created_at?: string | null;
}

interface ApiPageMeta {
  current_page?: number;
  last_page?: number;
  per_page?: number;
  total?: number;
}

interface Envelope<T> {
  message?: string;
  data: T;
  meta?: ApiPageMeta | null;
}

/** API field name → form field name. */
const FORM_FIELDS: Record<string, keyof ContactInput> = {
  full_name: "name",
  phone_number: "phone",
  email: "email",
  topic: "topic",
  message: "message",
};

function mapSubmission(row: ApiContactSubmission): ContactSubmission {
  return {
    id: String(row.id),
    name: row.full_name ?? "",
    phone: row.phone_number ?? "",
    email: row.email ?? "",
    topic: row.topic ?? "",
    message: row.message ?? "",
    sentAt: row.created_at ?? "",
  };
}

export class HttpContactRepository implements ContactRepository {
  constructor(private readonly http: HttpClient) {}

  async send(input: ContactInput): Promise<string | void> {
    try {
      const res = await this.http.post<Envelope<unknown>>("/contact", {
        full_name: input.name.trim(),
        phone_number: input.phone.trim(),
        email: input.email.trim(),
        topic: input.topic,
        message: input.message.trim(),
      });
      return res?.message;
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        throw new ValidationError(
          error.message,
          Object.fromEntries(
            Object.entries(error.errors).map(([field, messages]) => [
              FORM_FIELDS[field] ?? field,
              messages,
            ]),
          ),
        );
      }
      throw error;
    }
  }

  async list(page = 1): Promise<ContactSubmissionPage> {
    const res = await this.http.get<
      Envelope<ApiContactSubmission[] | { data?: ApiContactSubmission[]; meta?: ApiPageMeta }>
    >(`/admin/contact-submissions?page=${page}`);
    // Accept both envelope styles used by this API: rows in `data` or `data.data`.
    const nested = Array.isArray(res.data) ? null : res.data;
    const items = Array.isArray(res.data) ? res.data : (nested?.data ?? []);
    const meta = res.meta ?? nested?.meta ?? (nested as ApiPageMeta | null) ?? {};
    return {
      rows: items.map(mapSubmission),
      meta: {
        current_page: meta.current_page ?? page,
        last_page: meta.last_page ?? 1,
        per_page: meta.per_page ?? items.length,
        total: meta.total ?? items.length,
      },
    };
  }

  async get(id: string): Promise<ContactSubmission> {
    const res = await this.http.get<Envelope<ApiContactSubmission>>(
      `/admin/contact-submissions/${encodeURIComponent(id)}`,
    );
    return mapSubmission(res.data);
  }
}
