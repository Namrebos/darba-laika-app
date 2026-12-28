function getEasterSunday(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;

  return new Date(year, month - 1, day);
}

function isSameDate(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getSecondSundayOfMay(year: number) {
  const date = new Date(year, 4, 1);
  const firstSundayOffset = (7 - date.getDay()) % 7;
  const firstSunday = 1 + firstSundayOffset;
  const secondSunday = firstSunday + 7;
  return new Date(year, 4, secondSunday);
}

function getPentecostSunday(year: number) {
  const easter = getEasterSunday(year);
  const result = new Date(easter);
  result.setDate(result.getDate() + 49);
  return result;
}

export function isLatviaHoliday(date: Date) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  const fixedHolidays = new Set([
    "1-1",
    "5-1",
    "5-4",
    "6-23",
    "6-24",
    "11-18",
    "12-24",
    "12-25",
    "12-26",
    "12-31",
  ]);

  if (fixedHolidays.has(`${month}-${day}`)) return true;
  // 4 May and 18 November are observed on the next working day
  // if the holiday itself falls on a weekend.
  for (const [holidayMonth, holidayDay] of [[4, 4], [10, 18]]) {
    const fixed = new Date(year, holidayMonth, holidayDay);
    if (fixed.getDay() === 0 || fixed.getDay() === 6) {
      fixed.setDate(fixed.getDate() + (fixed.getDay() === 0 ? 1 : 2));
      if (isSameDate(date, fixed)) return true;
    }
  }
  // Individually declared dates must be maintained as official decisions arrive.
  if (year === 2023 && month === 5 && day === 29) return true;
  if (year === 2023 && month === 7 && (day === 9 || day === 10)) return true;
  if (year === 2018 && month === 9 && day === 24) return true;

  const easterSunday = getEasterSunday(year);
  const goodFriday = new Date(easterSunday);
  goodFriday.setDate(goodFriday.getDate() - 2);

  const easterMonday = new Date(easterSunday);
  easterMonday.setDate(easterMonday.getDate() + 1);

  const mothersDay = getSecondSundayOfMay(year);
  const pentecostSunday = getPentecostSunday(year);

  return (
    isSameDate(date, goodFriday) ||
    isSameDate(date, easterSunday) ||
    isSameDate(date, easterMonday) ||
    isSameDate(date, mothersDay) ||
    isSameDate(date, pentecostSunday)
  );
}


export function isLatviaNonWorkingDay(date: Date): boolean {
  return date.getDay() === 0 || date.getDay() === 6 || isLatviaHoliday(date);
}

export function isPreHolidayWorkday(date: Date): boolean {
  if (isLatviaNonWorkingDay(date)) return false;
  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  // Observed days are non-working days; the preceding real holiday
  // is already represented by its calendar date.
  return isLatviaHoliday(next);
}

// Standard five-day, eight-hour week. Employer-specific transferred workdays
// and future one-off holidays are not inferred.
export function monthlyNormHours(year: number, month: number): number {
  let total = 0;
  for (const day = new Date(year, month, 1); day.getMonth() === month; day.setDate(day.getDate() + 1)) {
    if (!isLatviaNonWorkingDay(day)) total += isPreHolidayWorkday(day) ? 7 : 8;
  }
  return total;
}
