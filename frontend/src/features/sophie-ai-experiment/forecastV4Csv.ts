// Local copy of the existing POS CSV reader to keep this experiment independent of app state/data.
export function csvRows(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;
  const source = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

  function finishField() {
    row.push(field);
    field = "";
    closed = false;
  }

  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[index + 1] === '"') {
        field += '"';
        index++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "," || char === "\n") {
      finishField();
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) {
      quoted = true;
    } else if (char === '"' || closed) {
      throw new Error(`Invalid CSV quoting in record ${rows.length + 1}.`);
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error(`Unclosed quote in record ${rows.length + 1}.`);
  finishField();
  rows.push(row);
  return rows.filter(values => values.some(value => value.trim()));
}
