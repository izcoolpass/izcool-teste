/** Rows per page of the in-memory tables on the import review. */
export const REVIEW_PAGE_SIZE = 25;

export interface PageView<Row> {
  rows: Row[];
  page: number;
  pageCount: number;
  /** 1-based positions of the first and last row shown (0 and 0 for an empty list). */
  from: number;
  to: number;
}

/** One page of an in-memory list; the requested page is clamped into 1..pageCount (an empty list has one page). Pure. */
export function pageOf<Row>(rows: readonly Row[], requested: number, size: number = REVIEW_PAGE_SIZE): PageView<Row> {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(Math.max(1, Math.trunc(requested) || 1), pageCount);
  const start = (page - 1) * size;
  const slice = rows.slice(start, start + size);
  return { rows: slice, page, pageCount, from: slice.length ? start + 1 : 0, to: start + slice.length };
}
