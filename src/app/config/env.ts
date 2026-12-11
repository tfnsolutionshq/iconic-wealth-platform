/** Every API request reads its server base URL from VITE_API_BASE_URL. */
export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL,
  paystackPublicKey: import.meta.env.VITE_PAYSTACK_PUBLIC_KEY || '',
  demoMode: import.meta.env.VITE_DEMO_MODE === 'true',
  waCommunityUrl:
    import.meta.env.VITE_WA_COMMUNITY_URL ||
    'https://chat.whatsapp.com/LXclI5vQUJg2yyd80Xld7D?s=cl&p=a&iam=2',
  waSupportUrl:
    import.meta.env.VITE_WA_SUPPORT_URL || 'https://wa.me/2348165927232',
} as const;
