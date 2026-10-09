import { DoctorDirectory } from "./PatientOverview";

// How many doctors a logged-in patient sees per page.
const DOCTORS_PER_PAGE = 15;

// "Find a doctor" for logged-in patients (/find-doctors): the same search,
// filters and doctor cards as the public page, but paginated, with a Back button and
// without the site footer. Guests keep using PatientOverview; App.jsx routes each kind
// of visitor to the right one.
export default function PatientDoctors() {
  return <DoctorDirectory allowGuest={false} pageSize={DOCTORS_PER_PAGE} showFooter={false} showBack />;
}
