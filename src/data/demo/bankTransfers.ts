import type { Kobo } from "@/domain/entities";
import { BANK_TRANSFER_WINDOW_MS, DEFAULT_SETTINGS, bankTransferFor } from "@/domain/rules";

export type BankTransferStatus = "Pending" | "Paid" | "Rejected";

/** Instruction shown to a member when they choose Bank Account contribution. */
export interface BankTransferInstruction {
  bankName: string;
  accountNumber: string;
  accountName: string;
  narrationCode: string;
  amountKobo: Kobo;
  targetLabel: string;
  expiresAt: string;
}

/** A member's submitted bank-transfer contribution awaiting admin bank verification. */
export interface PendingBankTransfer {
  id: string;
  narrationCode: string;
  memberId: string;
  memberName: string;
  amountKobo: Kobo;
  targetLabel: string;
  bankName: string;
  accountNumber: string;
  status: BankTransferStatus;
  submittedAt: string;
  confirmedAt?: string;
  confirmedBy?: string;
  bankReference?: string;
  rejectionReason?: string;
}

const STORAGE_KEY = "iwh.demo.bankTransfers.v1";

/**
 * Unambiguous character set (excludes O/0 and I/l/1 confusion in addition to
 * rendering with JetBrains Mono slashed-zero) while still supporting any code
 * the real backend generates later.
 */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomBlock(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

/** Generates a simulated backend narration code (e.g. `IWH-7K4M-9X2P`). */
export function generateNarrationCode(): string {
  return `IWH-${randomBlock(4)}-${randomBlock(4)}`;
}

const DEFAULT_BANK = bankTransferFor(DEFAULT_SETTINGS);

const SEED_TRANSFERS: PendingBankTransfer[] = [
  {
    id: "bt-demo-1",
    narrationCode: "IWH-8K4M-2P9X",
    memberId: "42AFV8",
    memberName: "John Doe",
    amountKobo: 25_000_00,
    targetLabel: "November 2026",
    bankName: DEFAULT_BANK.bankName,
    accountNumber: DEFAULT_BANK.accountNumber,
    status: "Pending",
    submittedAt: new Date(Date.now() - 45 * 60_000).toISOString(),
  },
  {
    id: "bt-demo-2",
    narrationCode: "IWH-3N7R-5T6W",
    memberId: "GLLQSP",
    memberName: "Rory Gilmore",
    amountKobo: 15_000_00,
    targetLabel: "November 2026",
    bankName: DEFAULT_BANK.bankName,
    accountNumber: DEFAULT_BANK.accountNumber,
    status: "Pending",
    submittedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  },
];

function readStore(): PendingBankTransfer[] {
  if (typeof window === "undefined") return [...SEED_TRANSFERS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_TRANSFERS));
      return [...SEED_TRANSFERS];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as PendingBankTransfer[];
  } catch {
    // ignore storage errors
  }
  return [...SEED_TRANSFERS];
}

function writeStore(items: PendingBankTransfer[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

/**
 * Demo bank-transfer service.
 * Swap these 4 functions for real HTTP calls once the backend endpoints are ready.
 */
export const demoBankTransferService = {
  /** Simulates requesting a unique narration code & bank account details from the backend. */
  async createInstruction(input: {
    amountKobo: Kobo;
    targetLabel: string;
  }): Promise<BankTransferInstruction> {
    const bank = bankTransferFor(DEFAULT_SETTINGS);
    return {
      bankName: bank.bankName,
      accountNumber: bank.accountNumber,
      accountName: bank.accountName,
      narrationCode: generateNarrationCode(),
      amountKobo: input.amountKobo,
      targetLabel: input.targetLabel,
      expiresAt: new Date(Date.now() + BANK_TRANSFER_WINDOW_MS).toISOString(),
    };
  },

  /** Simulates "I have sent the money" — records a Pending transfer for Admin review. */
  async submitMemberTransfer(input: {
    memberId: string;
    memberName: string;
    instruction: BankTransferInstruction;
  }): Promise<PendingBankTransfer> {
    const items = readStore();
    const record: PendingBankTransfer = {
      id: `bt-${Date.now()}`,
      narrationCode: input.instruction.narrationCode,
      memberId: input.memberId,
      memberName: input.memberName,
      amountKobo: input.instruction.amountKobo,
      targetLabel: input.instruction.targetLabel,
      bankName: input.instruction.bankName,
      accountNumber: input.instruction.accountNumber,
      status: "Pending",
      submittedAt: new Date().toISOString(),
    };
    writeStore([record, ...items]);
    return record;
  },

  /** Lists bank-transfer contributions for the Admin reconciliation queue. */
  async list(filter?: {
    status?: "All" | BankTransferStatus;
    search?: string;
  }): Promise<{
    items: PendingBankTransfer[];
    counts: { all: number; pending: number; paid: number; rejected: number };
  }> {
    const all = readStore();
    const counts = {
      all: all.length,
      pending: all.filter((x) => x.status === "Pending").length,
      paid: all.filter((x) => x.status === "Paid").length,
      rejected: all.filter((x) => x.status === "Rejected").length,
    };
    const q = (filter?.search ?? "").trim().toLowerCase();
    const items = all.filter((item) => {
      if (filter?.status && filter.status !== "All" && item.status !== filter.status) {
        return false;
      }
      if (!q) return true;
      return (
        item.narrationCode.toLowerCase().includes(q) ||
        item.memberName.toLowerCase().includes(q) ||
        item.memberId.toLowerCase().includes(q) ||
        item.targetLabel.toLowerCase().includes(q)
      );
    });
    return { items, counts };
  },

  /** Marks a pending bank transfer as Paid after admin confirms receipt in the bank. */
  async markPaid(
    id: string,
    adminName: string,
    bankReference?: string,
  ): Promise<PendingBankTransfer> {
    const items = readStore();
    let updated: PendingBankTransfer | null = null;
    const next = items.map((item) => {
      if (item.id !== id) return item;
      updated = {
        ...item,
        status: "Paid",
        confirmedAt: new Date().toISOString(),
        confirmedBy: adminName,
        bankReference: bankReference?.trim() || undefined,
      };
      return updated;
    });
    if (!updated) throw new Error("Bank transfer record not found.");
    writeStore(next);
    return updated;
  },

  /** Rejects a pending bank transfer if no matching deposit was found. */
  async reject(
    id: string,
    adminName: string,
    reason: string,
  ): Promise<PendingBankTransfer> {
    const items = readStore();
    let updated: PendingBankTransfer | null = null;
    const next = items.map((item) => {
      if (item.id !== id) return item;
      updated = {
        ...item,
        status: "Rejected",
        confirmedAt: new Date().toISOString(),
        confirmedBy: adminName,
        rejectionReason: reason.trim(),
      };
      return updated;
    });
    if (!updated) throw new Error("Bank transfer record not found.");
    writeStore(next);
    return updated;
  },
};
