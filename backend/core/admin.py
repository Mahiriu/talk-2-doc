from django.contrib import admin
from .models import ActivityLog


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "user", "action", "module", "status", "details")
    list_filter = ("action", "status", "created_at")
    search_fields = ("user__email", "user__first_name", "user__last_name", "details")
    date_hierarchy = "created_at"
    ordering = ("-created_at",)
    # This is an append-only audit trail; it should never be edited or
    # hand-created through the admin — only viewed.
    readonly_fields = ("user", "action", "status", "details", "created_at")

    @admin.display(description="Module")
    def module(self, obj):
        return obj.module

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
