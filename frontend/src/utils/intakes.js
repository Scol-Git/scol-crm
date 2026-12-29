// Intake helpers for creating applications. No imports, so the node test
// runner can load this file directly.

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "January 2027" -> { month: 1, year: 2027, label: 'Jan 2027', value: '1-2027' } | null
export const parseIntakeString = (str) => {
  const [name, yr] = String(str).trim().split(/\s+/);
  const key = (name || '').slice(0, 3).toLowerCase();
  const month = MONTH_LABELS.findIndex((m) => m.toLowerCase() === key) + 1;
  const year = Number(yr);
  if (!month || !Number.isInteger(year)) return null;
  return { month, year, label: `${MONTH_LABELS[month - 1]} ${year}`, value: `${month}-${year}` };
};

// Selectable intakes from GET /crm/courses/{id} (courseDetails.intakeDates).
export const getIntakeOptions = (course) => (
  (course?.intakeDates?.intakes ?? []).map(parseIntakeString).filter(Boolean)
);

// Which option to start on: the intake shown on the card that was clicked, or
// the only one there is. Otherwise '' so the user has to choose.
// `cardIntake` is the search result's { name, year }, e.g. 'JAN 2026' or 'Jan'.
export const pickInitialIntake = (options, cardIntake) => {
  if (cardIntake) {
    const parsed = parseIntakeString(`${cardIntake.name ?? ''} ${cardIntake.year ?? ''}`);
    if (parsed && options.some((o) => o.value === parsed.value)) return parsed.value;
  }
  return options.length === 1 ? options[0].value : '';
};
