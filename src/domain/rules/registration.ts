import { ageOn } from './calendar';

export const NG_STATES = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'] as const;
/** The API only accepts 'FCT'; people see 'FCT (Abuja)'. */
export const NG_STATE_OPTIONS = NG_STATES.map((value) => ({ value, label: value === 'FCT' ? 'FCT (Abuja)' : value }));
export const HEARD_OPTIONS = ['A member referred me', 'Social media', 'Advert', 'Church or event', 'Friend or family (not a member)', 'Other'] as const;
export const REFERRAL_OPTION = HEARD_OPTIONS[0];
export const MIN_AGE = 18; // assumption, pending client confirmation

export interface RegistrationDetails {
  firstName: string; lastName: string; dateOfBirth: string; email: string; phone: string;
  stateOfResidence: string; address: string; heardAboutUs: string; referredBy: string;
}
export type FieldErrors<T> = Partial<Record<keyof T, string>>;

export const isEmail = (v: string) => /^\S+@\S+\.\S+$/.test(v);
export const isPhone = (v: string) => v.replace(/\D/g, '').length >= 11;

/** API field names → the names used by the registration form. */
export const REGISTRATION_API_FIELDS: Record<string, keyof RegistrationDetails> = {
  first_name: 'firstName',
  last_name: 'lastName',
  dob: 'dateOfBirth',
  email: 'email',
  phone: 'phone',
  state_of_residence: 'stateOfResidence',
  residential_address: 'address',
  how_heard_about_us: 'heardAboutUs',
  referred_by: 'referredBy',
};

/** Converts `{ email: ['already taken'] }` from the API into inline form errors. */
export function mapRegistrationErrors(
  errors: Record<string, string[]>,
): FieldErrors<RegistrationDetails> {
  const out: FieldErrors<RegistrationDetails> = {};
  for (const [apiField, messages] of Object.entries(errors)) {
    const field = REGISTRATION_API_FIELDS[apiField];
    if (!field) continue;
    const message = (Array.isArray(messages) ? messages : [messages])
      .filter(Boolean)
      .join(' ');
    if (!message) continue;
    out[field] = out[field] ? `${out[field]} ${message}` : message;
  }
  return out;
}

/** Register step 1 (WEB-09). */
export function validateDetails(d: RegistrationDetails, today: Date): FieldErrors<RegistrationDetails> {
  const e: FieldErrors<RegistrationDetails> = {};
  if (!d.firstName.trim()) e.firstName = 'Enter your first name.';
  if (!d.lastName.trim()) e.lastName = 'Enter your last name.';
  if (!d.dateOfBirth) e.dateOfBirth = 'Enter your date of birth.';
  else if (ageOn(d.dateOfBirth, today) < MIN_AGE) e.dateOfBirth = `You must be ${MIN_AGE} or older to join.`;
  if (!isEmail(d.email)) e.email = 'Enter a valid email address.';
  if (!isPhone(d.phone)) e.phone = 'Enter an 11-digit phone number.';
  if (!(NG_STATES as readonly string[]).includes(d.stateOfResidence)) e.stateOfResidence = 'Select your state of residence.';
  if (d.address.trim().length < 5) e.address = 'Enter your residential address.';
  if (!d.heardAboutUs) e.heardAboutUs = 'Tell us how you heard about us.';
  else if (d.heardAboutUs === REFERRAL_OPTION && !d.referredBy.trim()) e.referredBy = 'Enter the member ID or phone number of the person who referred you.';
  return e;
}

  /** Password rules used by the "Create your password" modal. */
export const PASSWORD_RULES: { label: string; test: (p: string) => boolean }[] = [
  { label: 'At least 8 characters', test: p => p.length >= 8 },
  { label: 'Upper and lower case letters', test: p => /[A-Z]/.test(p) && /[a-z]/.test(p) },
  { label: 'At least one number', test: p => /\d/.test(p) },
];
export const isStrongPassword = (p: string) => PASSWORD_RULES.every(r => r.test(p));

/**
 * Formats a `referred_by` value from the API or domain state into a display string.
 * Supports plain strings, `{ id, member_id, full_name }` referrer objects, or nullish values.
 */
export function formatReferrer(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const rec = value as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const fullName =
    str(rec.full_name) ||
    str(rec.fullName) ||
    str(rec.name) ||
    [str(rec.first_name ?? rec.firstName), str(rec.last_name ?? rec.lastName)]
      .filter(Boolean)
      .join(' ');
  const code = str(rec.member_id) || str(rec.memberId);
  if (fullName && code) return `${fullName} (${code})`;
  if (fullName) return fullName;
  if (code) return code;
  return str(rec.id) || undefined;
}
