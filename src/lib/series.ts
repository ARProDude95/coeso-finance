export function monthsShort(rows: { key: string }[]) {
  return rows.map((r) => {
    const [y, m] = r.key.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short" });
  });
}
