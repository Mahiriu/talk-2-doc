
from django.contrib import admin
from django.urls import path
from ninja_extra import NinjaExtraAPI
from ninja_jwt.controller import NinjaJWTDefaultController
from accounts.api import router as accounts_router
from appointments.api import router as appointments_router

api = NinjaExtraAPI()
api.register_controllers(NinjaJWTDefaultController)
api.add_router("/accounts/", accounts_router)
api.add_router("/appointments/", appointments_router)

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', api.urls)
]
