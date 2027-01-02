import type { NewAdminMemberInput } from "@/domain/repositories";
import {
  ageOn,
  HEARD_OPTIONS,
  isEmail,
  isPhone,
  isStrongPassword,
  MIN_AGE,
  NG_STATES,
  REFERRAL_OPTION,
} from "@/domain/rules";

export type AddMemberForm = {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: NewAdminMemberInput["gender"];
  email: string;
  phone: string;
  stateOfResidence: string;
  residentialAddress: string;
  howHeardAboutUs: string;
  referredBy: string;
  nextOfKinName: string;
  nextOfKinRelationship: string;
  nextOfKinPhone: string;
  password: string;
  passwordConfirmation: string;
};
export type AddMemberFormField = keyof AddMemberForm;
export type AddMemberErrors = Partial<Record<AddMemberFormField, string>>;

export const EMPTY_ADD_MEMBER_FORM: AddMemberForm = {
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  gender: "Female",
  email: "",
  phone: "",
  stateOfResidence: "",
  residentialAddress: "",
  howHeardAboutUs: "",
  referredBy: "",
  nextOfKinName: "",
  nextOfKinRelationship: "",
  nextOfKinPhone: "",
  password: "",
  passwordConfirmation: "",
};

export const GENDER_OPTIONS: NewAdminMemberInput["gender"][] = [
  "Female",
  "Male",
  "Other",
];
export const RELATIONSHIP_OPTIONS = [
  "Spouse",
  "Parent",
  "Sibling",
  "Child",
  "Relative",
  "Friend",
  "Other",
] as const;

/** API field names → the names used by the Add member form. */
const ADD_MEMBER_API_FIELDS: Record<string, AddMemberFormField> = {
  first_name: "firstName",
  last_name: "lastName",
  dob: "dateOfBirth",
  date_of_birth: "dateOfBirth",
  gender: "gender",
  email: "email",
  phone: "phone",
  state_of_residence: "stateOfResidence",
  residential_address: "residentialAddress",
  address: "residentialAddress",
  how_heard_about_us: "howHeardAboutUs",
  referred_by: "referredBy",
  next_of_kin_name: "nextOfKinName",
  next_of_kin_relationship: "nextOfKinRelationship",
  relationship: "nextOfKinRelationship",
  next_of_kin_phone: "nextOfKinPhone",
  password: "password",
  password_confirmation: "passwordConfirmation",
};

export function validateAddMember(form: AddMemberForm): AddMemberErrors {
  const errors: AddMemberErrors = {};
  if (!form.firstName.trim()) errors.firstName = "Enter the first name.";
  if (!form.lastName.trim()) errors.lastName = "Enter the last name.";

  const dob = new Date(form.dateOfBirth);
  if (!form.dateOfBirth || Number.isNaN(dob.getTime())) {
    errors.dateOfBirth = "Enter a valid date of birth.";
  } else if (form.dateOfBirth > new Date().toISOString().slice(0, 10)) {
    errors.dateOfBirth = "Date of birth cannot be in the future.";
  } else if (ageOn(form.dateOfBirth, new Date()) < MIN_AGE) {
    errors.dateOfBirth = `Must be ${MIN_AGE} or older.`;
  }

  if (!form.gender) errors.gender = "Select a gender.";
  if (!isEmail(form.email)) errors.email = "Enter a valid email address.";
  if (form.phone.trim() && !isPhone(form.phone))
    errors.phone = "Enter an 11-digit phone number.";
  if (!(NG_STATES as readonly string[]).includes(form.stateOfResidence))
    errors.stateOfResidence = "Select a state of residence.";
  if (form.residentialAddress.trim().length < 5)
    errors.residentialAddress = "Enter the residential address.";
  if (!(HEARD_OPTIONS as readonly string[]).includes(form.howHeardAboutUs))
    errors.howHeardAboutUs = "Select how you heard about us.";
  if (
    form.howHeardAboutUs === REFERRAL_OPTION &&
    !form.referredBy.trim()
  )
    errors.referredBy = "Enter the referring member’s ID or phone number.";

  if (!form.nextOfKinName.trim())
    errors.nextOfKinName = "Enter the next of kin’s name.";
  if (!form.nextOfKinRelationship)
    errors.nextOfKinRelationship = "Select a relationship.";
  if (!isPhone(form.nextOfKinPhone))
    errors.nextOfKinPhone = "Enter an 11-digit phone number.";
  if (!isStrongPassword(form.password))
    errors.password =
      "Use at least 8 characters with upper and lower case letters and a number.";
  if (form.password !== form.passwordConfirmation)
    errors.passwordConfirmation = "Passwords do not match.";
  return errors;
}

/** Converts API validation messages into inline form errors. */
export function mapAddMemberErrors(
  fields: Record<string, string[]>,
): AddMemberErrors {
  const errors: AddMemberErrors = {};
  for (const [apiField, messages] of Object.entries(fields)) {
    const field = ADD_MEMBER_API_FIELDS[apiField];
    if (!field) continue;
    const message = (Array.isArray(messages) ? messages : [messages])
      .filter(Boolean)
      .join(" ");
    if (!message) continue;
    errors[field] = errors[field]
      ? `${errors[field]} ${message}`
      : message;
  }
  return errors;
}

export const toNewMember = (form: AddMemberForm): NewAdminMemberInput => ({
  firstName: form.firstName.trim(),
  lastName: form.lastName.trim(),
  dateOfBirth: form.dateOfBirth,
  gender: form.gender,
  email: form.email.trim(),
  phone: form.phone.trim() || undefined,
  stateOfResidence: form.stateOfResidence,
  residentialAddress: form.residentialAddress.trim(),
  howHeardAboutUs: form.howHeardAboutUs,
  nextOfKinName: form.nextOfKinName.trim(),
  nextOfKinRelationship: form.nextOfKinRelationship,
  nextOfKinPhone: form.nextOfKinPhone.trim(),
  password: form.password,
  referredBy: form.referredBy.trim() || null,
});
