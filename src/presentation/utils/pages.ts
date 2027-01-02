/** Loads every page of a paginated list, so exports include more than the page on screen. */
export async function fetchAllPages<T>(
  fetchPage: (page: number) => Promise<{ data: T[]; lastPage: number }>,
): Promise<T[]> {
  const rows: T[] = [];
  let page = 1;
  let lastPage = 1;
  do {
    const result = await fetchPage(page);
    rows.push(...result.data);
    lastPage = result.lastPage;
    page += 1;
  } while (page <= lastPage);
  return rows;
}
