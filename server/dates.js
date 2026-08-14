const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(n) {
  return String(n).padStart(2, "0");
}

/** Calendar Y/M/D, ignoring timezone so UTC midnight is not the previous local day. */
export function calendarParts(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const utcMidnight =
      value.getUTCHours() === 0 &&
      value.getUTCMinutes() === 0 &&
      value.getUTCSeconds() === 0 &&
      value.getUTCMilliseconds() === 0;
    if (utcMidnight) {
      return { y: value.getUTCFullYear(), m: value.getUTCMonth() + 1, d: value.getUTCDate() };
    }
    return { y: value.getFullYear(), m: value.getMonth() + 1, d: value.getDate() };
  }
  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

export function formatDateOnly(value) {
  const parts = calendarParts(value);
  if (!parts) return value;
  return `${parts.y}-${pad(parts.m)}-${pad(parts.d)}`;
}

export function formatMonthLabel(value) {
  const parts = calendarParts(value);
  if (!parts) return String(value ?? "");
  return `${MONTHS[parts.m - 1]} ${parts.y}`;
}

export function formatTimestamp(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return formatDateOnly(value);
  const midnight =
    (value.getUTCHours() === 0 && value.getUTCMinutes() === 0 && value.getUTCSeconds() === 0) ||
    (value.getHours() === 0 && value.getMinutes() === 0 && value.getSeconds() === 0);
  if (midnight) return formatDateOnly(value);
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

export function looksMonthly(key, values) {
  if (/month|period/i.test(String(key))) return true;
  return values.every((v) => {
    const parts = calendarParts(v);
    return parts && parts.d === 1;
  });
}
