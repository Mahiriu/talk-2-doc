// Route state for a navigation link to the page already open, which would
// otherwise change nothing on screen. RoutedPage (App.jsx) answers it by
// starting the page over: filters, tabs and half-open forms back to their
// defaults, scrolled to the top, with its data fetched again.
export const PAGE_RESET = { pageReset: true };
