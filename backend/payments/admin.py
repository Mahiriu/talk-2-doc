from django.contrib import admin
from .models import Payment

@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ("id", "appointment", "amount", "currency", "status", "provider", "paid_at", "created_at")
    list_filter = ("status", "provider", "currency")
    search_fields = ("checkout_session_id", "payment_intend_id", "appointment_id")