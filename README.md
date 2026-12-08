# Talk2Doc

A web-based telehealth care platform with AI scribe and clinical documentation support for freelancing physicians. Patients find a doctor, book and pay for an appointment, and consult over video. During the call, an AI scribe records the consultation, transcribes it in English, Tagalog or Kapampangan, and drafts a S.O.A.P. note that the doctor reviews and signs as part of the patient's medical record.

> **Status:** Completed

**Live app:** https://www.talk2doc.online

---

## Features

- **Patient, doctor, and admin accounts**: sign up with email (OTP verification) or Google Sign-In. Password logins also need an emailed code: admins every time, patients and doctors unless the device is trusted (30 days).
- **Doctor verification**: doctors register with their PRC license; the license photo is read automatically (OCR) to fill in the license details, and admins approve the account.
- **Find a doctor**: search by name or specialty and see who is online now.
- **Appointments**: book, reschedule or cancel consultations, with a queue status and no-show handling.
- **Online payments**: pay through PayMongo (QR Ph), with platform fees, taxes, refunds and doctor earnings handled automatically.
- **Video and audio consultations**: real-time calls powered by LiveKit, with a pre-call connection test and automatic reconnection.
- **AI scribe**: with the patient's consent, the call is recorded and turned into clinical notes:
  - **Recording**: the audio is uploaded in segments during the call, so long consultations are supported (up to 4 hours).
  - **Transcription**: each segment is transcribed with speaker separation (`gpt-4o-transcribe-diarize`, with `whisper-1` as a fallback), and every line is labelled *Physician* or *Patient*.
  - **Dialect restoration**: a second pass corrects Kapampangan words that speech-to-text often mistakes for Tagalog or English sound-alikes, without translating what was said.
  - **S.O.A.P. note**: GPT-4o drafts the chief complaint, diagnosis, allergies and a full Subjective, Objective, Assessment and Plan note, using only what was said in the consultation.
  - **Doctor review**: the draft fills the medical record form, and the doctor reviews, edits and signs it.
- **Clinical documentation**: electronic medical records with review of systems, lab test requests, prescriptions (with reusable templates), patient health history, electronic signatures, and a version history of every change and amendment. Patients can view and download their records as PDF.
- **Chat and notifications**: patients and doctors can message each other and receive updates on appointments.
- **Admin dashboard**: doctor verification, refunds, earnings and platform settings.
- **Security**: sensitive medical data is encrypted at rest, and the database has encrypted backups and a restore procedure.

## Tech Stack

| Layer      | Technology |
|------------|------------|
| Frontend   | React 19, Vite, Tailwind CSS 4, TanStack React Query, React Router 7, Recharts, jsPDF |
| Backend    | Python 3.14, Django 6, Django Ninja (REST API), JWT authentication, Gunicorn |
| Database   | PostgreSQL (Supabase) in production, SQLite locally |
| Storage    | Supabase Storage (S3-compatible) in production, local disk locally |
| AI         | OpenAI `gpt-4o-transcribe-diarize` and `whisper-1` (transcription), `gpt-4o` (S.O.A.P. notes, license OCR) |
| Services   | LiveKit (video calls), PayMongo (payments), Brevo (email), Google OAuth (sign-in) |
| Hosting    | Render, with the custom domains `talk2doc.online` (frontend) and `api.talk2doc.online` (backend) |

## Project Structure

```
talk-2-doc/
├── backend/                  Django API
│   ├── accounts/             Users, authentication, OTP, trusted devices
│   ├── doctors/              Doctor profiles, schedules, PRC license OCR
│   ├── appointments/         Booking, queue, rescheduling, AI scribe consent
│   ├── payments/             PayMongo integration, fees, refunds, earnings
│   ├── telehealth/           LiveKit video calls, AI scribe (transcription and notes)
│   ├── medical_records/      EMR, prescriptions, lab tests, version history
│   ├── chats/                Patient and doctor messaging
│   ├── notifications/        In-app notifications
│   ├── core/                 Shared utilities, encryption, backup and restore
│   └── config/               Django settings and URLs
├── frontend/                 React app
│   └── src/
│       ├── pages/            Patient, doctor and admin pages
│       ├── components/       Shared UI (call room, guides, modals)
│       ├── api/              Backend API calls
│       └── hooks/, utils/    Shared logic
├── docs/erd/                 Entity relationship diagrams
├── render.yaml               Render deployment config
└── DISASTER_RECOVERY.md      Backup and recovery guide
```

