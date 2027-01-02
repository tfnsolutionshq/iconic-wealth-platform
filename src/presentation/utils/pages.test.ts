import { describe, expect, it, vi } from "vitest";
import { fetchAllPages } from "./pages";

describe("fetchAllPages", () => {
  it("collects the rows from every page in order", async () => {
    const fetchPage = vi.fn(async (page: number) => ({ data: [page], lastPage: 3 }));
    await expect(fetchAllPages(fetchPage)).resolves.toEqual([1, 2, 3]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it("stops after one request when the list is empty", async () => {
    const fetchPage = vi.fn(async () => ({ data: [], lastPage: 0 }));
    await expect(fetchAllPages(fetchPage)).resolves.toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});
