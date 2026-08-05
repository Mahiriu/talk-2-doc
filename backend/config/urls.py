
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import path
from ninja_extra import NinjaExtraAPI
from ninja_jwt.controller import NinjaJWTDefaultController
from accounts.api import router as accounts_router
from appointments.api import router as appointments_router
from telehealth.api import router as telehealth_router
from doctors.api import router as doctors_router
from medical_records.api import router as medical_records_router
from notifications.api import router as notifications_router
from core.api import router as core_router
from chats.api import router as chat_router
from payments.api import router as payments_router

api = NinjaExtraAPI()
api.register_controllers(NinjaJWTDefaultController)
api.add_router("/accounts/", accounts_router)
api.add_router("/appointments/", appointments_router)
api.add_router("/telehealth/", telehealth_router)
api.add_router("/doctors/", doctors_router)
api.add_router("/medical-records/", medical_records_router)
api.add_router("/notifications/", notifications_router)
api.add_router("/core/", core_router)
api.add_router("/chats/", chat_router)
api.add_router("/payments/", payments_router)

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', api.urls)
]


# Local development only. django.conf.urls.static.static() returns [] whenever
# DEBUG is False, so this adds no route in production - do not rely on it to
# serve uploads on Render. Deployed environments set the Supabase Storage
# credentials instead (see config/settings.py), and .url then returns a signed
# Supabase link that never touches this host.
urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
