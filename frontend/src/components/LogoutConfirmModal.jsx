export default function LogoutConfirmModal({ open, onCancel, onConfirm }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl sm:p-8">
        <h2 className="text-lg font-bold text-gray-900 sm:text-xl">
          Are you sure you want to log out?
        </h2>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-full bg-gray-100 px-6 py-3 text-sm font-bold text-gray-400 transition hover:bg-gray-200 active:brightness-95 sm:flex-none sm:px-8"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 rounded-full bg-red-600 px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 active:brightness-95 sm:flex-none sm:px-10"
          >
            Log out
          </button>
        </div>
      </div>
    </div>
  );
}
