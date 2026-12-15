"use client";

import { CalendarDateTime, getLocalTimeZone, parseDateTime, parseTime, today, type Time } from "@internationalized/date";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Button as AriaButton, Calendar, CalendarCell, CalendarGrid, CalendarGridBody, CalendarGridHeader, CalendarHeaderCell, DateInput, DatePicker, DateSegment, Dialog, Group, Heading, I18nProvider, Popover, TimeField as AriaTimeField,
} from "react-aria-components";
import { cn } from "./cn";
import { FieldErrors, FieldHelp, FieldLabel, fieldClass, inputClass } from "./field-parts";

interface FieldProps {
  name: string;
  label: ReactNode;
  defaultValue?: string;
  description?: ReactNode;
  errors?: string[] | undefined;
  optional?: boolean;
  className?: string;
  /** The same text the form submits; "" when the field is empty or incomplete. */
  onValueChange?: (value: string) => void;
}

// `read-only:` in inputClass matches any element that is not an input, this group included: put the editable look back.
const groupClass = cn(inputClass, "read-only:bg-card read-only:text-foreground flex items-center gap-1 pr-1 focus-within:border-focus focus-within:shadow-[inset_0_0_0_0.5px_var(--focus)]");
const iconButton = "grid size-9 shrink-0 cursor-pointer place-items-center rounded-control text-muted-foreground outline-none hover:bg-muted data-focus-visible:outline-2 data-focus-visible:outline-focus pointer-coarse:size-11 [&_svg]:size-5";

function Segments() {
  return (
    <DateInput className="tabular flex min-w-0 flex-1 items-center">
      {(segment) => <DateSegment segment={segment} className="rounded-sm px-0.5 outline-none data-placeholder:text-placeholder data-focused:bg-brand data-focused:text-white data-[type=literal]:px-0" />}
    </DateInput>
  );
}

function ClearButton({ onPress, label }: { onPress: () => void; label: string }) {
  // slot={null}: inside a DatePicker every button would open the calendar otherwise.
  return <AriaButton slot={null} aria-label={label} onPress={onPress} className={iconButton}><X aria-hidden /></AriaButton>;
}

function MonthCalendar() {
  return (
    <Calendar className="flex flex-col gap-2">
      <header className="flex items-center justify-between">
        <AriaButton slot="previous" className={iconButton}><ChevronLeft aria-hidden /></AriaButton>
        <Heading className="text-label-md first-letter:uppercase" />
        <AriaButton slot="next" className={iconButton}><ChevronRight aria-hidden /></AriaButton>
      </header>
      <CalendarGrid weekdayStyle="short">
        <CalendarGridHeader>{(day) => <CalendarHeaderCell className="size-10 text-label-sm text-muted-foreground">{day.replace(".", "")}</CalendarHeaderCell>}</CalendarGridHeader>
        <CalendarGridBody>
          {(date) => (
            <CalendarCell
              date={date}
              className="tabular grid size-10 cursor-pointer place-items-center rounded-control text-body-md outline-none hover:bg-muted data-outside-month:invisible data-selected:bg-brand data-selected:font-semibold data-selected:text-white data-disabled:cursor-default data-disabled:text-muted-foreground data-focus-visible:outline-2 data-focus-visible:outline-offset-2 data-focus-visible:outline-focus"
            />
          )}
        </CalendarGridBody>
      </CalendarGrid>
    </Calendar>
  );
}

const parsedDateTime = (text: string | undefined): CalendarDateTime | null => (text ? parseDateTime(text) : null);

/**
 * Day and time in the design system: dd/mm/aaaa, 24 h, typed or picked in a calendar. Submits the
 * wall-clock text "YYYY-MM-DDTHH:mm" (no time zone), "" when empty. `defaultTime` is the hour a day picked
 * in the calendar starts with.
 */
export function DateTimeField({ name, label, defaultValue, description, errors, optional, className, onValueChange, defaultTime = "00:00" }: FieldProps & { defaultTime?: string }) {
  const [value, setValue] = useState(() => parsedDateTime(defaultValue));
  const change = (next: CalendarDateTime | null) => {
    setValue(next);
    onValueChange?.(next ? next.toString().slice(0, 16) : "");
  };
  const day = today(getLocalTimeZone());
  const time = parseTime(defaultTime);
  return (
    <I18nProvider locale="pt-BR">
      <DatePicker
        value={value} onChange={change} granularity="minute" hourCycle={24} shouldForceLeadingZeros placeholderValue={new CalendarDateTime(day.year, day.month, day.day, time.hour, time.minute)}
        isInvalid={Boolean(errors?.length)} validationBehavior="aria" className={cn(fieldClass, className)}
      >
        <FieldLabel optional={optional}>{label}</FieldLabel>
        <Group className={groupClass}>
          <Segments />
          {value && optional ? <ClearButton label="Limpar data e hora" onPress={() => change(null)} /> : null}
          <AriaButton className={iconButton}><CalendarDays aria-hidden /></AriaButton>
        </Group>
        <FieldHelp>{description}</FieldHelp>
        <FieldErrors errors={errors} />
        <Popover className="rounded-card border border-border bg-card p-3 text-foreground shadow-md">
          <Dialog className="outline-none"><MonthCalendar /></Dialog>
        </Popover>
      </DatePicker>
      <input type="hidden" name={name} value={value ? value.toString().slice(0, 16) : ""} />
    </I18nProvider>
  );
}

/** A time of day, 24 h. Submits "HH:mm", "" when empty. */
export function TimeField({ name, label, defaultValue, description, errors, optional, className, onValueChange }: FieldProps) {
  const [value, setValue] = useState<Time | null>(() => (defaultValue ? parseTime(defaultValue) : null));
  const change = (next: Time | null) => {
    setValue(next);
    onValueChange?.(next ? next.toString().slice(0, 5) : "");
  };
  return (
    <I18nProvider locale="pt-BR">
      <AriaTimeField value={value} onChange={change} hourCycle={24} shouldForceLeadingZeros isInvalid={Boolean(errors?.length)} validationBehavior="aria" className={cn(fieldClass, className)}>
        <FieldLabel optional={optional}>{label}</FieldLabel>
        <Group className={groupClass}>
          <Segments />
          {value && optional ? <ClearButton label="Limpar horário" onPress={() => change(null)} /> : null}
        </Group>
        <FieldHelp>{description}</FieldHelp>
        <FieldErrors errors={errors} />
      </AriaTimeField>
      <input type="hidden" name={name} value={value ? value.toString().slice(0, 5) : ""} />
    </I18nProvider>
  );
}
