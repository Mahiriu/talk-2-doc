import { createContext, useContext } from "react";

// Provided by <UserGuideProvider> (components/UserGuide.jsx), which wraps the
// whole app so the tour survives page-to-page navigation. Kept in its own
// file so components can import the hook without importing the provider.
export const UserGuideContext = createContext(null);

const NO_GUIDE = {
  topics: [],
  openGuide: () => {},
  startTour: () => {},
};

// { topics, openGuide(), startTour({ topicKey, returnTo }) }
//   topics    - this user's guide topics ([] for guests and admins)
//   openGuide - opens the readable guide list
//   startTour - starts the guided tour, optionally from one topic
export function useUserGuide() {
  return useContext(UserGuideContext) ?? NO_GUIDE;
}
