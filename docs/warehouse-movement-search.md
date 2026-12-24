# Warehouse movement history search

Choose a date window, a literal material substring, a movement kind and earliest/latest order. The server applies the authorized project and filters before its keyset page. The same cursor includes creation time and a stable UUID, so equal timestamps are not skipped. The normal newest-first history with no extra filters keeps its existing route. A filtered or oldest-first search is limited to 366 days of span; use a shorter period for long histories.

The search does not return purchase/client rates or change procurement, movement, stock, or expense records. Filters and output reset when changing project or identity. PostgreSQL uses the existing movement RLS as the calling role; a different project remains unavailable.