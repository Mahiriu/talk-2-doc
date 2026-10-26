import api from "./axios";
import { extractError } from "./extractError";

// A doctor's prescription templates ("My Prescriptions") — see
// backend/medical_records/api.py. Every call throws an Error whose message is
// the server's sentence (e.g. "Medicine 2: Dose must be greater than 0.").

const call = async (request) => {
  try {
    const { data } = await request();
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

export const listPrescriptionTemplates = ({ search, favorites } = {}) =>
  call(() =>
    api.get("/medical-records/prescription-templates", {
      params: { search: search || undefined, favorites: favorites || undefined },
    })
  );

export const createPrescriptionTemplate = (template) =>
  call(() => api.post("/medical-records/prescription-templates", template));

export const updatePrescriptionTemplate = (id, template) =>
  call(() => api.put(`/medical-records/prescription-templates/${id}`, template));

export const deletePrescriptionTemplate = (id) =>
  call(() => api.delete(`/medical-records/prescription-templates/${id}`));

export const duplicatePrescriptionTemplate = (id) =>
  call(() => api.post(`/medical-records/prescription-templates/${id}/duplicate`));

export const setPrescriptionTemplateFavorite = (id, isFavorite) =>
  call(() => api.post(`/medical-records/prescription-templates/${id}/favorite`, { is_favorite: isFavorite }));

// Adds the reviewed lines to an EMR as prescriptions; returns the new ones.
export const applyPrescriptionTemplate = (emrId, { templateId, items }) =>
  call(() =>
    api.post(`/medical-records/emr/${emrId}/prescriptions/from-template`, { template_id: templateId ?? null, items })
  );