## Getting Started

### Prerequisites

- Python 3.14
- Node.js 20+ and npm

### Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows
# source .venv/bin/activate     # macOS/Linux
pip install -r requirements.txt
cp .env.example .env            # then fill in the values you need
python manage.py migrate
python manage.py ensure_superuser   # creates the admin from DJANGO_SUPERUSER_* in .env
python manage.py runserver
```

The API runs at `http://localhost:8000`.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

The app runs at `http://localhost:5173`. The admin login is at `/admin-login`.

## Environment Variables

Copy `backend/.env.example` and `frontend/.env.example` to `.env` and fill them in. **Never commit `.env` files.** Each variable is described in the `.env.example` files.

For local development, most variables can be left blank:
- No `DATABASE_URL`: uses SQLite.
- No Supabase keys: uploads are saved to `backend/media/`.
- No `EMAIL_HOST_USER`: OTP codes print to the terminal instead of being emailed.
- No `PAYMONGO_SECRET_KEY`: payments are simulated.
- No `ENCRYPTION_KEY` with `DEBUG=True`: a development key is used. Production requires a real key.

| Variable | Purpose |
|----------|---------|
| `SECRET_KEY`, `DEBUG`, `ALLOWED_HOSTS` | Django core settings |
| `DATABASE_URL` | PostgreSQL connection string |
| `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, `FRONTEND_URL` | Frontend and backend access |
| `ADMIN_URL`, `API_DOCS_PUBLIC`, `SECURE_HSTS_SECONDS` | Admin path, API docs visibility, HTTPS settings |
| `JWT_ACCESS_MINUTES`, `JWT_REFRESH_DAYS` | Login token lifetimes |
| `ENCRYPTION_KEY` | Fernet key used to encrypt medical data |
| `DJANGO_SUPERUSER_USERNAME`, `DJANGO_SUPERUSER_EMAIL`, `DJANGO_SUPERUSER_PASSWORD` | Admin account created by `ensure_superuser` |
| `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, `PAYMENTS_MODE`, `PAYMONGO_PAYMENT_METHOD_TYPES` | Payments |
| Fee, tax, refund and timing settings (`PLATFORM_FEE_RATE`, `TAX_RATE`, `REFUND_WINDOW_DAYS`, ...) | Business rules, with defaults in `.env.example` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` / `VITE_GOOGLE_CLIENT_ID` | Google Sign-In |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Video calls |
| `TALK2DOC_TRANSCRIBE_DIARIZE` | OpenAI key for the AI scribe and license OCR |
| `SUPABASE_S3_*`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_URL_EXPIRE_SECONDS` | File uploads (IDs, licenses, photos, scribe audio) |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL` | OTP and notification emails via Brevo |
| `BACKUP_ENCRYPTION_PASSPHRASE`, `BACKUP_S3_PREFIX`, `PG_BIN` | Encrypted database backups |
| `VITE_API_URL` | Backend URL used by the frontend |

## Deployment

Both services are deployed on **Render** using [`render.yaml`](render.yaml):

- **Backend**: Python web service running Gunicorn, served at `api.talk2doc.online`.
- **Frontend**: static site built with Vite, served at `www.talk2doc.online`.

Secrets are set manually in the Render dashboard. See the comments in `render.yaml` for setup notes, and [DISASTER_RECOVERY.md](DISASTER_RECOVERY.md) for database backup and restore.
