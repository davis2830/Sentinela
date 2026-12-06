import { useEffect, useMemo, useState } from "react";

export function useClientPagination<T>(items: T[], pageSize = 25) {
  const [page, setPage] = useState(1);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  const directory = useMemo(
    () => ({
      page: safePage,
      setPage,
      meta: {
        total,
        page: safePage,
        page_size: pageSize,
        total_pages: totalPages,
        has_next: safePage * pageSize < total,
      },
      isFetching: false,
      isError: false,
    }),
    [safePage, total, pageSize, totalPages]
  );

  return { pageItems, directory, page: safePage, setPage };
}
