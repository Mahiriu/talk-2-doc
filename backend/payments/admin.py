from django.contrib import admin
from .models import Payment, DoctorPayoutDetail, DoctorEarning, Payout, PaymentTransaction, RefundRequest

@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ("id", "appointment", "receipt_number", "total_amount", "currency", "status", "mode", "payment_method_used", "paid_at", "created_at")
    list_filter = ("status", "mode", "provider", "currency")
    search_fields = ("checkout_session_id", "payment_intent_id", "appointment_id", "receipt_number")

@admin.register(DoctorPayoutDetail)
class DoctorPayoutDetailAdmin(admin.ModelAdmin):
    list_display = ("id", "doctor", "method", "is_enabled", "account_name", "account_number", "updated_at")
    list_filter = ("method", "is_enabled")
    search_fields = ("account_name", "account_number", "doctor__user__first_name", "doctor__user__last_name")

@admin.register(DoctorEarning)
class DoctorEarningAdmin(admin.ModelAdmin):
    list_display = ("id", "doctor", "appointment", "gross_amount", "platform_fee", "net_amount", "status", "release_after", "payout", "created_at")
    list_filter = ("status", "currency")
    search_fields = ("doctor__user__first_name", "doctor__user__last_name")

@admin.register(Payout)
class PayoutAdmin(admin.ModelAdmin):
    list_display = ("id", "doctor", "amount", "currency", "status", "method", "reference", "paid_at", "created_by")
    list_filter = ("status", "method", "currency")
    search_fields = ("doctor__user__first_name", "doctor__user__last_name", "reference")

@admin.register(RefundRequest)
class RefundRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "patient", "doctor", "amount", "currency", "reason_code", "status", "disbursement_status", "method", "requested_at", "reviewed_by")
    list_filter = ("status", "disbursement_status", "method", "reason_code", "is_automatic", "currency")
    search_fields = ("patient__user__first_name", "patient__user__last_name", "doctor__user__first_name", "doctor__user__last_name", "refund_number", "gateway_refund_id", "manual_reference")

@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(admin.ModelAdmin):
    """Read-only: the ledger is append-only, corrections are new entries."""
    list_display = ("id", "kind", "amount", "currency", "mode", "payment", "refund", "payout", "original", "reference", "created_at")
    list_filter = ("kind", "mode", "currency")
    search_fields = ("reference", "description")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
