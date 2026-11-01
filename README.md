# Talk2Doc

A web-based telehealth platform that connects patients with licensed doctors for online consultations — from finding a doctor and booking an appointment to paying, consulting over video, and receiving medical records.

> **Status:** In development

**Live app:** https://talk2doc-frontend.onrender.com

---

## Features

- **Patient, doctor, and admin accounts** — sign up with email (OTP verification) or Google Sign-In. Password logins also need an emailed code: admins every time, patients and doctors unless the device is trusted (30 days).
- **Doctor verification** — doctors register with their PRC license; the ID photo is read automatically (OCR) to fill in license details, and admins approve accounts.
- **Find a doctor** — search by name or specialty and see who is online now.
- **Appointments** — book, reschedule, or cancel consultations.
- **Online payments** — pay through PayMongo, with refund and cancellation handling.
- **Video and audio consultations** — real-time calls powered by LiveKit, with a pre-call connection test and automatic reconnection.
- **AI scribe** — transcribes the consultation and drafts S.O.A.P. notes for the doctor.
- **Medical records** — doctors write and sign consultation notes; patients can view and download them as PDF.
- **Chat and notifications** — message between patient and doctor and get updates on appointments.

## Tech Stack

| Layer      | Technology |
|------------|------------|
| Frontend   | React 19, Vite, Tailwind CSS 4, React Query, React Router |
| Backend    | Django 6, Django Ninja (REST API), JWT authentication |
| Database   | PostgreSQL (Supabase) in production, SQLite locally |
| Storage    | Supabase Storage (S3-compatible) |
| Services   | LiveKit (calls), PayMongo (payments), OpenAI (transcription), Brevo (email), Google OAuth |
| Hosting    | Render |

## Project Structure

```
talk-2-doc/
├── backend/                Django API
│   ├── accounts/           Users, authentication, OTP
│   ├── doctors/            Doctor profiles, license OCR
│   ├── appointments/       Booking and scheduling
│   ├── payments/           PayMongo integration, refunds
│   ├── telehealth/         Video calls, AI scribe
│   ├── medical_records/    Consultation notes
│   ├── chats/              Messaging
│   ├── notifications/      User notifications
│   ├── core/               Shared utilities, backup/restore
│   └── config/             Django settings and URLs
├── frontend/               React app
├── render.yaml             Render deployment config
└── DISASTER_RECOVERY.md    Backup and recovery guide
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
python manage.py createsuperuser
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

The app runs at `http://localhost:5173`.

## Environment Variables

Copy `backend/.env.example` and `frontend/.env.example` to `.env` and fill them in. **Never commit `.env` files.**

For local development, most variables can be left blank:
- No `DATABASE_URL` → uses SQLite.
- No Supabase keys → uploads are saved to `backend/media/`.
- No `EMAIL_HOST_USER` → OTP codes print to the terminal instead of being emailed.

| Variable | Purpose |
|----------|---------|
| `SECRET_KEY`, `DEBUG`, `ALLOWED_HOSTS` | Django core settings |
| `DATABASE_URL` | PostgreSQL connection string |
| `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, `FRONTEND_URL` | Frontend ↔ backend access |
| `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET` | Payments |
| `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` | Google Sign-In |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Video calls |
| `TALK2DOC_TRANSCRIBE_DIARIZE` | OpenAI key for the AI scribe |
| `SUPABASE_S3_*`, `SUPABASE_STORAGE_BUCKET` | File uploads (IDs, licenses, photos) |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL` | OTP emails via Brevo |
| `VITE_API_URL` | Backend URL used by the frontend |

## Deployment

Both services are deployed on **Render** using [`render.yaml`](render.yaml):

- **Backend** — Python web service running Gunicorn.
- **Frontend** — static site built with Vite.

Secrets are set manually in the Render dashboard. See the comments in `render.yaml` for setup notes, and [DISASTER_RECOVERY.md](DISASTER_RECOVERY.md) for database backup and restore.

## Team

| Name | Role |
|------|------|
|      |      |
