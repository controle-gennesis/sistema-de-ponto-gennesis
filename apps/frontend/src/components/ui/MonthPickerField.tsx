'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DATE_PICKER_FOOTER_ACTION_CLS,
  DATE_PICKER_FOOTER_CLEAR_CLS,
  DATE_PICKER_FOOTER_CLS,
  DATE_PICKER_HEADER_LABEL_BTN_CLS,
  DATE_PICKER_MONTHS_SHORT,
  DATE_PICKER_NAV_BTN_CLS,
  DATE_PICKER_POPOVER_CLS,
  DATE_PICKER_YEAR_PAGE_SIZE,
  datePickerCalendarIconCls,
  datePickerMonthYearButtonCls,
  datePickerTriggerCls,
  datePickerTriggerTextCls,
  datePickerYearPageStart,
} from '@/components/ui/datePickerDropdownUi';

type MonthPickerFieldProps = {
  /** Mês no formato `aaaa-mm`. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  'aria-label'?: string;
};

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function parseYm(s: string): { year: number; month: number } | null {
  const m = s?.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11) return null;
  return { year: Number(m[1]), month };
}

const toYm = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, '0')}`;

/** Seletor só de mês e ano, no mesmo visual do DatePickerField. */
export function MonthPickerField({
  value,
  onChange,
  placeholder = 'Selecione o mês',
  disabled = false,
  'aria-label': ariaLabel,
}: MonthPickerFieldProps) {
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<'months' | 'years'>('months');
  const parsed = parseYm(value);
  const [viewYear, setViewYear] = useState(parsed?.year ?? new Date().getFullYear());
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 280 });

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverH = 250;
    const gap = 6;
    let top = rect.bottom + gap;
    if (top + popoverH > window.innerHeight - 8) top = Math.max(8, rect.top - popoverH - gap);
    const width = 280;
    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    setCoords({ top, left: Math.max(8, left), width });
  }, []);

  useEffect(() => {
    if (parsed) setViewYear(parsed.year);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (!open) setPanel('months');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (panel === 'years') setPanel('months');
      else setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, panel]);

  const yearPageStart = datePickerYearPageStart(viewYear);
  const yearPageEnd = yearPageStart + DATE_PICKER_YEAR_PAGE_SIZE - 1;
  const yearOptions = Array.from({ length: DATE_PICKER_YEAR_PAGE_SIZE }, (_, i) => yearPageStart + i);

  const navigatePrev = () => setViewYear((y) => (panel === 'years' ? y - DATE_PICKER_YEAR_PAGE_SIZE : y - 1));
  const navigateNext = () => setViewYear((y) => (panel === 'years' ? y + DATE_PICKER_YEAR_PAGE_SIZE : y + 1));

  const popover = open ? (
    <div
      ref={popoverRef}
      id={listboxId}
      role="dialog"
      aria-label="Selecionar mês"
      className={DATE_PICKER_POPOVER_CLS}
      style={{ top: coords.top, left: coords.left, width: coords.width }}
    >
      <div className="mb-3 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={navigatePrev}
          className={DATE_PICKER_NAV_BTN_CLS}
          aria-label={panel === 'years' ? 'Anos anteriores' : 'Ano anterior'}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex min-w-0 items-center justify-center gap-0.5">
          {panel === 'months' ? (
            <button
              type="button"
              onClick={() => setPanel('years')}
              className={DATE_PICKER_HEADER_LABEL_BTN_CLS}
              aria-label="Escolher ano"
            >
              {viewYear}
            </button>
          ) : (
            <span className="px-1.5 text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">
              {yearPageStart}–{yearPageEnd}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={navigateNext}
          className={DATE_PICKER_NAV_BTN_CLS}
          aria-label={panel === 'years' ? 'Próximos anos' : 'Próximo ano'}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {panel === 'months' ? (
        <div className="grid grid-cols-3 gap-1 py-1">
          {DATE_PICKER_MONTHS_SHORT.map((label, index) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                onChange(toYm(viewYear, index));
                setOpen(false);
              }}
              className={datePickerMonthYearButtonCls(parsed?.year === viewYear && parsed?.month === index)}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1 py-1">
          {yearOptions.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => {
                setViewYear(y);
                setPanel('months');
              }}
              className={datePickerMonthYearButtonCls(y === viewYear)}
            >
              {y}
            </button>
          ))}
        </div>
      )}

      <div className={DATE_PICKER_FOOTER_CLS}>
        {parsed ? (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
            className={DATE_PICKER_FOOTER_CLEAR_CLS}
          >
            Limpar
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={() => {
            const now = new Date();
            onChange(toYm(now.getFullYear(), now.getMonth()));
            setOpen(false);
          }}
          className={DATE_PICKER_FOOTER_ACTION_CLS}
        >
          Mês atual
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel ?? placeholder}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? listboxId : undefined}
        className={datePickerTriggerCls(open, 'field', false, undefined)}
        data-form-field-trigger="true"
        onClick={() => {
          if (disabled) return;
          if (!open) updatePosition();
          setOpen((v) => !v);
        }}
      >
        <span className={`min-w-0 truncate tabular-nums ${datePickerTriggerTextCls(Boolean(parsed))}`}>
          {parsed ? `${MONTH_NAMES[parsed.month]} de ${parsed.year}` : placeholder}
        </span>
        <Calendar className={datePickerCalendarIconCls('field')} aria-hidden />
      </button>
      {typeof document !== 'undefined' && popover ? createPortal(popover, document.body) : null}
    </>
  );
}
