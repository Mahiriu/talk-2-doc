from django.contrib import admin
from .models import Payment, DoctorPayoutDetail, DoctorEarning, Payout, RefundRequest

@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ("id", "appointment", "amount", "currency", "status", "provider", "paid_at", "created_at")
    list_filter = ("status", "provider", "currency")
    search_fields = ("checkout_session_id", "payment_intent_id", "appointment_id")

@admin.register(DoctorPayoutDetail)
class DoctorPayoutDetailAdmin(admin.ModelAdmin):
    list_display = ("id", "doctor", "method", "is_enabled", "account_name", "account_number", "updated_at")
    list_filter = ("method", "is_enabled")
    search_fields = ("account_name", "account_number", "doctor__user__first_name", "doctor__user__last_name")

@admin.register(DoctorEarning)
class DoctorEarningAdmin(admin.ModelAdmin):
    list_display = ("id", "doctor", "appointment", "gross_amount", "platform_fee", "net_amount", "status", "payout", "created_at")
    list_filter = ("status", "currency")
    search_fields = ("doctor__user__first_name", "doctor__user__last_name")

@admin.register(Payout)
class PayoutAdmin(admin.ModelAdmin):
    list_display = ("id", "doctor", "amount", "currency", "status", "method", "reference", "paid_at", "created_by")
    list_filter = ("status", "method", "currency")
    search_fields = ("doctor__user__first_name", "doctor__user__last_name", "reference")

@admin.register(RefundRequest)
class RefundRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "patient", "doctor", "amount", "currency", "status", "requested_at", "reviewed_by")
    list_filter = ("status", "currency")
    search_fields = ("patient__user__first_name", "patient__user__last_name", "doctor__user__first_name", "doctor__user__last_name")
