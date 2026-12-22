/** Route helpers so pages never hard-code URLs. */
export const paths = {
  home: "/",
  about: "/about",
  howItWorks: "/how-it-works",
  savings: "/savings",
  membership: "/membership",
  communityGuidelines: "/community-guidelines",
  faqs: "/faqs",
  contact: "/contact",
  sitemap: "/sitemap",
  login: "/login",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  pending: "/login/pending",
  register: "/register",
  registerDone: "/register/done",
  member: {
    home: "/member",
    savings: "/member/savings",
    contribute: "/member/contribute",
    wallet: "/member/wallet",
    review: "/member/contribute/review",
    result: "/member/contribute/result",
    activity: "/member/activity",
    receipt: (id: string) => `/member/activity/${id}`,
    notifications: "/member/notifications",
    profile: "/member/profile",
    support: "/member/support",
    payout: "/member/payout",
    payoutDay: "/member/payout/payout-day",
  },
  admin: {
    home: "/admin",
    members: "/admin/members",
    member: (id: string) => `/admin/members/${id}`,
    registrations: "/admin/registrations",
    savings: "/admin/savings",
    transactions: "/admin/transactions",
    wallets: "/admin/wallets",
    interest: "/admin/interest",
    interestConfig: (interestConfigId: number | string) =>
      `/admin/interest/${interestConfigId}`,
    interestYear: (year: number | string) => `/admin/interest/${year}`,
    payouts: "/admin/payouts",
    payoutBatch: (
      id: string,
      opts?: { interestConfigId?: number | string; year?: number | string },
    ) => {
      const params = new URLSearchParams();
      if (opts?.interestConfigId != null)
        params.set("interestConfig", String(opts.interestConfigId));
      if (opts?.year != null) params.set("year", String(opts.year));
      const query = params.toString();
      return `/admin/payouts/${id}${query ? `?${query}` : ""}`;
    },
    reports: "/admin/reports",
    referrals: "/admin/referrals",
    audit: "/admin/audit-log",
    settings: "/admin/settings",
    content: "/admin/content",
    contactMessages: "/admin/contact-messages",
  },
} as const;
