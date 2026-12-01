// EclipSes: AFFiNE-styled pickers for the employee dialogs (no native browser
// date/time inputs) and the collapsible area of the employee block.
import {
  Button,
  DatePicker,
  IconButton,
  Input,
  Menu,
  Popover,
} from '@affine/component';
import {
  ArrowDownSmallIcon,
  DateTimeIcon,
  HistoryIcon,
} from '@blocksuite/icons/rc';
import clsx from 'clsx';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import * as styles from './employee-pickers.css';
import { parseDayKey } from './model';

// ---- date
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** "seg., 30/11/2026" */
export const formatDayKey = (key: string) => {
  if (!DAY_KEY.test(key)) return '';
  const date = parseDayKey(key);
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'short' });
  return `${weekday}, ${date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })}`;
};

/** Button with the date (pt-BR) that opens AFFiNE's calendar; "YYYY-MM-DD" */
export const DateField = ({
  value,
  onChange,
  placeholder = 'Escolher data',
  block = true,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  block?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const label = formatDayKey(value);
  return (
    <Menu
      rootOptions={{ open, onOpenChange: setOpen }}
      contentOptions={{
        align: 'start',
        className: styles.datePanel,
        onClick: e => e.stopPropagation(),
      }}
      items={
        <DatePicker
          value={DAY_KEY.test(value) ? value : undefined}
          weekDays="Do,Se,Te,Qu,Qu,Se,Sá"
          monthNames="Jan,Fev,Mar,Abr,Mai,Jun,Jul,Ago,Set,Out,Nov,Dez"
          todayLabel="Hoje"
          onChange={next => {
            onChange(next);
            setOpen(false);
          }}
        />
      }
    >
      <Button
        className={clsx(styles.trigger, block && styles.triggerBlock)}
        prefix={<DateTimeIcon />}
        contentClassName={label ? undefined : styles.triggerEmpty}
      >
        {label || placeholder}
      </Button>
    </Menu>
  );
};

// ---- time
const pad = (n: number) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));

const splitTime = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return match ? { h: match[1], m: match[2] } : null;
};

/**
 * Typed text → "HH:MM" (null if invalid). `complete` asks for both digits of
 * the minutes (used while typing); otherwise "9" means 09:00.
 */
const parseTyped = (text: string, complete: boolean) => {
  let [h, m = ''] = text.split(':');
  h = h.replace(/\D/g, '');
  m = m.replace(/\D/g, '');
  if (!text.includes(':') && h.length > 2) {
    // "930" / "0930"
    m = h.slice(-2);
    h = h.slice(0, -2);
  }
  if (!h || h.length > 2) return null;
  if (complete && m.length < 2) return null;
  const hours = Number(h);
  const minutes = Number(m || '0');
  if (hours > 23 || minutes > 59) return null;
  return `${pad(hours)}:${pad(minutes)}`;
};

/** Keeps digits and one ":" — "0930" becomes "09:30" while typing */
const maskTyped = (raw: string) => {
  const clean = raw.replace(/[^\d:]/g, '');
  if (clean.includes(':')) {
    const [h, ...rest] = clean.split(':');
    return `${h.slice(0, 2)}:${rest.join('').slice(0, 2)}`;
  }
  const d = clean.slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};

