import { formatBrPhone } from "@/shared/domain/phone";
import type { MemberDetail } from "../application/read-models";
import type { MemberEditFormValues } from "./member-edit-form";

const day = (iso: string) => iso.split("-").reverse().join("/");

/** The stored card as the edit form starts: dates as dd/mm/aaaa, phone with DDD, blanks for nothing. */
export function memberEditValues(m: MemberDetail): MemberEditFormValues {
  return {
    memberId: m.id,
    fullName: m.fullName,
    cpfMasked: m.cpfMasked,
    birthDate: day(m.birthDate),
    email: m.email ?? "",
    loginEmail: m.loginEmailMasked ?? m.email ?? "",
    phone: m.phone ? formatBrPhone(m.phone) : "",
    enrollmentCode: m.enrollmentCode ?? "",
    course: m.course ?? "",
    classGroup: m.classGroup ?? "",
    validUntil: m.validUntil ? day(m.validUntil) : "",
    jobTitle: m.jobTitle ?? "",
    department: m.department ?? "",
  };
}