const TimeColumn = ({
  label,
  options,
  active,
  onPick,
}: {
  label: string;
  options: string[];
  active?: string;
  onPick: (value: string) => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  // the chosen option shows in the middle of the column
  useLayoutEffect(() => {
    const list = ref.current;
    const item = list?.querySelector<HTMLElement>('[data-active="true"]');
    if (list && item) {
      list.scrollTop =
        item.offsetTop - list.clientHeight / 2 + item.offsetHeight / 2;
    }
  }, [active]);
  return (
    <div>
      <div className={styles.timeColumnLabel}>{label}</div>
      <div
        className={styles.timeColumn}
        ref={ref}
        role="listbox"
        aria-label={label}
      >
        {options.map(option => (
          <button
            key={option}
            type="button"
            role="option"
            aria-selected={option === active}
            className={styles.timeOption}
            data-active={option === active}
            onClick={() => onPick(option)}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
};

const TimePanel = ({
  value,
  onChange,
  onDone,
  allowClear,
}: {
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
  allowClear: boolean;
}) => {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const parts = splitTime(value);
  const minutes =
    parts && !MINUTES.includes(parts.m)
      ? [...MINUTES, parts.m].sort()
      : MINUTES;
  const typedOk = !text || parseTyped(text, false) !== null;

  const commitText = (close: boolean) => {
    if (!text) {
      if (allowClear) onChange('');
      else setText(value);
      if (close) onDone();
      return;
    }
    const parsed = parseTyped(text, false);
    if (parsed) {
      onChange(parsed);
      setText(parsed);
      if (close) onDone();
    }
  };

  return (
    <div className={styles.timePanel}>
      <Input
        value={text}
        inputMode="numeric"
        placeholder="HH:MM"
        aria-label="Horário (HH:MM)"
        autoSelect
        autoFocus
        maxLength={5}
        inputStyle={{ fontVariantNumeric: 'tabular-nums' }}
        status={typedOk ? 'default' : 'error'}
        onChange={raw => {
          const next = maskTyped(raw);
          setText(next);
          const parsed = parseTyped(next, true);
          if (parsed) onChange(parsed);
        }}
        onEnter={() => commitText(true)}
        onBlur={() => commitText(false)}
      />
      <div className={styles.timeColumns}>
        <TimeColumn
          label="Hora"
          options={HOURS}
          active={parts?.h}
          onPick={h => onChange(`${h}:${parts?.m ?? '00'}`)}
        />
        <TimeColumn
          label="Min"
          options={minutes}
          active={parts?.m}
          onPick={m => {
            onChange(`${parts?.h ?? '09'}:${m}`);
            onDone();
          }}
        />
      </div>
      <div className={styles.timeFoot}>
        <Button
          variant="plain"
          onClick={() => {
            const now = new Date();
            onChange(`${pad(now.getHours())}:${pad(now.getMinutes())}`);
            onDone();
          }}
        >
          Agora
        </Button>
        {allowClear && value ? (
          <Button
            variant="plain"
            onClick={() => {
              onChange('');
              onDone();
            }}
          >
            Limpar
          </Button>
        ) : null}
      </div>
    </div>
  );
};

/** Button with "09:00" that opens hour/minute columns (and a typed field) */
export const TimeField = ({
  value,
  onChange,
  placeholder = '--:--',
  allowClear = false,
  block = true,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** may be left empty ("Limpar") */
  allowClear?: boolean;
  block?: boolean;
  /** accessible name of the button */
  label?: string;
}) => {
  const [open, setOpen] = useState(false);
  const shown = splitTime(value) ? value : '';
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      contentOptions={{
        align: 'start',
        style: { padding: 0 },
        onClick: e => e.stopPropagation(),
      }}
      content={
        <TimePanel
          value={shown}
          onChange={onChange}
          onDone={() => setOpen(false)}
          allowClear={allowClear}
        />
      }
    >
      <Button
        className={clsx(styles.trigger, block && styles.triggerBlock)}
        prefix={<HistoryIcon />}
        contentClassName={shown ? undefined : styles.triggerEmpty}
        aria-label={label ? `${label}: ${shown || 'sem horário'}` : undefined}
      >
        {shown || placeholder}
      </Button>
    </Popover>
  );
};

// ---- collapsible area
/** Opens/closes its content smoothly (height + fade); content stays mounted */
export const Collapse = ({
  collapsed,
  children,
  className,
}: {
  collapsed: boolean;
  children: ReactNode;
  className?: string;
}) => {
  const [moving, setMoving] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setMoving(true);
    const timer = setTimeout(() => setMoving(false), 240);
    return () => clearTimeout(timer);
  }, [collapsed]);
  return (
    <div
      className={styles.collapse}
      data-collapsed={collapsed}
      data-moving={moving}
      aria-hidden={collapsed || undefined}
      inert={collapsed}
    >
      <div className={styles.collapseInner}>
        {/* padding lives here, so the closed row can reach 0px */}
        <div className={className}>{children}</div>
      </div>
    </div>
  );
};

/** Arrow button of a collapsible part; turns when it closes */
export const CollapseButton = ({
  collapsed,
  onClick,
  label,
  size = '20',
}: {
  collapsed: boolean;
  onClick: () => void;
  label: string;
  size?: '16' | '20' | '24';
}) => (
  <IconButton
    className={styles.chevron}
    size={size}
    data-collapsed={collapsed}
    aria-expanded={!collapsed}
    aria-label={label}
    icon={<ArrowDownSmallIcon />}
    onClick={e => {
      e.stopPropagation();
      onClick();
    }}
  />
);
